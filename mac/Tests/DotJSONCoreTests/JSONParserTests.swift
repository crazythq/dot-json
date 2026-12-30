import Testing
import DotJSONCore

/// 解析必须保留原始数字字面量，不能重写成不同的值。
struct JSONParserTests {
    @Test func preservesNumberLiteralsByteForByte() throws {
        let source = #"{"small": 0.30000000000000004, "big": 12345678901234567890, "exp": 1e100}"#
        let text = JSONParser.serialize(try JSONParser.parse(source))
        #expect(text.contains("0.30000000000000004"))
        #expect(text.contains("12345678901234567890"))
        #expect(text.contains("1e100"))
    }

    @Test func formattingKeepsNumberValue() throws {
        let formatted = try JSONFormatter.format(#"{"v": 1.1000000000000001}"#)
        #expect(formatted.contains("1.1000000000000001"))
    }
}
