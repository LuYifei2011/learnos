import PencilKit
import UIKit

@MainActor
final class InkSurface: UIView, PKCanvasViewDelegate, UIPencilInteractionDelegate, @preconcurrency UIEditMenuInteractionDelegate {
    let toolbar = InkToolbar()
    var onChange: ((PKDrawing) -> Void)?
    var onScroll: ((CGFloat) -> Void)?
    var drawing: PKDrawing { canvas.drawing }
    // PencilKit's scrollable tile space starts at zero. Keep the previous
    // paper origin in the middle without moving any strokes while scrolling.
    let horizontalInset: CGFloat
    var archiveDrawing: PKDrawing {
        horizontalInset == 0 ? drawing : drawing.transformed(using: CGAffineTransform(translationX: -horizontalInset, y: 0))
    }
    var position: InkArchive.Position? {
        guard kind == "draft", viewport != .zero, !drawing.strokes.isEmpty else { return nil }
        return InkArchive.Position(x: canvas.contentOffset.x / canvas.zoomScale - horizontalInset,
                                   y: canvas.contentOffset.y / canvas.zoomScale, zoom: canvas.zoomScale)
    }
    private var initialPosition: InkArchive.Position?
    private(set) var isDrawing = false

    private let kind: String
    private let page: CGSize
    private let canvas = PKCanvasView()
    private let paper = DottedPaper()
    private let backdrop = UIImageView()
    private let history = UndoManager()
    override var undoManager: UndoManager? { history }
    private var lastDrawing: PKDrawing
    private var viewport = CGSize.zero
    private let scroll = UIPanGestureRecognizer()
    private lazy var palette = UIEditMenuInteraction(delegate: self)
    private static weak var active: InkSurface?

    private enum Brush: String, CaseIterable {
        case pen, blue, marker, eraser, lasso

        var symbol: String {
            switch self {
            case .pen: "pencil.tip"
            case .blue: "pencil.line"
            case .marker: "highlighter"
            case .eraser: "eraser"
            case .lasso: "lasso"
            }
        }
    }

    private var buttons = [String: UIButton]()
    private var brush = Brush.pen
    private var previous = Brush.eraser
    private var wholeStroke = false
    private var eraserWidth = PKEraserTool.EraserType.fixedWidthBitmap.defaultWidth
    private var penWidth = UserDefaults.standard.object(forKey: "penWidth") as? Double ?? 2.5

    init(layer: String, width: Double, height: Double, drawing: PKDrawing, dark: Bool,
         position: InkArchive.Position?) {
        kind = layer
        page = CGSize(width: width, height: height)
        horizontalInset = layer == "draft" ? 32_768 : 0
        initialPosition = position
        lastDrawing = horizontalInset == 0 ? drawing :
            drawing.transformed(using: CGAffineTransform(translationX: horizontalInset, y: 0))
        super.init(frame: .zero)

        accessibilityIdentifier = "ink.\(layer).surface"
        canvas.accessibilityIdentifier = "ink.\(layer).canvas"
        toolbar.accessibilityIdentifier = "ink.\(layer).toolbar"
        clipsToBounds = true
        setDark(dark)
        canvas.backgroundColor = .clear
        canvas.isOpaque = false
        canvas.contentInsetAdjustmentBehavior = .never
        canvas.bounces = false
        canvas.bouncesZoom = false
        canvas.frame = CGRect(origin: .zero, size: page)
        canvas.contentSize = CGSize(width: page.width + 2 * horizontalInset, height: page.height)
        canvas.drawingPolicy = .pencilOnly
        canvas.drawing = lastDrawing
        if layer == "draft" {
            backgroundColor = .systemGroupedBackground
            paper.backgroundColor = .systemBackground
            paper.clipsToBounds = true
            addSubview(paper)
            paper.addSubview(backdrop)
            paper.addSubview(canvas)
            canvas.maximumZoomScale = 8
            canvas.minimumZoomScale = 0.125
            canvas.showsHorizontalScrollIndicator = false
            canvas.panGestureRecognizer.minimumNumberOfTouches = 1
        } else {
            // The surrounding web page owns scrolling and changes in layout.
            if layer == "blank" { addSubview(backdrop) }
            addSubview(canvas)
            canvas.isScrollEnabled = false
            scroll.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.direct.rawValue)]
            scroll.addTarget(self, action: #selector(scrollQuestion))
            addGestureRecognizer(scroll)
        }
        canvas.delegate = self
        let pencil = UIPencilInteraction()
        pencil.delegate = self
        addInteraction(pencil)
        addInteraction(palette)
        configureToolbar()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func setDark(_ dark: Bool) {
        overrideUserInterfaceStyle = dark ? .dark : .light
        toolbar.overrideUserInterfaceStyle = overrideUserInterfaceStyle
    }

    func setBackdrop(_ image: UIImage?) {
        backdrop.image = image
        alignPaper()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard !bounds.isEmpty, viewport != bounds.size else { return }
        let old = viewport
        viewport = bounds.size
        if kind == "draft" {
            let visible = canvas.contentOffset
            layoutPaper()
            if old == .zero {
                if let start = initialPosition, !drawing.strokes.isEmpty {
                    move(to: CGPoint(x: horizontalInset + start.x, y: start.y), zoom: start.zoom)
                } else {
                    let home = CGRect(origin: CGPoint(x: horizontalInset, y: 0), size: bounds.size)
                    if let last = drawing.strokes.last?.renderBounds, !home.intersects(last) {
                        move(to: CGPoint(x: last.midX - bounds.midX, y: last.midY - bounds.midY), zoom: 1)
                    } else {
                        move(to: home.origin, zoom: 1)
                    }
                }
                initialPosition = nil
            } else {
                // Retain the working area while rotating or resizing a split.
                let scale = canvas.zoomScale
                move(to: CGPoint(x: (visible.x + (old.width - bounds.width) / 2) / scale,
                                 y: visible.y / scale), zoom: scale)
            }
        } else {
            // Keep the web renderer's top-left origin when a blank is resized.
            let scale = min(bounds.width / page.width, bounds.height / page.height)
            canvas.transform = CGAffineTransform(scaleX: scale, y: scale)
            canvas.center = CGPoint(x: page.width * scale / 2, y: page.height * scale / 2)
            backdrop.frame = canvas.frame
        }
    }

    private func layoutPaper() {
        guard kind == "draft", !bounds.isEmpty else { return }
        // Only allocate backing views the size of the visible pane.
        let height = min(bounds.height, page.height * canvas.zoomScale)
        paper.frame = CGRect(x: 0, y: bounds.midY - height / 2, width: bounds.width, height: height)
        canvas.frame = paper.bounds
        alignPaper()
    }

    private func move(to origin: CGPoint, zoom: CGFloat) {
        guard zoom.isFinite, origin.x.isFinite, origin.y.isFinite else { return }
        canvas.zoomScale = max(canvas.minimumZoomScale, min(canvas.maximumZoomScale, zoom))
        let scale = canvas.zoomScale
        layoutPaper()
        canvas.contentOffset = CGPoint(
            x: max(0, min(origin.x * scale, canvas.contentSize.width - canvas.bounds.width)),
            y: max(0, min(origin.y * scale, canvas.contentSize.height - canvas.bounds.height))
        )
        alignPaper()
    }

    private func fitDrawing() {
        var extent = drawing.bounds
        if backdrop.image != nil {
            extent = extent.union(CGRect(origin: CGPoint(x: horizontalInset, y: 0), size: page))
        }
        guard !extent.isEmpty else {
            move(to: CGPoint(x: horizontalInset, y: 0), zoom: 1)
            return
        }
        let scale = min(1, bounds.width / (extent.width + 40), bounds.height / (extent.height + 40))
        canvas.minimumZoomScale = min(0.125, scale)
        move(to: CGPoint(x: extent.midX - bounds.midX / scale, y: extent.midY - bounds.midY / scale), zoom: scale)
    }

    private func alignPaper() {
        guard kind == "draft" else { return }
        let offset = CGPoint(x: canvas.contentOffset.x - horizontalInset * canvas.zoomScale, y: canvas.contentOffset.y)
        paper.align(zoom: canvas.zoomScale, offset: offset)
        guard backdrop.image != nil else { return }
        backdrop.frame = CGRect(x: -offset.x, y: -offset.y,
                                width: page.width * canvas.zoomScale, height: page.height * canvas.zoomScale)
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) { layoutPaper() }
    func scrollViewDidScroll(_ scrollView: UIScrollView) { alignPaper() }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if kind != "draft", canvas.drawingPolicy == .pencilOnly {
            if event?.type == .scroll { return nil }
            if let touch = event?.allTouches?.first(where: { $0.phase == .began }), touch.type != .pencil {
                return nil
            }
        }
        return super.hitTest(point, with: event)
    }

    // UIKit can hit-test before populating allTouches. Forward finger drags in
    // that case without making a Pencil stroke compete with the web scroller.
    @objc private func scrollQuestion() {
        let dy = scroll.translation(in: self).y
        scroll.setTranslation(.zero, in: self)
        if dy != 0 { onScroll?(-dy) }
    }

    private func title(_ tool: Brush) -> String {
        switch tool {
        case .pen: kind == "question" ? "红笔" : "墨笔"
        case .blue: "蓝笔"
        case .marker: "荧光笔"
        case .eraser: wholeStroke ? "整笔擦除" : "局部擦除"
        case .lasso: "套索"
        }
    }

    private func configureToolbar() {
        toolbar.backgroundColor = .clear
        func add(_ id: String, _ name: String, _ symbol: String, secondary: Bool = false,
                 _ action: @escaping (InkSurface) -> Void) {
            let button = UIButton(type: .system)
            button.setImage(UIImage(systemName: symbol), for: .normal)
            button.accessibilityLabel = name
            button.accessibilityIdentifier = "ink.\(kind).\(id)"
            button.addAction(UIAction { [weak self] _ in
                guard let self else { return }
                Self.active = self
                action(self)
            }, for: .touchUpInside)
            buttons[id] = button
            toolbar.add(button, secondary: secondary)
        }
        for tool in Brush.allCases {
            add(tool.rawValue, title(tool), tool.symbol, secondary: tool != .pen && tool != .eraser) { $0.select(tool) }
        }
        buttons["pen"]?.tintColor = kind == "question" ? .systemRed : .label
        buttons["blue"]?.tintColor = .systemBlue
        buttons["marker"]?.tintColor = .systemOrange
        add("undo", "撤销", "arrow.uturn.backward") { $0.canvas.undoManager?.undo() }
        add("redo", "重做", "arrow.uturn.forward") { $0.canvas.undoManager?.redo() }
        add("finger", "允许手指书写", "hand.draw") { $0.toggleFinger() }
        add("more", "书写选项", "ellipsis.circle") { _ in }
        buttons["more"]?.showsMenuAsPrimaryAction = true
        select(.pen)
        updateHistory()
    }

    private func toggleFinger() {
        let enabled = canvas.drawingPolicy == .pencilOnly
        canvas.drawingPolicy = enabled ? .anyInput : .pencilOnly
        scroll.isEnabled = !enabled
        if kind == "draft" { canvas.panGestureRecognizer.minimumNumberOfTouches = enabled ? 2 : 1 }
        buttons["finger"]?.accessibilityLabel = enabled ? "仅用 Apple Pencil 书写" : "允许手指书写"
        buttons["finger"]?.isSelected = enabled
    }

    private func select(_ tool: Brush) {
        if brush != tool { previous = brush }
        brush = tool
        switch tool {
        case .pen:
            let red = UIColor(red: 225/255, green: 67/255, blue: 71/255, alpha: 1)
            canvas.tool = PKInkingTool(.pen, color: kind == "question" ? red : .black, width: penWidth)
        case .blue:
            canvas.tool = PKInkingTool(.pen, color: UIColor(red: 49/255, green: 92/255, blue: 245/255, alpha: 1), width: penWidth)
        case .marker:
            canvas.tool = PKInkingTool(.marker, color: UIColor(red: 1, green: 196/255, blue: 18/255, alpha: 1), width: 16)
        case .eraser:
            canvas.tool = wholeStroke ? PKEraserTool(.vector) : PKEraserTool(.fixedWidthBitmap, width: eraserWidth)
        case .lasso:
            canvas.tool = PKLassoTool()
        }
        for option in Brush.allCases {
            buttons[option.rawValue]?.isSelected = option == tool
            buttons[option.rawValue]?.accessibilityLabel = title(option)
        }
        buttons["more"]?.menu = toolMenu()
    }

    private func toolMenu(showBrushes: Bool = false) -> UIMenu {
        let choices = Brush.allCases.map { tool in
            UIAction(title: title(tool), image: UIImage(systemName: tool.symbol),
                     state: tool == brush ? .on : .off) { [weak self] _ in self?.select(tool) }
        }
        let widths = [("细", 1.5), ("中", 2.5), ("粗", 4.0)].map { label, width in
            UIAction(title: label, state: width == penWidth ? .on : .off) { [weak self] _ in
                guard let self else { return }
                penWidth = width
                UserDefaults.standard.set(width, forKey: "penWidth")
                select(brush == .blue ? .blue : .pen)
            }
        }
        let range = PKEraserTool.EraserType.fixedWidthBitmap.validWidthRange
        let medium = PKEraserTool.EraserType.fixedWidthBitmap.defaultWidth
        var erasers = [("局部 · 小", range.lowerBound), ("局部 · 中", medium), ("局部 · 大", range.upperBound)].map { label, width in
            UIAction(title: label, state: !wholeStroke && eraserWidth == width ? .on : .off) { [weak self] _ in
                self?.eraserWidth = width
                self?.wholeStroke = false
                self?.select(.eraser)
            }
        }
        erasers.append(UIAction(title: "整笔擦除", state: wholeStroke ? .on : .off) { [weak self] _ in
            self?.wholeStroke = true
            self?.select(.eraser)
        })
        var actions: [UIMenuElement] = [
            UIMenu(title: "工具", image: UIImage(systemName: brush.symbol),
                   options: showBrushes ? .displayInline : [], children: choices),
            UIMenu(title: "笔尖粗细", image: UIImage(systemName: "pencil.tip"), children: widths),
            UIMenu(title: "橡皮擦", image: UIImage(systemName: "eraser"), children: erasers)
        ]
        if kind == "draft" {
            actions.append(UIAction(title: "回到起点", image: UIImage(systemName: "arrow.uturn.backward.circle")) { [weak self] _ in
                guard let self else { return }
                move(to: CGPoint(x: horizontalInset, y: 0), zoom: 1)
            })
            actions.append(UIAction(title: "显示全部笔迹", image: UIImage(systemName: "arrow.up.left.and.arrow.down.right")) { [weak self] _ in
                self?.fitDrawing()
            })
        }
        let clear = UIAction(title: "确认清空", attributes: .destructive) { [weak self] _ in self?.replace(PKDrawing()) }
        actions.append(UIMenu(title: "清空笔迹", image: UIImage(systemName: "trash"), children: [clear]))
        return UIMenu(children: actions)
    }

    private func replace(_ value: PKDrawing) {
        let original = drawing
        guard original != value else { return }
        canvas.undoManager?.registerUndo(withTarget: self) { $0.replace(original) }
        canvas.drawing = value
        canvasViewDrawingDidChange(canvas)
    }

    func canvasViewDidBeginUsingTool(_ canvasView: PKCanvasView) {
        Self.active = self
        isDrawing = true
        toolbar.isUserInteractionEnabled = false
    }

    func canvasViewDidEndUsingTool(_ canvasView: PKCanvasView) {
        isDrawing = false
        toolbar.isUserInteractionEnabled = true
    }

    func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
        if drawing != lastDrawing {
            lastDrawing = drawing
            onChange?(lastDrawing)
        }
        // Undo registration can finish after the drawing delegate callback.
        DispatchQueue.main.async { [weak self] in self?.updateHistory() }
    }

    private func updateHistory() {
        buttons["undo"]?.isEnabled = canvas.undoManager?.canUndo == true
        buttons["redo"]?.isEnabled = canvas.undoManager?.canRedo == true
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
        guard !isHidden, !isDrawing else { return }
        if let point {
            guard bounds.contains(point) else { return }
        } else if Self.active !== self && !(Self.active == nil && kind == "draft") { return }
        switch action {
        case .switchEraser: select(brush == .eraser ? previous : .eraser)
        case .switchPrevious: select(previous)
        case .ignore: break
        default:
            if #available(iOS 17.5, *), action == .runSystemShortcut { return }
            let anchor = point ?? CGPoint(x: bounds.midX, y: bounds.midY)
            palette.presentEditMenu(with: UIEditMenuConfiguration(identifier: nil, sourcePoint: anchor))
        }
    }

    func editMenuInteraction(_ interaction: UIEditMenuInteraction, menuFor configuration: UIEditMenuConfiguration,
                             suggestedActions: [UIMenuElement]) -> UIMenu? { toolMenu(showBrushes: true) }
}

// Collapse secondary tools into the menu on narrow worksheets and blank fields.
final class InkToolbar: UIView {
    private var controls: [(button: UIButton, secondary: Bool)] = []

    fileprivate func add(_ button: UIButton, secondary: Bool) {
        controls.append((button, secondary))
        addSubview(button)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let visible = controls.compactMap { button, secondary -> UIButton? in
            button.isHidden = secondary && bounds.width < 320
            return button.isHidden ? nil : button
        }
        let width = min(48, bounds.width / CGFloat(max(1, visible.count)))
        var x = (bounds.width - width * CGFloat(visible.count)) / 2
        for button in visible {
            button.frame = CGRect(x: x, y: 0, width: width, height: bounds.height).insetBy(dx: 2, dy: 3)
            button.layer.cornerRadius = 8
            button.clipsToBounds = true
            x += width
        }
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
