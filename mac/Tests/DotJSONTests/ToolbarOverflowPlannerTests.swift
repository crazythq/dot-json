import Foundation
import Testing
@testable import DotJSON

struct ToolbarOverflowPlannerTests {
    @Test func wideBudgetKeepsAllVisible() {
        let plan = ToolbarOverflowPlanner.plan(availableWidth: 900, showsText: true)
        #expect(plan.visible == ToolbarActionID.allCases)
        #expect(plan.overflow.isEmpty)
        #expect(!plan.needsOverflowButton)
    }

    @Test func narrowIconModeMovesTrailingIntoOverflowPreservingOrder() {
        // 8 * 28 + 7 * 6 = 266；再加 » 不够时从尾部收起。
        let plan = ToolbarOverflowPlanner.plan(availableWidth: 200, showsText: false)
        #expect(!plan.overflow.isEmpty)
        #expect(plan.needsOverflowButton)
        #expect(Set(plan.visible).isDisjoint(with: Set(plan.overflow)))
        #expect(Set(plan.visible).union(Set(plan.overflow)) == Set(ToolbarActionID.allCases))
        // 溢出段保持原左到右相对顺序
        let all = ToolbarActionID.allCases
        let expectedOverflow = Array(all.suffix(plan.overflow.count))
        #expect(plan.overflow == expectedOverflow)
        #expect(plan.visible == Array(all.prefix(plan.visible.count)))
    }

    @Test func stripBudgetSubtractsChromeReserve() {
        #expect(ToolbarOverflowPlanner.stripBudget(windowWidth: 500) == 300)
        #expect(ToolbarOverflowPlanner.stripBudget(windowWidth: 100) == ToolbarOverflowPlanner.overflowButtonWidth + ToolbarOverflowPlanner.defaultSpacing)
    }

    @Test func textModeEstimatedWidthsAreLargerThanIconOnly() {
        for id in ToolbarActionID.allCases {
            #expect(
                ToolbarOverflowPlanner.estimatedWidth(for: id, showsText: true)
                    > ToolbarOverflowPlanner.estimatedWidth(for: id, showsText: false)
            )
        }
    }
}
