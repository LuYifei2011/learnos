import CryptoKit
import Foundation
import PencilKit

// A new drawing isn't acknowledged until the journal echoes its ID. Keep the
// preceding archive too, so a crash during handoff can recover or discard the edit.
struct InkArchive {
    private struct Entry: Codable {
        let base: String
        let id: String?
        let data: Data

        static func read(_ file: URL) throws -> Self? {
            do {
                return try PropertyListDecoder().decode(Self.self, from: Data(contentsOf: file))
            } catch CocoaError.fileReadNoSuchFile { return nil }
        }

        func write(_ file: URL) throws {
            try PropertyListEncoder().encode(self).write(to: file, options: [.atomic, .completeFileProtection])
        }
    }

    struct Position: Codable {
        let x: CGFloat
        let y: CGFloat
        let zoom: CGFloat
    }

    // Device-local navigation is separate from the journal and never makes
    // a panning gesture dirty an answer or change its server revision.
    private var viewFile: URL { saved.appendingPathExtension("position") }

    var position: Position? {
        guard let data = try? Data(contentsOf: viewFile) else { return nil }
        return try? PropertyListDecoder().decode(Position.self, from: data)
    }

    func remember(_ position: Position) {
        try? PropertyListEncoder().encode(position).write(to: viewFile, options: [.atomic, .completeFileProtection])
    }

    private let saved: URL
    private let pending: URL
    private let base: String
    let drawing: PKDrawing?
    let recovered: Bool

    init(directory: URL, key: String, base: String, id: String?) throws {
        let name = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        saved = directory.appending(path: name + ".saved")
        pending = directory.appending(path: name + ".pending")
        self.base = base
        let edit = try Entry.read(pending)
        if let edit, let id, edit.id == id {
            drawing = try PKDrawing(data: edit.data)
            recovered = false
            try edit.write(saved)
            try FileManager.default.removeItem(at: pending)
        } else if let edit, edit.base == base {
            drawing = try PKDrawing(data: edit.data)
            recovered = true
        } else {
            recovered = false
            if let id, let entry = try Entry.read(saved), entry.id == id {
                drawing = try PKDrawing(data: entry.data)
            } else {
                drawing = nil
            }
        }
    }

    @discardableResult
    func checkpoint(_ drawing: PKDrawing, id: String? = nil, base: String? = nil) throws -> Data {
        let data = drawing.dataRepresentation()
        try checkpoint(data: data, id: id, base: base)
        return data
    }

    func checkpoint(data: Data, id: String? = nil, base: String? = nil) throws {
        try Entry(base: base ?? self.base, id: id, data: data).write(pending)
    }

    func discard() throws {
        if try Entry.read(pending)?.base == base { try FileManager.default.removeItem(at: pending) }
    }
}
