import PencilKit
import UIKit

@MainActor
final class InkEditor: UIViewController, PKCanvasViewDelegate, UIPencilInteractionDelegate {
    private let request: InkRequest
    private let onFinish: (PKDrawing?) -> Void
    var onDrawingChanged: ((PKDrawing) -> Void)?

    private let canvas = PKCanvasView()
    private let paper = DottedPaper()
    private let backdrop = UIImageView()
    private let notice = UILabel()
    private let question = QuestionImage()
    private var showQuestion: Bool?
    private let questionButton = UIBarButtonItem()
    private let options = UIBarButtonItem()
    private let touch = UIBarButtonItem()
    private let tools = UISegmentedControl()
    private lazy var undoButton = UIBarButtonItem(barButtonSystemItem: .undo, target: self, action: #selector(undo))
    private lazy var redoButton = UIBarButtonItem(barButtonSystemItem: .redo, target: self, action: #selector(redo))
    private let history = UndoManager()
    override var undoManager: UndoManager? { history }

    private enum Brush: Int, CaseIterable {
        case pen, blue, marker, eraser, lasso

        var title: String {
            switch self {
            case .pen: "墨笔"
            case .blue: "蓝笔"
            case .marker: "荧光笔"
            case .eraser: "整笔擦除"
            case .lasso: "套索"
            }
        }
    }
    private var brush = Brush.pen
    private var previous = Brush.eraser
    private var penWidth = UserDefaults.standard.object(forKey: "penWidth") as? Double ?? 2.5
    private var writingArea = CGRect.zero

    init(request: InkRequest, onFinish: @escaping (PKDrawing?) -> Void) {
        self.request = request
        self.onFinish = onFinish
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = request.layer == "draft" ? "草稿第 \(request.page) 页" : "第 \(request.page) 空"
        view.backgroundColor = .systemGroupedBackground
        let cancel = UIBarButtonItem(barButtonSystemItem: .cancel, target: self, action: #selector(self.cancel))
        navigationItem.leftBarButtonItem = cancel
        let done = UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(save))
        done.accessibilityIdentifier = "finishInk"
        touch.target = self
        touch.action = #selector(toggleTouch)
        navigationItem.rightBarButtonItems = [done, options, touch]
        if let image = request.reference {
            question.setImage(image)
            questionButton.title = "题目"
            questionButton.target = self
            questionButton.action = #selector(toggleQuestion)
            navigationItem.leftBarButtonItems = [cancel, questionButton]
            view.addSubview(question)
        }

        if request.recovered || request.background != nil {
            notice.text = (request.recovered ? "已恢复上次未完成的书写。" : "")
                + (request.background != nil ? "底图已锁定，可回到练习页修改。" : "")
            notice.font = .preferredFont(forTextStyle: .footnote)
            notice.textColor = .secondaryLabel
            notice.adjustsFontForContentSizeCategory = true
            notice.numberOfLines = 2
            view.addSubview(notice)
        }

        // Use the same appearance as the captured page for the lifetime of this drawing.
        paper.overrideUserInterfaceStyle = request.dark ? .dark : .light
        paper.backgroundColor = .systemBackground
        paper.clipsToBounds = true
        view.addSubview(paper)
        backdrop.image = request.background
        paper.addSubview(backdrop)
        canvas.backgroundColor = .clear
        canvas.isOpaque = false
        canvas.bounces = false
        canvas.bouncesZoom = false
        canvas.contentInsetAdjustmentBehavior = .never
        canvas.contentSize = CGSize(width: request.width, height: request.height)
        canvas.maximumZoomScale = 8
        canvas.drawingPolicy = .pencilOnly
        if let drawing = request.drawing { canvas.drawing = drawing }
        canvas.delegate = self
        paper.addSubview(canvas)

        let pencil = UIPencilInteraction()
        pencil.delegate = self
        canvas.addInteraction(pencil)
        configureTools()
    }

    private func configureTools() {
        let icons = ["pencil.tip", "pencil.line", "highlighter", "eraser", "lasso"]
        for tool in Brush.allCases {
            var icon = UIImage(systemName: icons[tool.rawValue])
            if tool == .blue { icon = icon?.withTintColor(.systemBlue, renderingMode: .alwaysOriginal) }
            icon?.accessibilityLabel = tool.title
            tools.insertSegment(with: icon, at: tool.rawValue, animated: false)
            tools.setWidth(38, forSegmentAt: tool.rawValue)
        }
        tools.addTarget(self, action: #selector(pickBrush), for: .valueChanged)
        toolbarItems = [undoButton, .flexibleSpace(), UIBarButtonItem(customView: tools), .flexibleSpace(), redoButton]
        navigationController?.setToolbarHidden(false, animated: false)
        select(.pen)
        updateHistory()
        options.image = UIImage(systemName: "ellipsis.circle")
        options.accessibilityLabel = "书写选项"
        updateTouch()
        updateMenu()
    }

    @objc private func toggleTouch() {
        canvas.drawingPolicy = canvas.drawingPolicy == .anyInput ? .pencilOnly : .anyInput
        updateTouch()
    }

    private func updateTouch() {
        let enabled = canvas.drawingPolicy == .anyInput
        touch.image = UIImage(systemName: enabled ? "hand.draw.fill" : "hand.draw")
        touch.accessibilityLabel = enabled ? "仅用 Apple Pencil 书写" : "允许手指书写"
        touch.isSelected = enabled
    }

    private func updateMenu() {
        let widths = [("细", 1.5), ("中", 2.5), ("粗", 4.0)].map { label, width in
            UIAction(title: label, state: width == penWidth ? .on : .off) { [weak self] _ in
                guard let self else { return }
                penWidth = width
                UserDefaults.standard.set(width, forKey: "penWidth")
                select(brush == .blue ? .blue : .pen)
                updateMenu()
            }
        }
        options.menu = UIMenu(children: [
            UIMenu(title: "笔尖粗细", image: UIImage(systemName: "pencil.tip"), children: widths),
            UIAction(title: "适合宽度", image: UIImage(systemName: "arrow.left.and.right")) { [weak self] _ in
                guard let self else { return }
                canvas.zoomScale = writingArea.width / request.width
            },
            UIAction(title: "显示整页", image: UIImage(systemName: "arrow.down.right.and.arrow.up.left")) { [weak self] _ in
                guard let self else { return }
                canvas.zoomScale = canvas.minimumZoomScale
            },
        ])
    }

    @objc private func toggleQuestion() {
        showQuestion = question.isHidden
        view.setNeedsLayout()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        var area = view.safeAreaLayoutGuide.layoutFrame.insetBy(dx: 8, dy: 8)
        guard area.width > 0, area.height > 0 else { return }
        let wide = area.width >= 720
        question.isHidden = request.reference == nil || !(showQuestion ?? wide)
        questionButton.accessibilityLabel = question.isHidden ? "显示题目" : "收起题目"
        if !question.isHidden {
            let (pane, rest) = area.divided(atDistance: wide ? area.width * 0.38 : area.height * 0.32,
                                           from: wide ? .minXEdge : .minYEdge)
            question.frame = pane
            area = rest.divided(atDistance: 8, from: wide ? .minXEdge : .minYEdge).remainder
        }
        if notice.text != nil {
            let size = notice.sizeThatFits(area.size)
            (notice.frame, area) = area.divided(atDistance: min(size.height + 8, area.height / 3), from: .minYEdge)
        }
        guard area.width > 0, area.height > 0 else { return }
        if writingArea != area {
            let fitWidth = writingArea.isEmpty || abs(canvas.zoomScale * request.width - writingArea.width) < 1
            writingArea = area
            canvas.minimumZoomScale = min(area.width / request.width, area.height / request.height)
            if fitWidth { canvas.zoomScale = area.width / request.width }
        }
        layoutPaper()
    }

    // PencilKit owns zoom and pan. Only resize its viewport, never the drawing.
    // Clip both layers to the same paper edge, including when the page is zoomed out.
    private func layoutPaper() {
        guard !writingArea.isEmpty else { return }
        let width = min(writingArea.width, request.width * canvas.zoomScale)
        let height = min(writingArea.height, request.height * canvas.zoomScale)
        paper.frame = CGRect(x: writingArea.midX - width / 2, y: writingArea.midY - height / 2, width: width, height: height)
        canvas.frame = paper.bounds
        alignBackground()
    }

    private func alignBackground() {
        paper.align(zoom: canvas.zoomScale, offset: canvas.contentOffset)
        guard request.background != nil else { return }
        backdrop.frame = CGRect(x: -canvas.contentOffset.x, y: -canvas.contentOffset.y,
                                width: request.width * canvas.zoomScale, height: request.height * canvas.zoomScale)
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) { layoutPaper() }
    func scrollViewDidScroll(_ scrollView: UIScrollView) { alignBackground() }

    @objc private func pickBrush() {
        if let selected = Brush(rawValue: tools.selectedSegmentIndex) { select(selected) }
    }

    private func select(_ tool: Brush) {
        if brush != tool { previous = brush }
        brush = tool
        tools.selectedSegmentIndex = tool.rawValue
        switch tool {
        case .pen:
            canvas.tool = PKInkingTool(.pen, color: .black, width: penWidth)
        case .blue:
            canvas.tool = PKInkingTool(.pen, color: UIColor(red: 49/255, green: 92/255, blue: 245/255, alpha: 1), width: penWidth)
        case .marker:
            canvas.tool = PKInkingTool(.marker, color: UIColor(red: 1, green: 196/255, blue: 18/255, alpha: 1), width: 16)
        case .eraser:
            canvas.tool = PKEraserTool(.vector)
        case .lasso:
            canvas.tool = PKLassoTool()
        }
    }

    func pencilInteractionDidTap(_ interaction: UIPencilInteraction) {
        handlePencil(UIPencilInteraction.preferredTapAction, at: nil)
    }

    @available(iOS 17.5, *)
    func pencilInteraction(_ interaction: UIPencilInteraction, didReceiveTap tap: UIPencilInteraction.Tap) {
        handlePencil(UIPencilInteraction.preferredTapAction, at: tap.hoverPose?.location)
    }

    @available(iOS 17.5, *)
    func pencilInteraction(_ interaction: UIPencilInteraction, didReceiveSqueeze squeeze: UIPencilInteraction.Squeeze) {
        if squeeze.phase == .ended {
            handlePencil(UIPencilInteraction.preferredSqueezeAction, at: squeeze.hoverPose?.location)
        }
    }

    private func handlePencil(_ action: UIPencilPreferredAction, at point: CGPoint?) {
        guard presentedViewController == nil else { return }
        switch action {
        case .switchEraser: select(brush == .eraser ? previous : .eraser)
        case .switchPrevious: select(previous)
        case .ignore: break
        default:
            if #available(iOS 17.5, *), action == .runSystemShortcut { return }
            let menu = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
            for tool in Brush.allCases {
                menu.addAction(UIAlertAction(title: tool.title, style: .default) { [weak self] _ in self?.select(tool) })
            }
            menu.addAction(UIAlertAction(title: "取消", style: .cancel))
            menu.popoverPresentationController?.sourceView = canvas
            menu.popoverPresentationController?.sourceRect = CGRect(
                origin: point ?? CGPoint(x: canvas.bounds.midX, y: canvas.bounds.midY), size: CGSize(width: 1, height: 1)
            )
            present(menu, animated: true)
        }
    }

    func canvasViewDidBeginUsingTool(_ canvasView: PKCanvasView) {
        navigationItem.rightBarButtonItem?.isEnabled = false
        navigationItem.leftBarButtonItem?.isEnabled = false
    }

    func canvasViewDidEndUsingTool(_ canvasView: PKCanvasView) {
        navigationItem.rightBarButtonItem?.isEnabled = true
        navigationItem.leftBarButtonItem?.isEnabled = true
    }

    func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
        onDrawingChanged?(canvasView.drawing)
        // Undo registration can finish after the drawing delegate callback.
        DispatchQueue.main.async { [weak self] in self?.updateHistory() }
    }

    private func updateHistory() {
        undoButton.isEnabled = canvas.undoManager?.canUndo == true
        redoButton.isEnabled = canvas.undoManager?.canRedo == true
    }

    @objc private func undo() { canvas.undoManager?.undo() }
    @objc private func redo() { canvas.undoManager?.redo() }
    @objc private func save() { onFinish(canvas.drawing) }

    @objc private func cancel() {
        guard request.recovered || canvas.drawing != (request.drawing ?? PKDrawing()) else { return onFinish(nil) }
        let message = request.recovered ? "恢复的笔迹和本次修改都会丢失。" : "本次修改不会保留。"
        let alert = UIAlertController(title: "放弃这次书写？", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "继续书写", style: .cancel))
        alert.addAction(UIAlertAction(title: "放弃修改", style: .destructive) { [weak self] _ in self?.onFinish(nil) })
        present(alert, animated: true)
    }
}

// Match the exercise page's 20-unit grid, drawing only visible dots.
private final class DottedPaper: UIView {
    private var pitch: CGFloat = 20
    private var start = CGPoint.zero

    func align(zoom: CGFloat, offset: CGPoint) {
        guard zoom > 0 else { return }
        pitch = 20 * zoom * max(1, ceil(0.5 / zoom))
        start = CGPoint(x: (-offset.x).truncatingRemainder(dividingBy: pitch),
                        y: (-offset.y).truncatingRemainder(dividingBy: pitch))
        setNeedsDisplay()
    }

    override func draw(_ rect: CGRect) {
        guard let context = UIGraphicsGetCurrentContext() else { return }
        context.setFillColor(UIColor.tertiaryLabel.cgColor)
        for x in stride(from: start.x, through: bounds.width, by: pitch) {
            for y in stride(from: start.y, through: bounds.height, by: pitch) {
                context.fillEllipse(in: CGRect(x: x - 0.8, y: y - 0.8, width: 1.6, height: 1.6))
            }
        }
    }
}

private final class QuestionImage: UIScrollView, UIScrollViewDelegate {
    private let imageView = UIImageView()
    private var fittedWidth: CGFloat = 0

    func setImage(_ image: UIImage) {
        contentInsetAdjustmentBehavior = .never
        delegate = self
        backgroundColor = .systemBackground
        imageView.image = image
        imageView.frame = CGRect(origin: .zero, size: image.size)
        imageView.isAccessibilityElement = true
        imageView.accessibilityLabel = "题目快照"
        addSubview(imageView)
        contentSize = image.size
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard fittedWidth != bounds.width, bounds.width > 0, let image = imageView.image else { return }
        let fit = fittedWidth == 0 || abs(zoomScale - minimumZoomScale) < 0.001
        fittedWidth = bounds.width
        maximumZoomScale = max(4, bounds.width / image.size.width * 4)
        minimumZoomScale = bounds.width / image.size.width
        if fit { zoomScale = minimumZoomScale }
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { imageView }
}
