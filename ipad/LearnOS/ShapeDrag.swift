import UIKit

// UIPanGestureRecognizer starts after a movement threshold. Keep the actual
// touch-down point as the compass pivot, even for a quick stroke.
final class ShapeDrag: UIPanGestureRecognizer {
    private(set) var start = CGPoint.zero
    private(set) var began: TimeInterval = 0
    private let outline = CAShapeLayer()
    private let guide = CAShapeLayer()

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        if state == .possible, let touch = touches.first {
            start = touch.location(in: view)
            began = touch.timestamp
        }
        super.touchesBegan(touches, with: event)
    }

    func preview(_ shape: InkShape, to end: CGPoint, color: UIColor, width: CGFloat, scale: CGFloat) {
        guard let view else { return }
        let path = UIBezierPath()
        let radius = UIBezierPath()
        let dx = end.x - start.x, dy = end.y - start.y
        switch shape {
        case .compass: return // CompassGuide also stays on screen between arcs.
        case .line:
            path.move(to: start)
            path.addLine(to: end)
        case .rectangle:
            path.append(UIBezierPath(rect: CGRect(origin: start, size: CGSize(width: dx, height: dy)).standardized))
        case .circle:
            path.addArc(withCenter: start, radius: hypot(dx, dy), startAngle: 0, endAngle: 2 * .pi, clockwise: true)
            radius.move(to: start)
            radius.addLine(to: end)
            radius.append(UIBezierPath(ovalIn: CGRect(x: start.x - 3 / scale, y: start.y - 3 / scale,
                                                       width: 6 / scale, height: 6 / scale)))
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        if outline.superlayer == nil {
            view.layer.addSublayer(outline)
            view.layer.addSublayer(guide)
        }
        outline.fillColor = nil
        outline.strokeColor = color.cgColor
        outline.lineWidth = width
        outline.lineJoin = .round
        outline.lineCap = .round
        outline.path = path.cgPath
        guide.path = radius.cgPath
        guide.lineWidth = 1 / scale
        guide.lineDashPattern = [NSNumber(value: 4 / scale), NSNumber(value: 3 / scale)]
        guide.strokeColor = color.cgColor
        guide.fillColor = color.cgColor
        CATransaction.commit()
    }

    override func reset() {
        outline.removeFromSuperlayer()
        guide.removeFromSuperlayer()
        super.reset()
    }
}

// This transparent view never enters the PKDrawing, replay or attachment.
final class CompassGuide: UIView {
    var compass: Compass?
    var sweep: CGFloat = 0
    var penColor = UIColor.label
    var penWidth: CGFloat = 1

    override func draw(_ rect: CGRect) {
        let text = compass == nil ? "从一点拖到另一点，量取圆规开口" : "点按换圆心 · 绕针画弧 · 菜单可重新取长"
        let attrs: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 12), .foregroundColor: tintColor ?? UIColor.systemBlue]
        let size = text.size(withAttributes: attrs)
        let label = CGRect(x: bounds.midX - size.width / 2, y: safeAreaInsets.top + 12, width: size.width, height: size.height)
        UIColor.secondarySystemBackground.withAlphaComponent(0.9).setFill()
        UIBezierPath(roundedRect: label.insetBy(dx: -10, dy: -4), cornerRadius: 12).fill()
        text.draw(in: label, withAttributes: attrs)
        guard let compass else { return }
        let center = compass.pivot, tip = compass.tip, angle = compass.angle
        let guide = UIBezierPath(arcCenter: center, radius: compass.radius, startAngle: 0, endAngle: 2 * .pi, clockwise: true)
        guide.setLineDash([4, 5], count: 2, phase: 0)
        tintColor.withAlphaComponent(0.5).setStroke()
        guide.stroke()
        if sweep != 0 {
            let arc = UIBezierPath(arcCenter: center, radius: compass.radius, startAngle: angle - sweep,
                                   endAngle: angle, clockwise: sweep > 0)
            penColor.setStroke()
            arc.lineWidth = penWidth
            arc.lineCapStyle = .round
            arc.stroke()
        }
        let height = min(64, compass.radius * 0.65)
        let joint = CGPoint(x: (center.x + tip.x) / 2 + height * sin(angle),
                            y: (center.y + tip.y) / 2 - height * cos(angle))
        let legs = UIBezierPath()
        legs.move(to: center)
        legs.addLine(to: joint)
        legs.addLine(to: tip)
        legs.lineWidth = 3
        tintColor.withAlphaComponent(0.65).setStroke()
        legs.stroke()
        tintColor.setStroke()
        let pivot = UIBezierPath(ovalIn: CGRect(x: center.x - 6, y: center.y - 6, width: 12, height: 12))
        pivot.move(to: CGPoint(x: center.x - 10, y: center.y))
        pivot.addLine(to: CGPoint(x: center.x + 10, y: center.y))
        pivot.move(to: CGPoint(x: center.x, y: center.y - 10))
        pivot.addLine(to: CGPoint(x: center.x, y: center.y + 10))
        pivot.stroke()
        let hinge = UIBezierPath(ovalIn: CGRect(x: joint.x - 5, y: joint.y - 5, width: 10, height: 10))
        UIColor.systemBackground.setFill()
        hinge.fill()
        hinge.lineWidth = 2
        hinge.stroke()
        tintColor.setFill()
        UIBezierPath(ovalIn: CGRect(x: tip.x - 4, y: tip.y - 4, width: 8, height: 8)).fill()
    }
}
