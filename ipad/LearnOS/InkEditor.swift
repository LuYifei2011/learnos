import PencilKit
import UIKit

@MainActor
final class InkPickers: NSObject, PKToolPickerObserver {
    var measureSubmit: (() -> Void)?
    var needsMeasurement = false
    var onSubmitInset: ((CGFloat) -> Void)?
    weak var host: UIView?
    var submitFrame = CGRect.zero
    private var monitor: Timer?
    private var inset: CGFloat = 0

    func toolPickerVisibilityDidChange(_ toolPicker: PKToolPicker) {
        let visible = pickers.values.contains { $0.isVisible }
        guard visible != (monitor != nil) else { return }
        if visible {
            // Movable iPad palettes can change docks without a frame callback.
            monitor = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] timer in
                MainActor.assumeIsolated {
                    guard let self else { timer.invalidate(); return }
                    self.updateSubmitInset()
                }
            }
        } else {
            monitor?.invalidate()
            monitor = nil
            submitFrame = .zero
            // WebKit takes focus on touch-down, before the button fires.
            // Keep the target in place until the tap and dismissal finish.
            if inset > 0 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                    guard let self, self.monitor == nil else { return }
                    self.setInset(0)
                }
            }
        }
        needsMeasurement = visible
    }

    private func setInset(_ value: CGFloat) {
        guard inset != value else { return }
        inset = value
        onSubmitInset?(value)
    }

    private func updateSubmitInset() {
        if needsMeasurement {
            needsMeasurement = false
            measureSubmit?()
        }
        guard let host, let picker = pickers.values.first(where: { $0.isVisible }),
              !submitFrame.isEmpty, let window = host.window else { return setInset(0) }
        let bottom = host.bounds.maxY
        let frame = picker.frameObscured(in: host)
        if !frame.isNull {
            return setInset(frame.intersects(submitFrame) && frame.width > frame.height ? bottom - frame.minY + 6 : 0)
        }

        // With a movable palette PencilKit returns CGRect.null. Probe only
        // the submit button's original position, never the shifted button.
        for overlay in window.windowScene?.windows ?? [] where overlay !== window && !overlay.isHidden {
            for x in [submitFrame.midX, submitFrame.minX + 4, submitFrame.maxX - 4] {
                func covered(_ y: CGFloat) -> Bool {
                    overlay.hitTest(host.convert(CGPoint(x: x, y: y), to: overlay), with: nil) != nil
                }
                var low = bottom - 192
                var high = submitFrame.midY
                // Exclude tall overlays, including keyboards and side docks.
                guard covered(high), !covered(low) else { continue }
                if inset > 0 && covered(bottom - inset + 8) && !covered(bottom - inset + 5) { return }
                while high - low > 1 {
                    let mid = (low + high) / 2
                    if covered(mid) { high = mid } else { low = mid }
                }
                return setInset(ceil(bottom - low) + 6)
            }
        }
        setInset(0)
    }

    // A worksheet can mount dozens of blanks. Share their tool state, but
    // keep the question's red pen separate from the answer and scratch paper.
    private var pickers: [String: PKToolPicker] = [:]

    func picker(for layer: String) -> PKToolPicker {
        if let existing = pickers[layer] { return existing }
        let picker = Self.makePicker(for: layer)
        picker.addObserver(self)
        pickers[layer] = picker
        return picker
    }

    static func makePicker(for layer: String) -> PKToolPicker {
        let color: UIColor = layer == "question" ? UIColor(red: 225/255, green: 67/255, blue: 71/255, alpha: 1) : .black
        let width = UserDefaults.standard.object(forKey: "penWidth") as? Double ?? 2.5
        let picker: PKToolPicker
        if #available(iOS 18.0, *) {
            let yellow = UIColor(red: 1, green: 196/255, blue: 18/255, alpha: 1)
            let pen = PKToolPickerInkingItem(type: .pen, color: color, width: width)
            picker = PKToolPicker(toolItems: [
                pen,
                PKToolPickerInkingItem(type: .marker, color: yellow, width: 16),
                PKToolPickerEraserItem(type: .fixedWidthBitmap),
                PKToolPickerLassoItem(),
                PKToolPickerInkingItem(type: .pencil),
                PKToolPickerInkingItem(type: .fountainPen),
                PKToolPickerInkingItem(type: .monoline),
                PKToolPickerRulerItem()
            ])
            picker.stateAutosaveName = "LearnOS.ink.\(layer)"
            picker.selectedToolItem = pen
        } else {
            picker = PKToolPicker()
            picker.stateAutosaveName = "LearnOS.ink.\(layer)"
            picker.selectedTool = PKEraserTool(.fixedWidthBitmap)
            picker.selectedTool = PKInkingTool(.pen, color: color, width: width)
        }
        // Finger writing is local to each pane, independent of system settings.
        picker.showsDrawingPolicyControls = false
        return picker
    }
}

@MainActor
final class InkSurface: UIView, PKCanvasViewDelegate, PKToolPickerObserver, UIGestureRecognizerDelegate {
    struct QuestionGesture {
        let center: CGPoint
        var translation = CGPoint.zero
        var factor: CGFloat = 1
        var reset = false
    }

    let toolbar = InkToolbar()
    var onChange: ((PKDrawing) -> Void)?
    var onQuestionGesture: ((QuestionGesture) -> Void)?
    var onTap: ((CGPoint) -> Void)?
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
    private var usingTool = false
    private var pendingShapes = 0
    var isDrawing: Bool { usingTool || pendingShapes > 0 }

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
    private let pinch = UIPinchGestureRecognizer()
    private var pinchCenter: CGPoint?
    private let resetTap = UITapGestureRecognizer()
    // A non-nil list means the normal answering view is still interactive.
    private var questionExclusions: [CGRect]?
    private let answerTap = UITapGestureRecognizer()
    let shapeButton = UIButton(type: .system)
    private let shapeDrag = ShapeDrag()
    private var shape: InkShape?
    private let movePin = UITapGestureRecognizer()
    private let compassGuide = CompassGuide()
    private var compass: Compass?
    private var turn: CompassTurn?
    private let picker: PKToolPicker
    private let fullScreen: Bool
    private var isOnscreen = false
    private var buttons = [String: UIButton]()
    private var previousTools: [Brush: PKTool] = [:]

    init(layer: String, width: Double, height: Double, drawing: PKDrawing, dark: Bool,
         position: InkArchive.Position?, picker: PKToolPicker, fullScreen: Bool = false) {
        self.fullScreen = fullScreen
        self.picker = picker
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
            pinch.allowedTouchTypes = scroll.allowedTouchTypes
            pinch.delegate = self
            pinch.addTarget(self, action: #selector(pinchQuestion))
            addGestureRecognizer(pinch)
            if kind == "question" {
                resetTap.numberOfTapsRequired = 2
                resetTap.allowedTouchTypes = scroll.allowedTouchTypes
                resetTap.delegate = self
                resetTap.addTarget(self, action: #selector(resetQuestion))
                addGestureRecognizer(resetTap)
                answerTap.isEnabled = false
                answerTap.delegate = self
                answerTap.allowedTouchTypes = [UITouch.TouchType.direct, .indirectPointer].map { NSNumber(value: $0.rawValue) }
                answerTap.addTarget(self, action: #selector(tapQuestion))
                addGestureRecognizer(answerTap)
            }
        }
        canvas.delegate = self
        let hover = UIHoverGestureRecognizer(target: self, action: #selector(hovered(_:)))
        hover.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.pencil.rawValue)]
        canvas.addGestureRecognizer(hover)
        if kind != "blank" {
            shapeDrag.isEnabled = false
            shapeDrag.maximumNumberOfTouches = 1
            shapeDrag.addTarget(self, action: #selector(drawShape))
            canvas.addGestureRecognizer(shapeDrag)
            movePin.isEnabled = false
            movePin.addTarget(self, action: #selector(placeCompass))
            movePin.require(toFail: shapeDrag)
            canvas.addGestureRecognizer(movePin)
            compassGuide.backgroundColor = .clear
            compassGuide.isHidden = true
            compassGuide.isUserInteractionEnabled = false
            addSubview(compassGuide)
            shapeButton.accessibilityIdentifier = "ink.\(kind).shape"
            shapeButton.showsMenuAsPrimaryAction = true
            updateShapeButton()
        }
        if !fullScreen { configureToolbar() }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func setDark(_ dark: Bool) {
        let style: UIUserInterfaceStyle = dark ? .dark : .light
        guard overrideUserInterfaceStyle != style else { return }
        overrideUserInterfaceStyle = style
        toolbar.overrideUserInterfaceStyle = overrideUserInterfaceStyle
        picker.overrideUserInterfaceStyle = overrideUserInterfaceStyle
        picker.colorUserInterfaceStyle = overrideUserInterfaceStyle
        if isOnscreen { updateTools() }
    }

    func setBackdrop(_ image: UIImage?) {
        backdrop.image = image
        alignPaper()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard !bounds.isEmpty, viewport != bounds.size else { return }
        defer { refreshCompass() }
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

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        layoutPaper()
        refreshCompass()
    }
    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        alignPaper()
        refreshCompass()
    }

    func setQuestionExclusions(_ rects: [CGRect]?) {
        guard kind == "question" else { return }
        let changed = (questionExclusions == nil) != (rects == nil)
        questionExclusions = rects
        guard changed else { return }
        answerTap.isEnabled = rects != nil
        if rects != nil {
            // Collapsing the drawing tools must always restore finger input.
            if allowsFinger { toggleFinger() }
            if shape != nil { selectShape(nil) }
            if picker.isRulerActive { picker.isRulerActive = false }
            if !(selectedTool is PKInkingTool) { select(.pen) }
            canvas.tool = selectedTool
            if canvas.isFirstResponder { canvas.resignFirstResponder() }
        }
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if questionExclusions?.contains(where: { $0.contains(point) }) == true { return nil }
        if kind != "draft", canvas.drawingPolicy == .pencilOnly {
            if event?.type == .scroll { return nil }
            // A palm and the Pencil can arrive in the same event. Classify
            // the contact at this point, independent of the Set's ordering.
            if let touches = event?.allTouches {
                let here = touches.filter { touch in
                    let p = touch.location(in: self)
                    return touch.phase == .began && hypot(p.x - point.x, p.y - point.y) <= 2
                }
                if !here.isEmpty && !here.contains(where: { $0.type == .pencil }) { return nil }
            }
        }
        return super.hitTest(point, with: event)
    }

    // UIKit can hit-test before populating allTouches. Forward finger gestures
    // caught here to the same scrollport as touches that reached WebKit.
    func gestureRecognizer(_ gesture: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        (gesture === pinch && other === scroll) || (gesture === resetTap && other === answerTap)
    }

    // In answering mode a fallback finger tap selects an option. Do not also
    // open PencilKit's selection menu over the next answer. Pencil contacts
    // and explicit drawing mode never enter this recognizer.
    func gestureRecognizer(_ gesture: UIGestureRecognizer,
                           shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
        gesture === answerTap && other is UITapGestureRecognizer && other.view?.isDescendant(of: canvas) == true
    }

    @objc private func tapQuestion() {
        onTap?(answerTap.location(in: canvas))
    }

    @objc private func resetQuestion() {
        onQuestionGesture?(QuestionGesture(center: resetTap.location(in: nil), reset: true))
    }

    @objc private func scrollQuestion() {
        let delta = scroll.translation(in: nil)
        scroll.setTranslation(.zero, in: nil)
        guard delta != .zero, pinchCenter == nil, !isDrawing else { return }
        onQuestionGesture?(QuestionGesture(center: scroll.location(in: nil), translation: delta))
    }

    @objc private func pinchQuestion() {
        guard pinch.state == .began || pinch.state == .changed else {
            pinchCenter = nil
            return
        }
        // The paper itself is moving. Track both fingers in window coordinates
        // and include their pan exactly once, even if the pan recognizer fires.
        let point = pinch.location(in: nil)
        let previous = pinchCenter ?? point
        pinchCenter = point
        let factor = pinch.scale
        pinch.scale = 1
        guard factor.isFinite, factor > 0, !isDrawing else { return }
        let delta = CGPoint(x: point.x - previous.x, y: point.y - previous.y)
        onQuestionGesture?(QuestionGesture(center: point, translation: delta, factor: factor))
    }

    // The web view clips boards during scrolling, replay and modal dialogs.
    // A hidden board must release the window's tool palette as well.
    func setOnscreen(_ visible: Bool) {
        // A pan can change the visible part without resizing the paper.
        if visible, kind == "question", !isDrawing { refreshCompass() }
        guard visible != isOnscreen else { return }
        isOnscreen = visible
        if visible {
            picker.addObserver(canvas)
            picker.addObserver(self)
            if #available(iOS 26.0, *) {
                let state = canvas.pencilKitResponderState
                state.toolPickerVisibility = fullScreen ? .visible : .hidden
                state.activeToolPicker = picker
            } else {
                picker.setVisible(fullScreen, forFirstResponder: canvas)
            }
            // A passive overlay mustn't steal keyboard focus from an answer.
            if kind != "blank", questionExclusions == nil { activate() }
        } else {
            if shape != nil { selectShape(nil) }
            if #available(iOS 26.0, *) {
                canvas.pencilKitResponderState.toolPickerVisibility = .inactive
                canvas.pencilKitResponderState.activeToolPicker = nil
            } else {
                picker.setVisible(false, forFirstResponder: canvas)
            }
            if canvas.isFirstResponder { canvas.resignFirstResponder() }
            picker.removeObserver(canvas)
            picker.removeObserver(self)
        }
        updateTools()
    }

    @objc private func hovered(_ gesture: UIHoverGestureRecognizer) {
        if gesture.state == .began, questionExclusions == nil { activate() }
    }

    func activate() {
        guard isOnscreen, !canvas.isFirstResponder else { return }
        canvas.becomeFirstResponder()
        updateTools()
    }

    private func togglePicker() {
        let show = !canvas.isFirstResponder || !picker.isVisible
        if #available(iOS 26.0, *) {
            // Offscreen still lets Pencil Pro summon the system palette by squeezing.
            canvas.pencilKitResponderState.toolPickerVisibility = show ? .visible : .hidden
        } else {
            picker.setVisible(show, forFirstResponder: canvas)
        }
        activate()
    }

    func toolPickerVisibilityDidChange(_ toolPicker: PKToolPicker) {
        // A web action (for example Submit) can take focus from a canvas.
        // Returning to the paper should not reopen a full palette over it.
        if !fullScreen && !picker.isVisible && !canvas.isFirstResponder && isOnscreen {
            if #available(iOS 26.0, *) {
                canvas.pencilKitResponderState.toolPickerVisibility = .hidden
            } else {
                picker.setVisible(false, forFirstResponder: canvas)
            }
        }
        updateTools()
    }

    func toolPickerSelectedToolItemDidChange(_ toolPicker: PKToolPicker) { changedTool() }
    func toolPickerSelectedToolDidChange(_ toolPicker: PKToolPicker) { changedTool() }

    private var selectedTool: PKTool {
        if #available(iOS 18.0, *), let item = picker.selectedToolItem as? PKToolPickerInkingItem {
            return item.inkingTool
        }
        return picker.selectedTool
    }

    private func changedTool() {
        if shape != nil, !(selectedTool is PKInkingTool) { selectShape(nil) }
        updateTools()
    }

    func toolPickerIsRulerActiveDidChange(_ toolPicker: PKToolPicker) {
        if shape != nil, toolPicker.isRulerActive { selectShape(nil) }
    }

    private func updateShapeButton() {
        shapeButton.accessibilityLabel = shape.map { "作图工具 · " + $0.rawValue } ?? "作图工具"
        shapeButton.setImage(UIImage(systemName: shape?.symbol ?? "pencil.and.ruler"), for: .normal)
        shapeButton.tintColor = shape != nil || fullScreen ? tintColor : .secondaryLabel
        shapeButton.backgroundColor = shape != nil ? tintColor.withAlphaComponent(0.14) : .clear
        shapeButton.accessibilityTraits = shape != nil ? [.button, .selected] : .button
        var actions = InkShape.allCases.map { option in
            let action = UIAction(title: option.rawValue, image: UIImage(systemName: option.symbol),
                                  state: option == shape ? .on : .off) { [weak self] _ in
                self?.selectShape(option)
            }
            action.subtitle = option == .compass && compass != nil ? "沿用上次开口" : option.hint
            return action
        }
        if compass != nil {
            actions.insert(UIAction(title: "重新取长", image: UIImage(systemName: "arrow.clockwise")) { [weak self] _ in
                self?.compass = nil
                self?.selectShape(.compass)
            }, at: 0)
        }
        if shape != nil {
            actions.append(UIAction(title: "自由书写", image: UIImage(systemName: "pencil.tip")) { [weak self] _ in
                self?.selectShape(nil)
            })
        }
        shapeButton.menu = UIMenu(children: actions)
    }

    private func selectShape(_ option: InkShape?) {
        guard !isDrawing || option == nil else { return }
        if option != nil {
            activate()
            if !(selectedTool is PKInkingTool) { select(.pen) }
            picker.isRulerActive = false
        }
        let wasFreehand = shape == nil
        shape = option
        // PencilKit resets drawing input when its observed tool changes, even
        // for a new color. While constructing, only InkSurface observes the
        // palette. Reattaching the canvas restores the latest tool and ruler.
        if wasFreehand != (option == nil) {
            if option != nil { picker.removeObserver(canvas) }
            if #available(iOS 18.0, *) {
                canvas.isDrawingEnabled = option == nil
            } else {
                canvas.drawingGestureRecognizer.isEnabled = option == nil
            }
            if option == nil && isOnscreen { picker.addObserver(canvas) }
        }
        movePin.isEnabled = option == .compass
        compassGuide.isHidden = option != .compass
        refreshCompass()
        shapeDrag.isEnabled = option != nil
        updateShapeInput()
        updateShapeButton()
        updateTools()
    }

    private func updateShapeInput() {
        let types: [UITouch.TouchType] = allowsFinger ? [.direct, .pencil] : [.pencil]
        shapeDrag.allowedTouchTypes = types.map { NSNumber(value: $0.rawValue) }
        movePin.allowedTouchTypes = shapeDrag.allowedTouchTypes
    }

    private func refreshCompass(_ preview: Compass? = nil, sweep: CGFloat = 0) {
        guard shape == .compass else { return }
        let zoom = canvas.zoomScale
        // The guide draws into a bitmap. A zoomed question can be 32,768
        // points tall, so keep its backing store within the scrollport.
        if kind == "question", let clip = superview {
            compassGuide.frame = convert(clip.bounds, from: clip)
        } else {
            compassGuide.frame = canvas.convert(canvas.bounds, to: self)
        }
        compassGuide.sweep = sweep
        compassGuide.compass = (preview ?? compass).map { state in
            var result = state
            let scaled = state.pivot.applying(CGAffineTransform(scaleX: zoom, y: zoom))
            result.pivot = canvas.convert(scaled, to: compassGuide)
            result.radius *= zoom * canvas.transform.a
            return result
        }
        compassGuide.setNeedsDisplay()
    }

    @objc private func placeCompass() {
        guard compass != nil else { return }
        let scale = 1 / canvas.zoomScale
        compass?.pivot = movePin.location(in: canvas).applying(CGAffineTransform(scaleX: scale, y: scale))
        refreshCompass()
    }

    private func useCompass(_ drag: ShapeDrag, pen: PKInkingTool) {
        let zoom = canvas.zoomScale, scale = zoom * canvas.transform.a
        let transform = CGAffineTransform(scaleX: 1 / zoom, y: 1 / zoom)
        let start = drag.start.applying(transform), end = drag.location(in: canvas).applying(transform)
        if drag.state == .began {
            turn = nil
            if let compass, hypot(start.x - compass.pivot.x, start.y - compass.pivot.y) > min(15 / scale, compass.radius / 2) {
                turn = CompassTurn(compass, from: start)
            }
            compassGuide.penColor = PKInkingTool.convertColor(pen.color, from: .light, to: overrideUserInterfaceStyle)
            compassGuide.penWidth = pen.width * scale
        }
        var next = compass ?? Compass(from: start, to: end)
        if let rotated = turn?.turn(to: end) {
            next = rotated
        } else if compass != nil {
            next.pivot = end
        }
        if drag.state == .began || drag.state == .changed {
            refreshCompass(next, sweep: turn?.sweep ?? 0)
            return
        }
        defer {
            turn = nil
            refreshCompass()
        }
        guard drag.state == .ended, next.radius * scale >= 3 else { return }
        let measured = compass == nil
        compass = next
        if measured { updateShapeButton() }
        guard let turn, abs(turn.sweep) * next.radius * scale >= 2 else { return }
        let stroke = InkShape.compass.stroke(from: next.pivot, to: turn.start.tip, ink: pen.ink,
                                             width: pen.width, duration: ProcessInfo.processInfo.systemUptime - drag.began,
                                             sweep: turn.sweep)
        appendShape(stroke)
    }

    @objc private func drawShape(_ drag: ShapeDrag) {
        if drag.state == .began { canvasViewDidBeginUsingTool(canvas) }
        let preview = drag.state == .began || drag.state == .changed
        defer { if !preview { canvasViewDidEndUsingTool(canvas) } }
        guard let shape, let pen = selectedTool as? PKInkingTool else { return }
        if shape == .compass { return useCompass(drag, pen: pen) }
        let end = drag.location(in: canvas)
        let zoom = canvas.zoomScale
        let scale = canvas.transform.a
        if preview {
            let color = PKInkingTool.convertColor(pen.color, from: .light, to: overrideUserInterfaceStyle)
            drag.preview(shape, to: end, color: color, width: pen.width * zoom, scale: scale)
            return
        }
        let dx = abs(end.x - drag.start.x), dy = abs(end.y - drag.start.y)
        guard drag.state == .ended, hypot(dx, dy) * scale >= 2,
              shape != .rectangle || min(dx, dy) * scale >= 2 else { return }
        // The recognizer reports canvas bounds coordinates, already including
        // the scroll offset. PKDrawing stores the unzoomed paper coordinates.
        let transform = CGAffineTransform(scaleX: 1 / zoom, y: 1 / zoom)
        let stroke = shape.stroke(from: drag.start.applying(transform), to: end.applying(transform),
                                  ink: pen.ink, width: pen.width,
                                  duration: ProcessInfo.processInfo.systemUptime - drag.began)
        appendShape(stroke)
    }

    private func appendShape(_ stroke: PKStroke) {
        guard fullScreen else { return commitShape(stroke) }
        // Reopened sketch canvases can leave a tile blank if the drawing is
        // replaced inside the drag callback. Let UIKit finish the gesture first.
        // Keep close and export blocked until the stroke is in the drawing.
        pendingShapes += 1
        DispatchQueue.main.async {
            self.commitShape(stroke)
            self.pendingShapes -= 1
        }
    }

    private func commitShape(_ stroke: PKStroke) {
        var edited = drawing
        edited.strokes.append(stroke)
        replace(edited)
    }

    private enum Brush: String, CaseIterable {
        case pen, marker, eraser, lasso

        var label: String {
            switch self {
            case .pen: "笔"
            case .marker: "荧光笔"
            case .eraser: "橡皮擦"
            case .lasso: "套索"
            }
        }

        var symbol: String {
            switch self {
            case .pen: "pencil.tip"
            case .marker: "highlighter"
            case .eraser: "eraser"
            case .lasso: "lasso"
            }
        }

        init(_ tool: PKTool) {
            if let ink = tool as? PKInkingTool { self = ink.inkType == .marker ? .marker : .pen }
            else { self = tool is PKEraserTool ? .eraser : .lasso }
        }
    }

    private func select(_ brush: Brush) {
        if shape != nil, brush == .eraser || brush == .lasso { selectShape(nil) }
        activate()
        if #available(iOS 18.0, *) {
            let item = picker.toolItems.first { item in
                switch brush {
                case .pen: (item as? PKToolPickerInkingItem)?.inkingTool.inkType == .pen
                case .marker: (item as? PKToolPickerInkingItem)?.inkingTool.inkType == .marker
                case .eraser: item is PKToolPickerEraserItem
                case .lasso: item is PKToolPickerLassoItem
                }
            }
            if let item { picker.selectedToolItem = item }
        } else if let last = previousTools[brush] {
            picker.selectedTool = last
        } else {
            switch brush {
            case .pen: picker.selectedTool = PKInkingTool(.pen, color: kind == "question" ? .systemRed : .black, width: 2.5)
            case .marker: picker.selectedTool = PKInkingTool(.marker, color: .systemYellow, width: 16)
            case .eraser: picker.selectedTool = PKEraserTool(.fixedWidthBitmap)
            case .lasso: picker.selectedTool = PKLassoTool()
            }
        }
    }

    private func updateTools() {
        guard !fullScreen else { return }
        let expanded = canvas.isFirstResponder && picker.isVisible
        let tool = selectedTool
        let selected = Brush(tool)
        if #unavailable(iOS 18.0) { previousTools[selected] = tool }
        for brush in Brush.allCases {
            guard let button = buttons[brush.rawValue] else { continue }
            let current = brush == selected
            button.backgroundColor = current ? tintColor.withAlphaComponent(0.14) : .clear
            button.tintColor = current ? tintColor : .secondaryLabel
            button.accessibilityTraits = current ? [.button, .selected] : .button
            button.isHidden = expanded
        }
        if let ink = tool as? PKInkingTool {
            let color = PKInkingTool.convertColor(ink.color, from: .light, to: overrideUserInterfaceStyle)
            buttons["color"]?.tintColor = color
        }
        buttons["color"]?.isHidden = expanded
        buttons["color"]?.isEnabled = tool is PKInkingTool
        buttons["picker"]?.isHidden = !expanded
        buttons["undo"]?.isHidden = expanded
        buttons["redo"]?.isHidden = expanded
        buttons["more"]?.menu = toolMenu()
        toolbar.setNeedsLayout()
    }

    private func showOptions(from id: String) {
        guard let button = buttons[id], let options = BrushOptions(tool: selectedTool, style: overrideUserInterfaceStyle,
            select: { [weak self] tool in
                // Selecting an item by identifier alone doesn't update its color or width.
                self?.picker.selectedTool = tool
                self?.activate()
            }) else { return }
        var owner: UIResponder? = self
        while let current = owner, !(current is UIViewController) { owner = current.next }
        guard let controller = owner as? UIViewController, controller.presentedViewController == nil else { return }
        options.popoverPresentationController?.sourceView = button
        options.popoverPresentationController?.sourceRect = button.bounds
        controller.present(options, animated: true)
    }

    private func configureToolbar() {
        toolbar.backgroundColor = .clear
        func add(_ id: String, _ name: String, _ symbol: String,
                 _ action: @escaping (InkSurface) -> Void) {
            let button = UIButton(type: .system)
            button.setImage(UIImage(systemName: symbol), for: .normal)
            button.accessibilityLabel = name
            button.accessibilityIdentifier = "ink.\(kind).\(id)"
            button.addAction(UIAction { [weak self] _ in
                guard let self else { return }
                action(self)
            }, for: .touchUpInside)
            buttons[id] = button
            toolbar.add(button, secondary: ["marker", "lasso"].contains(id))
        }
        for brush in Brush.allCases {
            add(brush.rawValue, brush.label, brush.symbol) { surface in
                if Brush(surface.selectedTool) == brush {
                    surface.showOptions(from: brush.rawValue)
                } else {
                    surface.select(brush)
                }
            }
        }
        if kind != "blank" { toolbar.add(shapeButton, secondary: false) }
        add("color", "颜色与粗细", "circle.fill") { $0.showOptions(from: "color") }
        add("picker", "收起绘图工具", "pencil.tip.crop.circle.fill") { $0.togglePicker() }
        add("undo", "撤销", "arrow.uturn.backward") { $0.canvas.undoManager?.undo() }
        add("redo", "重做", "arrow.uturn.forward") { $0.canvas.undoManager?.redo() }
        add("finger", "允许手指书写", "hand.draw") { $0.toggleFinger() }
        add("more", "书写选项", "ellipsis.circle") { _ in }
        buttons["more"]?.showsMenuAsPrimaryAction = true
        updateTools()
        updateHistory()
    }

    var allowsFinger: Bool { canvas.drawingPolicy == .anyInput }

    func toggleFinger() {
        activate()
        let enabled = canvas.drawingPolicy == .pencilOnly
        canvas.drawingPolicy = enabled ? .anyInput : .pencilOnly
        updateShapeInput()
        scroll.minimumNumberOfTouches = enabled ? 2 : 1
        resetTap.isEnabled = !enabled
        if kind == "draft" { canvas.panGestureRecognizer.minimumNumberOfTouches = enabled ? 2 : 1 }
        buttons["finger"]?.accessibilityLabel = enabled ? "仅用 Apple Pencil 书写" : "允许手指书写"
        buttons["finger"]?.backgroundColor = enabled ? tintColor.withAlphaComponent(0.14) : .clear
        buttons["finger"]?.accessibilityTraits = enabled ? [.button, .selected] : .button
    }

    private func toolMenu() -> UIMenu {
        let choices = Brush.allCases.map { brush in
            UIAction(title: brush.label, image: UIImage(systemName: brush.symbol)) { [weak self] _ in self?.select(brush) }
        }
        var actions: [UIMenuElement] = [UIMenu(title: "工具", children: choices)]
        if !picker.isVisible {
            actions.append(UIAction(title: "系统绘图工具", image: UIImage(systemName: "pencil.tip.crop.circle")) { [weak self] _ in
                self?.togglePicker()
            })
        }
        return UIMenu(children: actions + pageCommands())
    }

    func pageCommands() -> [UIMenuElement] {
        var actions: [UIMenuElement] = []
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
        return actions
    }

    private func replace(_ value: PKDrawing) {
        let original = drawing
        guard original != value else { return }
        canvas.undoManager?.registerUndo(withTarget: self) { $0.replace(original) }
        canvas.drawing = value
        canvasViewDrawingDidChange(canvas)
    }

    func canvasViewDidBeginUsingTool(_ canvasView: PKCanvasView) {
        activate()
        usingTool = true
        toolbar.isUserInteractionEnabled = false
    }

    func canvasViewDidEndUsingTool(_ canvasView: PKCanvasView) {
        usingTool = false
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
}

// Keep the pen and eraser reachable on narrow blanks. The menu carries the full set.
final class InkToolbar: UIView {
    private var controls: [UIButton] = []

    private var secondary: [UIButton] = []

    fileprivate func add(_ button: UIButton, secondary: Bool) {
        if secondary { self.secondary.append(button) }
        controls.append(button)
        addSubview(button)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let visible = controls.filter { button in
            let compact = bounds.width < 340 && secondary.contains(button)
            button.alpha = compact ? 0 : 1
            return !compact && !button.isHidden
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
