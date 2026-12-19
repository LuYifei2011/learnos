import PencilKit
import UIKit

/// A compact popover anchored to the active tool, independent of WebKit's
/// keyboard and the system's movable drawing palette.
@MainActor
final class BrushOptions: UIViewController, UIPopoverPresentationControllerDelegate {
    init?(palette: InkPalette, style: UIUserInterfaceStyle, select: @escaping (PKTool) -> Void) {
        super.init(nibName: nil, bundle: nil)
        overrideUserInterfaceStyle = style
        modalPresentationStyle = .popover
        popoverPresentationController?.delegate = self
        let rows = UIStackView()
        rows.axis = .vertical
        rows.spacing = 6
        rows.distribution = .fillEqually

        func choice(_ name: String, _ value: PKTool, selected: Bool, color: UIColor? = nil) -> UIButton {
            let button = UIButton(type: .system)
            button.accessibilityLabel = name
            if let color {
                let swatch = PKInkingTool.convertColor(color, from: .light, to: style)
                button.tintColor = swatch
                let image = UIImage(systemName: selected ? "circle.inset.filled" : "circle.fill",
                                    withConfiguration: UIImage.SymbolConfiguration(pointSize: 25))
                button.setImage(image, for: .normal)
            } else {
                button.setTitle(name, for: .normal)
                button.layer.cornerRadius = 10
                button.backgroundColor = selected ? UIColor.tintColor.withAlphaComponent(0.15) : .secondarySystemFill
            }
            if selected { button.accessibilityTraits.insert(.selected) }
            button.addAction(UIAction { [weak self] _ in
                self?.dismiss(animated: true) { select(value) }
            }, for: .touchUpInside)
            return button
        }

        func row(_ buttons: [UIButton]) {
            let group = UIStackView(arrangedSubviews: buttons)
            group.spacing = 4
            group.distribution = .fillEqually
            rows.addArrangedSubview(group)
        }

        let tool = palette.tool
        if let ink = tool as? PKInkingTool {
            let snapshot = InkStyle(ink)
            if ink.inkType != .marker {
                let types: [PKInkingTool.InkType] = [.pen, .pencil, .fountainPen, .monoline]
                row(types.map { type in
                    let range = type.validWidthRange
                    let width = min(range.upperBound, max(range.lowerBound, ink.width))
                    return choice(type.label, PKInkingTool(type, color: ink.color, width: width),
                                  selected: type == ink.inkType)
                })
            }
            let colors: [(String, UIColor)] = [
                ("墨黑", .black), ("蓝色", UIColor(red: 49/255, green: 92/255, blue: 245/255, alpha: 1)),
                ("红色", UIColor(red: 225/255, green: 67/255, blue: 71/255, alpha: 1)),
                ("绿色", .systemGreen), ("黄色", UIColor(red: 1, green: 196/255, blue: 18/255, alpha: 1)),
                ("紫色", .systemPurple)
            ]
            row(colors.map { name, color in
                var changed = ink
                changed.color = color.withAlphaComponent(ink.color.cgColor.alpha)
                return choice(name, changed, selected: InkStyle(changed) == snapshot, color: color)
            })
            let range = ink.inkType.validWidthRange
            let widths: [CGFloat] = ink.inkType == .marker ? [10, 16, 22] : [1.5, 2.5, 4]
            row(zip(["细", "中", "粗"], widths).map { label, value in
                var changed = ink
                changed.width = min(range.upperBound, max(range.lowerBound, value))
                return choice(label, changed, selected: abs(changed.width - ink.width) < 0.01)
            })
            let pinned = palette.layout.favorites.values.contains(snapshot)
            let pin = UIButton(type: .system)
            pin.setTitle(pinned ? "取消固定常用笔" : "固定为常用笔", for: .normal)
            pin.setImage(UIImage(systemName: pinned ? "pin.slash" : "pin"), for: .normal)
            pin.addAction(UIAction { [weak self] _ in
                self?.dismiss(animated: true) { palette.layout.toggle(snapshot) }
            }, for: .touchUpInside)
            row([pin])
        } else if let eraser = tool as? PKEraserTool {
            let type = PKEraserTool.EraserType.fixedWidthBitmap
            let range = type.validWidthRange
            let widths = [range.lowerBound, type.defaultWidth, range.upperBound]
            row(zip(["局部 · 小", "局部 · 中", "局部 · 大"], widths).map { name, width in
                choice(name, PKEraserTool(type, width: width), selected: eraser.eraserType == type && eraser.width == width)
            })
            row([choice("整笔擦除", PKEraserTool(.vector), selected: eraser.eraserType == .vector)])
        } else {
            return nil
        }
        preferredContentSize = CGSize(width: 308, height: 18 + 50 * CGFloat(rows.arrangedSubviews.count))
        rows.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(rows)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            rows.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 12),
            rows.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12),
            rows.topAnchor.constraint(equalTo: safe.topAnchor, constant: 12),
            rows.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -12)
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func adaptivePresentationStyle(for controller: UIPresentationController) -> UIModalPresentationStyle { .none }
}
