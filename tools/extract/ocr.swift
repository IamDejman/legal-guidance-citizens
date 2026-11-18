import Foundation
import Vision
import AppKit

// Usage: ocr <png>...  -> TSV: file, x, y(top), w, h, confidence, text
for path in CommandLine.arguments.dropFirst() {
    guard let img = NSImage(contentsOfFile: path),
          let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        FileHandle.standardError.write("cannot read \(path)\n".data(using: .utf8)!)
        continue
    }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    req.recognitionLanguages = ["en-GB"]
    do {
        try VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    } catch {
        FileHandle.standardError.write("ocr failed \(path): \(error)\n".data(using: .utf8)!)
        continue
    }
    let name = (path as NSString).lastPathComponent
    for obs in req.results ?? [] {
        guard let c = obs.topCandidates(1).first else { continue }
        let b = obs.boundingBox
        let f = { (v: CGFloat) in String(format: "%.4f", Double(v)) }
        print([name, f(b.minX), f(1 - b.maxY), f(b.width), f(b.height), String(format: "%.2f", c.confidence), c.string].joined(separator: "\t"))
    }
}
