// Run on macOS or an iPad simulator with the system PencilKit framework.
#if os(macOS)
import AppKit
typealias TestPath = NSBezierPath
#else
import UIKit
typealias TestPath = UIBezierPath
#endif
import PencilKit

let directory = URL.temporaryDirectory.appending(path: UUID().uuidString)
defer { try? FileManager.default.removeItem(at: directory) }

func sheet(_ base: String, id: String? = nil, key: String = "attempt/draft/1") throws -> InkArchive {
    try InkArchive(directory: directory, key: key, base: base, id: id)
}

let path = PKStrokePath(controlPoints: [CGPoint.zero, CGPoint(x: 10, y: 0)].enumerated().map { index, point in
    PKStrokePoint(location: point, timeOffset: Double(index) / 10, size: CGSize(width: 2, height: 2),
                  opacity: 1, force: 0.5, azimuth: 0, altitude: 1)
}, creationDate: Date())
let stroke = PKStroke(ink: PKInk(.pen), path: path,
                      transform: CGAffineTransform(a: 0, b: 2, c: -2, d: 0, tx: 50, ty: 20))
let drawing = PKDrawing(strokes: [stroke])

// A compass outline must survive PencilKit's spline smoothing and conversion
// to replay samples without including its temporary center or radius.
let circle = InkShape.circle.stroke(from: CGPoint(x: 100, y: 100), to: CGPoint(x: 130, y: 140),
                                    ink: PKInk(.pen), width: 2, duration: 0.5)
let circleData = PKDrawing(strokes: [circle]).dataRepresentation()
let compass = try InkExport.strokes(PKDrawing(data: circleData), width: 200, height: 200)
let outline = compass[0]["points"] as! [[Double]]
precondition(outline.first?.prefix(2) == [130, 140] && outline.last?.prefix(2) == [130, 140])
precondition(outline.allSatisfy { abs(hypot($0[0] - 100, $0[1] - 100) - 50) < 0.3 })
precondition(outline.contains { $0[0] < 50.5 } && outline.contains { $0[1] < 50.5 })

// Transfer a 3-4-5 opening, then cross the angle discontinuity on the left.
var span = Compass(from: .zero, to: CGPoint(x: 30, y: 40))
span.pivot = CGPoint(x: 100, y: 100)
var turn = CompassTurn(span, from: CGPoint(x: 70, y: 60))
_ = turn.turn(to: CGPoint(x: 80, y: 100))
_ = turn.turn(to: CGPoint(x: 55, y: 160))
let arc = InkShape.compass.stroke(from: span.pivot, to: turn.start.tip, ink: PKInk(.monoline, color: .red),
                                  width: 4, duration: 0.4, sweep: turn.sweep)
let savedArc = try PKDrawing(data: PKDrawing(strokes: [arc]).dataRepresentation())
// PencilKit can encode monoline as a fixed-width pen on archive round trip.
precondition(arc.ink.inkType == .monoline)
let replayArc = try InkExport.strokes(savedArc, width: 200, height: 200)
precondition(replayArc[0]["color"] as? String == "#ff0000" && replayArc[0]["size"] as? Double == 4)
let curve = replayArc[0]["points"] as! [[Double]]
precondition(curve.first?.prefix(2) == [70, 60] && curve.last?.prefix(2) == [70, 140])
precondition(curve.allSatisfy { $0[0] <= 70 && abs(hypot($0[0] - 100, $0[1] - 100) - 50) < 0.3 })

// A spline through just the vertices would round off all four corners.
let rectangle = InkShape.rectangle.stroke(from: CGPoint(x: 155, y: 90), to: CGPoint(x: 15, y: 20),
                                          ink: PKInk(.pen), width: 2, duration: 0.4)
let box = try InkExport.strokes(PKDrawing(strokes: [rectangle]), width: 200, height: 100)
let edges = box[0]["points"] as! [[Double]]
for x in [15.0, 155.0] {
    for y in [20.0, 90.0] {
        precondition(edges.contains { hypot($0[0] - x, $0[1] - y) < 1.5 })
    }
}

// A crash during handoff must not destroy the previous editable version.
let initial = try sheet("empty")
try initial.checkpoint(data: drawing.dataRepresentation(), id: "A")
let lostReply = try sheet("empty")
precondition(lostReply.recovered && lostReply.drawing?.strokes.count == 1)
let acknowledged = try sheet("one", id: "A")
precondition(!acknowledged.recovered && acknowledged.drawing?.strokes.count == 1)
try acknowledged.checkpoint(PKDrawing())
let interrupted = try sheet("one", id: "A")
precondition(interrupted.recovered && interrupted.drawing?.strokes.isEmpty == true)
let otherPage = try sheet("one", id: "A", key: "attempt/draft/2")
let newer = try sheet("two", id: "B")
precondition(otherPage.drawing == nil && newer.drawing == nil)
try interrupted.discard()
let restored = try sheet("one", id: "A")
let exported = try InkExport.strokes(restored.drawing!, width: 100, height: 100)
let points = exported[0]["points"] as! [[Double]]
precondition(points.first == [50, 20, 0.5, 0] && points.last == [50, 40, 0.5, 100])
precondition(exported[0]["size"] as? Double == 4)

// Native picker nibs must survive reopening and still produce a journal
// that can be replayed by clients with only a pen and highlighter.
let pencil = PKStroke(ink: PKInk(.pencil, color: .blue), path: path)
let marker = PKStroke(ink: PKInk(.marker, color: .yellow), path: path)
let mixed = try PKDrawing(data: PKDrawing(strokes: [pencil, marker]).dataRepresentation())
precondition(mixed.strokes.first?.ink.inkType == .pencil)
let replay = try InkExport.strokes(mixed, width: 100, height: 100)
precondition(replay.compactMap { $0["tool"] as? String } == ["pen", "marker"])
precondition(replay[0]["color"] as? String == "#0000ff")

var stream = InkExport.Page()
let original = try stream.export(drawing, width: 100, height: 100)
let appended = try stream.export(drawing.appending(drawing), width: 100, height: 100)
let undone = try stream.export(drawing, width: 100, height: 100)
precondition(!original.append && original.strokes.count == 1)
precondition((appended.append ? original.strokes.count : 0) + appended.strokes.count == 2)
precondition(!undone.append && undone.strokes.count == 1)

// Erase the middle and trim the start, then rotate and enlarge with the lasso.
// Test the serialized mask as the web canvas would see it, after an archive round trip.
@MainActor func maskedExport(_ mask: TestPath) throws -> [[String: Any]] {
    var edited = stroke
    edited.mask = mask
    let saved = try PKDrawing(data: PKDrawing(strokes: [edited]).dataRepresentation())
    return try InkExport.strokes(saved, width: 100, height: 100)
}
@MainActor func nestedMask(evenOdd: Bool) -> TestPath {
    let mask = TestPath(rect: CGRect(x: 1, y: -4, width: 10, height: 8))
    mask.append(TestPath(rect: CGRect(x: 4, y: -3, width: 2, height: 6)))
    #if os(macOS)
    mask.windingRule = evenOdd ? .evenOdd : .nonZero
    #else
    mask.usesEvenOddFillRule = evenOdd
    #endif
    return mask
}
let mask = nestedMask(evenOdd: true)
let clipped = try maskedExport(mask)
precondition(JSONSerialization.isValidJSONObject(clipped))
let clip = clipped[0]["clip"] as! [String: Any]
func maskRegion(_ clip: [String: Any]) -> CGPath {
    let region = CGMutablePath()
    for command in clip["path"] as! [[Any]] {
        switch command[0] as! String {
        case "M": region.move(to: CGPoint(x: command[1] as! Double, y: command[2] as! Double))
        case "L": region.addLine(to: CGPoint(x: command[1] as! Double, y: command[2] as! Double))
        case "Z": region.closeSubpath()
        default: fatalError("Unexpected segment in rectangular clipping path")
        }
    }
    return region
}
let region = maskRegion(clip)
let rule: CGPathFillRule = clip["rule"] as! String == "evenodd" ? .evenOdd : .winding
precondition(region.contains(CGPoint(x: 50, y: 25), using: rule))
precondition(!region.contains(CGPoint(x: 50, y: 30), using: rule))
precondition(region.contains(CGPoint(x: 50, y: 35), using: rule))
precondition(abs((clip["bounds"] as! [Double])[1] - 22) < 0.01)
let eraseAll = TestPath(rect: CGRect(x: 0, y: 7, width: 10, height: 5))
let erased = try maskedExport(eraseAll)
precondition(erased.isEmpty)

// A line break moves two marks by different amounts. A fully erased stroke
// in the archive must not shift which mark receives the next placement.
var hidden = stroke
hidden.mask = eraseAll
var partial = stroke
partial.mask = mask

// Merge the same deltas as the web journal and compare with a fresh export.
// A completely hidden stroke counts against the page budget but never against
// the number of visible entries retained across an erase, undo or redo.
var revisions = InkExport.Page()
var journal = [InkExport.Event]()
@discardableResult
@MainActor func edit(_ value: PKDrawing, supportsKeep: Bool = true) throws -> InkExport.Batch {
    let batch = try revisions.export(value, width: 100, height: 100, supportsKeep: supportsKeep)
    let keep = batch.append ? journal.count : (batch.keep ?? 0)
    precondition(keep <= journal.count && (!batch.append || batch.keep == nil))
    journal = Array(journal.prefix(keep)) + batch.strokes
    var fresh = InkExport.Page()
    let full = try fresh.export(value, width: 100, height: 100)
    precondition(batch.capacity == full.capacity)
    precondition((journal as NSArray).isEqual(to: full.strokes))
    return batch
}
let head = PKDrawing(strokes: [pencil, hidden])
let whole = head.appending(drawing)
let erasedTail = head.appending(PKDrawing(strokes: [partial]))
let transfer = try InkExport.transfer([
    "source": erasedTail.dataRepresentation().base64EncodedString(), "count": 2, "indices": [1],
    "target": mixed.dataRepresentation().base64EncodedString(), "prior": 2,
    "dx": -120.0, "dy": 50.0, "width": 200.0, "height": 200.0
])
let pasted = try PKDrawing(data: Data(base64Encoded: transfer["data"] as! String)!)
precondition(pasted.strokes.count == 3 && pasted.strokes.first?.ink.inkType == .pencil)
precondition(pasted.strokes[2].mask != nil && pasted.strokes[2].transform.tx == partial.transform.tx - 120)
precondition((transfer["strokes"] as! [InkExport.Event]).count == 1)
let transformed = try InkExport.transfer([
    "action": "transform", "source": erasedTail.dataRepresentation().base64EncodedString(),
    "count": 2, "indices": [1], "prior": 0, "dx": 0.0, "dy": 0.0, "width": 400.0, "height": 400.0,
    "matrix": [0.0, 1.5, -1.5, 0.0, 130.0, 30.0]
])
let rotated = try PKDrawing(data: Data(base64Encoded: transformed["data"] as! String)!)
precondition(rotated.strokes.count == 2 && rotated.strokes[0].ink.inkType == .pencil)
precondition(rotated.strokes[1].mask != nil && abs(rotated.strokes[1].transform.a + 3) < 0.001)
var longPage = InkExport.Page()
let farBelow = erasedTail.transformed(using: CGAffineTransform(translationX: 32768, y: 42000))
let farBatch = try longPage.export(farBelow, width: 480, height: 1664, horizontalInset: 32768, extendVertically: true)
precondition(farBatch.strokes.count == 2 && farBatch.strokes.last?["clip"] != nil)
let fullBudget = try edit(whole).capacity
let delta = try edit(erasedTail)
precondition(delta.keep == nil || delta.keep == 1)
let undo = try edit(head)
precondition(undo.capacity < fullBudget && journal.count == 1)
try edit(erasedTail)
var filled = partial
filled.mask = nestedMask(evenOdd: false)
try edit(head.appending(PKDrawing(strokes: [filled])))
var translated = partial
translated.transform.tx += 8
try edit(head.appending(PKDrawing(strokes: [translated])))
var red = stroke
red.ink = PKInk(.pen, color: .red)
try edit(head.appending(PKDrawing(strokes: [red])))
let legacy = try edit(whole, supportsKeep: false)
precondition(!legacy.append && legacy.keep == nil && legacy.strokes.count == 2)
let clear = try edit(PKDrawing())
precondition(clear.capacity == 0 && journal.isEmpty)

let question = PKDrawing(strokes: [pencil, hidden, partial])
let reflowed = try InkExport.reflow(question, placements: [[1, 10, 20], [0.5, 10, 40]], width: 60, height: 125)
let reopened = try PKDrawing(data: reflowed.dataRepresentation())
precondition(reopened.strokes.first?.ink.inkType == .pencil && reopened.strokes.last?.mask != nil)
let relocated = try InkExport.strokes(reopened, width: 60, height: 125)
precondition(relocated.count == 2)
precondition((relocated[0]["points"] as! [[Double]]).last!.prefix(2) == [20, 20])
precondition((relocated[1]["points"] as! [[Double]]).first!.prefix(2) == [35, 50])
let movedClip = maskRegion(relocated[1]["clip"] as! [String: Any])
precondition(movedClip.contains(CGPoint(x: 35, y: 52.5), using: rule))
precondition(!movedClip.contains(CGPoint(x: 35, y: 55), using: rule))
precondition(question.strokes.last?.transform == stroke.transform)
for invalid: [[CGFloat]] in [[], [[0, 0, 0]], [[1, .nan, 0]], [[1, 120, 10]]] {
    let discarded = try? InkExport.reflow(drawing, placements: invalid, width: 100, height: 100)
    precondition(discarded == nil)
}

// The centered draft canvas allows writing either side of the initial page.
// Its native offset must disappear from the journal, including a moved mask.
var left = stroke
left.transform.tx = 32_733
left.mask = mask
var right = stroke
right.transform.tx = 32_900
var draft = InkExport.Page()
let leftPage = PKDrawing(strokes: [left])
let leftInk = try draft.export(leftPage, width: 100, height: 100, horizontalInset: 32_768).strokes[0]
precondition((leftInk["points"] as! [[Double]]).first == [-35, 20, 0.5, 0])
let leftClip = leftInk["clip"] as! [String: Any]
let leftRegion = maskRegion(leftClip)
precondition(leftRegion.contains(CGPoint(x: -35, y: 25), using: rule))
precondition(!leftRegion.contains(CGPoint(x: -35, y: 30), using: rule))
let leftBounds = leftClip["bounds"] as! [Double]
precondition(leftBounds[0] < -35 && leftBounds[2] > -35 && leftBounds[2] < 0)
let extended = try draft.export(leftPage.appending(PKDrawing(strokes: [right])),
                                width: 100, height: 100, horizontalInset: 32_768)
precondition((extended.strokes.last!["points"] as! [[Double]]).first == [132, 20, 0.5, 0])
right.transform.ty = 200
let outside = try? draft.export(PKDrawing(strokes: [right]), width: 100, height: 100, horizontalInset: 32_768)
precondition(outside == nil)

let local = ServerAddress("http://192.168.1.2:3000")!
precondition(local.contains(URL(string: "http://192.168.1.2:3000/#practice")))
precondition(!local.contains(URL(string: "http://192.168.1.2:4000/")))
precondition(!local.contains(URL(string: "https://192.168.1.2:3000/")))
precondition(ServerAddress("http://example.com") == nil)
precondition(ServerAddress("https://alice:secret@example.com") == nil)
precondition(ServerAddress("learn.example.com")!.contains(URL(string: "https://learn.example.com:443/")))
print("Passed native archive recovery, PencilKit export and origin checks.")
