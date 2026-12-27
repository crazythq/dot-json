import AppKit

/// VS Code-style find/replace bar floating above the editor (v1.1.8).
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
    private var heightConstraint: NSLayoutConstraint?

    func install(in host: NSView, textView: JSONTextView, positionedAbove sibling: NSView) {
        self.hostView = host
        self.textView = textView
        container.isHidden = true
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor(calibratedWhite: 0.18, alpha: 0.98).cgColor
        container.layer?.cornerRadius = 6
        container.layer?.zPosition = 1000
        container.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(container, positioned: .above, relativeTo: sibling)

        heightConstraint = container.heightAnchor.constraint(equalToConstant: 36)
        NSLayoutConstraint.activate([
            container.leadingAnchor.constraint(equalTo: host.leadingAnchor, constant: 48),
            container.trailingAnchor.constraint(equalTo: host.trailingAnchor, constant: -12),
            container.topAnchor.constraint(equalTo: host.topAnchor, constant: 8),
            heightConstraint!,
        ])

        buildUI()
    }

    func show() {
        isVisible = true
        container.isHidden = false
        refreshMatches(selectFirst: matches.isEmpty)
        hostView?.window?.makeFirstResponder(findField)
    }

    func hide() {
        isVisible = false
        container.isHidden = true
        clearHighlights()
        if let textView {
            hostView?.window?.makeFirstResponder(textView)
        }
    }

    func toggle() {
        if isVisible { hide() } else { show() }
    }

    // MARK: - UI

    private func buildUI() {
        configureToggle(toggleReplaceButton, title: "›", toolTip: nil)
        toggleReplaceButton.target = self
        toggleReplaceButton.action = #selector(toggleReplace)

        configureFindInput(findField)
        findField.placeholderString = "Find (↑↓ for history)"
        findField.delegate = self
        findField.target = self
        findField.action = #selector(findFieldAction)

        configureToggle(matchCaseButton, title: "Aa", toolTip: "Match Case (⌥⌘C)")
        matchCaseButton.action = #selector(toggleMatchCase)
        configureToggle(wholeWordButton, title: "ab", toolTip: "Match Whole Word (⌥⌘W)")
        wholeWordButton.action = #selector(toggleWholeWord)
        configureToggle(regexButton, title: ".*", toolTip: "Use Regular Expression (⌥⌘R)")
        regexButton.action = #selector(toggleRegex)

        resultLabel.font = .monospacedDigitSystemFont(ofSize: 11, weight: .regular)
        resultLabel.textColor = .secondaryLabelColor
        resultLabel.isEditable = false
        resultLabel.isBordered = false
        resultLabel.backgroundColor = .clear
        resultLabel.alignment = .right
        resultLabel.setContentHuggingPriority(.defaultHigh, for: .horizontal)

        configureIcon(prevButton, symbol: "chevron.up", toolTip: "Previous Match (⇧↩)")
        prevButton.action = #selector(goPrev)
        configureIcon(nextButton, symbol: "chevron.down", toolTip: "Next Match (↩)")
        nextButton.action = #selector(goNext)
        configureToggle(selectionButton, title: "≣", toolTip: "Find in Selection")
        selectionButton.action = #selector(toggleSelection)
        configureIcon(closeButton, symbol: "xmark", toolTip: "Close (Esc)")
        closeButton.action = #selector(hideAction)

        configureFindInput(replaceField)
        replaceField.placeholderString = "Replace"
        configureToggle(preserveCaseButton, title: "AB", toolTip: "Preserve Case (⌥⌘P)")
        preserveCaseButton.action = #selector(togglePreserveCase)
        configureIcon(replaceOneButton, symbol: "arrow.right.square", toolTip: "Replace (↩)")
        replaceOneButton.action = #selector(replaceOne)
        configureIcon(replaceAllButton, symbol: "arrow.right.to.line.compact", toolTip: "Replace All (⌘↩)")
        replaceAllButton.action = #selector(replaceAll)

        findField.setContentHuggingPriority(.defaultLow, for: .horizontal)
        findField.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let findRow = NSStackView(views: [
            toggleReplaceButton, findField, matchCaseButton, wholeWordButton, regexButton,
            resultLabel, prevButton, nextButton, selectionButton, closeButton,
        ])
        findRow.orientation = .horizontal
        findRow.spacing = 4
        findRow.alignment = .centerY
        findRow.distribution = .fill
        findRow.translatesAutoresizingMaskIntoConstraints = false

        let replaceRow = NSStackView(views: [
            NSView(), replaceField, preserveCaseButton, replaceOneButton, replaceAllButton,
        ])
        replaceRow.orientation = .horizontal
        replaceRow.spacing = 4
        replaceRow.alignment = .centerY
        replaceRow.translatesAutoresizingMaskIntoConstraints = false
        replaceRow.isHidden = true
        self.replaceRow = replaceRow

        let column = NSStackView(views: [findRow, replaceRow])
        column.orientation = .vertical
        column.spacing = 4
        column.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(column)
        NSLayoutConstraint.activate([
            column.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: 6),
            column.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -6),
            column.topAnchor.constraint(equalTo: container.topAnchor, constant: 4),
            column.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -4),
            findField.widthAnchor.constraint(greaterThanOrEqualToConstant: 160),
            replaceField.widthAnchor.constraint(greaterThanOrEqualToConstant: 160),
            resultLabel.widthAnchor.constraint(greaterThanOrEqualToConstant: 72),
        ])

        // Key monitors for Esc / Enter / Option-Command toggles while bar focused.
        NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            self?.handleKey(event) ?? event
        }
    }

    private func configureFindInput(_ field: NSTextField) {
        field.font = .systemFont(ofSize: 12)
        field.isBezeled = true
        field.bezelStyle = .roundedBezel
        field.isBordered = true
        field.drawsBackground = true
        field.backgroundColor = NSColor(hex: "#1e1e1e")
        field.textColor = NSColor(hex: "#d4d4d4")
        field.focusRingType = .default
    }

    private func configureToggle(_ button: NSButton, title: String, toolTip: String?) {
        button.title = title
        button.bezelStyle = .inline
        button.setButtonType(.toggle)
        button.isBordered = true
        button.font = .systemFont(ofSize: 11, weight: .medium)
        button.target = self
        button.toolTip = toolTip
        button.setContentHuggingPriority(.required, for: .horizontal)
    }

    private func configureIcon(_ button: NSButton, symbol: String, toolTip: String) {
        button.bezelStyle = .inline
        button.setButtonType(.momentaryPushIn)
        button.isBordered = true
        button.image = NSImage(systemSymbolName: symbol, accessibilityDescription: toolTip)
        button.imagePosition = .imageOnly
        button.target = self
        button.toolTip = toolTip
        button.setContentHuggingPriority(.required, for: .horizontal)
    }

    // MARK: - Actions

    @objc private func hideAction() { hide() }

    @objc private func toggleReplace() {
        replaceExpanded.toggle()
        replaceRow?.isHidden = !replaceExpanded
        toggleReplaceButton.title = replaceExpanded ? "˅" : "›"
        heightConstraint?.constant = replaceExpanded ? 68 : 36
        container.layoutSubtreeIfNeeded()
    }

    @objc private func toggleMatchCase() {
        options.matchCase = matchCaseButton.state == .on
        refreshMatches(selectFirst: true)
    }

    @objc private func toggleWholeWord() {
        options.wholeWord = wholeWordButton.state == .on
        refreshMatches(selectFirst: true)
    }

    @objc private func toggleRegex() {
        options.useRegex = regexButton.state == .on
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
        refreshMatches(selectFirst: true)
    }

    @objc private func togglePreserveCase() {
        options.preserveCase = preserveCaseButton.state == .on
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
        let original = ns.substring(with: match.range)
        var replacement = replaceField.stringValue
        if options.preserveCase {
            replacement = EditorFindEngine.preservedCaseReplacement(template: replacement, original: original)
        }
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
            let original = (text as NSString).substring(with: match.range)
            var replacement = replaceField.stringValue
            if options.preserveCase {
                replacement = EditorFindEngine.preservedCaseReplacement(template: replacement, original: original)
            }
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
            resultLabel.textColor = .secondaryLabelColor
            return
        }
        if matches.isEmpty {
            resultLabel.stringValue = "No results"
            resultLabel.textColor = NSColor(calibratedRed: 0.85, green: 0.35, blue: 0.35, alpha: 1)
        } else {
            resultLabel.stringValue = "\(activeIndex + 1) of \(matches.count)"
            resultLabel.textColor = .secondaryLabelColor
        }
    }

    private func applyHighlights() {
        guard let textView else { return }
        textView.applyThemeAttributesToCurrentText()
        guard let storage = textView.textStorage else { return }
        storage.beginEditing()
        for (idx, match) in matches.enumerated() {
            let color = idx == activeIndex ? JSONTextView.activeSearchMatchColor : JSONTextView.searchMatchColor
            storage.addAttribute(.backgroundColor, value: color, range: match.range)
        }
        storage.endEditing()
    }

    private func clearHighlights() {
        textView?.applyThemeAttributesToCurrentText()
    }

    private func revealActive() {
        guard let textView, matches.indices.contains(activeIndex) else { return }
        let range = matches[activeIndex].range
        textView.setSelectedRange(range)
        textView.scrollRangeToVisible(range)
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
                toggleMatchCase(); return nil
            case "w", "W":
                wholeWordButton.state = wholeWordButton.state == .on ? .off : .on
                toggleWholeWord(); return nil
            case "r", "R":
                regexButton.state = regexButton.state == .on ? .off : .on
                toggleRegex(); return nil
            case "p", "P":
                preserveCaseButton.state = preserveCaseButton.state == .on ? .off : .on
                togglePreserveCase(); return nil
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
