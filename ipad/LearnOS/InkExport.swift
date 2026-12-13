import CoreGraphics
import Foundation
import PencilKit

@MainActor
enum InkExport {
    private enum Failure: LocalizedError {
        case unsupported, invalid, outsidePaper, tooLarge

        var errorDescription: String? {
            switch self {
            case .unsupported:
                return "有无法同步的笔刷或局部擦除。请撤销这次编辑，改用墨笔、荧光笔或整笔擦除。"
            case .invalid:
                return "笔迹数据异常。请撤销最近的编辑后重试。"
            case .outsidePaper:
                return "有笔迹完全移出了纸面。请撤销最近的编辑后重试。"
            case .tooLarge:
                return "笔迹过多。请先撤销部分笔迹或擦掉不需要的内容。"
            }
        }
    }

    static func strokes(_ drawing: PKDrawing, width: Double, height: Double) throws -> [[String: Any]] {
        guard width.isFinite, width > 0, height.isFinite, height > 0 else { throw Failure.invalid }
        let paper = CGRect(x: 0, y: 0, width: width, height: height)
        let strokes = drawing.strokes
        guard strokes.count <= 4096 else { throw Failure.tooLarge }
        // Bound the whole bridge reply, including very long uninterrupted lines.
        var remaining = 180_000
        return try strokes.map { stroke in
            let type = stroke.ink.inkType
            // Sampling the full path of a masked stroke would restore erased ink.
            guard stroke.mask == nil, type == .pen || type == .marker else { throw Failure.unsupported }
            let path = stroke.path
            let transform = stroke.transform
            let scale = sqrt(abs(transform.a * transform.d - transform.b * transform.c))
            guard let first = path.first, scale.isFinite, scale > 0 else { throw Failure.invalid }
            guard stroke.renderBounds.intersects(paper) else { throw Failure.outsidePaper }

            var points = [[Double]]()
            var totalWidth = 0.0
            // Control points aren't on the rendered curve. Sample in paper units
            // after accounting for selection resizing, retaining taps and endpoints.
            for sample in path.interpolatedPoints(by: .distance(1.5 / scale)) {
                guard remaining > 0 else { throw Failure.tooLarge }
                remaining -= 1
                let location = sample.location.applying(transform)
                let x = (Double(location.x) * 10).rounded() / 10
                let y = (Double(location.y) * 10).rounded() / 10
                let time = ((sample.timeOffset - first.timeOffset) * 1000).rounded()
                let force = Double(sample.force)
                let diameter = Double(sample.size.width * scale)
                guard x.isFinite, y.isFinite, time.isFinite, force.isFinite, diameter.isFinite else {
                    throw Failure.invalid
                }
                let pressure = (min(1, max(0, force)) * 100).rounded() / 100
                let previousTime = points.last?[3] ?? 0
                points.append([x, y, pressure, max(previousTime, time)])
                totalWidth += diameter
            }
            guard !points.isEmpty, totalWidth.isFinite else { throw Failure.invalid }
            // The web renderer uses one nominal diameter and varies it with pressure.
            let size = max(0.5, (totalWidth / Double(points.count) * 10).rounded() / 10)
            return [
                "tool": type == .marker ? "marker" : "pen",
                "color": try color(stroke.ink.color.cgColor),
                "size": size,
                "points": points,
            ]
        }
    }

    private static func color(_ input: CGColor) throws -> String {
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let rgb = input.converted(to: space, intent: .defaultIntent, options: nil)?.components,
              rgb.count >= 3, rgb.allSatisfy(\.isFinite) else { throw Failure.invalid }
        let bytes = rgb.prefix(3).map { Int((min(1, max(0, $0)) * 255).rounded()) }
        // The journal stores the light palette. The web client adapts these
        // colors for dark paper during replay, grading and review.
        if bytes == [0, 0, 0] { return "#273149" }
        return String(format: "#%02x%02x%02x", bytes[0], bytes[1], bytes[2])
    }
}
