// Run on macOS with the system PencilKit framework. See docs/ipad.md.
import AppKit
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

// A crash during handoff must not destroy the previous editable version.
let initial = try sheet("empty")
try initial.checkpoint(drawing, id: "A")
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

let local = ServerAddress("http://192.168.1.2:3000")!
precondition(local.contains(URL(string: "http://192.168.1.2:3000/#practice")))
precondition(!local.contains(URL(string: "http://192.168.1.2:4000/")))
precondition(!local.contains(URL(string: "https://192.168.1.2:3000/")))
precondition(ServerAddress("http://example.com") == nil)
precondition(ServerAddress("https://alice:secret@example.com") == nil)
precondition(ServerAddress("learn.example.com")!.contains(URL(string: "https://learn.example.com:443/")))
print("Passed native archive recovery, PencilKit export and origin checks.")
