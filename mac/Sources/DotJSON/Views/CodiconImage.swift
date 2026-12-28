import AppKit

/// VS Code codicons (CC-BY-4.0) shipped under `Resources/Codicons/`.
enum CodiconImage {
    private static let subdirectory = "Codicons"

    /// Resolves `Codicons/<name>.svg` in the processed resource bundle (`.copy` preserves the folder).
    static func resourceURL(named name: String, bundle: Bundle = DotJSONResourceBundle.bundle) -> URL? {
        if let url = bundle.url(forResource: name, withExtension: "svg", subdirectory: subdirectory) {
            return url
        }
        return bundle.url(forResource: name, withExtension: "svg")
    }

    static func image(named name: String) -> NSImage? {
        guard let url = resourceURL(named: name),
              let image = NSImage(contentsOf: url) else {
            return nil
        }
        image.isTemplate = true
        return image
    }
}