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

@MainActor
final class StudyController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, UIDocumentPickerDelegate {
    private let site: StudyView
    private let browser = WKWebView()
    private let spinner = UIActivityIndicatorView(style: .large)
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
        for name in ["learnOS", "learnOSInk"] {
            browser.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: name)
        }
        NotificationCenter.default.addObserver(self, selector: #selector(backup),
            name: UIApplication.willResignActiveNotification, object: nil)
        browser.scrollView.contentInsetAdjustmentBehavior = .never
        browser.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(browser)
        spinner.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(spinner)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            browser.topAnchor.constraint(equalTo: safe.topAnchor),
            browser.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            browser.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            browser.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor)
        ])
        spinner.startAnimating()
        browser.load(URLRequest(url: site.server.url, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    @objc private func backup() {
        for surface in surfaces.values { surface.backup() }
    }

    private func clearSurfaces() {
        for surface in surfaces.values { surface.remove() }
        surfaces.removeAll()
    }

    func disconnect() {
        clearSurfaces()
        for name in ["learnOS", "learnOSInk"] {
            browser.configuration.userContentController.removeScriptMessageHandler(forName: name, contentWorld: .page)
        }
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
        site.failed("页面已停止运行。重新连接后，回到原题可继续未完成的手写。")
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
            let color = dark ? UIColor(red: 32/255, green: 34/255, blue: 38/255, alpha: 1) : .white
            view.backgroundColor = color
            browser.underPageBackgroundColor = color
            return nil
        }
        guard let token = body["token"] as? String, (1...128).contains(token.utf8.count) else {
            throw InkSession.Failure.invalid
        }
        if action == "mount" {
            guard surfaces[token] == nil, surfaces.count < 102 else { throw InkSession.Failure.invalid }
            surfaces[token] = try InkSession(token: token, body: body, server: site.server, browser: browser)
            return nil
        }
        guard let surface = surfaces[token] else { return nil }
        switch action {
        case "layout": try surface.layout(body)
        case "flush": return try surface.flush()
        case "ack": surface.acknowledge(body)
        case "remove":
            defer { surfaces.removeValue(forKey: token)?.remove() }
            return try surface.flush()
        default: throw InkSession.Failure.invalid
        }
        return nil
    }
}
