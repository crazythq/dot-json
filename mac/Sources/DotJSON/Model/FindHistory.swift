import Foundation

/// VS Code 风格查找历史（与 uTools `DotJSONFindHistory` 对齐，可单测）。
struct FindHistory: Sendable {
    private let maxSize: Int
    private(set) var items: [String] = []
    /// `nil` 表示正在编辑草稿，不在历史游标上。
    private(set) var cursor: Int? = nil
    private var draft: String = ""

    init(maxSize: Int = 30) {
        self.maxSize = max(1, maxSize)
    }

    /// 记下非空查找词；重复词移到末尾。
    mutating func push(_ query: String) {
        let q = query
        guard !q.isEmpty else { return }
        items.removeAll { $0 == q }
        items.append(q)
        if items.count > maxSize {
            items.removeFirst(items.count - maxSize)
        }
        cursor = nil
        draft = ""
    }

    /// - Parameter delta: `-1` 更早，`+1` 更新。
    /// - Parameter currentValue: 当前输入框内容（进入历史前保存为草稿）。
    /// - Returns: 应写入输入框的字符串。
    mutating func step(delta: Int, currentValue: String) -> String {
        guard !items.isEmpty else { return currentValue }
        if cursor == nil {
            draft = currentValue
            cursor = delta < 0 ? items.count - 1 : 0
        } else if let current = cursor {
            let next = current + delta
            if next < 0 {
                cursor = 0
            } else if next >= items.count {
                cursor = nil
                return draft
            } else {
                cursor = next
            }
        }
        return items[cursor!]
    }
}
