import Testing
import DotJSONCore

struct JSONUnwrapTests {
    @Test func rootSingleChildPromotesValue() throws {
        let root = try JSONParser.parse("{\"a\": {\"b\": 1}}")
        let result = root.unwrapping(at: JSONPath())
        guard case .success(let node) = result else {
            Issue.record("expected success")
            return
        }
        let expected = try JSONParser.parse("{\"b\": 1}")
        #expect(node == expected)
    }

    @Test func rootMultipleChildrenBecomeListOfSingleKeyObjects() throws {
        let root = try JSONParser.parse("{\"a\": 1, \"b\": {\"c\": 2}}")
        let result = root.unwrapping(at: JSONPath())
        guard case .success(let node) = result else {
            Issue.record("expected success")
            return
        }
        let expected = try JSONParser.parse("[{\"a\": 1}, {\"b\": {\"c\": 2}}]")
        #expect(node == expected)
    }

    @Test func rootArrayWithMultipleItemsFails() throws {
        let root = try JSONParser.parse("[1, 2]")
        let result = root.unwrapping(at: JSONPath())
        #expect(result == .failure(.rootAlreadyList))
    }

    @Test func rootEmptyObjectFails() throws {
        let root = try JSONParser.parse("{}")
        #expect(root.unwrapping(at: JSONPath()) == .failure(.noChildren))
    }

    @Test func nonRootObjectSplicesChildrenInPlace() throws {
        let root = try JSONParser.parse("{\"outer\": {\"x\": 1, \"y\": 2}, \"z\": 3}")
        let path = try JSONPath.parse("outer")
        let result = root.unwrapping(at: path)
        guard case .success(let node) = result else {
            Issue.record("expected success")
            return
        }
        let expected = try JSONParser.parse("{\"x\": 1, \"y\": 2, \"z\": 3}")
        #expect(node == expected)
    }

    @Test func keyConflictFails() throws {
        let root = try JSONParser.parse("{\"outer\": {\"z\": 1}, \"z\": 2}")
        let path = try JSONPath.parse("outer")
        #expect(root.unwrapping(at: path) == .failure(.keyConflict("z")))
    }

    @Test func arrayItemFails() throws {
        let root = try JSONParser.parse("[{\"a\": 1}]")
        let path = JSONPath([.index(0)])
        #expect(root.unwrapping(at: path) == .failure(.arrayItem))
    }

    @Test func nestedArrayNodeFails() throws {
        let root = try JSONParser.parse("{\"a\": [1, 2]}")
        let path = try JSONPath.parse("a")
        #expect(root.unwrapping(at: path) == .failure(.arrayNode))
    }
}
