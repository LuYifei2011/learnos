import Foundation
import PencilKit

struct Compass {
    var pivot: CGPoint
    var radius: CGFloat
    var angle: CGFloat

    var tip: CGPoint {
        CGPoint(x: pivot.x + radius * cos(angle), y: pivot.y + radius * sin(angle))
    }

    init(from a: CGPoint, to b: CGPoint) {
        pivot = a
        radius = hypot(b.x - a.x, b.y - a.y)
        angle = atan2(b.y - a.y, b.x - a.x)
    }
}

// Track the turn continuously across ±π, keeping the span in paper coordinates.
struct CompassTurn {
    let start: Compass
    private var rotation: CGFloat = 0
    var sweep: CGFloat {
        abs(rotation) > 2 * .pi - 0.06 ? (rotation < 0 ? -2 : 2) * .pi : rotation
    }

    init(_ compass: Compass, from point: CGPoint) {
        var aligned = compass
        aligned.angle = atan2(point.y - compass.pivot.y, point.x - compass.pivot.x)
        start = aligned
    }

    mutating func turn(to point: CGPoint) -> Compass {
        let angle = atan2(point.y - start.pivot.y, point.x - start.pivot.x)
        let delta = angle - (start.angle + rotation)
        rotation = min(2 * .pi, max(-2 * .pi, rotation + atan2(sin(delta), cos(delta))))
        var result = start
        result.angle += sweep
        return result
    }
}

enum InkShape: String, CaseIterable {
    case compass = "圆规", circle = "整圆", line = "线段", rectangle = "矩形"

    var symbol: String {
        switch self {
        case .compass: "pencil.and.ruler"
        case .circle: "circle"
        case .line: "line.diagonal"
        case .rectangle: "rectangle"
        }
    }

    var hint: String {
        switch self {
        case .compass: "先取长，再绕圆心画弧"
        case .circle: "从圆心拖到圆周"
        case .line: "从起点拖到终点"
        case .rectangle: "拖动对角线"
        }
    }

    // PencilKit fits a spline to control points. Repeat corners so the
    // rectangle stays square even after export and interpolation.
    func stroke(from a: CGPoint, to b: CGPoint, ink: PKInk, width: CGFloat, duration: TimeInterval,
                sweep: CGFloat = 2 * .pi) -> PKStroke {
        let dx = b.x - a.x, dy = b.y - a.y
        var samples = [PKStrokePoint]()
        func add(_ p: CGPoint, _ fraction: Double) {
            samples.append(PKStrokePoint(location: p, timeOffset: duration * fraction,
                                         size: CGSize(width: width, height: width),
                                         opacity: 1, force: 0.5, azimuth: 0, altitude: .pi / 2))
        }
        switch self {
        case .circle, .compass:
            let full = min(1024, max(64, Int(ceil(sqrt(hypot(dx, dy)))) * 8))
            let count = max(3, Int(ceil(Double(full) * abs(sweep) / (2 * .pi))))
            for i in 0...count {
                let t = Double(i) / Double(count)
                let angle = t * sweep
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
