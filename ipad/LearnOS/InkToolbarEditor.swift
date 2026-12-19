import UIKit

/// Edit just the quick-access strip. Every tool remains available in the menu.
@MainActor
final class InkToolbarEditor: UITableViewController {
    struct Tool {
        let id: String
        let title: String
        let image: UIImage?
    }

    private var tools: [Tool]
    private let defaults: [Tool]
    private let palette: InkPalette

    init(layer: String, palette: InkPalette, tool: (String) -> Tool) {
        self.palette = palette
        tools = palette.layout.tools(for: layer).map(tool)
        defaults = InkToolbarLayout(favorites: palette.layout.favorites).tools(for: layer).map(tool)
        super.init(style: .insetGrouped)
        title = "自定义工具栏"
        preferredContentSize = CGSize(width: 360, height: 510)
        let done = UIBarButtonItem(title: "完成", primaryAction: UIAction { [weak self] _ in
            self?.dismiss(animated: true)
        })
        done.accessibilityIdentifier = "ink.toolbar.done"
        navigationItem.rightBarButtonItem = done
        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "恢复默认", primaryAction: UIAction { [weak self] _ in
            guard let self else { return }
            tools = defaults
            palette.layout = InkToolbarLayout(favorites: palette.layout.favorites)
            tableView.reloadData()
        })
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "tool")
        tableView.rowHeight = 46
        tableView.setEditing(true, animated: false)
    }

    override func tableView(_ tableView: UITableView, titleForFooterInSection section: Int) -> String? {
        "拖动右侧手柄排序。隐藏或放不下的工具可在「书写选项」的「工具」中找到。恢复默认会保留常用笔。"
    }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { tools.count }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let entry = tools[indexPath.row]
        let cell = tableView.dequeueReusableCell(withIdentifier: "tool", for: indexPath)
        let hidden = palette.layout.hidden.contains(entry.id)
        var label = cell.defaultContentConfiguration()
        label.text = entry.title
        label.textProperties.color = hidden ? .secondaryLabel : .label
        label.image = entry.image
        cell.contentConfiguration = label
        cell.showsReorderControl = true
        let toggle = UIButton(type: .system, primaryAction: UIAction { [weak self] _ in
            guard let self, let index = tools.firstIndex(where: { $0.id == entry.id }) else { return }
            if hidden { palette.layout.hidden.remove(entry.id) }
            else { palette.layout.hidden.insert(entry.id) }
            tableView.reloadRows(at: [IndexPath(row: index, section: 0)], with: .none)
        })
        toggle.setImage(UIImage(systemName: hidden ? "eye.slash" : "eye"), for: .normal)
        toggle.tintColor = hidden ? .secondaryLabel : .tintColor
        toggle.accessibilityLabel = (hidden ? "显示" : "隐藏") + entry.title
        toggle.accessibilityIdentifier = "ink.toolbar.toggle." + entry.id
        toggle.frame.size = CGSize(width: 44, height: 44)
        cell.editingAccessoryView = toggle
        return cell
    }

    override func tableView(_ tableView: UITableView, editingStyleForRowAt indexPath: IndexPath)
        -> UITableViewCell.EditingStyle { .none }

    override func tableView(_ tableView: UITableView, shouldIndentWhileEditingRowAt indexPath: IndexPath) -> Bool { false }

    override func tableView(_ tableView: UITableView, moveRowAt source: IndexPath, to target: IndexPath) {
        let tool = tools.remove(at: source.row)
        tools.insert(tool, at: target.row)
        palette.layout.order = tools.map(\.id)
    }
}
