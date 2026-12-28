import AppKit

/// VS Code codicons (CC-BY-4.0) shipped under `Resources/Codicons/`.
enum CodiconImage {
    private static let subdirectory = "Codicons"

    static func image(named name: String) -> NSImage? {
        let bundle = DotJSONResourceBundle.bundle
        guard let url = bundle.url(forResource: name, withExtension: "svg", subdirectory: subdirectory),
              let image = NSImage(contentsOf: url) else {
            return nil
        }
        image.isTemplate = true
        return image
    }
}