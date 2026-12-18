import Foundation
import PencilKit

enum InkShape: String, CaseIterable {
    case circle = "圆规", line = "线段", rectangle = "矩形"

    var symbol: String {
        switch self {
        case .circle: "circle"
        case .line: "line.diagonal"
        case .rectangle: "rectangle"
        }
    }

    var hint: String {
        switch self {
        case .circle: "从圆心拖到圆周"
        case .line: "从起点拖到终点"
        case .rectangle: "拖动对角线"
        }
    }

    // PencilKit fits a spline to control points. Repeat corners so the
    // rectangle stays square even after export and interpolation.
    func stroke(from a: CGPoint, to b: CGPoint, ink: PKInk, width: CGFloat, duration: TimeInterval) -> PKStroke {
        let dx = b.x - a.x, dy = b.y - a.y
        var samples = [PKStrokePoint]()
        func add(_ p: CGPoint, _ fraction: Double) {
            samples.append(PKStrokePoint(location: p, timeOffset: duration * fraction,
                                         size: CGSize(width: width, height: width),
                                         opacity: 1, force: 0.5, azimuth: 0, altitude: .pi / 2))
        }
        switch self {
        case .circle:
            let count = min(512, max(64, Int(ceil(sqrt(hypot(dx, dy)))) * 6))
            for i in 0...count {
                let t = Double(i) / Double(count)
                let angle = t * 2 * .pi
                add(CGPoint(x: a.x + dx * cos(angle) - dy * sin(angle),
                            y: a.y + dx * sin(angle) + dy * cos(angle)), t)
            }
        case .line:
            add(a, 0)
            add(b, 1)
        case .rectangle:
            let fraction = abs(dx) / (2 * (abs(dx) + abs(dy)))
            add(a, 0)
            for _ in 0..<3 { add(CGPoint(x: b.x, y: a.y), fraction) }
            for _ in 0..<3 { add(b, 0.5) }
            for _ in 0..<3 { add(CGPoint(x: a.x, y: b.y), 0.5 + fraction) }
            add(a, 1)
        }
        return PKStroke(ink: ink, path: PKStrokePath(controlPoints: samples, creationDate: Date()))
    }
}
