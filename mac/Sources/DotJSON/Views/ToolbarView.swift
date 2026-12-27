import SwiftUI
import AppKit
import DotJSONCore

enum ToolbarMetrics {
    static let searchFieldWidth: CGFloat = 140
    static let controlSpacing: CGFloat = 6
    static let symbolPointSize: CGFloat = 14
    static let captionPointSize: CGFloat = 11
    static let verticalIconTitleSpacing: CGFloat = 2
    static let verticalHorizontalPadding: CGFloat = 8
    static let verticalVerticalPadding: CGFloat = 4
    static let verticalButtonMinHeight: CGFloat = 38
    static let iconOnlyPadding: CGFloat = 6
    static let iconOnlyHitSize: CGFloat = 28
    static let actionCornerRadius: CGFloat = 6
    static let menuChevronPointSize: CGFloat = 7
    /// Below this content width, hide icon captions before relying on toolbar overflow.
    static let hideTextBelowWidth: CGFloat = 780
}

/// 八个操作收在同一 `ToolbarItem` 里，由自定义条决定可见/»；避免系统 » 接管。
struct ToolbarView: View {
    /// Main editor width; used to hide captions and drive custom overflow.
    var windowWidth: CGFloat = .greatestFiniteMagnitude

    @Environment(WorkspaceViewModel.self) private var workspace
    @AppStorage("toolbarShowsText") private var toolbarShowsText: Bool = true

    private var showsToolbarText: Bool {
        toolbarShowsText && windowWidth >= ToolbarMetrics.hideTextBelowWidth
    }

    var body: some View {
        ToolbarActionStrip(
                windowWidth: windowWidth,
                showsToolbarText: showsToolbarText,
                toolbarShowsText: $toolbarShowsText,
                onFormat: { workspace.activeDocument?.format() },
                onMinify: { workspace.activeDocument?.minify() },
                convertEntries: convertEntries,
                onClear: { workspace.activeDocument?.clear() },
                onPaste: { pasteFromClipboard() },
                onCopy: { copyToClipboard() },
                onImport: { importDocument() },
                exportEntries: exportEntries
        )
    }

    private var convertEntries: [ToolbarMenuEntry] {
        [
            ToolbarMenuEntry(
                title: String(localized: "toolbar.convert.toJSON", bundle: DotJSONResourceBundle.bundle)
            ) {
                workspace.activeDocument?.toStandardJSON()
            },
            ToolbarMenuEntry(
                title: String(localized: "toolbar.convert.toPython", bundle: DotJSONResourceBundle.bundle)
            ) {
                workspace.activeDocument?.toPythonLiteral()
            },
            ToolbarMenuEntry(
                title: String(localized: "toolbar.convert.toXML", bundle: DotJSONResourceBundle.bundle)
            ) {
                guard let doc = workspace.activeDocument else { return }
                do {
                    let text = try doc.serializedXML()
                    workspace.openConvertedTab(from: doc, formatLabel: "XML", text: text)
                } catch {
                    doc.reportFileError(error)
                }
            },
            ToolbarMenuEntry(
                title: String(localized: "toolbar.convert.toYAML", bundle: DotJSONResourceBundle.bundle)
            ) {
                guard let doc = workspace.activeDocument else { return }
                do {
                    let text = try doc.serializedYAML()
                    workspace.openConvertedTab(from: doc, formatLabel: "YAML", text: text)
                } catch {
                    doc.reportFileError(error)
                }
            },
            ToolbarMenuEntry(
                title: String(localized: "toolbar.convert.toTOML", bundle: DotJSONResourceBundle.bundle)
            ) {
                guard let doc = workspace.activeDocument else { return }
                do {
                    let text = try doc.serializedTOML()
                    workspace.openConvertedTab(from: doc, formatLabel: "TOML", text: text)
                } catch {
                    doc.reportFileError(error)
                }
            },
        ]
    }

    private var exportEntries: [ToolbarMenuEntry] {
        [
            ToolbarMenuEntry(title: "Export Formatted JSON") {
                export(format: .formatted)
            },
            ToolbarMenuEntry(title: "Export Minified JSON") {
                export(format: .minified)
            },
        ]
    }

    private func pasteFromClipboard() {
        guard let text = NSPasteboard.general.string(forType: .string), !text.isEmpty else { return }
        workspace.activeDocument?.pasteAndFormat(text)
    }

    private func copyToClipboard() {
        guard let doc = workspace.activeDocument else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(doc.rawText, forType: .string)
    }

    private func importDocument() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json, .plainText]
        panel.allowsOtherFileTypes = true
        panel.allowsMultipleSelection = true
        panel.begin { response in
            guard response == .OK, let ws = WorkspaceViewModel.shared else { return }
            ws.openDocuments(panel.urls)
        }
    }

    private func export(format: EditorViewModel.ExportFormat) {
        guard let doc = workspace.activeDocument else { return }
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.json]
        let title = doc.documentTitle
        panel.nameFieldStringValue = title.lowercased().hasSuffix(".json")
            ? title
            : "\(title).json"
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            do {
                try doc.export(to: url, format: format)
            } catch {
                doc.reportFileError(error)
            }
        }
    }
}

/// 自定义操作条：可见按钮 + 可选 » 溢出面板（同套悬停/按下样式）。
struct ToolbarActionStrip: View {
    let windowWidth: CGFloat
    let showsToolbarText: Bool
    @Binding var toolbarShowsText: Bool
    let onFormat: () -> Void
    let onMinify: () -> Void
    let convertEntries: [ToolbarMenuEntry]
    let onClear: () -> Void
    let onPaste: () -> Void
    let onCopy: () -> Void
    let onImport: () -> Void
    let exportEntries: [ToolbarMenuEntry]

    @State private var overflowPresented = false

    private var plan: ToolbarOverflowPlan {
        ToolbarOverflowPlanner.plan(
            availableWidth: ToolbarOverflowPlanner.stripBudget(windowWidth: windowWidth),
            showsText: showsToolbarText,
            spacing: ToolbarMetrics.controlSpacing,
            overflowButtonWidth: ToolbarOverflowPlanner.overflowButtonWidth
        )
    }

    var body: some View {
        HStack(spacing: ToolbarMetrics.controlSpacing) {
            ForEach(plan.visible, id: \.self) { action in
                actionView(action)
            }
            if plan.needsOverflowButton {
                overflowButton
            }
        }
        // ⇧⌘V 始终挂在条上，Paste 进 » 后快捷键不丢。
        .background(alignment: .leading) {
            Button(action: onPaste) { EmptyView() }
                .keyboardShortcut("v", modifiers: [.command, .shift])
                .frame(width: 0, height: 0)
                .opacity(0)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
        .fixedSize(horizontal: true, vertical: false)
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private var overflowButton: some View {
        Button {
            overflowPresented.toggle()
        } label: {
            Text("»")
                .font(.system(size: 16, weight: .semibold))
                .frame(
                    width: ToolbarMetrics.iconOnlyHitSize,
                    height: showsToolbarText
                        ? ToolbarMetrics.verticalButtonMinHeight
                        : ToolbarMetrics.iconOnlyHitSize
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(ToolbarActionButtonStyle())
        .help("More actions")
        .accessibilityLabel("More actions")
        .popover(isPresented: $overflowPresented, arrowEdge: .bottom) {
            VStack(alignment: .leading, spacing: ToolbarMetrics.controlSpacing) {
                ForEach(plan.overflow, id: \.self) { action in
                    actionView(action)
                }
            }
            .padding(8)
        }
    }

    @ViewBuilder
    private func actionView(_ action: ToolbarActionID) -> some View {
        switch action {
        case .format:
            toolbarActionButton("Format", systemImage: "text.alignleft", action: onFormat)
                .help("Format JSON")
        case .minify:
            toolbarActionButton("Minify", systemImage: "text.aligncenter", action: onMinify)
                .help("Minify JSON")
        case .convert:
            toolbarVerticalMenuButton(
                title: String(localized: "toolbar.convert", bundle: DotJSONResourceBundle.bundle),
                systemImage: "arrow.left.arrow.right",
                help: String(localized: "toolbar.convert.help", bundle: DotJSONResourceBundle.bundle),
                entries: convertEntries
            )
        case .clear:
            toolbarActionButton("Clear", systemImage: "trash", action: onClear)
                .help("Clear content")
        case .paste:
            toolbarActionButton("Paste", systemImage: "doc.on.clipboard", action: onPaste)
                .help("Paste and format")
        case .copy:
            toolbarActionButton("Copy", systemImage: "doc.on.doc", action: onCopy)
                .help("Copy to clipboard")
        case .importFile:
            toolbarActionButton("Import", systemImage: "square.and.arrow.down", action: onImport)
                .help("Import JSON file")
        case .export:
            toolbarVerticalMenuButton(
                title: "Export",
                systemImage: "square.and.arrow.up",
                help: "Export JSON",
                entries: exportEntries
            )
        }
    }

    private func toolbarActionButton(
        _ title: String,
        systemImage: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            toolbarActionLabel(title, systemImage: systemImage)
        }
        .buttonStyle(ToolbarActionButtonStyle())
        .accessibilityLabel(title)
    }

    private func toolbarActionLabel(_ title: String, systemImage: String) -> some View {
        Label(title, systemImage: systemImage)
            .labelStyle(ToolbarActionLabelStyle(showsText: showsToolbarText))
            .contentShape(Rectangle())
            .contextMenu {
                Toggle("Show Text", isOn: $toolbarShowsText)
            }
    }

    private func toolbarVerticalMenuButton(
        title: String,
        systemImage: String,
        help: String,
        entries: [ToolbarMenuEntry]
    ) -> some View {
        ToolbarHybridMenuButton(
            title: title,
            systemImage: systemImage,
            showsText: showsToolbarText,
            help: help,
            entries: entries,
            toolbarShowsText: $toolbarShowsText
        )
        .help(help)
        .accessibilityLabel(title)
    }
}

struct ToolbarMenuEntry {
    let title: String
    let action: () -> Void

    init(title: String, action: @escaping () -> Void) {
        self.title = title
        self.action = action
    }
}

/// Visible vertical chrome via AppKit host + `NSMenu`；不再依赖系统 » 的隐藏 SwiftUI Menu。
struct ToolbarHybridMenuButton: View {
    let title: String
    let systemImage: String
    let showsText: Bool
    let help: String
    let entries: [ToolbarMenuEntry]
    @Binding var toolbarShowsText: Bool

    var body: some View {
        ToolbarVerticalMenuHost(
            title: title,
            systemImage: systemImage,
            showsText: showsText,
            help: help,
            entries: entries,
            toolbarShowsText: $toolbarShowsText
        )
        .fixedSize()
        .accessibilityLabel(title)
    }
}

struct ToolbarVerticalMenuHost: NSViewRepresentable {
    let title: String
    let systemImage: String
    let showsText: Bool
    let help: String
    let entries: [ToolbarMenuEntry]
    @Binding var toolbarShowsText: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeNSView(context: Context) -> ToolbarVerticalMenuHostView {
        let view = ToolbarVerticalMenuHostView()
        view.coordinator = context.coordinator
        return view
    }

    func updateNSView(_ nsView: ToolbarVerticalMenuHostView, context: Context) {
        context.coordinator.entries = entries
        nsView.coordinator = context.coordinator
        nsView.updateLabel(
            ToolbarVerticalMenuButtonLabel(
                title: title,
                systemImage: systemImage,
                showsText: showsText,
                toolbarShowsText: $toolbarShowsText
            )
        )
        nsView.toolTip = help
        nsView.setAccessibilityLabel(title)
        nsView.setAccessibilityHelp(help)
    }

    @MainActor
    final class Coordinator: NSObject {
        var entries: [ToolbarMenuEntry] = []

        @objc func performMenuAction(_ sender: NSMenuItem) {
            let index = sender.tag
            guard entries.indices.contains(index) else { return }
            entries[index].action()
        }

        func makeMenu() -> NSMenu {
            let menu = NSMenu()
            for (index, entry) in entries.enumerated() {
                let item = NSMenuItem(
                    title: entry.title,
                    action: #selector(performMenuAction(_:)),
                    keyEquivalent: ""
                )
                item.target = self
                item.tag = index
                menu.addItem(item)
            }
            return menu
        }
    }
}

struct ToolbarVerticalMenuButtonLabel: View {
    let title: String
    let systemImage: String
    let showsText: Bool
    var isPressed: Bool = false
    var isHovered: Bool = false
    @Binding var toolbarShowsText: Bool

    var body: some View {
        Group {
            if showsText {
                VStack(spacing: ToolbarMetrics.verticalIconTitleSpacing) {
                    Image(systemName: systemImage)
                        .font(.system(size: ToolbarMetrics.symbolPointSize))
                        .frame(maxWidth: .infinity, alignment: .center)
                    HStack(spacing: 2) {
                        Text(title)
                            .font(.system(size: ToolbarMetrics.captionPointSize))
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.system(size: ToolbarMetrics.menuChevronPointSize, weight: .semibold))
                    }
                    .frame(maxWidth: .infinity, alignment: .center)
                }
                .padding(.horizontal, ToolbarMetrics.verticalHorizontalPadding)
                .padding(.vertical, ToolbarMetrics.verticalVerticalPadding)
                .frame(minHeight: ToolbarMetrics.verticalButtonMinHeight)
            } else {
                Image(systemName: systemImage)
                    .font(.system(size: ToolbarMetrics.symbolPointSize))
                    .padding(ToolbarMetrics.iconOnlyPadding)
                    .frame(
                        width: ToolbarMetrics.iconOnlyHitSize,
                        height: ToolbarMetrics.iconOnlyHitSize
                    )
            }
        }
        .foregroundStyle(.primary)
        .toolbarActionChrome(isPressed: isPressed, isHovered: isHovered)
        .contentShape(Rectangle())
        .contextMenu {
            Toggle("Show Text", isOn: $toolbarShowsText)
        }
    }
}

final class ToolbarVerticalMenuHostView: NSView {
    weak var coordinator: ToolbarVerticalMenuHost.Coordinator?
    private var hostingView: NSHostingView<ToolbarVerticalMenuButtonLabel>?
    private var baseLabel: ToolbarVerticalMenuButtonLabel?
    private var isHovered = false
    private var isPressed = false

    override var isFlipped: Bool { true }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        for area in trackingAreas { removeTrackingArea(area) }
        let options: NSTrackingArea.Options = [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect]
        addTrackingArea(NSTrackingArea(rect: bounds, options: options, owner: self, userInfo: nil))
    }

    func updateLabel(_ label: ToolbarVerticalMenuButtonLabel) {
        baseLabel = label
        applyChrome()
        if hostingView == nil {
            let hostingView = NSHostingView(rootView: stampedLabel())
            hostingView.translatesAutoresizingMaskIntoConstraints = false
            addSubview(hostingView)
            NSLayoutConstraint.activate([
                hostingView.leadingAnchor.constraint(equalTo: leadingAnchor),
                hostingView.trailingAnchor.constraint(equalTo: trailingAnchor),
                hostingView.topAnchor.constraint(equalTo: topAnchor),
                hostingView.bottomAnchor.constraint(equalTo: bottomAnchor),
            ])
            self.hostingView = hostingView
        }
        invalidateIntrinsicContentSize()
    }

    private func stampedLabel() -> ToolbarVerticalMenuButtonLabel {
        guard var label = baseLabel else {
            return ToolbarVerticalMenuButtonLabel(
                title: "",
                systemImage: "questionmark",
                showsText: false,
                toolbarShowsText: .constant(false)
            )
        }
        label.isPressed = isPressed
        label.isHovered = isHovered
        return label
    }

    private func applyChrome() {
        hostingView?.rootView = stampedLabel()
    }

    override func mouseEntered(with event: NSEvent) {
        isHovered = true
        applyChrome()
    }

    override func mouseExited(with event: NSEvent) {
        isHovered = false
        isPressed = false
        applyChrome()
    }

    override var intrinsicContentSize: NSSize {
        hostingView?.fittingSize ?? NSSize(width: 44, height: ToolbarMetrics.verticalButtonMinHeight)
    }

    override func mouseDown(with event: NSEvent) {
        guard event.type == .leftMouseDown, let coordinator else { return }
        isPressed = true
        applyChrome()
        let menu = coordinator.makeMenu()
        // Flipped: y=0 top → anchor menu under the button.
        let location = NSPoint(x: bounds.minX, y: bounds.maxY)
        menu.popUp(positioning: nil, at: location, in: self)
        isPressed = false
        applyChrome()
    }
}

/// Icon above caption (wide) or padded icon-only (half-fold).
private struct ToolbarActionLabelStyle: LabelStyle {
    let showsText: Bool
    var showsMenuChevron: Bool = false

    func makeBody(configuration: Configuration) -> some View {
        Group {
            if showsText {
                VStack(spacing: ToolbarMetrics.verticalIconTitleSpacing) {
                    configuration.icon
                        .font(.system(size: ToolbarMetrics.symbolPointSize))
                        .frame(maxWidth: .infinity, alignment: .center)

                    HStack(spacing: 2) {
                        configuration.title
                            .font(.system(size: ToolbarMetrics.captionPointSize))
                            .lineLimit(1)
                        if showsMenuChevron {
                            Image(systemName: "chevron.down")
                                .font(.system(size: ToolbarMetrics.menuChevronPointSize, weight: .semibold))
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .center)
                }
                .padding(.horizontal, ToolbarMetrics.verticalHorizontalPadding)
                .padding(.vertical, ToolbarMetrics.verticalVerticalPadding)
                .frame(minHeight: ToolbarMetrics.verticalButtonMinHeight)
            } else {
                configuration.icon
                    .font(.system(size: ToolbarMetrics.symbolPointSize))
                    .padding(ToolbarMetrics.iconOnlyPadding)
                    .frame(
                        width: ToolbarMetrics.iconOnlyHitSize,
                        height: ToolbarMetrics.iconOnlyHitSize
                    )
            }
        }
        .foregroundStyle(.primary)
    }
}

extension View {
    func toolbarActionChrome(isPressed: Bool = false, isHovered: Bool = false) -> some View {
        let fillOpacity: Double
        if isPressed {
            fillOpacity = 0.18
        } else if isHovered {
            fillOpacity = 0.12
        } else {
            fillOpacity = 0.06
        }
        let strokeOpacity: Double = isPressed ? 0.35 : (isHovered ? 0.28 : 0.2)
        return background {
            RoundedRectangle(cornerRadius: ToolbarMetrics.actionCornerRadius, style: .continuous)
                .fill(Color.primary.opacity(fillOpacity))
        }
        .overlay {
            RoundedRectangle(cornerRadius: ToolbarMetrics.actionCornerRadius, style: .continuous)
                .strokeBorder(Color.primary.opacity(strokeOpacity), lineWidth: 0.5)
        }
    }
}

/// Rounded border wraps the full action label (icon + caption rows).
/// Hover highlight + pressed state for v1.1.8 toolbar actions.
struct ToolbarActionButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .modifier(ToolbarHoverChrome(isPressed: configuration.isPressed))
    }
}

/// Tracks hover separately so pressed and hovered paints differ.
struct ToolbarHoverChrome: ViewModifier {
    let isPressed: Bool
    @State private var isHovered = false

    func body(content: Content) -> some View {
        content
            .toolbarActionChrome(isPressed: isPressed, isHovered: isHovered)
            .onHover { isHovered = $0 }
    }
}
