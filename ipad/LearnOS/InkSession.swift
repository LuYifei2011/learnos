import ImageIO
import PencilKit
import UIKit
import WebKit

// WebKit never receives pointerdown on the native paper or its tools.
// Fail immediately so PencilKit and controls keep the original touch.
private final class WindowContact: UIGestureRecognizer {
    var raiseWindow: (() -> Void)?

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        raiseWindow?()
        state = .failed
    }
}

// Clip a native surface to its visible DOM scrollport without moving the
// drawing's origin or intercepting touches that belong to the web view.
private final class InkClip: UIView {
    // PencilKit and WKWebView are siblings. A CSS z-index alone cannot make
    // the windows visible or pass taps through to the web content below.
    func uncover(_ frames: [CGRect]) {
        let windows = frames.filter { $0.intersects(frame) }.map { $0.offsetBy(dx: -frame.minX, dy: -frame.minY) }
        guard !windows.isEmpty else { layer.mask = nil; return }
        var path = CGPath(rect: bounds, transform: nil)
        for window in windows {
            path = path.subtracting(CGPath(roundedRect: window, cornerWidth: 14, cornerHeight: 14, transform: nil))
        }
        let mask = CAShapeLayer()
        mask.frame = bounds
        mask.path = path
        layer.mask = mask
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if let path = (layer.mask as? CAShapeLayer)?.path, !path.contains(point) { return nil }
        let hit = super.hitTest(point, with: event)
        return hit === self ? nil : hit
    }

    func place(_ child: UIView, frame: CGRect, within visible: CGRect) {
        let clipped = frame.intersection(visible)
        isHidden = clipped.isEmpty
        guard !isHidden else { return }
        self.frame = clipped
        child.frame = frame.offsetBy(dx: -clipped.minX, dy: -clipped.minY)
    }
}

@MainActor
final class InkSession {
    enum Failure: LocalizedError {
        case invalid, missing, busy, tooLarge
        var errorDescription: String? {
            switch self {
            case .busy: "请先抬笔再切换页面。"
            case .tooLarge: "笔迹超出单页限制，请撤销最近的编辑并另起一页。"
            default: "手写页面无效，请返回练习页后重试。"
            }
        }
    }

    private let token: String
    private weak var browser: WKWebView?
    private let board = InkClip()
    private let tools = InkClip()
    private let surface: InkSurface
    private let width: Double
    private let height: Double
    private let archive: InkArchive?
    private let supportsKeep: Bool
    private var base: String
    private var changed = false
    private var sequence = 0
    private var export = InkExport.Page()
    private var outstanding: [String: Any]?
    private var timer: Task<Void, Never>?
    private var prepared: Prepared?
    private var raiseOnTouch = false
    private var viewportScale: CGFloat = 1
    private var positionQueued = false
    var isDrawing: Bool { surface.isDrawing }

    init(token: String, body: [String: Any], server: ServerAddress, browser: WKWebView, pickers: InkPickers) throws {
        guard let host = browser.superview,
              let layer = body["layer"] as? String, ["draft", "blank", "question"].contains(layer),
              let page = body["page"] as? Int, (1...(layer == "draft" ? 8 : 100)).contains(page),
              let width = body["width"] as? Double, (1...8192).contains(width),
              let height = body["height"] as? Double, (1...(layer == "draft" ? 10_000_000.0 : 8192.0)).contains(height),
              let dark = body["dark"] as? Bool,
              let version = body["version"] as? String, (1...256).contains(version.utf8.count)
        else { throw Failure.invalid }
        self.token = token
        self.browser = browser
        self.width = width
        self.height = height
        supportsKeep = body["supportsKeep"] as? Bool == true
        let id = body["id"] as? String
        base = [version, id ?? "", String(width), String(height)].joined(separator: "/")
        if body["action"] as? String == "mountSketch" {
            // An unsent attachment lives only for the lifetime of its dialog.
            guard layer == "draft", page == 1, id == nil else { throw Failure.invalid }
            archive = nil
        } else {
            guard let item = body["item"] as? String, (1...128).contains(item.utf8.count) else { throw Failure.invalid }
            let key = [server.url.absoluteString, item, layer, String(page)].joined(separator: "\n")
            let directory = URL.applicationSupportDirectory.appending(path: "Ink", directoryHint: .isDirectory)
            archive = try InkArchive(directory: directory, key: key, base: base, id: id)
        }
        var drawing = archive?.drawing
        if id != nil && drawing == nil {
            guard let encoded = body["data"] as? String, encoded.utf8.count <= 8 * 1024 * 1024,
                  let data = Data(base64Encoded: encoded) else { throw Failure.missing }
            drawing = try PKDrawing(data: data)
        }
        // An interrupted edit matches the current layout via its checkpoint
        // base. Only the acknowledged archive is in the journal's old layout.
        if layer == "question", let source = drawing, archive?.recovered != true,
           let placements = body["placements"] as? [[CGFloat]] {
            guard let moved = try? InkExport.reflow(source, placements: placements, width: width, height: height) else {
                throw Failure.missing
            }
            drawing = moved
        }
        var position = layer == "draft" ? archive?.position : nil
        if layer == "draft", let reveal = body["reveal"] as? [CGFloat], reveal.count == 3,
           abs(reveal[0]) <= 65536, abs(reveal[1]) <= 10_000_000, (0.001...1).contains(reveal[2]) {
            position = InkArchive.Position(x: reveal[0], y: reveal[1], zoom: reveal[2])
        }
        surface = InkSurface(layer: layer, width: width, height: height, drawing: drawing ?? PKDrawing(), dark: dark,
                             position: position,
                             picker: pickers.picker(for: archive == nil ? "sketch" : layer))
        surface.extendVertically = layer == "draft" && body["extendVertically"] as? Bool == true
        surface.setBackdrop(try Self.image(body["background"]))
        board.addSubview(surface)
        tools.addSubview(surface.toolbar)
        for clip in [board, tools] {
            clip.clipsToBounds = true
            clip.isHidden = true
            if layer == "draft", archive != nil {
                let contact = WindowContact()
                contact.raiseWindow = { [weak self] in
                    guard let self, self.raiseOnTouch else { return }
                    self.raiseOnTouch = false
                    self.signal(raiseWindow: true)
                }
                clip.addGestureRecognizer(contact)
            }
            host.addSubview(clip)
        }
        surface.onQuestionGesture = { [weak self] gesture in self?.questionGesture(gesture) }
        surface.onTap = { [weak self] point in self?.signal(tap: point) }
        surface.onChange = { [weak self] _ in self?.schedule() }
        if archive?.recovered == true { schedule() }
    }

    private static func image(_ payload: Any?) throws -> UIImage? {
        guard let payload, !(payload is NSNull) else { return nil }
        guard let encoded = payload as? String, encoded.utf8.count <= 12_000_000,
              let data = Data(base64Encoded: encoded),
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              (1...4096).contains(width), (1...4096).contains(height), width * height <= 5_000_000,
              let image = UIImage(data: data) else { throw Failure.invalid }
        return image
    }

    func layout(_ body: [String: Any]) throws {
        guard let browser, let viewport = body["viewport"] as? CGFloat, viewport >= 1,
              let dark = body["dark"] as? Bool else { throw Failure.invalid }
        let scale = browser.bounds.width / viewport
        viewportScale = scale
        func rect(_ values: Any?) throws -> CGRect {
            guard let r = values as? [CGFloat], r.count == 4,
                  r.allSatisfy({ abs($0) < 1_000_000 }), r[2] >= 0, r[3] >= 0,
                  r[2] * scale <= 32768, r[3] * scale <= 32768 else { throw Failure.invalid }
            return CGRect(x: browser.frame.minX + r[0] * scale, y: browser.frame.minY + r[1] * scale,
                          width: r[2] * scale, height: r[3] * scale)
        }
        let visible = try rect(body["clip"]).intersection(browser.frame)
        let exclusions = try (body["exclusions"] as? [[CGFloat]])?.map { r in
            guard r.count == 4, r.allSatisfy({ abs($0) < 1_000_000 }), r[2] >= 0, r[3] >= 0 else {
                throw Failure.invalid
            }
            return CGRect(x: r[0] * scale, y: r[1] * scale, width: r[2] * scale, height: r[3] * scale)
        }
        surface.setQuestionExclusions(exclusions)
        surface.setDark(dark)
        if let style = body["paperStyle"] as? String { surface.setPaperStyle(style) }
        surface.toolbar.leftHanded = body["leftHanded"] as? Bool == true
        board.place(surface, frame: try rect(body["board"]), within: visible)
        let windows = try (body["windows"] as? [[CGFloat]] ?? []).prefix(11).map { try rect($0) }
        raiseOnTouch = body["raiseOnTouch"] as? Bool == true
        board.uncover(windows)
        if body["trackPaper"] as? Bool == true {
            if surface.onViewportChange == nil {
                surface.onViewportChange = { [weak self] in self?.queuePosition() }
                queuePosition()
            }
        } else {
            surface.onViewportChange = nil
        }
        surface.setOnscreen(!board.isHidden)
        tools.place(surface.toolbar, frame: try rect(body["tools"]), within: try rect(body["toolClip"]).intersection(browser.frame))
        // Off-screen reference cards are clipped by the paper, not by the
        // window. They must not leave holes in the native toolbar above it.
        let cards = min(windows.count, max(0, body["referenceCount"] as? Int ?? 0))
        tools.uncover(Array(windows.dropLast(cards)))
    }

    // Only pages with visible references need viewport notifications.
    // Coalesce scroll and zoom callbacks before crossing the WebKit bridge.
    private func queuePosition() {
        guard !positionQueued else { return }
        positionQueued = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.positionQueued = false
            guard self.surface.onViewportChange != nil, let view = self.surface.paperViewport else { return }
            self.browser?.callAsyncJavaScript("window.learnOSReferencePosition?.(token, x, y, zoom)",
                arguments: ["token": self.token, "x": view.x, "y": view.y, "zoom": view.zoom / self.viewportScale],
                in: nil, in: .page, completionHandler: nil)
        }
    }

    func remove() {
        surface.onViewportChange = nil
        timer?.cancel()
        backup()
        surface.setOnscreen(false)
        board.removeFromSuperview()
        tools.removeFromSuperview()
    }

    private func questionGesture(_ gesture: InkSurface.QuestionGesture) {
        guard let browser, viewportScale > 0 else { return }
        let point = browser.convert(gesture.center, from: nil)
        // Screen points -> visual viewport CSS pixels. The local paper zoom
        // already affects the layout rectangles and must not be applied here.
        let detail: [String: Any] = [
            "kind": gesture.reset ? "reset" : "move",
            "x": (point.x - browser.bounds.minX) / viewportScale,
            "y": (point.y - browser.bounds.minY) / viewportScale,
            "dx": gesture.translation.x / viewportScale,
            "dy": gesture.translation.y / viewportScale,
            "factor": gesture.factor
        ]
        browser.callAsyncJavaScript("""
            if (window.learnOSQuestionGesture) window.learnOSQuestionGesture(token, detail)
            else if (detail.dy) window.learnOSInkChanged?.(token, -detail.dy)
            """, arguments: ["token": token, "detail": detail], in: nil, in: .page, completionHandler: nil)
    }

    private func signal(tap: CGPoint? = nil, raiseWindow: Bool = false) {
        let point: Any = tap.map { [$0.x, $0.y] as Any } ?? NSNull()
        browser?.callAsyncJavaScript("window.learnOSInkChanged?.(token, 0, tap, raiseWindow)",
                                     arguments: ["token": token, "tap": point, "raiseWindow": raiseWindow],
                                     in: nil, in: .page, completionHandler: nil)
    }

    // Work from a value snapshot. PencilKit's drawing and stroke types are
    // Sendable. No view, file or sequence number is touched by the worker.
    private struct Prepared: Sendable {
        static let maxBytes = 6 * 1024 * 1024
        let data: Data?
        let encoded: String?
        let page: InkExport.Page
        let batch: Result<InkExport.Batch, Error>
    }

    private struct Snapshot: Sendable {
        let drawing: PKDrawing
        let width, height, inset: Double
        let persist, supportsKeep, extendVertically: Bool
        let prior: InkExport.Page

        func prepare() -> Prepared {
            var page = prior
            var data: Data?
            if persist {
                let origin = CGAffineTransform(translationX: -inset, y: 0)
                let normal = inset == 0 ? drawing : drawing.transformed(using: origin)
                data = normal.dataRepresentation()
            }
            if let data, data.count > Prepared.maxBytes {
                return Prepared(data: data, encoded: nil, page: page, batch: .failure(Failure.tooLarge))
            }
            let batch = Result {
                try page.export(drawing, width: width, height: height, horizontalInset: inset, supportsKeep: supportsKeep, extendVertically: extendVertically)
            }
            return Prepared(data: data, encoded: data?.base64EncodedString(), page: page, batch: batch)
        }
    }

    private func snapshot() -> Snapshot {
        // An outstanding reply may be accepted or lost during encoding.
        // Only reuse a prefix the web journal has already acknowledged.
        Snapshot(drawing: surface.drawing, width: width, height: height, inset: surface.horizontalInset,
                 persist: archive != nil, supportsKeep: supportsKeep, extendVertically: surface.extendVertically,
                 prior: outstanding == nil ? export : InkExport.Page())
    }

    private func schedule() {
        changed = true
        timer?.cancel()
        prepared = nil
        timer = Task { [weak self] in
            repeat {
                do { try await Task.sleep(for: .milliseconds(90)) } catch { return }
            } while self?.surface.isDrawing == true
            guard !Task.isCancelled, let work = self?.snapshot() else { return }
            let value = await Task.detached(priority: .userInitiated) { work.prepare() }.value
            // A new edit, explicit flush or teardown always takes priority.
            guard !Task.isCancelled else { return }
            self?.prepared = value
            self?.signal()
        }
    }

    func backup() {
        guard let archive else { return }
        if let position = surface.position { archive.remember(position) }
        if changed {
            if let data = prepared?.data, !surface.isDrawing {
                try? archive.checkpoint(data: data, base: base)
            } else {
                _ = try? archive.checkpoint(surface.archiveDrawing, base: base)
            }
        }
    }

    // The web view may request a flush at the same time as the pen-up signal.
    // Return the same sequence until the journal has accepted it.
    func flush(automatic: Bool = false) throws -> [String: Any]? {
        if surface.isDrawing {
            // A second stroke can begin during the round trip to WebKit.
            // Defer the background save without interrupting the writer.
            guard automatic else { throw Failure.busy }
            if changed { schedule() }
            return nil
        }
        guard changed else { return outstanding }
        // A late signal may arrive after the next stroke invalidated its
        // snapshot. That stroke already has its own save scheduled.
        if automatic && prepared == nil { return nil }
        timer?.cancel()
        let value = prepared ?? snapshot().prepare()
        prepared = nil
        let id = UUID().uuidString
        // Publish the recovery checkpoint atomically before handing the
        // sequence to WebKit, even when export fails a page limit.
        if let data = value.data { try archive?.checkpoint(data: data, id: id, base: base) }
        let batch = try value.batch.get()
        export = value.page
        sequence += 1
        let capacity = max(batch.capacity, Double(value.data?.count ?? 0) / Double(Prepared.maxBytes))
        outstanding = ["seq": sequence, "id": id, "append": batch.append, "strokes": batch.strokes, "capacity": capacity]
        if let keep = batch.keep { outstanding?["keep"] = keep }
        if let encoded = value.encoded { outstanding?["data"] = encoded }
        changed = false
        return outstanding
    }

    func acknowledge(_ body: [String: Any]) {
        guard body["seq"] as? Int == sequence, let sent = outstanding,
              let version = body["version"] as? String, version.utf8.count <= 256 else { return }
        let id = body["empty"] as? Bool == true ? "" : sent["id"] as? String ?? ""
        base = [version, id, String(width), String(height)].joined(separator: "/")
        outstanding = nil
    }
}
