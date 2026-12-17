import DotJSONCore
import Foundation
import Testing
@testable import DotJSON

/// 工具栏布局的结构性回归测试。
struct ToolbarViewTests {
    private func toolbarSource() throws -> String {
        let sourceURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Sources/DotJSON/Views/ToolbarView.swift")
        return try String(contentsOf: sourceURL, encoding: .utf8)
    }

    @Test func toolbarDoesNotContainManualDivider() throws {
        let source = try toolbarSource()
        #expect(!source.contains("Divider()"))
    }

    @Test func toolbarDoesNotIncludeIndentPopUpButton() throws {
        let source = try toolbarSource()
        let popupURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Sources/DotJSON/Views/IndentPopUpButton.swift")

        #expect(!source.contains("IndentPopUpButton"))
        #expect(!FileManager.default.fileExists(atPath: popupURL.path))
    }

    @Test func allIndentOptionsHaveVisibleEnglishTitles() {
        for option in JSONFormatter.Indent.allCases {
            #expect(!option.label.isEmpty)
        }
    }

    @Test func allEightActionsUseToolbarActionHelpersWithoutControlGroup() throws {
        let source = try toolbarSource()

        #expect(source.contains("toolbarActionButton(\"Format\", systemImage: \"text.alignleft\", action: onFormat)"))
        #expect(source.contains("toolbarActionButton(\"Minify\", systemImage: \"text.aligncenter\", action: onMinify)"))
        #expect(source.contains("toolbarVerticalMenuButton("))
        #expect(source.contains("title: \"Export\""))
        #expect(source.contains("toolbarActionButton(\"Clear\", systemImage: \"trash\", action: onClear)"))
        #expect(source.contains("toolbarActionButton(\"Paste\", systemImage: \"doc.on.clipboard\", action: onPaste)"))
        #expect(source.contains("toolbarActionButton(\"Copy\", systemImage: \"doc.on.doc\", action: onCopy)"))
        #expect(source.contains("toolbarActionButton(\"Import\", systemImage: \"square.and.arrow.down\", action: onImport)"))
        #expect(source.contains("struct ToolbarActionStrip: View"))
        #expect(source.contains("ToolbarOverflowPlanner.plan("))
        #expect(!source.contains("ControlGroup"))
        #expect(!source.contains("ToolbarItemGroup"))
        #expect(!source.contains(".labelStyle(.titleAndIcon)"))
    }

    @Test func toolbarUsesVerticalIconAboveCaptionLayout() throws {
        let source = try toolbarSource()

        #expect(source.contains("private struct ToolbarActionLabelStyle: LabelStyle"))
        #expect(source.contains("VStack(spacing: ToolbarMetrics.verticalIconTitleSpacing)"))
        #expect(source.contains("static let captionPointSize: CGFloat = 11"))
        #expect(source.contains("static let verticalButtonMinHeight: CGFloat = 38"))
        #expect(source.contains("func toolbarActionChrome(isPressed: Bool = false, isHovered: Bool = false)"))
        #expect(source.contains("ToolbarHoverChrome"))
    }

    @Test func convertMenuOrdersStandardJSONBeforePythonThenXMLYAMLTOML() throws {
        let source = try toolbarSource()
        let json = source.range(of: "toolbar.convert.toJSON")
        let python = source.range(of: "toolbar.convert.toPython")
        let xml = source.range(of: "toolbar.convert.toXML")
        let yaml = source.range(of: "toolbar.convert.toYAML")
        let toml = source.range(of: "toolbar.convert.toTOML")
        #expect(json != nil && python != nil && xml != nil && yaml != nil && toml != nil)
        #expect(json!.lowerBound < python!.lowerBound)
        #expect(python!.lowerBound < xml!.lowerBound)
        #expect(xml!.lowerBound < yaml!.lowerBound)
        #expect(yaml!.lowerBound < toml!.lowerBound)
    }

    @Test func convertAndExportUseHybridVerticalMenuAndCustomOverflow() throws {
        let source = try toolbarSource()

        #expect(source.contains("struct ToolbarHybridMenuButton: View"))
        #expect(source.contains("ToolbarVerticalMenuHostView"))
        #expect(source.contains("struct ToolbarMenuEntry"))
        #expect(source.contains("bounds.maxY"))
        #expect(source.contains("Label(title, systemImage: systemImage)"))
        #expect(!source.contains("toolbarMenuActionLabel"))
        #expect(!source.contains(".menuStyle(.borderlessButton)"))
        #expect(source.contains("toolbarVerticalMenuButton("))
        #expect(source.contains("Text(\"»\")"))
        #expect(source.contains(".popover(isPresented: $overflowPresented"))
    }

    @Test func toolbarProvidesJSONImportAction() throws {
        let source = try toolbarSource()

        #expect(source.contains("private func importDocument()"))
        #expect(source.contains("ws.openDocuments(panel.urls)"))
    }

    @Test func toolbarNoLongerHostsSearch() throws {
        let source = try toolbarSource()
        #expect(!source.contains("ToolbarItem(placement: .principal)"))
    }

    @Test func toolbarMetricsStillPresent() throws {
        let source = try toolbarSource()

        #expect(source.contains("static let hideTextBelowWidth: CGFloat = 780"))
        #expect(source.contains("static let iconOnlyHitSize: CGFloat = 28"))
    }

    @Test func customOverflowKeepsActionsOutOfSystemOverflowMenu() throws {
        let source = try toolbarSource()

        #expect(source.contains("struct ToolbarActionStrip: View"))
        #expect(source.contains("ToolbarOverflowPlanner"))
        #expect(source.contains(".keyboardShortcut(\"v\", modifiers: [.command, .shift])"))
        #expect(source.contains("Toggle(\"Show Text\""))
        #expect(source.contains(".accessibilityLabel(title)"))
        #expect(source.contains("ToolbarHybridMenuButton"))
        #expect(source.contains("Text(\"»\")"))
        #expect(source.contains("allowsHitTesting(false)"))
    }

    @Test func contentViewPassesWindowWidthToToolbar() throws {
        let sourceURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Sources/DotJSON/Views/ContentView.swift")
        let source = try String(contentsOf: sourceURL, encoding: .utf8)

        #expect(source.contains("TitlebarToolbarInstaller(windowWidth: mainWindowContentWidth)"))
        #expect(source.contains("ToolbarView(windowWidth: windowWidth)"))
        #expect(!source.contains("ToolbarView(windowWidth: mainWindowContentWidth)"))
    }

    @Test func splitPanesAllowTenPointMinimumWidth() throws {
        let sourceURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Sources/DotJSON/Views/ContentView.swift")
        let source = try String(contentsOf: sourceURL, encoding: .utf8)

        #expect(source.contains(".frame(minWidth: 10)"))
    }
}

