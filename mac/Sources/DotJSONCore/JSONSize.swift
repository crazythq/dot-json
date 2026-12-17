import Foundation

/// UTF-8 byte threshold helpers for tree default-expansion policy (v1.1.8).
public enum JSONSize {
    /// Bytes above this count are treated as "large JSON" (800 × 1024).
    /// Exactly `largeJSONThresholdBytes` is NOT large.
    public static let largeJSONThresholdBytes = 819_200

    /// - Parameter utf8ByteCount: UTF-8 byte length of the text *before* auto-format.
    /// - Returns: `true` only when the count is strictly greater than the threshold.
    public static func isLargeJSON(utf8ByteCount: Int) -> Bool {
        utf8ByteCount > largeJSONThresholdBytes
    }

    /// Convenience for a string's UTF-8 byte length.
    public static func isLargeJSON(_ text: String) -> Bool {
        isLargeJSON(utf8ByteCount: text.utf8.count)
    }
}
