import AppKit

enum EditorFindBarMetrics {
    static let rowHeight: CGFloat = 26
    static let widgetWidth: CGFloat = 418
    static let chevronWidth: CGFloat = 16
    /// 查找行四个图标钮的总宽（与间距），替换行动作区与之对齐。
    static let findToolbarStripWidth: CGFloat = 4 * 22 + 3
    static let countColumnWidth: CGFloat = 52
    static let widgetBackground = NSColor(hex: "#252526")
    static let widgetBorder = NSColor(hex: "#454545")
    static let fieldBackground = NSColor(hex: "#3c3c3c")
    static let fieldBorder = NSColor(hex: "#3c3c3c")
    static let focusBorder = NSColor(hex: "#007acc")
    static let primaryText = NSColor(hex: "#cccccc")
    static let mutedText = NSColor(hex: "#858585")
    static let errorText = NSColor(hex: "#f48771")
}

@MainActor
final class EditorFindBarFieldCluster: NSView {
    let textField: NSTextField

    init(textField: NSTextField, trailingToggles: [NSButton]) {
        self.textField = textField
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = 2
        layer?.borderWidth = 1
        layer?.borderColor = EditorFindBarMetrics.fieldBorder.cgColor
        layer?.backgroundColor = EditorFindBarMetrics.fieldBackground.cgColor

        textField.isBezeled = false
        textField.isBordered = false
        textField.drawsBackground = false
        textField.backgroundColor = .clear
        textField.font = .monospacedSystemFont(ofSize: 13, weight: .regular)
        textField.textColor = EditorFindBarMetrics.primaryText
        textField.focusRingType = .none

        let strip = NSStackView(views: trailingToggles)
        strip.orientation = .horizontal
        strip.spacing = 1

        addSubview(textField)
        addSubview(strip)
        textField.translatesAutoresizingMaskIntoConstraints = false
        strip.translatesAutoresizingMaskIntoConstraints = false

        let toggleWidth = trailingToggles.isEmpty ? 24 : CGFloat(trailingToggles.count * 20 + 6)
        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: EditorFindBarMetrics.rowHeight),
            textField.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 6),
            textField.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -toggleWidth),
            textField.centerYAnchor.constraint(equalTo: centerYAnchor),
            strip.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -2),
            strip.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func setFocused(_ focused: Bool) {
        layer?.borderColor = (focused ? EditorFindBarMetrics.focusBorder : EditorFindBarMetrics.fieldBorder).cgColor
    }
}