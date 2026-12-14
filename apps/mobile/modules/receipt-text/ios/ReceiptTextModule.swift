import ExpoModulesCore

public class ReceiptTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReceiptText")

    // An async closure runs on a background thread.
    AsyncFunction("recognizeText") { (url: URL, area: [Double]?) async throws -> [String: Any] in
      do {
        let rect = area.flatMap { $0.count == 4 ? CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) : nil }
        let page = try await ReceiptTextReader.read(url, area: rect)
        return [
          "width": page.width,
          "height": page.height,
          "lines": page.lines.map { ["text": $0.text, "confidence": $0.confidence, "corners": $0.corners] },
        ]
      } catch ReceiptTextError.unreadableImage {
        throw Exception(name: "UnreadableImage", description: "The photo couldn't be opened.", code: "ERR_UNREADABLE_IMAGE")
      } catch {
        throw Exception(name: "RecognitionFailed", description: error.localizedDescription, code: "ERR_RECOGNITION_FAILED")
      }
    }
  }
}
