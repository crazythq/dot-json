import Testing
@testable import DotJSONCore

/// 验证保守修复器只做必要修改，并拒绝任何有歧义的输入。
struct JSONRepairerTests {
    @Test func preservesValidJSONByteForByte() throws {
        let input = "{\n  \"enabled\": true\n}\n"
        #expect(try JSONRepairer.repair(input) == input)
    }

    @Test func repairsNestedPythonCollections() throws {
        let input = "{'enabled': True, 'items': [None, {'ok': False}]}"
        let expected = "{\"enabled\": true, \"items\": [null, {\"ok\": false}]}"
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test func preservesTokenWordsInsideStrings() throws {
        let input = "{'message': 'True None False', 'TrueValue': True}"
        let expected = "{\"message\": \"True None False\", \"TrueValue\": true}"
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test func convertsPythonStringEscapes() throws {
        let input = #"{'owner': 'Bob\'s', 'byte': '\x41', 'face': '\U0001F600'}"#
        let expected = #"{"owner": "Bob's", "byte": "A", "face": "😀"}"#
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test func removesTrailingCommasWithoutFormatting() throws {
        let input = "{\n  'items': [1, 2,],\n  'ok': True,\n}\n"
        let expected = "{\n  \"items\": [1, 2],\n  \"ok\": true\n}\n"
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test func extractsOneMarkdownFence() throws {
        let input = "Result:\n```python\n{\n  'ok': True,\n}\n```\n"
        let expected = "{\n  \"ok\": true\n}\n"
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test func extractsUniqueCandidateFromProse() throws {
        let input = "The generated value is {'items': [1, 2,], 'ok': True}."
        let expected = "{\"items\": [1, 2], \"ok\": true}"
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test func ignoresBracketsInsidePythonStrings() throws {
        let input = "answer: {'text': 'literal } and ]', 'ok': True}"
        let expected = "{\"text\": \"literal } and ]\", \"ok\": true}"
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test(arguments: [
        "```json\n{}\n```\n```json\n[]\n```",
        "first {} and second []",
        "{'open': [1, 2}",
        "(1, 2)",
        "{'x': {1, 2}}",
        "{'x': b'raw'}",
        "{'x': NaN}",
        "{unquoted: True}",
        "{'x': 1 // comment}"
    ])
    func rejectsAmbiguousOrUnsupportedInput(_ input: String) {
        #expect(throws: JSONRepairer.RepairError.self) {
            try JSONRepairer.repair(input)
        }
    }

    @Test func keepsBraceLiteralWithoutEqualsAsString() throws {
        let input = "{source=chat, attachment_kind=image-ark-file-id, display_name=聊天图片3, placeholder={image:2}, attachment_index=2, collection_rank=3, prompt_order=3, target=True, filename=10521625997026641943_1797239957191_external.jpg, ark_file_id=file-20261214173344-k7bgf, file_id=h00000000000001131500582539714560}"
        let expected = #"{"source":"chat","attachment_kind":"image-ark-file-id","display_name":"聊天图片3","placeholder":"{image:2}","attachment_index":"2","collection_rank":"3","prompt_order":"3","target":"True","filename":"10521625997026641943_1797239957191_external.jpg","ark_file_id":"file-20261214173344-k7bgf","file_id":"h00000000000001131500582539714560"}"#
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test func repairsEqualsObjectWithStringsAndNull() throws {
        let input = "{fileName=12.1签字单.zip, msgType=file, sessionName=null, msgSender=9000001632669}"
        let expected = #"{"fileName":"12.1签字单.zip","msgType":"file","sessionName":null,"msgSender":"9000001632669"}"#
        #expect(try JSONRepairer.repair(input) == expected)
    }

    @Test func keepsCommaInsideEqualsValueUntilNextKey() throws {
        let input = "{name=hello, world, age=1}"
        #expect(try JSONRepairer.repair(input) == #"{"name":"hello, world","age":"1"}"#)
    }

    @Test func rejectsEqualsSignInsideValue() {
        #expect(throws: JSONRepairer.RepairError.self) {
            try JSONRepairer.repair("{url=https://x.com?a=1&b=2, name=n}")
        }
    }

    @Test func repairsNestedEqualsObjectAndArray() throws {
        let input = "{a={b=1}, tags=[x, y]}"
        #expect(try JSONRepairer.repair(input) == #"{"a":{"b":"1"},"tags":["x","y"]}"#)
    }

    @Test func keepsPythonRepairForArraysWithoutEquals() throws {
        #expect(try JSONRepairer.repair("[True, False]") == "[true, false]")
        #expect(try JSONRepairer.repair("[1, 2,]") == "[1, 2]")
        #expect(try JSONRepairer.repair("{'url': 'https://x.com?a=1'}") == #"{"url": "https://x.com?a=1"}"#)
    }

    @Test func repairsArrayWhenPythonRepairFails() throws {
        #expect(try JSONRepairer.repair("[1, a, True]") == #"["1","a","True"]"#)
        #expect(try JSONRepairer.repair("[1, a, null]") == #"["1","a",null]"#)
    }

    @Test func stripsExtraBracketsAtBothEnds() throws {
        #expect(try JSONRepairer.repair("{a=1}}") == #"{"a":"1"}"#)
        #expect(try JSONRepairer.repair("{{a=1}") == #"{"a":"1"}"#)
        #expect(try JSONRepairer.repair("{{a=1}}") == #"{"a":"1"}"#)
        #expect(try JSONRepairer.repair("{a={b=1}}") == #"{"a":{"b":"1"}}"#)
    }

    @Test func repairsSeveralTopLevelValuesOnePerLine() throws {
        #expect(try JSONRepairer.repair("{a=1} {b=2}") == "{\"a\":\"1\"}\n{\"b\":\"2\"}")
        #expect(try JSONRepairer.repair("{a=1},{b=2}") == "{\"a\":\"1\"}\n{\"b\":\"2\"}")
        #expect(try JSONRepairer.repair("{\"a\": 1} {\"b\": 2}") == "{\"a\": 1}\n{\"b\": 2}")
        #expect(try JSONRepairer.repair("{a=1} {'b': True}") == "{\"a\":\"1\"}\n{\"b\": true}")
        #expect(try JSONRepairer.repair("{{a=1} {b=2}}") == "{\"a\":\"1\"}\n{\"b\":\"2\"}")
    }

    @Test func extractsEqualsObjectFromProseAndRejectsTwoObjectsInProse() throws {
        #expect(try JSONRepairer.repair("see {a=1} end") == #"{"a":"1"}"#)
        #expect(throws: JSONRepairer.RepairError.self) {
            try JSONRepairer.repair("see {a=1} and {b=2}")
        }
    }

    @Test func repairsEqualsObjectInsideMarkdownFence() throws {
        let input = "Result:\n```python\n{a=1, b=null}\n```\n"
        #expect(try JSONRepairer.repair(input) == #"{"a":"1","b":null}"#)
    }

    @Test func repairsEqualsWhitespaceEmptyValueAndDuplicateKey() throws {
        #expect(try JSONRepairer.repair("{ a = 1 , b = x }") == #"{"a":"1","b":"x"}"#)
        #expect(try JSONRepairer.repair("{a=}") == #"{"a":""}"#)
        #expect(try JSONRepairer.repair("{a=1, b=2, a=3}") == #"{"a":"3","b":"2"}"#)
        #expect(try JSONRepairer.repair("{ok=True, n=None, z=null}") == #"{"ok":"True","n":"None","z":null}"#)
        #expect(throws: JSONRepairer.RepairError.self) {
            try JSONRepairer.repair("{=1}")
        }
    }
}
