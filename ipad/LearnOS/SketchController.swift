import PencilKit
import UIKit

/// A sketch lives only in this controller. Only the finished image crosses
/// the WebKit bridge, never the drawing or a stream of intermediate strokes.
@MainActor
final class SketchController: UIViewController {
    private let surface: InkSurface
    private var completion: ((String?) -> Void)?
    private lazy var attach = UIBarButtonItem(title: "添加到附件", style: .done, target: self, action: #selector(addImage))
    private lazy var finger = UIBarButtonItem(image: UIImage(systemName: "hand.draw"), style: .plain,
                                             target: self, action: #selector(toggleFinger))

    init(dark: Bool, completion: @escaping (String?) -> Void) {
        self.completion = completion
        let picker = InkPickers.makePicker(for: "sketch")
        surface = InkSurface(layer: "draft", width: 4096, height: 4096, drawing: PKDrawing(),
                             dark: dark, position: nil, picker: picker, fullScreen: true)
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "速绘"
        view.backgroundColor = .systemBackground
        view.addSubview(surface)
        surface.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            surface.topAnchor.constraint(equalTo: view.topAnchor),
            surface.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            surface.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            surface.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        let close = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak self] _ in self?.close() })
        close.accessibilityLabel = "关闭"
        close.accessibilityIdentifier = "sketch.close"
        navigationItem.leftBarButtonItem = close
        finger.accessibilityIdentifier = "sketch.finger"
        finger.accessibilityLabel = "允许手指书写"
        let more = UIBarButtonItem(image: UIImage(systemName: "ellipsis.circle"), menu: UIMenu(children: surface.pageCommands()))
        more.accessibilityLabel = "画布选项"
        attach.isEnabled = false
        surface.shapeButton.frame.size = CGSize(width: 44, height: 44)
        surface.shapeButton.layer.cornerRadius = 10
        navigationItem.rightBarButtonItems = [attach, more, finger, UIBarButtonItem(customView: surface.shapeButton)]
        surface.onChange = { [weak self] drawing in self?.attach.isEnabled = !drawing.bounds.isEmpty }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        surface.setOnscreen(true)
    }

    @objc private func toggleFinger() {
        surface.toggleFinger()
        finger.isSelected = surface.allowsFinger
        finger.accessibilityLabel = surface.allowsFinger ? "仅用 Apple Pencil 书写" : "允许手指书写"
    }

    private func close() {
        guard !surface.isDrawing else { return }
        guard !surface.drawing.bounds.isEmpty else { return cancel() }
        let alert = UIAlertController(title: "放弃这张速绘？", message: "关闭后无法恢复笔迹。", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "继续编辑", style: .cancel) { [weak self] _ in self?.surface.activate() })
        alert.addAction(UIAlertAction(title: "放弃速绘", style: .destructive) { [weak self] _ in self?.cancel() })
        present(alert, animated: true)
    }

    func cancel() { finish(nil) }

    private func finish(_ png: String?) {
        guard let completion else { return }
        self.completion = nil
        surface.setOnscreen(false)
        navigationController?.dismiss(animated: true) { completion(png) }
    }

    @objc private func addImage() {
        guard !surface.isDrawing else { return }
        let drawing = surface.drawing
        guard !drawing.bounds.isEmpty else { return }
        // Render the whole drawing, including strokes outside the current zoom
        // and viewport. Keep the paper dots and tool palette out of the PNG.
        let rect = drawing.bounds.insetBy(dx: -12, dy: -12).integral
        let scale = min(2, 1536 / max(rect.width, rect.height))
        let format = UIGraphicsImageRendererFormat()
        format.opaque = true
        format.scale = 1
        format.preferredRange = .standard
        let size = CGSize(width: ceil(rect.width * scale), height: ceil(rect.height * scale))
        let renderer = UIGraphicsImageRenderer(size: size, format: format)
        let png = renderer.pngData { ctx in
            UIColor.white.setFill()
            ctx.fill(CGRect(origin: .zero, size: size))
            UITraitCollection(userInterfaceStyle: .light).performAsCurrent {
                drawing.image(from: rect, scale: scale).draw(in: CGRect(origin: .zero, size: size))
            }
        }
        guard !png.isEmpty, png.count <= 6 * 1024 * 1024 else {
            let alert = UIAlertController(title: "无法生成附件", message: "请减少部分笔迹后重试。", preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "继续编辑", style: .default))
            present(alert, animated: true)
            return
        }
        finish(png.base64EncodedString())
    }
}
