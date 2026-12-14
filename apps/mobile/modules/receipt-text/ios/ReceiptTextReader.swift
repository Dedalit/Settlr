import CoreGraphics
import Foundation
import ImageIO
import Vision

// No Expo in this file: scripts/receipt-eval compiles it too, so it measures what the app does.

struct ReceiptTextLine: Sendable {
  let text: String
  /// 0 to 1.
  let confidence: Double
  /// x and y of the top-left, top-right, bottom-right and bottom-left corner, as parts of the area
  /// that was read, from its top-left corner.
  let corners: [Double]
}

struct ReceiptTextPage: Sendable {
  /// Pixels of the area that was read.
  let width: Int
  let height: Int
  let lines: [ReceiptTextLine]
}

enum ReceiptTextError: Error {
  case unreadableImage
}

enum ReceiptTextReader {
  /// Enough for small print on a long receipt; a 48-megapixel photo would take 200 MB of memory.
  private static let maxPixels = 4096
  /// Smaller pictures are made larger, up to 3 times.
  private static let comfortablePixels = 2000

  /// Named instead of detected: with detection on, more amounts were read wrong. They share one alphabet,
  /// so other languages written with it are read as well.
  private static let languages = ["it-IT", "en-US", "de-DE", "fr-FR", "es-ES"]

  /// Reads the photo, or only a part of it (0 to 1, from the top-left corner).
  static func read(_ url: URL, area: CGRect? = nil) async throws -> ReceiptTextPage {
    let image = try load(url, area: area)
    var request = RecognizeDocumentsRequest()
    request.textRecognitionOptions.recognitionLanguages = languages.map { Locale.Language(identifier: $0) }
    request.textRecognitionOptions.automaticallyDetectLanguage = false
    // No better on receipts, and it's meant for sentences, not for names and numbers.
    request.textRecognitionOptions.useLanguageCorrection = false
    request.barcodeDetectionOptions.enabled = false

    let documents = try await request.perform(on: image)
    let lines = documents.flatMap(\.document.text.lines).map { line in
      ReceiptTextLine(
        text: line.transcript,
        confidence: Double(line.topCandidates(1).first?.confidence ?? line.confidence),
        // Vision counts from the bottom.
        corners: [line.topLeft, line.topRight, line.bottomRight, line.bottomLeft].flatMap { [Double($0.x), 1 - Double($0.y)] }
      )
    }
    return ReceiptTextPage(width: image.width, height: image.height, lines: lines)
  }

  /// Upright, whatever way the camera was held.
  private static func load(_ url: URL, area: CGRect?) throws -> CGImage {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixels,
    ]
    guard
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else { throw ReceiptTextError.unreadableImage }
    let size = CGSize(width: image.width, height: image.height)
    let part = area.flatMap { area in
      let pixels = CGRect(x: area.minX * size.width, y: area.minY * size.height, width: area.width * size.width, height: area.height * size.height)
      return image.cropping(to: pixels.integral)
    }
    return enlarge(part ?? image)
  }

  /// Vision misses text of only a few pixels high. In small pictures, like the ones chat apps send, it
  /// finds a lot more when they are made larger first.
  private static func enlarge(_ image: CGImage) -> CGImage {
    let scale = min(3, Double(comfortablePixels) / Double(max(image.width, image.height)))
    let (width, height) = (Int(Double(image.width) * scale), Int(Double(image.height) * scale))
    guard
      scale > 1.2,
      let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return image }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    return context.makeImage() ?? image
  }
}
