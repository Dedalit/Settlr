import Foundation

// Reads photos with the same code as the app (modules/receipt-text/ios/ReceiptTextReader.swift).
// One request per line on stdin, {"path": "...", "area": [x, y, width, height] or null}; one answer
// per line on stdout. run.mjs builds and starts it.

struct Request: Decodable {
  let path: String
  let area: [Double]?
}

while let line = readLine() {
  var answer: [String: Any]
  do {
    let request = try JSONDecoder().decode(Request.self, from: Data(line.utf8))
    let area = request.area.map { CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) }
    let page = try await ReceiptTextReader.read(URL(fileURLWithPath: request.path), area: area)
    answer = [
      "width": page.width,
      "height": page.height,
      "lines": page.lines.map { ["text": $0.text, "confidence": $0.confidence, "corners": $0.corners] },
    ]
  } catch {
    answer = ["error": "\(error)"]
  }
  FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: answer) + Data("\n".utf8))
}
