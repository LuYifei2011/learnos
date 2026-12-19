import CoreGraphics
import Foundation
import PencilKit

enum InkExport {
    private enum Failure: LocalizedError {
        case invalid, outsidePaper, tooLarge

        var errorDescription: String? {
            switch self {
            case .invalid:
                return "笔迹数据异常。请撤销最近的编辑后重试。"
            case .outsidePaper:
                return "有笔迹完全移出了纸面。请撤销最近的编辑后重试。"
            case .tooLarge:
                return "笔迹过多。请先撤销部分笔迹或擦掉不需要的内容。"
            }
        }
    }

    private static let maxStrokes = 4096
    private static let maxPoints = 180_000
    private static let maxCommands = 40_000
    typealias Event = [String: any Sendable]

    struct Batch: Sendable {
        let append: Bool
        let keep: Int?
        let strokes: [Event]
        let capacity: Double
    }

    struct Page: Sendable {
        // A fully masked PKStroke uses export budget, but has no journal entry.
        // Store both offsets at every boundary so an erase or undo can rewind.
        private struct Prefix: Sendable {
            var visible = 0
            var points = maxPoints
            var commands = maxCommands
        }
        private var prior: [PKStroke] = []
        private var priorPaper: CGRect?
        private var offsets: [Prefix] = []

        // Rebuilding PKDrawing may copy the stroke wrapper while sharing the
        // immutable path and ink. An ID alone survives lasso and mask edits.
        private func matches(_ a: PKStroke, _ b: PKStroke) -> Bool {
            if (a as AnyObject) === (b as AnyObject) { return true }
            guard (a.path as AnyObject) === (b.path as AnyObject),
                  (a.ink as AnyObject) === (b.ink as AnyObject),
                  a.transform == b.transform else { return false }
            switch (a.mask, b.mask) {
            case (nil, nil): return true
            case let (left?, right?):
                #if os(macOS)
                let sameRule = left.windingRule == right.windingRule
                #else
                let sameRule = left.usesEvenOddFillRule == right.usesEvenOddFillRule
                #endif
                return sameRule && left.cgPath == right.cgPath
            default: return false
            }
        }

        mutating func export(_ drawing: PKDrawing, width: Double, height: Double, horizontalInset: Double = 0,
                             supportsKeep: Bool = false, extendVertically: Bool = false) throws -> Batch {
            let span = width + 2 * horizontalInset
            guard width > 0, height.isFinite, height > 0, horizontalInset >= 0, span.isFinite else {
                throw Failure.invalid
            }
            // Only drafts have a horizontal inset. Their vertical extent
            // grows independently of the original page and archive origin.
            let bottom = extendVertically && !drawing.bounds.isNull
                ? max(height, ceil((drawing.bounds.maxY + 16) / 4096) * 4096) : height
            let paper = CGRect(x: -horizontalInset, y: 0, width: span, height: bottom)
            let strokes = drawing.strokes
            guard strokes.count <= maxStrokes else { throw Failure.tooLarge }
            var shared = 0
            if priorPaper == paper && (supportsKeep || strokes.count > prior.count) {
                while shared < min(prior.count, strokes.count), matches(prior[shared], strokes[shared]) {
                    shared += 1
                }
            }
            let append = shared > 0 && shared == prior.count && strokes.count > prior.count
            if !append && !supportsKeep { shared = 0 }
            var boundaries = Array(offsets.prefix(shared))
            var prefix = boundaries.last ?? Prefix()
            let keep = !append && prefix.visible > 0 ? prefix.visible : nil
            let tail = try strokes.dropFirst(shared).compactMap { stroke in
                let event = try convert(stroke, paper: paper, remaining: &prefix.points, commands: &prefix.commands)
                if event != nil { prefix.visible += 1 }
                boundaries.append(prefix)
                return event
            }
            prior = strokes
            priorPaper = paper
            offsets = boundaries
            let capacity = max(Double(strokes.count) / Double(maxStrokes),
                               Double(maxPoints - prefix.points) / Double(maxPoints),
                               Double(maxCommands - prefix.commands) / Double(maxCommands))
            return Batch(append: append, keep: keep, strokes: tail, capacity: capacity)
        }
    }

    static func strokes(_ drawing: PKDrawing, width: Double, height: Double) throws -> [[String: Any]] {
        var page = Page()
        return try page.export(drawing, width: width, height: height).strokes
    }

    // The journal indexes visible strokes. Completely masked strokes may
    // remain in PKDrawing, so use the same visibility test as a full export.
    static func transfer(_ body: [String: Any]) throws -> [String: Any] {
        func decode(_ key: String) throws -> PKDrawing {
            guard let encoded = body[key] as? String, encoded.utf8.count <= 8 * 1024 * 1024,
                  let data = Data(base64Encoded: encoded) else { throw Failure.invalid }
            return try PKDrawing(data: data)
        }
        guard let indices = body["indices"] as? [Int], (1...maxStrokes).contains(indices.count),
              indices == Set(indices).sorted(), let count = body["count"] as? Int,
              let prior = body["prior"] as? Int, (0...maxStrokes).contains(prior),
              let dx = body["dx"] as? Double, let dy = body["dy"] as? Double,
              abs(dx) <= 81920, abs(dy) <= 10_000_000,
              let width = body["width"] as? Double, let height = body["height"] as? Double,
              (1...8192).contains(width), (1...10_000_000).contains(height) else { throw Failure.invalid }
        let source = try decode("source")
        let target = prior == 0 ? PKDrawing() : try decode("target")
        guard source.strokes.count <= maxStrokes, target.strokes.count + indices.count <= maxStrokes else {
            throw Failure.tooLarge
        }
        let inset = 32768.0
        let paper = CGRect(x: -inset, y: 0, width: 2 * inset + 8192, height: max(8192, source.bounds.maxY + 16))
        var points = maxPoints, commands = maxCommands
        let visible = try source.strokes.filter { stroke in
            guard stroke.mask != nil else { return true }
            var shifted = stroke
            shifted.transform.tx += inset
            return try convert(shifted, paper: paper, remaining: &points, commands: &commands) != nil
        }
        guard visible.count == count else { throw Failure.invalid }
        let editing = body["action"] as? String == "transform"
        let duplicate = body["duplicate"] as? Bool == true
        var projection = CGAffineTransform(translationX: dx, y: dy)
        if editing {
            guard prior == 0, let m = body["matrix"] as? [Double], m.count == 6,
                  m.allSatisfy({ $0.isFinite && abs($0) <= 100_000_000 }),
                  (0.249...4.001).contains(hypot(m[0], m[1])),
                  m[0] == m[3], m[1] == -m[2] else { throw Failure.invalid }
            projection = CGAffineTransform(a: m[0], b: m[1], c: m[2], d: m[3], tx: m[4], ty: m[5])
        }
        let copies = try indices.map { i in
            guard visible.indices.contains(i) else { throw Failure.invalid }
            var copy = visible[i]
            copy.transform = copy.transform.concatenating(projection)
            return copy
        }
        let merged: PKDrawing
        if editing {
            var result = visible
            if duplicate {
                result.append(contentsOf: copies)
            } else {
                for (index, stroke) in zip(indices, copies) { result[index] = stroke }
            }
            merged = PKDrawing(strokes: result)
        } else {
            merged = target.appending(PKDrawing(strokes: copies))
        }
        let data = merged.dataRepresentation()
        guard data.count <= 6 * 1024 * 1024 else { throw Failure.tooLarge }
        var page = Page()
        let canvas = merged.transformed(using: CGAffineTransform(translationX: inset, y: 0))
        let batch = try page.export(canvas, width: width, height: height, horizontalInset: inset, extendVertically: true)
        let expected = editing ? count + (duplicate ? copies.count : 0) : prior + copies.count
        guard batch.strokes.count == expected else { throw Failure.invalid }
        return ["data": data.base64EncodedString(), "strokes": Array(batch.strokes.dropFirst(prior))]
    }

    // Each placement projects a journal stroke from its saved question layout
    // into the new one. Compose in page space, preserving the original nib,
    // control points, lasso transform and stroke-local eraser mask.
    static func reflow(_ drawing: PKDrawing, placements: [[CGFloat]], width: Double, height: Double) throws -> PKDrawing {
        var source = drawing.strokes
        guard (1...8192).contains(width), (1...8192).contains(height),
              source.count <= maxStrokes, placements.count <= source.count else { throw Failure.invalid }
        if source.count != placements.count {
            // A completely masked stroke may still exist in PKDrawing. Match
            // convert's visibility test before indexing by journal position.
            let page = CGRect(x: 0, y: 0, width: 8192, height: 8192)
            var points = maxPoints
            var commands = maxCommands
            source = try source.filter { stroke in
                guard stroke.mask != nil else { return true }
                return try convert(stroke, paper: page, remaining: &points, commands: &commands) != nil
            }
            guard source.count == placements.count else { throw Failure.invalid }
        }
        let moved = try zip(source, placements).map { stroke, placement in
            guard placement.count == 3, (1.0 / 64...64).contains(placement[0]),
                  abs(placement[1]) <= 8192 * 65, abs(placement[2]) <= 8192 * 65 else { throw Failure.invalid }
            let projection = CGAffineTransform(a: placement[0], b: 0, c: 0, d: placement[0],
                                               tx: placement[1], ty: placement[2])
            var copy = stroke
            copy.transform = stroke.transform.concatenating(projection)
            return copy
        }
        let result = PKDrawing(strokes: moved)
        // Reject a clipped-away mark or an unexportable enlargement before
        // accepting any edits in this layout.
        guard try strokes(result, width: width, height: height).count == placements.count else { throw Failure.invalid }
        return result
    }

    private static func convert(_ stroke: PKStroke, paper: CGRect,
                                remaining: inout Int, commands: inout Int) throws -> Event? {
        let type = stroke.ink.inkType
        // Preserve native ink in PKDrawing. The journal represents textured
        // nibs as pressure-sensitive pens and keeps highlighters translucent.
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
        var event: Event = [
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
            ] as Event
        }
        return event
    }

    private static func encode(_ path: CGPath, remaining: inout Int) throws -> [[any Sendable]] {
        var commands = [[any Sendable]]()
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
            var command: [any Sendable] = [name]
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
