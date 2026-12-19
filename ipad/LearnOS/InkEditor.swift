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
        let visible = pickers.values.contains { $0.picker.isVisible }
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
        guard let host, let picker = pickers.values.first(where: { $0.picker.isVisible })?.picker,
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
    private var pickers: [String: InkPalette] = [:]

    func picker(for layer: String) -> InkPalette {
        if let existing = pickers[layer] { return existing }
        let palette = Self.makePicker(for: layer)
        palette.picker.addObserver(self)
        pickers[layer] = palette
        return palette
    }

    static func makePicker(for layer: String) -> InkPalette {
        InkPalette(layer: layer)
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
    var onViewportChange: (() -> Void)?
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
        guard !drawing.strokes.isEmpty else { return nil }
        return paperViewport
    }
    var paperViewport: InkArchive.Position? {
        guard kind == "draft", viewport != .zero else { return nil }
        return InkArchive.Position(x: canvas.contentOffset.x / canvas.zoomScale - horizontalInset,
                                   y: canvas.contentOffset.y / canvas.zoomScale, zoom: canvas.zoomScale)
    }
    private var initialPosition: InkArchive.Position?
    private var usingTool = false
    private var pendingShapes = 0
    var isDrawing: Bool { usingTool || pendingShapes > 0 }

    private let kind: String
    private let page: CGSize
    // Keep backdrop coordinates stable as the scrollable writing area grows.
    var extendVertically = false
    private var paperLength: CGFloat = 0
    private let canvas = PKCanvasView()
    private let paper = DraftPaperView()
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
    private let palette: InkPalette
    private var picker: PKToolPicker { palette.picker }
    private let fullScreen: Bool
    private var isOnscreen = false
    private var buttons = [String: UIButton]()

    init(layer: String, width: Double, height: Double, drawing: PKDrawing, dark: Bool,
         position: InkArchive.Position?, picker: InkPalette, fullScreen: Bool = false) {
        self.fullScreen = fullScreen
        self.palette = picker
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
        let inkBottom = drawing.bounds.isNull ? 0 : drawing.bounds.maxY
        paperLength = layer == "draft" ? max(height, inkBottom + 512, (position?.y ?? 0) + 1024) : height
        canvas.frame = CGRect(origin: .zero, size: CGSize(width: width, height: min(height, 8192)))
        canvas.contentSize = CGSize(width: page.width + 2 * horizontalInset, height: paperLength)
        canvas.drawingPolicy = .pencilOnly
        canvas.drawing = lastDrawing
        if layer == "draft" {
            backgroundColor = .systemGroupedBackground
            accessibilityValue = paper.style.label
            paper.backgroundColor = .systemBackground
            paper.contentMode = .redraw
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

    func setPaperStyle(_ name: String) {
        guard kind == "draft", let style = DraftPaperView.Style(rawValue: name), paper.style != style else { return }
        paper.style = style
        accessibilityValue = style.label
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
                if let start = initialPosition, !drawing.strokes.isEmpty || backdrop.image != nil {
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

    private func extendPaper() {
        guard extendVertically, kind == "draft", viewport.height > 0, canvas.zoomScale > 0 else { return }
        let zoom = canvas.zoomScale
        let bottom = (max(0, canvas.contentOffset.y) + viewport.height) / zoom
        let margin = max(320, viewport.height / zoom * 0.45)
        guard bottom + margin >= paperLength else { return }
        // PKCanvasView reports contentSize in zoomed points. Grow by a full
        // viewport at a time without resizing the bitmap or moving the ink.
        paperLength = ceil(bottom + max(1024, 3 * margin))
        canvas.contentSize.height = paperLength * zoom
    }

    private func layoutPaper() {
        guard kind == "draft", !bounds.isEmpty else { return }
        // Only allocate backing views the size of the visible pane.
        extendPaper()
        let height = min(bounds.height, paperLength * canvas.zoomScale)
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
        onViewportChange?()
        guard backdrop.image != nil else { return }
        backdrop.frame = CGRect(x: -offset.x, y: -offset.y,
                                width: page.width * canvas.zoomScale, height: page.height * canvas.zoomScale)
    }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        layoutPaper()
        refreshCompass()
    }
    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        extendPaper()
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

    private var selectedTool: PKTool { palette.tool }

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
        shapeButton.menu = UIMenu(title: "作图工具", image: shapeButton.currentImage, children: actions)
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
        switch brush {
        case .pen: picker.selectedTool = palette.pen
        case .marker: picker.selectedTool = palette.marker
        case .eraser: picker.selectedTool = palette.eraser
        case .lasso: picker.selectedTool = PKLassoTool()
        }
    }

    private func updateTools() {
        guard !fullScreen else { return }
        let expanded = canvas.isFirstResponder && picker.isVisible
        let tool = selectedTool
        let selected = Brush(tool)
        let ink = tool as? PKInkingTool
        let current = ink.map(InkStyle.init)
        func highlight(_ button: UIButton?, _ active: Bool, tint: UIColor? = nil) {
            button?.backgroundColor = active ? tintColor.withAlphaComponent(0.14) : .clear
            button?.tintColor = tint ?? (active ? tintColor : .secondaryLabel)
            button?.accessibilityTraits = active ? [.button, .selected] : .button
        }
        for brush in Brush.allCases {
            highlight(buttons[brush.rawValue], brush == selected)
        }
        let layout = palette.layout
        for (id, style) in layout.favorites {
            guard let pen = style.pen else { continue }
            let color = PKInkingTool.convertColor(pen.color, from: .light, to: overrideUserInterfaceStyle)
            highlight(buttons[id], style == current, tint: color)
        }
        if let ink {
            buttons["color"]?.tintColor = PKInkingTool.convertColor(ink.color, from: .light, to: overrideUserInterfaceStyle)
            buttons["pen"]?.accessibilityValue = palette.pen.inkType.label
        }
        buttons["color"]?.isEnabled = ink != nil
        buttons["picker"]?.isHidden = !expanded
        for id in layout.tools(for: kind) {
            buttons[id]?.isHidden = layout.hidden.contains(id) || (expanded && id != "shape" && id != "finger")
        }
        buttons["more"]?.menu = toolMenu()
        toolbar.setNeedsLayout()
    }

    private func presentPopup(_ popup: UIViewController, from id: String) {
        let source = buttons[id]
        let anchor = source?.isHidden == false && source?.alpha == 1 ? source : buttons["more"]
        var owner: UIResponder? = self
        while let current = owner, !(current is UIViewController) { owner = current.next }
        guard let anchor, let controller = owner as? UIViewController, controller.presentedViewController == nil else { return }
        popup.overrideUserInterfaceStyle = overrideUserInterfaceStyle
        popup.popoverPresentationController?.sourceView = anchor
        popup.popoverPresentationController?.sourceRect = anchor.bounds
        controller.present(popup, animated: true)
    }

    private func showOptions(from id: String) {
        guard let options = BrushOptions(palette: palette, style: overrideUserInterfaceStyle, select: { [weak self] tool in
            self?.picker.selectedTool = tool
            self?.activate()
        }) else { return }
        presentPopup(options, from: id)
    }

    private func customizeToolbar() {
        let editor = InkToolbarEditor(layer: kind, palette: palette) { id in
            let button = buttons[id]
            let name = button?.accessibilityLabel ?? id
            var image = button?.currentImage
            if palette.layout.favorites[id] != nil, let color = button?.tintColor {
                image = image?.withTintColor(color, renderingMode: .alwaysOriginal)
            }
            return InkToolbarEditor.Tool(id: id, title: name, image: image)
        }
        let popup = UINavigationController(rootViewController: editor)
        popup.modalPresentationStyle = .popover
        popup.preferredContentSize = editor.preferredContentSize
        presentPopup(popup, from: "more")
    }

    private func addButton(_ id: String, _ name: String, _ symbol: String, _ action: @escaping (InkSurface) -> Void) {
        let button = UIButton(type: .system)
        button.setImage(UIImage(systemName: symbol), for: .normal)
        button.accessibilityLabel = name
        button.accessibilityIdentifier = "ink.\(kind).\(id)"
        button.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            action(self)
        }, for: .touchUpInside)
        buttons[id] = button
    }

    @objc private func reloadToolbar(_ notification: Notification? = nil) {
        let layout = palette.layout
        let ids = layout.tools(for: kind)
        for id in buttons.keys where id.hasPrefix("favorite") && layout.favorites[id] == nil {
            buttons.removeValue(forKey: id)?.removeFromSuperview()
        }
        for (id, style) in layout.favorites where buttons[id] == nil {
            guard let pen = style.pen else { continue }
            let number = id.dropFirst("favorite".count)
            let title = "常用笔 \(number) · \(pen.inkType.label) · \(pen.width.formatted())"
            let symbol = UIImage(systemName: "\(number).circle.fill") == nil ? "pin.circle.fill" : "\(number).circle.fill"
            addButton(id, title, symbol) { surface in
                surface.activate()
                surface.picker.selectedTool = pen
            }
        }
        // Preserve the finger switch and undo button on narrow question and
        // draft panes, unless the user has explicitly changed the order.
        let auto = layout.order.allSatisfy { $0.hasPrefix("favorite") }
        let overflow = auto ? ["lasso", "marker", "redo", "shape", "eraser"] : []
        // The close button only appears while the system picker is open.
        // Keep it reachable even when a narrow blank fits just one shortcut.
        toolbar.arrange((["picker"] + ids + ["more"]).compactMap { buttons[$0] },
                        overflow: overflow.compactMap { buttons[$0] })
        updateTools()
    }

    private func configureToolbar() {
        toolbar.backgroundColor = .clear
        for brush in Brush.allCases {
            addButton(brush.rawValue, brush.label, brush.symbol) { surface in
                if Brush(surface.selectedTool) == brush {
                    surface.showOptions(from: brush.rawValue)
                } else {
                    surface.select(brush)
                }
            }
        }
        if kind != "blank" { buttons["shape"] = shapeButton }
        addButton("color", "颜色与粗细", "circle.fill") { $0.showOptions(from: "color") }
        addButton("picker", "收起绘图工具", "pencil.tip.crop.circle.fill") { $0.togglePicker() }
        addButton("undo", "撤销", "arrow.uturn.backward") { $0.canvas.undoManager?.undo() }
        addButton("redo", "重做", "arrow.uturn.forward") { $0.canvas.undoManager?.redo() }
        addButton("finger", "允许手指书写", "hand.draw") { $0.toggleFinger() }
        addButton("more", "书写选项", "ellipsis.circle") { _ in }
        buttons["more"]?.showsMenuAsPrimaryAction = true
        NotificationCenter.default.addObserver(self, selector: #selector(reloadToolbar),
                                               name: InkPalette.toolbarChanged, object: palette)
        reloadToolbar()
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
        buttons["more"]?.menu = toolMenu()
    }

    private func toolMenu() -> UIMenu {
        var choices: [UIMenuElement] = []
        for id in palette.layout.tools(for: kind) {
            guard let button = buttons[id] else { continue }
            if id == "shape", let menu = button.menu { choices.append(menu); continue }
            let name = button.accessibilityLabel ?? id
            let active = button.accessibilityTraits.contains(.selected)
            let action = UIAction(title: name, image: button.currentImage,
                                  attributes: button.isEnabled ? [] : .disabled,
                                  state: active ? .on : .off) { _ in
                button.sendActions(for: .touchUpInside)
            }
            choices.append(action)
        }
        var actions: [UIMenuElement] = [UIMenu(title: "工具", children: choices)]
        if !picker.isVisible {
            actions.append(UIAction(title: "系统绘图工具", image: UIImage(systemName: "pencil.tip.crop.circle")) { [weak self] _ in
                self?.togglePicker()
            })
        }
        actions.append(UIAction(title: "自定义工具栏", image: UIImage(systemName: "slider.horizontal.3")) { [weak self] _ in
            self?.customizeToolbar()
        })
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
        guard let undo = buttons["undo"], let redo = buttons["redo"] else { return }
        let canUndo = canvas.undoManager?.canUndo == true
        let canRedo = canvas.undoManager?.canRedo == true
        guard undo.isEnabled != canUndo || redo.isEnabled != canRedo else { return }
        undo.isEnabled = canUndo
        redo.isEnabled = canRedo
        buttons["more"]?.menu = toolMenu()
    }
}

// Reserve the last slot for a menu containing the full set of tools.
final class InkToolbar: UIView {
    var leftHanded = false {
        didSet { if oldValue != leftHanded { setNeedsLayout() } }
    }
    private var controls: [UIButton] = []
    private var overflow: [UIButton] = []

    fileprivate func arrange(_ buttons: [UIButton], overflow: [UIButton]) {
        controls = buttons
        self.overflow = overflow
        for button in buttons where button.superview == nil { addSubview(button) }
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let menu = controls.last else { return }
        var visible = controls.dropLast().filter { !$0.isHidden }
        // Keep an entry point to the full list in even the narrowest blank.
        let slots = max(1, Int(bounds.width / 34) - 1)
        for button in overflow where visible.count > slots {
            visible.removeAll { $0 === button }
        }
        visible = Array(visible.prefix(slots)) + [menu]
        for button in controls { button.alpha = visible.contains(button) ? 1 : 0 }
        let width = min(48, bounds.width / CGFloat(max(1, visible.count)))
        var x = leftHanded ? 0 : (bounds.width - width * CGFloat(visible.count)) / 2
        for button in visible {
            button.frame = CGRect(x: x, y: 0, width: width, height: bounds.height).insetBy(dx: 2, dy: 3)
            button.layer.cornerRadius = 8
            button.clipsToBounds = true
            x += width
        }
    }
}

// Draw only the visible area behind PKCanvasView. Changing paper never
// modifies the drawing, its undo history or any image sent for grading.
private final class DraftPaperView: UIView {
    enum Style: String {
        case blank, dots, lines, grid

        var label: String {
            switch self {
            case .blank: "白纸"
            case .dots: "点阵"
            case .lines: "横线"
            case .grid: "方格"
            }
        }
    }

    var style = Style.dots {
        didSet { if style != oldValue { setNeedsDisplay() } }
    }
    private var pitch: CGFloat = 20
    private var start = CGPoint.zero

    func align(zoom: CGFloat, offset: CGPoint) {
        guard zoom > 0 else { return }
        // Match paperBackground on the web. Skip whole grid intervals when
        // zoomed far out, so the rules stay aligned to the same paper origin.
        let next = 20 * zoom * max(1, ceil(0.5 / zoom))
        let origin = CGPoint(x: (-offset.x).truncatingRemainder(dividingBy: next),
                             y: (-offset.y).truncatingRemainder(dividingBy: next))
        guard pitch != next || start != origin else { return }
        pitch = next
        start = origin
        if style != .blank { setNeedsDisplay() }
    }

    override func draw(_ rect: CGRect) {
        guard style != .blank, let context = UIGraphicsGetCurrentContext() else { return }
        if style == .dots {
            context.setFillColor(UIColor.tertiaryLabel.cgColor)
            for x in stride(from: start.x, through: bounds.width, by: pitch) {
                for y in stride(from: start.y, through: bounds.height, by: pitch) {
                    context.fillEllipse(in: CGRect(x: x - 0.8, y: y - 0.8, width: 1.6, height: 1.6))
                }
            }
            return
        }
        context.setStrokeColor(UIColor.separator.cgColor)
        context.setLineWidth(0.65)
        for y in stride(from: start.y, through: bounds.height, by: pitch) {
            context.move(to: CGPoint(x: 0, y: y))
            context.addLine(to: CGPoint(x: bounds.width, y: y))
        }
        if style == .grid {
            for x in stride(from: start.x, through: bounds.width, by: pitch) {
                context.move(to: CGPoint(x: x, y: 0))
                context.addLine(to: CGPoint(x: x, y: bounds.height))
            }
        }
        context.strokePath()
    }
}
