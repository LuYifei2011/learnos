import ImageIO
import PencilKit
import UIKit

struct InkRequest {
    let layer: String
    let page: Int
    let width: Double
    let height: Double
    let dark: Bool
    let background: UIImage?
    let reference: UIImage?
    let drawing: PKDrawing?
    let recovered: Bool
}

// PKDrawing never crosses the web boundary. The site's journal references
// the last editable layer by ID and remains usable without the local file.
@MainActor
final class InkSession {
    enum Failure: LocalizedError {
        case invalid, missing
        var errorDescription: String? { "手写页面无效，请返回练习页后重试。" }
    }

    private let request: InkRequest
    private let archive: InkArchive
    private var latest: PKDrawing?
    private var timer: Task<Void, Never>?
    private weak var activeEditor: InkEditor?

    init(body: [String: Any], server: ServerAddress) throws {
        guard body["action"] as? String == "edit",
              let item = body["item"] as? String, (1...128).contains(item.utf8.count),
              let layer = body["layer"] as? String, ["draft", "blank"].contains(layer),
              let page = body["page"] as? Int, (1...(layer == "draft" ? 8 : 100)).contains(page),
              let width = body["width"] as? Double, (100...4096).contains(width),
              let height = body["height"] as? Double, (100...4096).contains(height),
              let dark = body["dark"] as? Bool,
              let version = body["version"] as? String, (1...256).contains(version.utf8.count)
        else { throw Failure.invalid }

        let key = [server.url.absoluteString, item, layer, String(page)].joined(separator: "\n")
        let directory = URL.applicationSupportDirectory.appending(path: "Ink", directoryHint: .isDirectory)
        let id = body["id"] as? String
        let base = [version, id ?? "", String(width), String(height)].joined(separator: "/")
        archive = try InkArchive(directory: directory, key: key, base: base, id: id)
        if id != nil && archive.drawing == nil { throw Failure.missing }

        request = try InkRequest(layer: layer, page: page, width: width, height: height, dark: dark,
                                 background: Self.image(body["background"]), reference: Self.image(body["reference"]),
                                 drawing: archive.drawing, recovered: archive.recovered)
        NotificationCenter.default.addObserver(self, selector: #selector(backup),
            name: UIApplication.willResignActiveNotification, object: nil)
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

    func editor(finish: @escaping ([String: Any]?) -> Void) -> InkEditor {
        let editor = InkEditor(request: request) { [weak self] drawing in
            guard let self else { return }
            timer?.cancel()
            do {
                var result: [String: Any]?
                if let drawing, request.recovered || drawing != (request.drawing ?? PKDrawing()) {
                    let strokes = try InkExport.strokes(drawing, width: request.width, height: request.height)
                    let id = UUID().uuidString
                    try archive.checkpoint(drawing, id: id)
                    result = ["strokes": strokes, "id": id]
                } else {
                    try archive.discard()
                }
                latest = nil
                finish(result)
            } catch {
                backup()
                showError(error)
            }
        }
        activeEditor = editor
        editor.onDrawingChanged = { [weak self] drawing in
            guard let self else { return }
            latest = drawing
            timer?.cancel()
            timer = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(450))
                if !Task.isCancelled { self?.backup() }
            }
        }
        return editor
    }

    @objc func backup() {
        guard let latest else { return }
        do {
            try archive.checkpoint(latest)
            self.latest = nil
        } catch { showError(error) }
    }

    private func showError(_ error: Error) {
        guard let editor = activeEditor, editor.presentedViewController == nil else { return }
        let alert = UIAlertController(title: "未能保存手写", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "返回书写", style: .default))
        editor.present(alert, animated: true)
    }
}
