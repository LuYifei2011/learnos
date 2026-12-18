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
