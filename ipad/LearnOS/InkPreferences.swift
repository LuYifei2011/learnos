import PencilKit
import UIKit

// A shortcut captures the pen itself, not the active palette item. Changing
// the thickness or color later must leave every pinned combination intact.
struct InkStyle: Codable, Equatable {
    let type: String
    let rgba: [CGFloat]
    let width: CGFloat
    let azimuth: CGFloat?

    init(_ pen: PKInkingTool) {
        type = pen.inkType.rawValue
        width = pen.width
        if #available(iOS 26, *) { azimuth = pen.azimuth } else { azimuth = nil }
        // PencilKit stores the light appearance of an ink in both themes.
        let color = pen.color.resolvedColor(with: UITraitCollection(userInterfaceStyle: .light))
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 1
        color.getRed(&r, green: &g, blue: &b, alpha: &a)
        rgba = [r, g, b, a]
    }

    var pen: PKInkingTool? {
        guard let ink = PKInkingTool.InkType(rawValue: type), rgba.count == 4,
              ink.validWidthRange.contains(width) else { return nil }
        let color = UIColor(red: rgba[0], green: rgba[1], blue: rgba[2], alpha: rgba[3])
        if #available(iOS 26, *), let azimuth {
            return PKInkingTool(ink, color: color, width: width, azimuth: azimuth)
        }
        return PKInkingTool(ink, color: color, width: width)
    }

    // Color-space conversion through the system palette can round a channel.
    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.type == rhs.type && abs(lhs.width - rhs.width) < 0.01 &&
        abs((lhs.azimuth ?? 0) - (rhs.azimuth ?? 0)) < 0.001 &&
        lhs.rgba.elementsEqual(rhs.rgba) { abs($0 - $1) < 0.003 }
    }
}

struct InkToolbarLayout: Codable, Equatable {
    var order: [String] = []
    var hidden: Set<String> = []
    var favorites: [String: InkStyle] = [:]

    func tools(for layer: String) -> [String] {
        let defaults = favorites.keys.sorted() + ["pen", "marker", "eraser", "lasso"] +
            (layer == "blank" ? [] : ["shape"]) + ["color", "undo", "redo", "finger"]
        var known = Set(defaults)
        return (order + defaults).filter { known.remove($0) != nil }
    }

    mutating func toggle(_ style: InkStyle) {
        if let id = favorites.first(where: { $0.value == style })?.key {
            favorites[id] = nil
            order.removeAll { $0 == id }
            hidden.remove(id)
        } else {
            var slot = 1
            while favorites["favorite\(slot)"] != nil { slot += 1 }
            let id = "favorite\(slot)"
            favorites[id] = style
            order.insert(id, at: 0)
        }
    }
}

// A single picker and set of preferences is shared by all visible blanks.
// A temporary sketch has its own picker, never the exercise's draft palette.
@MainActor
final class InkPalette: NSObject, PKToolPickerObserver {
    private struct Preferences: Codable, Equatable {
        var pen: InkStyle?
        var marker: InkStyle?
        var lastWasMarker = false
        var eraserWidth: CGFloat?
        var eraseWholeStroke = false
        var layout = InkToolbarLayout()
    }

    static let toolbarChanged = Notification.Name("LearnOS.ink.toolbarChanged")
    private let key: String
    private var preferences: Preferences {
        didSet {
            guard oldValue != preferences else { return }
            if let data = try? JSONEncoder().encode(preferences) {
                UserDefaults.standard.set(data, forKey: key)
            }
            if oldValue.layout != preferences.layout {
                NotificationCenter.default.post(name: Self.toolbarChanged, object: self)
            }
        }
    }
    var layout: InkToolbarLayout {
        get { preferences.layout }
        set { preferences.layout = newValue }
    }

    let picker: PKToolPicker
    private let defaultPen: PKInkingTool
    private let defaultMarker: PKInkingTool
    var pen: PKInkingTool { preferences.pen?.pen ?? defaultPen }
    var marker: PKInkingTool { preferences.marker?.pen ?? defaultMarker }
    var eraser: PKEraserTool {
        if preferences.eraseWholeStroke { return PKEraserTool(.vector) }
        let type = PKEraserTool.EraserType.fixedWidthBitmap
        if let width = preferences.eraserWidth, type.validWidthRange.contains(width) {
            return PKEraserTool(type, width: width)
        }
        return PKEraserTool(type)
    }

    init(layer: String) {
        let name = "LearnOS.ink.\(layer)"
        key = name + ".preferences"
        let saved = UserDefaults.standard.data(forKey: key).flatMap {
            try? JSONDecoder().decode(Preferences.self, from: $0)
        } ?? Preferences()
        preferences = saved
        let red = UIColor(red: 225/255, green: 67/255, blue: 71/255, alpha: 1)
        let yellow = UIColor(red: 1, green: 196/255, blue: 18/255, alpha: 1)
        let width = UserDefaults.standard.object(forKey: "penWidth") as? Double ?? 2.5
        defaultPen = PKInkingTool(.pen, color: layer == "question" ? red : .black, width: width)
        defaultMarker = PKInkingTool(.marker, color: yellow, width: 16)
        if #available(iOS 18.0, *) {
            picker = PKToolPicker(toolItems: [
                PKToolPickerInkingItem(type: .pen, color: defaultPen.color, width: defaultPen.width),
                PKToolPickerInkingItem(type: .marker, color: yellow, width: 16),
                PKToolPickerEraserItem(type: .fixedWidthBitmap),
                PKToolPickerLassoItem(),
                PKToolPickerInkingItem(type: .pencil),
                PKToolPickerInkingItem(type: .fountainPen),
                PKToolPickerInkingItem(type: .monoline),
                PKToolPickerRulerItem()
            ])
        } else {
            picker = PKToolPicker()
        }
        super.init()
        picker.stateAutosaveName = name
        picker.showsDrawingPolicyControls = false
        // Retain docking, but start with ink rather than an active eraser or
        // lasso. Setting selectedToolItem alone would only select an identifier.
        picker.selectedTool = eraser
        picker.selectedTool = saved.lastWasMarker ? marker : pen
        picker.addObserver(self)
    }

    var tool: PKTool {
        if #available(iOS 18.0, *), let item = picker.selectedToolItem as? PKToolPickerInkingItem {
            return item.inkingTool
        }
        return picker.selectedTool
    }

    func toolPickerSelectedToolItemDidChange(_ toolPicker: PKToolPicker) { remember() }
    func toolPickerSelectedToolDidChange(_ toolPicker: PKToolPicker) { remember() }

    private func remember() {
        var next = preferences
        if let ink = tool as? PKInkingTool {
            next.lastWasMarker = ink.inkType == .marker
            if next.lastWasMarker { next.marker = InkStyle(ink) }
            else { next.pen = InkStyle(ink) }
        } else if let eraser = tool as? PKEraserTool {
            next.eraseWholeStroke = eraser.eraserType == .vector
            if !next.eraseWholeStroke { next.eraserWidth = eraser.width }
        }
        preferences = next
    }
}

extension PKInkingTool.InkType {
    var label: String {
        switch self {
        case .pencil: "铅笔"
        case .fountainPen: "钢笔"
        case .monoline: "单线笔"
        case .marker: "荧光笔"
        case .watercolor: "水彩笔"
        case .crayon: "蜡笔"
        default: "签字笔"
        }
    }
}
