import SwiftUI
import WebKit

struct StudyView: UIViewControllerRepresentable {
    let server: ServerAddress
    let settings: () -> Void
    let failed: (String) -> Void

    func makeUIViewController(context: Context) -> StudyController { StudyController(self) }
    func updateUIViewController(_ controller: StudyController, context: Context) {}
    static func dismantleUIViewController(_ controller: StudyController, coordinator: ()) {
        controller.disconnect()
    }
}

private final class StudyBrowser: WKWebView {
    override var inputAssistantItem: UITextInputAssistantItem {
        let item = super.inputAssistantItem
        // WebKit adds Previous/Next when a form gains focus. Keep the leading
        // editing and AutoFill groups and the system's own input controls.
        if !item.trailingBarButtonGroups.isEmpty {
            item.trailingBarButtonGroups = []
        }
        return item
    }
}

@MainActor
final class StudyController: UIViewController, UIScrollViewDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, UIDocumentPickerDelegate {
    private let site: StudyView
    private let browser = StudyBrowser()
    private lazy var browserBottom = browser.bottomAnchor.constraint(equalTo: view.bottomAnchor)
    private var compactInputVisible = false
    private let spinner = UIActivityIndicatorView(style: .large)
    private var lastRestart: TimeInterval?
    private let handlers = ["learnOS", "learnOSInk", "learnOSNotice", "learnOSSketch"]
    private weak var sketch: SketchController?
    private let notice = StudyNotice()
    private let inkPickers = InkPickers()
    private var surfaces: [String: InkSession] = [:]

    init(_ site: StudyView) {
        self.site = site
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        browser.navigationDelegate = self
        browser.uiDelegate = self
        for name in handlers {
            browser.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: name)
        }
        // Older question surfaces can't relay a pinch intercepted by PencilKit.
        browser.configuration.userContentController.addUserScript(WKUserScript(
            source: "window.learnOSInstantInk = true; window.learnOSQuestionZoom = true; window.learnOSPaperStyle = true; window.learnOSDraftTransfer = true; window.learnOSLongDraft = true; window.learnOSTransform = true; window.learnOSReferenceView = true",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        NotificationCenter.default.addObserver(self, selector: #selector(backup),
            name: UIApplication.willResignActiveNotification, object: nil)
        browser.scrollView.delegate = self
        browser.scrollView.contentInsetAdjustmentBehavior = .never
        // The question, chat and PencilKit have their own scrollers. Stop
        // rubber-banding the entire WebKit viewport above/below those views.
        browser.scrollView.bounces = false
        browser.scrollView.bouncesZoom = false
        browser.scrollView.alwaysBounceVertical = false
        browser.scrollView.alwaysBounceHorizontal = false
        browser.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(browser)
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged(_:)),
            name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            browser.topAnchor.constraint(equalTo: safe.topAnchor),
            browserBottom,
            browser.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            browser.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor)
        ])
        inkPickers.host = browser
        inkPickers.measureSubmit = { [weak self] in self?.measureSubmit() }
        inkPickers.onSubmitInset = { [weak browser] inset in
            browser?.callAsyncJavaScript("""
                const footer = document.querySelector('.exercise-footer')
                if (footer) footer.style.setProperty('--pane-bottom', inset ? inset + 'px' : '')
                """, arguments: ["inset": inset], in: nil, in: .page, completionHandler: nil)
        }
        notice.install(in: view)
        spinner.startAnimating()
        browser.load(URLRequest(url: site.server.url, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    @objc private func keyboardChanged(_ notification: Notification) {
        guard let window = view.window, let screen = window.windowScene?.screen,
              let info = notification.userInfo,
              let frame = info[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        if let source = notification.object as? UIScreen, source !== screen { return }
        let covered = view.bounds.intersection(view.convert(frame, from: screen.coordinateSpace))
        // iPadOS can report a full-width keyboard frame for just the compact
        // shortcuts bar. Reserve space only for a docked keyboard with keys.
        let docked = covered.maxY >= view.bounds.maxY && covered.width >= view.bounds.width - 1
        let inset = docked && covered.height >= 150 ? covered.height : 0
        compactInputVisible = docked && covered.height > 0 && inset == 0
        if compactInputVisible { keepPageInBounds(browser.scrollView) }
        guard browserBottom.constant != -inset else { return }
        browserBottom.constant = -inset
        let duration = info[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0
        let curve = info[UIResponder.keyboardAnimationCurveUserInfoKey] as? UInt ?? 0
        UIView.animate(withDuration: duration, delay: 0,
                       options: [.beginFromCurrentState, UIView.AnimationOptions(rawValue: curve << 16)]) {
            self.view.layoutIfNeeded()
        }
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        if compactInputVisible { keepPageInBounds(scrollView) }
    }

    private func keepPageInBounds(_ scrollView: UIScrollView) {
        // WebKit can pan a viewport-sized page past its bottom to reveal a
        // focused field. Leave scrollable documents, zoom and inner panes alone.
        guard scrollView.zoomScale == 1,
              scrollView.contentSize.height <= scrollView.bounds.height + 1,
              scrollView.contentOffset.y > 0 else { return }
        scrollView.contentOffset.y = 0
    }

    // Project the submit button back to its resting position even when the
    // footer has extra padding. Leave the web viewport and drawing layers alone.
    private func measureSubmit() {
        browser.evaluateJavaScript("""
            (() => {
                const button = document.querySelector('.exercise-footer .submit')
                if (!button || !button.offsetWidth) return []
                const r = button.getBoundingClientRect()
                const v = visualViewport
                const y = button.parentElement.getBoundingClientRect().bottom - 10 - r.height
                return [r.x - v.offsetLeft, y - v.offsetTop, r.width, r.height, v.width]
            })()
            """) { [weak self] result, _ in
                guard let self else { return }
                guard let r = result as? [CGFloat], r.count == 5, r[4] > 0 else {
                    self.inkPickers.submitFrame = .zero
                    return
                }
                let scale = self.browser.bounds.width / r[4]
                self.inkPickers.submitFrame = CGRect(x: r[0] * scale, y: r[1] * scale,
                                                     width: r[2] * scale, height: r[3] * scale)
            }
    }

    @objc private func backup() {
        for surface in surfaces.values { surface.backup() }
    }

    private func clearSurfaces() {
        sketch?.cancel()
        notice.close()
        for surface in surfaces.values { surface.remove() }
        surfaces.removeAll()
    }

    func disconnect() {
        clearSurfaces()
        for name in handlers {
            browser.configuration.userContentController.removeScriptMessageHandler(forName: name, contentWorld: .page)
        }
        browser.scrollView.delegate = nil
        browser.navigationDelegate = nil
        browser.stopLoading()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.targetFrame?.isMainFrame == true, site.server.contains(url) {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated, let url, ["http", "https"].contains(url.scheme) {
            UIApplication.shared.open(url)
        } else if spinner.isAnimating, action.targetFrame?.isMainFrame == true {
            site.failed("站点跳转到了其他服务器。请直接填写最终的 LearnOS 地址。")
        }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        clearSurfaces()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        spinner.stopAnimating()
        webView.evaluateJavaScript("document.querySelector('meta[name=learnos-ipad]')?.content") { [weak self] value, _ in
            guard value as? String != "1" else { return }
            self?.site.failed("请确认地址正确，并将服务器的 LearnOS 网页更新到支持 iPad 手写的版本。")
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { site.failed(error.localizedDescription) }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        self.webView(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        clearSurfaces()
        dismiss(animated: false)
        let now = ProcessInfo.processInfo.systemUptime
        if let lastRestart, now - lastRestart < 30 {
            site.failed("页面多次停止运行。请重新连接以恢复练习。")
            return
        }
        lastRestart = now
        spinner.startAnimating()
        webView.load(URLRequest(url: site.server.url, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { completionHandler(false); return }
        let alert = UIAlertController(title: "LearnOS", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "确定", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    private let exportFile = URL.temporaryDirectory.appending(path: "draft.json")

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        try? FileManager.default.removeItem(at: exportFile)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        try? FileManager.default.removeItem(at: exportFile)
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, site.server.contains(browser.url),
              site.server.matches(origin.protocol, origin.host, origin.port == 0 ? nil : origin.port),
              let body = message.body as? [String: Any] else {
            replyHandler(nil, "无法从此页面打开手写。")
            return
        }
        if message.name == "learnOSNotice" {
            guard let text = body["text"] as? String else { replyHandler(nil, "无效的通知。"); return }
            notice.show(text)
            replyHandler(nil, nil)
            return
        }
        if message.name == "learnOSInk" {
            do {
                replyHandler(try ink(body), nil)
            } catch InkSession.Failure.missing {
                replyHandler(["missing": true], nil)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }
            return
        }
        guard presentedViewController == nil else { replyHandler(nil, "请先关闭当前窗口。"); return }
        if message.name == "learnOSSketch" {
            guard let dark = body["dark"] as? Bool, view.window != nil else {
                replyHandler(nil, "无法打开速绘。")
                return
            }
            browser.endEditing(true)
            let editor = SketchController(dark: dark) { replyHandler($0, nil) }
            let navigation = UINavigationController(rootViewController: editor)
            navigation.modalPresentationStyle = .fullScreen
            navigation.overrideUserInterfaceStyle = dark ? .dark : .light
            sketch = editor
            present(navigation, animated: true)
            return
        }
        if body["action"] as? String == "settings" {
            replyHandler(nil, nil)
            site.settings()
            return
        }
        do {
            if body["action"] as? String == "export", let json = body["json"] as? String {
                try Data(json.utf8).write(to: exportFile, options: [.atomic, .completeFileProtection])
                let picker = UIDocumentPickerViewController(forExporting: [exportFile], asCopy: true)
                picker.delegate = self
                present(picker, animated: true)
                replyHandler(nil, nil)
                return
            }
            replyHandler(nil, "请刷新 LearnOS 页面。")
        } catch {
            replyHandler(nil, error.localizedDescription)
        }
    }

    private func ink(_ body: [String: Any]) throws -> Any? {
        let action = body["action"] as? String
        if action == "theme", let dark = body["dark"] as? Bool {
            let darkBackground = UIColor(red: 32/255, green: 34/255, blue: 38/255, alpha: 1)
            let color: UIColor = body["black"] as? Bool == true ? .black : (dark ? darkBackground : .white)
            view.backgroundColor = color
            browser.underPageBackgroundColor = color
            notice.overrideUserInterfaceStyle = dark ? .dark : .light
            return nil
        }
        guard let token = body["token"] as? String, (1...128).contains(token.utf8.count) else {
            throw InkSession.Failure.invalid
        }
        if action == "transfer" || action == "transform" { return try InkExport.transfer(body) }
        if action == "mount" || action == "mountSketch" {
            guard surfaces[token] == nil, surfaces.count < 102 else { throw InkSession.Failure.invalid }
            surfaces[token] = try InkSession(token: token, body: body, server: site.server, browser: browser, pickers: inkPickers)
            view.bringSubviewToFront(notice)
            if action == "mountSketch" { return true }
            return nil
        }
        guard let surface = surfaces[token] else { return nil }
        switch action {
        case "layout":
            try surface.layout(body)
            inkPickers.needsMeasurement = true
        case "flush": return try surface.flush(automatic: body["automatic"] as? Bool == true)
        case "ack": surface.acknowledge(body)
        case "remove":
            if body["waitForLift"] as? Bool == true && surface.isDrawing { return ["drawing": true] }
            defer { surfaces.removeValue(forKey: token)?.remove() }
            return try surface.flush()
        default: throw InkSession.Failure.invalid
        }
        return nil
    }
}

// The web view and PencilKit are siblings. Keep feedback above both, over the
// header where possible, without intercepting input outside the banner.
private final class StudyNotice: UIView {
    private let label = UILabel()
    private let scroll = UIScrollView()
    private var timeout: Task<Void, Never>?

    func install(in host: UIView) {
        isHidden = true
        backgroundColor = .secondarySystemGroupedBackground
        layer.cornerRadius = 14
        layer.cornerCurve = .continuous
        layer.shadowOpacity = 0.18
        layer.shadowOffset = CGSize(width: 0, height: 3)
        layer.shadowRadius = 10
        layer.borderWidth = 0.5
        layer.borderColor = UIColor.systemGray.withAlphaComponent(0.4).cgColor

        label.font = .preferredFont(forTextStyle: .callout)
        label.adjustsFontForContentSizeCategory = true
        label.numberOfLines = 0
        label.accessibilityIdentifier = "notice.message"
        label.setContentCompressionResistancePriority(.required, for: .vertical)
        scroll.contentInsetAdjustmentBehavior = .never
        let button = UIButton(type: .close)
        button.accessibilityIdentifier = "notice.close"
        button.accessibilityLabel = "关闭通知"
        button.addTarget(self, action: #selector(close), for: .touchUpInside)
        for view in [self, scroll, label, button] { view.translatesAutoresizingMaskIntoConstraints = false }
        host.addSubview(self)
        addSubview(scroll)
        scroll.addSubview(label)
        addSubview(button)

        let safe = host.safeAreaLayoutGuide
        let content = scroll.contentLayoutGuide
        let fit = heightAnchor.constraint(equalTo: content.heightAnchor)
        fit.priority = .defaultHigh
        NSLayoutConstraint.activate([
            topAnchor.constraint(equalTo: safe.topAnchor, constant: 6),
            centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            widthAnchor.constraint(lessThanOrEqualTo: safe.widthAnchor, constant: -24),
            widthAnchor.constraint(lessThanOrEqualToConstant: 560),
            heightAnchor.constraint(lessThanOrEqualTo: safe.heightAnchor, multiplier: 0.35),
            fit,
            button.topAnchor.constraint(equalTo: topAnchor),
            button.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -2),
            button.bottomAnchor.constraint(lessThanOrEqualTo: bottomAnchor),
            button.widthAnchor.constraint(equalToConstant: 44),
            button.heightAnchor.constraint(equalToConstant: 44),
            scroll.topAnchor.constraint(equalTo: topAnchor),
            scroll.bottomAnchor.constraint(equalTo: bottomAnchor),
            scroll.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            scroll.trailingAnchor.constraint(equalTo: button.leadingAnchor, constant: -4),
            label.topAnchor.constraint(equalTo: content.topAnchor, constant: 12),
            label.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -12),
            label.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            label.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            label.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor)
        ])
    }

    func show(_ text: String) {
        close()
        guard !text.isEmpty else { return }
        label.text = text
        scroll.contentOffset = .zero
        isHidden = false
        UIAccessibility.post(notification: .announcement, argument: text)
        timeout = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(6)) } catch { return }
            self?.close()
        }
    }

    @objc func close() {
        timeout?.cancel()
        timeout = nil
        isHidden = true
        label.text = nil
    }
}
