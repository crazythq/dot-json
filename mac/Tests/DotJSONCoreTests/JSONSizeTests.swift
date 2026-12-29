import Testing
import DotJSONCore

struct JSONSizeTests {
    @Test func thresholdIs819200() {
        #expect(JSONSize.largeJSONThresholdBytes == 819_200)
    }

    @Test func exactlyThresholdIsNotLarge() {
        #expect(JSONSize.isLargeJSON(utf8ByteCount: 819_200) == false)
    }

    @Test func oneByteOverIsLarge() {
        #expect(JSONSize.isLargeJSON(utf8ByteCount: 819_201) == true)
    }

    @Test func belowThresholdIsNotLarge() {
        #expect(JSONSize.isLargeJSON(utf8ByteCount: 100) == false)
    }

    @Test func stringUsesUtf8ByteCount() {
        // "你" is 3 UTF-8 bytes
        let text = String(repeating: "你", count: 273_067) // 273067*3 = 819201
        #expect(text.utf8.count == 819_201)
        #expect(JSONSize.isLargeJSON(text) == true)
        let exact = String(repeating: "a", count: 819_200)
        #expect(JSONSize.isLargeJSON(exact) == false)
    }
}
