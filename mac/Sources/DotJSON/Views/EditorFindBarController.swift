import AppKit

/// VS Code-style find/replace bar docked above the editor (v1.1.8).
@MainActor
final class EditorFindBarController: NSObject, NSTextFieldDelegate {
    weak var textView: JSONTextView?
    weak var hostView: NSView?

    private(set) var isVisible = false
    private var replaceExpanded = false
    private var options = EditorFindEngine.Options()
    private var matches: [EditorFindEngine.Match] = []
    private var activeIndex = 0
    /// Selection ranges pinned when "Find in Selection" is enabled (not updated when stepping matches).
    private var pinnedSelectionRanges: [NSRange] = []
    private var findHistoryStore = FindHistory()

    private let container = NSView()
    private let findField = NSTextField(string: "")
    private let replaceField = NSTextField(string: "")
    private let resultLabel = NSTextField(labelWithString: "")
    private let toggleReplaceButton = NSButton()
    private let matchCaseButton = NSButton()
    private let wholeWordButton = NSButton()
    private let regexButton = NSButton()
    private let prevButton = NSButton()
    private let nextButton = NSButton()
    private let selectionButton = NSButton()
    private let closeButton = NSButton()
    private let preserveCaseButton = NSButton()
    private let replaceOneButton = NSButton()
    private let replaceAllButton = NSButton()
    private var replaceRow: NSView?
    private var findCluster: EditorFindBarFieldCluster?
    private var replaceCluster: EditorFindBarFieldCluster?
    private var heightConstraint: NSLayoutConstraint?
    private var widthConstraint: NSLayoutConstraint?
    private weak var findBandHeightConstraint: NSLayoutConstraint?
    private static let bandTopInset: CGFloat = 4
    private static let bandBottomGap: CGFloat = 4

    /// 查找条在 `findBand` 内靠右；`findBandHeight` 为编辑区上方预留高度（关闭时为 0）。
    func install(
        in host: NSView,
        findBand: NSLayoutGuide,
        findBandHeight: NSLayoutConstraint,
        textView: JSONTextView
    ) {
        self.hostView = host
        self.textView = textView
        findBandHeightConstraint = findBandHeight
        container.isHidden = true
        container.wantsLayer = true
        container.layer?.backgroundColor = EditorFindBarMetrics.widgetBackground.cgColor
        container.layer?.borderColor = EditorFindBarMetrics.widgetBorder.cgColor
        container.layer?.borderWidth = 1
        container.layer?.cornerRadius = 4
        container.layer?.shadowColor = NSColor.black.cgColor
        container.layer?.shadowOpacity = 0.28
        container.layer?.shadowRadius = 6
        container.layer?.shadowOffset = CGSize(width: 0, height: 2)
        container.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(container)

        heightConstraint = container.heightAnchor.constraint(equalToConstant: 0)
        widthConstraint = container.widthAnchor.constraint(equalToConstant: EditorFindBarMetrics.widgetWidth)
        let barTop = container.topAnchor.constraint(equalTo: findBand.topAnchor, constant: Self.bandTopInset)
        let barTrailing = container.trailingAnchor.constraint(equalTo: findBand.trailingAnchor, constant: -8)
        let barWidthMax = container.widthAnchor.constraint(
            lessThanOrEqualTo: findBand.widthAnchor,
            constant: -16
        )
        NSLayoutConstraint.activate([
            barTop,
            barTrailing,
            barWidthMax,
            widthConstraint!,
            heightConstraint!,
        ])

        buildUI()
        syncFindBandHeight()
    }

    func show() {
        isVisible = true
        container.isHidden = false
        syncFindBandHeight()
        refreshMatches(selectFirst: matches.isEmpty)
        hostView?.window?.makeFirstResponder(findField)
        findBarFocusChanged()
    }

    func hide() {
        isVisible = false
        if replaceExpanded {
            replaceExpanded = false
            replaceRow?.isHidden = true
            updateExpandButtonSymbol()
        }
        syncFindBandHeight()
        clearHighlights()
        if let textView {
            hostView?.window?.makeFirstResponder(textView)
        }
    }

    private func widgetHeight() -> CGFloat {
        let rows = replaceExpanded ? 2.0 : 1.0
        let gap = replaceExpanded ? EditorFindBarMetrics.rowSpacing : 0
        return EditorFindBarMetrics.chromePaddingV * 2
            + EditorFindBarMetrics.rowHeight * rows
            + gap
    }

    private func syncFindBandHeight() {
        if isVisible {
            let widgetH = widgetHeight()
            heightConstraint?.constant = widgetH
            container.isHidden = false
            findBandHeightConstraint?.constant = Self.bandTopInset + widgetH + Self.bandBottomGap
        } else {
            heightConstraint?.constant = 0
            container.isHidden = true
            findBandHeightConstraint?.constant = 0
        }
        hostView?.layoutSubtreeIfNeeded()
    }

    func toggle() {
        if isVisible { hide() } else { show() }
    }

    // MARK: - UI

    private func buildUI() {
        configureExpandButton()
        findField.placeholderString = "Find (↑↓ for history)"
        findField.delegate = self
        findField.target = self
        findField.action = #selector(findFieldAction)

        configureInlineToggle(matchCaseButton, title: "Aa", toolTip: "Match Case (⌥⌘C)")
        matchCaseButton.action = #selector(toggleMatchCase)
        configureInlineToggle(wholeWordButton, title: "ab", toolTip: "Match Whole Word (⌥⌘W)", underline: true)
        wholeWordButton.action = #selector(toggleWholeWord)
        configureInlineToggle(regexButton, title: ".*", toolTip: "Use Regular Expression (⌥⌘R)")
        regexButton.action = #selector(toggleRegex)

        resultLabel.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
        resultLabel.textColor = EditorFindBarMetrics.mutedText
        resultLabel.isEditable = false
        resultLabel.isBordered = false
        resultLabel.backgroundColor = .clear
        resultLabel.alignment = .center
        resultLabel.setContentHuggingPriority(.required, for: .horizontal)

        configureToolbarIcon(prevButton, codicon: "arrow-up", toolTip: "Previous Match (⇧↩)")
        prevButton.action = #selector(goPrev)
        configureToolbarIcon(nextButton, codicon: "arrow-down", toolTip: "Next Match (↩)")
        nextButton.action = #selector(goNext)
        configureToolbarIcon(selectionButton, codicon: "list-selection", toolTip: "Find in Selection", toggle: true)
        selectionButton.action = #selector(toggleSelection)
        configureToolbarIcon(closeButton, codicon: "close", toolTip: "Close (Esc)")
        closeButton.action = #selector(hideAction)

        replaceField.placeholderString = "Replace"
        configureInlineToggle(preserveCaseButton, title: "AB", toolTip: "Preserve Case (⌥⌘P)")
        preserveCaseButton.action = #selector(togglePreserveCase)
        configureToolbarIcon(replaceOneButton, codicon: "replace", toolTip: "Replace (↩)")
        replaceOneButton.action = #selector(replaceOne)
        configureToolbarIcon(replaceAllButton, codicon: "replace-all", toolTip: "Replace All (⌘↩)")
        replaceAllButton.action = #selector(replaceAll)

        let findCluster = EditorFindBarFieldCluster(
            textField: findField,
            trailingToggles: [matchCaseButton, wholeWordButton, regexButton]
        )
        self.findCluster = findCluster

        let replaceCluster = EditorFindBarFieldCluster(
            textField: replaceField,
            trailingToggles: [preserveCaseButton]
        )
        self.replaceCluster = replaceCluster

        resultLabel.widthAnchor.constraint(equalToConstant: EditorFindBarMetrics.countColumnWidth).isActive = true
        resultLabel.setContentHuggingPriority(.required, for: .horizontal)
        resultLabel.setContentCompressionResistancePriority(.required, for: .horizontal)

        let findButtonStrip = NSStackView(views: [prevButton, nextButton, selectionButton, closeButton])
        findButtonStrip.orientation = .horizontal
        findButtonStrip.spacing = 1
        findButtonStrip.translatesAutoresizingMaskIntoConstraints = false
        findButtonStrip.widthAnchor.constraint(equalToConstant: EditorFindBarMetrics.findToolbarStripWidth)
            .isActive = true

        let findRow = NSStackView(views: [findCluster, resultLabel, findButtonStrip])
        findRow.orientation = .horizontal
        findRow.spacing = 6
        findRow.alignment = .centerY
        findRow.distribution = .fill
        findRow.translatesAutoresizingMaskIntoConstraints = false
        findCluster.setContentHuggingPriority(.defaultLow, for: .horizontal)

        let replaceActions = NSStackView(views: [replaceOneButton, replaceAllButton])
        replaceActions.orientation = .horizontal
        replaceActions.spacing = 1
        replaceActions.translatesAutoresizingMaskIntoConstraints = false
        replaceActions.widthAnchor.constraint(equalToConstant: EditorFindBarMetrics.replaceToolbarStripWidth)
            .isActive = true

        let replaceCountColumn = NSView()
        replaceCountColumn.translatesAutoresizingMaskIntoConstraints = false
        replaceCountColumn.widthAnchor.constraint(equalToConstant: EditorFindBarMetrics.countColumnWidth)
            .isActive = true
        replaceCountColumn.addSubview(replaceActions)
        NSLayoutConstraint.activate([
            replaceActions.leadingAnchor.constraint(equalTo: replaceCountColumn.leadingAnchor),
            replaceActions.centerYAnchor.constraint(equalTo: replaceCountColumn.centerYAnchor),
            replaceCountColumn.heightAnchor.constraint(equalToConstant: EditorFindBarMetrics.rowHeight),
        ])

        let replaceTrailSpacer = NSView()
        replaceTrailSpacer.translatesAutoresizingMaskIntoConstraints = false
        replaceTrailSpacer.widthAnchor.constraint(equalToConstant: EditorFindBarMetrics.findToolbarStripWidth)
            .isActive = true

        let replaceRow = NSStackView(views: [replaceCluster, replaceCountColumn, replaceTrailSpacer])
        replaceRow.orientation = .horizontal
        replaceRow.spacing = 6
        replaceRow.alignment = .centerY
        replaceRow.distribution = .fill
        replaceRow.translatesAutoresizingMaskIntoConstraints = false
        replaceRow.isHidden = true
        replaceCluster.setContentHuggingPriority(.defaultLow, for: .horizontal)
        self.replaceRow = replaceRow

        let bodyColumn = NSStackView(views: [findRow, replaceRow])
        bodyColumn.orientation = .vertical
        bodyColumn.alignment = .leading
        bodyColumn.spacing = EditorFindBarMetrics.rowSpacing
        bodyColumn.translatesAutoresizingMaskIntoConstraints = false

        let root = NSStackView(views: [toggleReplaceButton, bodyColumn])
        root.orientation = .horizontal
        root.spacing = 4
        root.alignment = .top
        root.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(root)
        NSLayoutConstraint.activate([
            root.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: 6),
            root.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -6),
            root.topAnchor.constraint(equalTo: container.topAnchor, constant: 4),
            root.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -4),
            toggleReplaceButton.widthAnchor.constraint(equalToConstant: EditorFindBarMetrics.chevronWidth),
            // 展开/收起箭头与第一行搜索框垂直居中（对齐 uTools）。root 仍按顶部对齐，
            // 所以展开替换行后箭头不会被拉到两行中间；按钮高度等于搜索行高，图标在按钮内居中。
            toggleReplaceButton.heightAnchor.constraint(equalToConstant: EditorFindBarMetrics.rowHeight),
            toggleReplaceButton.centerYAnchor.constraint(equalTo: findRow.centerYAnchor),
            findCluster.widthAnchor.constraint(greaterThanOrEqualToConstant: 120),
            replaceCluster.widthAnchor.constraint(equalTo: findCluster.widthAnchor),
            replaceRow.widthAnchor.constraint(equalTo: findRow.widthAnchor),
        ])

        refreshToggleChrome()

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(findBarFocusChanged),
            name: NSWindow.didBecomeKeyNotification,
            object: nil
        )

        NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            self?.handleKey(event) ?? event
        }
    }

    private func configureExpandButton() {
        toggleReplaceButton.bezelStyle = .inline
        toggleReplaceButton.isBordered = false
        toggleReplaceButton.toolTip = nil
        toggleReplaceButton.target = self
        toggleReplaceButton.action = #selector(toggleReplace)
        updateExpandButtonSymbol()
    }

    private func updateExpandButtonSymbol() {
        let name = replaceExpanded ? "chevron-down" : "chevron-right"
        toggleReplaceButton.image = CodiconImage.image(named: name)
        toggleReplaceButton.imagePosition = .imageOnly
        toggleReplaceButton.contentTintColor = EditorFindBarMetrics.primaryText
    }

    private func configureInlineToggle(_ button: NSButton, title: String, toolTip: String, underline: Bool = false) {
        button.bezelStyle = .inline
        button.setButtonType(.toggle)
        button.isBordered = false
        button.toolTip = toolTip
        button.target = self
        button.wantsLayer = true
        button.layer?.cornerRadius = 2
        if underline {
            let attr = NSMutableAttributedString(string: title, attributes: [
                .font: NSFont.monospacedSystemFont(ofSize: 11, weight: .regular),
                .underlineStyle: NSUnderlineStyle.single.rawValue,
                .foregroundColor: EditorFindBarMetrics.primaryText.withAlphaComponent(0.75),
            ])
            wholeWordAttributedTitle = attr
            button.attributedTitle = attr
        } else {
            button.title = title
            button.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
        }
        button.setContentHuggingPriority(.required, for: .horizontal)
    }

    private var wholeWordAttributedTitle = NSMutableAttributedString()

    private func configureToolbarIcon(
        _ button: NSButton,
        codicon name: String,
        toolTip: String,
        toggle: Bool = false
    ) {
        button.bezelStyle = .inline
        button.setButtonType(toggle ? .toggle : .momentaryPushIn)
        button.isBordered = false
        button.toolTip = toolTip
        button.target = self
        button.wantsLayer = true
        button.layer?.cornerRadius = 3
        button.image = CodiconImage.image(named: name)
        button.imagePosition = .imageOnly
        button.contentTintColor = EditorFindBarMetrics.primaryText
        button.setContentHuggingPriority(.required, for: .horizontal)
        button.widthAnchor.constraint(equalToConstant: 22).isActive = true
        button.heightAnchor.constraint(equalToConstant: 22).isActive = true
    }

    private func refreshToggleChrome() {
        func styleInline(_ button: NSButton, on: Bool, underline: Bool = false) {
            let color = on ? EditorFindBarMetrics.primaryText : EditorFindBarMetrics.primaryText.withAlphaComponent(0.75)
            button.layer?.backgroundColor = on
                ? NSColor.white.withAlphaComponent(0.16).cgColor
                : NSColor.clear.cgColor
            if underline {
                let title = NSMutableAttributedString(attributedString: wholeWordAttributedTitle)
                title.addAttribute(.foregroundColor, value: color, range: NSRange(location: 0, length: title.length))
                button.attributedTitle = title
            } else {
                button.contentTintColor = color
            }
        }
        styleInline(matchCaseButton, on: matchCaseButton.state == .on)
        styleInline(wholeWordButton, on: wholeWordButton.state == .on, underline: true)
        styleInline(regexButton, on: regexButton.state == .on)
        styleInline(preserveCaseButton, on: preserveCaseButton.state == .on)
        let selOn = selectionButton.state == .on
        selectionButton.layer?.backgroundColor = selOn
            ? NSColor(calibratedRed: 0, green: 0.48, blue: 0.8, alpha: 0.35).cgColor
            : NSColor.clear.cgColor
    }

    @objc private func findBarFocusChanged() {
        let findFocused = findField.currentEditor() != nil || container.window?.firstResponder === findField
        let replaceFocused = replaceField.currentEditor() != nil || container.window?.firstResponder === replaceField
        findCluster?.setFocused(findFocused)
        replaceCluster?.setFocused(replaceFocused)
    }

    // MARK: - Actions

    @objc private func hideAction() { hide() }

    @objc private func toggleReplace() {
        replaceExpanded.toggle()
        replaceRow?.isHidden = !replaceExpanded
        updateExpandButtonSymbol()
        syncFindBandHeight()
    }

    @objc private func toggleMatchCase() {
        options.matchCase = matchCaseButton.state == .on
        refreshToggleChrome()
        refreshMatches(selectFirst: true)
    }

    @objc private func toggleWholeWord() {
        options.wholeWord = wholeWordButton.state == .on
        refreshToggleChrome()
        refreshMatches(selectFirst: true)
    }

    @objc private func toggleRegex() {
        options.useRegex = regexButton.state == .on
        refreshToggleChrome()
        refreshMatches(selectFirst: true)
    }

    @objc private func toggleSelection() {
        options.findInSelection = selectionButton.state == .on
        if options.findInSelection, let textView {
            pinnedSelectionRanges = textView.selectedRanges
                .compactMap { $0 as? NSRange }
                .filter { $0.length > 0 }
        } else {
            pinnedSelectionRanges = []
        }
        refreshToggleChrome()
        refreshMatches(selectFirst: true)
    }

    @objc private func togglePreserveCase() {
        options.preserveCase = preserveCaseButton.state == .on
        refreshToggleChrome()
    }

    @objc private func findFieldAction() {
        pushHistory(findField.stringValue)
        refreshMatches(selectFirst: true)
    }

    @objc private func goNext() {
        guard !matches.isEmpty else { return }
        activeIndex = (activeIndex + 1) % matches.count
        revealActive()
        updateResultLabel()
    }

    @objc private func goPrev() {
        guard !matches.isEmpty else { return }
        activeIndex = activeIndex == 0 ? matches.count - 1 : activeIndex - 1
        revealActive()
        updateResultLabel()
    }

    @objc private func replaceOne() {
        guard let textView, matches.indices.contains(activeIndex) else { return }
        let match = matches[activeIndex]
        let ns = textView.string as NSString
        let replacement = EditorFindEngine.regexReplacement(
            template: replaceField.stringValue,
            match: match,
            in: textView.string,
            useRegex: options.useRegex,
            preserveCase: options.preserveCase
        )
        if textView.shouldChangeText(in: match.range, replacementString: replacement) {
            if options.findInSelection, !pinnedSelectionRanges.isEmpty {
                pinnedSelectionRanges = EditorFindEngine.adjustSelectionRanges(
                    pinnedSelectionRanges,
                    forReplacementAt: match.range,
                    replacementLength: (replacement as NSString).length
                )
            }
            textView.replaceCharacters(in: match.range, with: replacement)
            textView.didChangeText()
        }
        refreshMatches(selectFirst: false)
    }

    @objc private func replaceAll() {
        guard let textView, !matches.isEmpty else { return }
        // Replace from end to start so ranges stay valid.
        let ns = textView.string as NSString
        var text = textView.string
        for match in matches.reversed() {
            let replacement = EditorFindEngine.regexReplacement(
                template: replaceField.stringValue,
                match: match,
                in: text,
                useRegex: options.useRegex,
                preserveCase: options.preserveCase
            )
            if options.findInSelection, !pinnedSelectionRanges.isEmpty {
                pinnedSelectionRanges = EditorFindEngine.adjustSelectionRanges(
                    pinnedSelectionRanges,
                    forReplacementAt: match.range,
                    replacementLength: (replacement as NSString).length
                )
            }
            text = (text as NSString).replacingCharacters(in: match.range, with: replacement)
        }
        _ = ns
        textView.setPlainText(text)
        textView.didChangeText()
        // Keep find-in-selection scopes only if still meaningful; recompute.
        refreshMatches(selectFirst: true)
    }

    // MARK: - Matching

    func refreshMatches(selectFirst: Bool) {
        guard let textView else { return }
        var opts = options
        var selections: [NSRange] = []
        if opts.findInSelection {
            if !pinnedSelectionRanges.isEmpty {
                selections = pinnedSelectionRanges
            } else {
                selections = textView.selectedRanges.compactMap { $0 as? NSRange }
            }
        }

        // 打开“选区内查找”但没有选区时：按全文搜并关闭开关。
        if opts.findInSelection && selections.allSatisfy({ $0.length == 0 }) {
            opts.findInSelection = false
            options.findInSelection = false
            selectionButton.state = .off
            pinnedSelectionRanges = []
            selections = []
            refreshToggleChrome()
        }

        matches = EditorFindEngine.findMatches(
            in: textView.string,
            query: findField.stringValue,
            options: opts,
            selectionRanges: selections
        )
        if selectFirst || activeIndex >= matches.count {
            activeIndex = matches.isEmpty ? 0 : min(activeIndex, matches.count - 1)
        }
        applyHighlights()
        if !matches.isEmpty {
            revealActive()
        }
        updateResultLabel()
    }

    private func updateResultLabel() {
        let queryEmpty = findField.stringValue.isEmpty
        if queryEmpty {
            resultLabel.stringValue = ""
            resultLabel.textColor = EditorFindBarMetrics.mutedText
            return
        }
        if matches.isEmpty {
            resultLabel.stringValue = "No results"
            resultLabel.textColor = EditorFindBarMetrics.errorText
        } else {
            resultLabel.stringValue = "\(activeIndex + 1) of \(matches.count)"
            resultLabel.textColor = EditorFindBarMetrics.mutedText
        }
    }

    private func applyHighlights() {
        guard let textView else { return }
        let currentIndex = activeIndex
        textView.applyThemeAttributesToCurrentText()
        guard let storage = textView.textStorage else { return }
        storage.beginEditing()
        for (idx, match) in matches.enumerated() {
            let color = idx == currentIndex
                ? JSONTextView.activeSearchMatchColor
                : JSONTextView.searchMatchColor
            storage.addAttribute(.backgroundColor, value: color, range: match.range)
        }
        storage.endEditing()
        textView.needsDisplay = true
    }

    private func clearHighlights() {
        textView?.applyThemeAttributesToCurrentText()
    }

    /// 查找/替换输入框持焦时，不要用整段选区盖住当前命中（与 uTools `keepSearchFocus` 一致）。
    private func findBarHoldsKeyboardFocus() -> Bool {
        guard let window = container.window else { return false }
        let responder = window.firstResponder
        if responder === findField || responder === replaceField { return true }
        if let editor = findField.currentEditor(), responder === editor { return true }
        if let editor = replaceField.currentEditor(), responder === editor { return true }
        return false
    }

    private func revealActive() {
        guard let textView, matches.indices.contains(activeIndex) else { return }
        let matchRange = matches[activeIndex].range
        textView.scrollRangeToVisible(matchRange)
        if findBarHoldsKeyboardFocus() {
            textView.setSelectedRange(NSRange(location: matchRange.location, length: 0))
        } else {
            textView.setSelectedRange(matchRange)
        }
        applyHighlights()
    }

    // MARK: - History / keys

    private func pushHistory(_ query: String) {
        findHistoryStore.push(query)
    }

    private func handleKey(_ event: NSEvent) -> NSEvent? {
        guard isVisible, let window = container.window, window.firstResponder is NSTextView || window.firstResponder is NSTextField || window.firstResponder === findField.currentEditor() || window.firstResponder === replaceField.currentEditor() || window.firstResponder === findField || window.firstResponder === replaceField else {
            return event
        }

        // Only steal keys while find/replace field is editing.
        let editingFind = window.firstResponder === findField.currentEditor() || window.firstResponder === findField
        let editingReplace = window.firstResponder === replaceField.currentEditor() || window.firstResponder === replaceField
        guard editingFind || editingReplace else { return event }

        if event.keyCode == 53 { // Esc
            hide()
            return nil
        }

        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if flags.contains(.command), flags.contains(.option) {
            switch event.charactersIgnoringModifiers {
            case "c", "C":
                matchCaseButton.state = matchCaseButton.state == .on ? .off : .on
                toggleMatchCase()
                return nil
            case "w", "W":
                wholeWordButton.state = wholeWordButton.state == .on ? .off : .on
                toggleWholeWord()
                return nil
            case "r", "R":
                regexButton.state = regexButton.state == .on ? .off : .on
                toggleRegex()
                return nil
            case "p", "P":
                preserveCaseButton.state = preserveCaseButton.state == .on ? .off : .on
                togglePreserveCase()
                return nil
            default: break
            }
        }

        if editingFind {
            if event.keyCode == 126 { // up
                stepHistory(-1); return nil
            }
            if event.keyCode == 125 { // down
                stepHistory(1); return nil
            }
        }

        if event.keyCode == 36 { // Return
            if flags.contains(.shift) {
                if editingFind { pushHistory(findField.stringValue) }
                goPrev(); return nil
            }
            if flags.contains(.command), editingReplace {
                replaceAll(); return nil
            }
            if editingReplace {
                replaceOne(); return nil
            }
            if editingFind { pushHistory(findField.stringValue) }
            goNext(); return nil
        }
        return event
    }

    private func stepHistory(_ delta: Int) {
        let next = findHistoryStore.step(delta: delta, currentValue: findField.stringValue)
        findField.stringValue = next
        refreshMatches(selectFirst: true)
    }

    func controlTextDidChange(_ obj: Notification) {
        guard obj.object as? NSTextField === findField else { return }
        refreshMatches(selectFirst: true)
    }
}
