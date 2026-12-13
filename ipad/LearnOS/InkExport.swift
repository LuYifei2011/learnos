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
                return "有无法同步的笔刷。请撤销这次编辑，改用墨笔或荧光笔。"
            case .invalid:
                return "笔迹数据异常。请撤销最近的编辑后重试。"
            case .outsidePaper:
                return "有笔迹完全移出了纸面。请撤销最近的编辑后重试。"
            case .tooLarge:
                return "笔迹过多。请先撤销部分笔迹或擦掉不需要的内容。"
            }
        }
    }

    // PencilKit can share immutable stroke objects between successive drawings.
    // Only skip an acknowledged prefix if every object is still identical.
    // Undo, erasing, lasso changes and copies fall back to a complete export.
    @MainActor
    struct Page {
        private var prior: [PKStroke] = []
        private var priorPaper: CGRect?
        private var pointsLeft = 180_000
        private var commandsLeft = 40_000

        mutating func export(_ drawing: PKDrawing, width: Double, height: Double, horizontalInset: Double = 0) throws
            -> (append: Bool, strokes: [[String: Any]]) {
            let span = width + 2 * horizontalInset
            guard width > 0, height.isFinite, height > 0, horizontalInset >= 0, span.isFinite else {
                throw Failure.invalid
            }
            let paper = CGRect(x: -horizontalInset, y: 0, width: span, height: height)
            let strokes = drawing.strokes
            guard strokes.count <= 4096 else { throw Failure.tooLarge }
            let append = priorPaper == paper && !prior.isEmpty && strokes.count > prior.count &&
                zip(prior, strokes).allSatisfy { ($0 as AnyObject) === ($1 as AnyObject) }
            var points = append ? pointsLeft : 180_000
            var commands = append ? commandsLeft : 40_000
            let tail = strokes.dropFirst(append ? prior.count : 0)
            let result = try convert(tail, paper: paper, remaining: &points, commands: &commands)
            prior = strokes
            priorPaper = paper
            pointsLeft = points
            commandsLeft = commands
            return (append, result)
        }
    }

    static func strokes(_ drawing: PKDrawing, width: Double, height: Double) throws -> [[String: Any]] {
        var page = Page()
        return try page.export(drawing, width: width, height: height).strokes
    }

    private static func convert(_ strokes: ArraySlice<PKStroke>, paper: CGRect,
                                remaining: inout Int, commands: inout Int) throws -> [[String: Any]] {
        return try strokes.compactMap { stroke in
            let type = stroke.ink.inkType
            guard type == .pen || type == .marker else { throw Failure.unsupported }
            let path = stroke.path
            // Remove the canvas inset in paper space, after any lasso rotation
            // or scaling. Apply the same translation to the eraser mask below.
            var transform = stroke.transform
            transform.tx += paper.minX
            let scale = sqrt(abs(transform.a * transform.d - transform.b * transform.c))
            guard let first = path.first, scale.isFinite, scale > 0 else { throw Failure.invalid }
            let mask = stroke.mask
            guard mask != nil || stroke.renderBounds.offsetBy(dx: paper.minX, dy: 0).intersects(paper) else {
                throw Failure.outsidePaper
            }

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
            var event: [String: Any] = [
                "tool": type == .marker ? "marker" : "pen",
                "color": try color(stroke.ink.color.cgColor),
                "size": size,
                "points": points,
            ]
            if let mask {
                // PencilKit stores the mask before the lasso transform. The web
                // canvas draws both the stroke and its clipping path in paper units.
                var matrix = transform
                guard let clip = mask.cgPath.copy(using: &matrix) else { throw Failure.invalid }
                #if os(macOS)
                let evenOdd = mask.windingRule == .evenOdd
                #else
                let evenOdd = mask.usesEvenOddFillRule
                #endif
                let path = try encode(clip, remaining: &commands)
                // A bitmap eraser can leave only part of the stroke's thickness.
                // Looking at visible centerline ranges alone would lose that edge.
                let line = CGMutablePath()
                line.move(to: CGPoint(x: points[0][0], y: points[0][1]))
                line.addLine(to: CGPoint(x: points[0][0] + 0.01, y: points[0][1]))
                for p in points.dropFirst() { line.addLine(to: CGPoint(x: p[0], y: p[1])) }
                let outline = line.copy(strokingWithWidth: type == .marker ? size : size * 1.35,
                                        lineCap: .round, lineJoin: .round, miterLimit: 1)
                let region = evenOdd ? clip.normalized(using: .evenOdd) : clip
                let visible = region.intersection(outline).boundingBoxOfPath
                if visible.isEmpty { return nil }
                let bounds = visible.intersection(paper)
                guard !bounds.isEmpty else { throw Failure.outsidePaper }
                event["clip"] = [
                    "path": path, "rule": evenOdd ? "evenodd" : "nonzero",
                    "bounds": [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].map { Double($0) },
                ] as [String: Any]
            }
            return event
        }
    }

    private static func encode(_ path: CGPath, remaining: inout Int) throws -> [[Any]] {
        var commands = [[Any]]()
        var failure: Failure?
        path.applyWithBlock { pointer in
            guard failure == nil else { return }
            guard remaining > 0 else { failure = .tooLarge; return }
            remaining -= 1
            let element = pointer.pointee
            let (name, count): (String, Int)
            switch element.type {
            case .moveToPoint: (name, count) = ("M", 1)
            case .addLineToPoint: (name, count) = ("L", 1)
            case .addQuadCurveToPoint: (name, count) = ("Q", 2)
            case .addCurveToPoint: (name, count) = ("C", 3)
            case .closeSubpath: (name, count) = ("Z", 0)
            @unknown default: failure = .invalid; return
            }
            var command: [Any] = [name]
            for i in 0..<count {
                let point = element.points[i]
                guard point.x.isFinite, point.y.isFinite else { failure = .invalid; return }
                command.append(Double(point.x))
                command.append(Double(point.y))
            }
            commands.append(command)
        }
        if let failure { throw failure }
        return commands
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
