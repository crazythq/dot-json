import Testing
@testable import DotJSON

struct FindHistoryTests {
    @Test func pushDedupesAndCaps() {
        var h = FindHistory(maxSize: 3)
        h.push("")
        #expect(h.items.isEmpty)
        h.push("a")
        h.push("b")
        h.push("a")
        #expect(h.items == ["b", "a"])
        h.push("c")
        h.push("d")
        #expect(h.items == ["a", "c", "d"])
    }

    @Test func arrowUpDownMatchesVSCodeStyle() {
        var h = FindHistory(maxSize: 10)
        h.push("a")
        h.push("c")
        h.push("d")
        #expect(h.step(delta: -1, currentValue: "draft") == "d")
        #expect(h.step(delta: -1, currentValue: "d") == "c")
        #expect(h.step(delta: -1, currentValue: "c") == "a")
        #expect(h.step(delta: -1, currentValue: "a") == "a")
        #expect(h.step(delta: 1, currentValue: "a") == "c")
        #expect(h.step(delta: 1, currentValue: "c") == "d")
        #expect(h.step(delta: 1, currentValue: "d") == "draft")
        #expect(h.cursor == nil)
    }
}
