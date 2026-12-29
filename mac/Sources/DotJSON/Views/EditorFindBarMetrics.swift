import AppKit

enum EditorFindBarMetrics {
    static let rowHeight: CGFloat = 28
    /// 418 内容区 + 固定 76px 计数列相对「空计数约 44px」时损失的输入列宽（32px）。
    static let widgetWidth: CGFloat = 450
    static let chevronWidth: CGFloat = 16
    static let iconButtonSize: CGFloat = 22
    static let findToolbarStripWidth: CGFloat = 4 * iconButtonSize + 3
    static let replaceToolbarStripWidth: CGFloat = 2 * iconButtonSize + 1
    /// 固定计数列宽，容纳 “No results”；两行共用，保证输入框列对齐。
    static let countColumnWidth: CGFloat = 76
    static let rowSpacing: CGFloat = 4
    static let chromePaddingV: CGFloat = 6
    static let chromePaddingH: CGFloat = 0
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