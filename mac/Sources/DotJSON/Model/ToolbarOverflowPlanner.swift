import Foundation
import CoreGraphics

/// 顶部工具栏八个操作按钮的稳定身份（v1.1.8 自定义溢出用）。
enum ToolbarActionID: String, CaseIterable, Sendable, Equatable, Hashable {
    case format
    case minify
    case convert
    case clear
    case paste
    case copy
    case importFile
    case export
}

/// 一次布局结果：左侧可见，右侧进自定义 »。
struct ToolbarOverflowPlan: Equatable, Sendable {
    let visible: [ToolbarActionID]
    let overflow: [ToolbarActionID]

    var needsOverflowButton: Bool { !overflow.isEmpty }
}

/// 把「哪些可见、哪些进溢出」抽成纯函数，便于单测。
enum ToolbarOverflowPlanner {
    /// 与 `ToolbarMetrics.controlSpacing` 对齐。
    static let defaultSpacing: CGFloat = 6
    /// 自定义 » 按钮在 icon-only 下的占位宽度。
    static let overflowButtonWidth: CGFloat = 28
    /// 从窗口内容宽度里预留标题区/交通灯，避免条带自估过宽。
    /// 标题在左侧，操作条在右侧。实测窗口约 520 宽时，八个图标按钮仍按 window-200 估算为放得下，系统却把整组收进 »。预留加大到 300，让自定义 » 先出现。
    static let windowChromeReserve: CGFloat = 300

    /// 有标题时各按钮估算宽度（含内边距）；与竖排标签视觉接近即可。
    static func estimatedWidth(for action: ToolbarActionID, showsText: Bool) -> CGFloat {
        if !showsText { return 28 }
        switch action {
        case .format: return 56
        case .minify: return 56
        case .convert: return 72
        case .clear: return 52
        case .paste: return 52
        case .copy: return 52
        case .importFile: return 56
        case .export: return 64
        }
    }

    /// 工具条可用宽度预算（不会超过窗口宽）。
    static func stripBudget(windowWidth: CGFloat) -> CGFloat {
        max(overflowButtonWidth + defaultSpacing, windowWidth - windowChromeReserve)
    }

    /// - Parameters:
    ///   - availableWidth: 整条操作区可用宽度（含将来的 »）。
    ///   - showsText: 是否显示按钮标题。
    ///   - spacing: 按钮间距。
    ///   - overflowButtonWidth: » 按钮宽度；无溢出时不计入。
    static func plan(
        availableWidth: CGFloat,
        showsText: Bool,
        spacing: CGFloat = defaultSpacing,
        overflowButtonWidth: CGFloat = Self.overflowButtonWidth
    ) -> ToolbarOverflowPlan {
        let all = Array(ToolbarActionID.allCases)
        if width(of: all, showsText: showsText, spacing: spacing) <= availableWidth {
            return ToolbarOverflowPlan(visible: all, overflow: [])
        }

        var visible = all
        var overflow: [ToolbarActionID] = []
        while !visible.isEmpty {
            let total = width(of: visible, showsText: showsText, spacing: spacing)
                + spacing
                + overflowButtonWidth
            if total <= availableWidth {
                return ToolbarOverflowPlan(visible: visible, overflow: overflow)
            }
            let moved = visible.removeLast()
            overflow.insert(moved, at: 0)
        }
        return ToolbarOverflowPlan(visible: [], overflow: overflow)
    }

    private static func width(
        of actions: [ToolbarActionID],
        showsText: Bool,
        spacing: CGFloat
    ) -> CGFloat {
        guard !actions.isEmpty else { return 0 }
        let buttons = actions.reduce(CGFloat(0)) { partial, id in
            partial + estimatedWidth(for: id, showsText: showsText)
        }
        return buttons + spacing * CGFloat(actions.count - 1)
    }
}
