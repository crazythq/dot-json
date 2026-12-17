import Testing
import DotJSONCore

struct FormatSerializerTests {
    @Test func yamlSerializesObjectAndPreservesKeyOrder() throws {
        let node = try JSONParser.parse("{\"b\": 1, \"a\": true, \"n\": null}")
        let yaml = YAMLSerializer.serialize(node)
        #expect(yaml.hasPrefix("b: 1"))
        #expect(yaml.contains("a: true"))
        #expect(yaml.contains("n: null"))
    }

    @Test func yamlAllowsTopLevelArray() throws {
        let node = try JSONParser.parse("[1, \"x\"]")
        let yaml = YAMLSerializer.serialize(node)
        #expect(yaml.contains("- 1"))
        #expect(yaml.contains("- \"x\"") || yaml.contains("- x"))
    }

    @Test func tomlRejectsTopLevelArray() throws {
        let node = try JSONParser.parse("[1, 2]")
        #expect(throws: TOMLSerializer.SerializeError.topLevelArray) {
            _ = try TOMLSerializer.serialize(node)
        }
    }

    @Test func tomlNullBecomesEmptyString() throws {
        let node = try JSONParser.parse("{\"a\": null}")
        let toml = try TOMLSerializer.serialize(node)
        #expect(toml.contains("a = \"\""))
    }

    @Test func xmlRejectsTopLevelArray() throws {
        let node = try JSONParser.parse("[1]")
        #expect(throws: XMLSerializer.SerializeError.topLevelArray) {
            _ = try XMLSerializer.serialize(node)
        }
    }

    @Test func xmlWrapsObjectInRoot() throws {
        let node = try JSONParser.parse("{\"hello\": \"world\"}")
        let xml = try XMLSerializer.serialize(node)
        #expect(xml.contains("<root>"))
        #expect(xml.contains("<hello>world</hello>"))
        #expect(xml.contains("</root>"))
    }
}
