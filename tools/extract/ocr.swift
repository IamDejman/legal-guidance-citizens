import Foundation
import Vision
import AppKit

// Usage: ocr [--revision N] [--bands N] [--notes X] [--labels X0,X1]... <png>...  -> TSV: file, x, y(top), w, h, confidence, text
// --revision picks the recognition model; record it in the config's extraction note. Revision 3 (the default) fails on
// some Macs with an e5rt error, where revision 2 still runs.
// --notes X is for a page whose marginal notes start right of X (fraction of page width) and sit so close to the body
// that a body line and its note are read as one line. Such a line is cut at the word that starts where the nearest
// note read on its own starts. A line that cannot be cut is reported on stderr and left whole. The note column is
// also read again by itself, from just right of the page's full body lines: a short last line of a note ("Law",
// "Court") is often missed when the whole page is read. A line found there is added only where the page reading has nothing.
// --labels X0,X1 reads the strip of the page between X0 and X1 again, for section numbers and paragraph labels that
// stand apart from their text and are missed when the whole page is read. Only a label ("5.", "(2)", "(a)") is taken
// from a strip, and only where the page reading has nothing, or has a short piece that is not a label. May be repeated.
// --bands N reads the page as N bands, top to bottom, each a little taller than its share, in place of one reading of
// the whole page. A band is read at a larger scale, which keeps the short lines ("to-", "energy.") and the paragraph
// labels that a whole-page reading of small print drops. A line is taken from the band its middle lies in.
var paths = Array(CommandLine.arguments.dropFirst())
var revision: Int? = nil
var notesX: Double? = nil
var strips: [(Double, Double)] = []
var bands = 1
while paths.count > 1, ["--revision", "--bands", "--notes", "--labels"].contains(paths[0]) {
    if paths[0] == "--bands", let n = Int(paths[1]), n > 0 { bands = n }
    if paths[0] == "--revision", let n = Int(paths[1]) { revision = n }
    if paths[0] == "--notes", let x = Double(paths[1]) { notesX = x }
    if paths[0] == "--labels" {
        let edges = paths[1].split(separator: ",").compactMap { Double($0) }
        if edges.count == 2, edges[0] < edges[1] { strips.append((edges[0], edges[1])) }
    }
    paths.removeFirst(2)
}
struct Row { var x: Double; var top: Double; var w: Double; var h: Double; var confidence: Float; var text: String }
let isLabel = { (s: String) in s.range(of: #"^(\d{1,3}\.|\([0-9A-Za-z]{1,4}\)|\d{1,3}\. ?\(\d{1,2}\))$"#, options: .regularExpression) != nil }

func recognise(_ cg: CGImage, strip: (Double, Double)?, rows: (Double, Double)? = nil) throws -> [(CGRect, VNRecognizedText)] {
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    req.recognitionLanguages = ["en-GB"]
    if let r = revision { req.revision = r }
    if let s = strip { req.regionOfInterest = CGRect(x: s.0, y: 0, width: s.1 - s.0, height: 1) }
    // Rows are measured from the top of the page; Vision measures from the bottom.
    if let r = rows { req.regionOfInterest = CGRect(x: 0, y: 1 - r.1, width: 1, height: r.1 - r.0) }
    try VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    return (req.results ?? []).compactMap { obs in
        guard let c = obs.topCandidates(1).first else { return nil }
        var b = obs.boundingBox
        // A strip's boxes are fractions of the strip.
        if let s = strip { b = CGRect(x: s.0 + Double(b.minX) * (s.1 - s.0), y: Double(b.minY), width: Double(b.width) * (s.1 - s.0), height: Double(b.height)) }
        if let r = rows { b = CGRect(x: Double(b.minX), y: 1 - r.1 + Double(b.minY) * (r.1 - r.0), width: Double(b.width), height: Double(b.height) * (r.1 - r.0)) }
        return (b, c)
    }
}

/// The page read in bands. Each band reaches 3% of the page past its share, so a line at the join is whole in one of them.
func recogniseBands(_ cg: CGImage, _ n: Int) throws -> [(CGRect, VNRecognizedText)] {
    var out: [(CGRect, VNRecognizedText)] = []
    for i in 0..<n {
        let core = (Double(i) / Double(n), Double(i + 1) / Double(n))
        let band = (max(0, core.0 - 0.03), min(1, core.1 + 0.03))
        for line in try recognise(cg, strip: nil, rows: band) where 1 - Double(line.0.midY) >= core.0 && 1 - Double(line.0.midY) < core.1 {
            // A line at the join can fall in both bands' shares, read a hair apart: the first reading stands.
            let again = out.contains { $0.0.minY < line.0.midY && line.0.midY < $0.0.maxY && $0.0.minX < line.0.maxX && line.0.minX < $0.0.maxX }
            if !again { out.append(line) }
        }
    }
    return out
}

for path in paths {
    guard let img = NSImage(contentsOfFile: path),
          let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        FileHandle.standardError.write("cannot read \(path)\n".data(using: .utf8)!)
        continue
    }
    let lines: [(CGRect, VNRecognizedText)]
    do {
        lines = try bands > 1 ? recogniseBands(cg, bands) : recognise(cg, strip: nil)
    } catch {
        FileHandle.standardError.write("ocr failed \(path): \(error)\n".data(using: .utf8)!)
        continue
    }
    let name = (path as NSString).lastPathComponent
    var rows: [Row] = []
    // Notes read on their own mark where the note column starts at their height on the page.
    var notes = notesX.map { x in lines.filter { Double($0.0.minX) >= x }.map { $0.0 } } ?? []
    // The note column read by itself, from the right edge of the full body lines (those that stop short of the notes).
    var column: [(CGRect, VNRecognizedText)] = []
    if let x = notesX, let edge = lines.map({ $0.0 }).filter({ $0.width > 0.5 && Double($0.maxX) < x + 0.03 }).map({ Double($0.maxX) }).max() {
        let strip = (edge + 0.002, 1.0)
        // A piece that starts at the strip's edge is the cut-off end of a body line on a tilted page.
        column = ((try? recognise(cg, strip: strip)) ?? []).filter { Double($0.0.minX) > strip.0 + 0.002 }
        notes += column.map { $0.0 }
    }
    for (b, c) in lines {
        let whole = Row(x: Double(b.minX), top: Double(1 - b.maxY), w: Double(b.width), h: Double(b.height), confidence: c.confidence, text: c.string)
        guard let x = notesX, Double(b.minX) < x - 0.1, Double(b.maxX) > x + 0.03 else { rows.append(whole); continue }
        guard let nearest = notes.min(by: { abs($0.midY - b.midY) < abs($1.midY - b.midY) }) else {
            FileHandle.standardError.write("not cut, no note on the page: \(name)\t\(c.string)\n".data(using: .utf8)!)
            rows.append(whole); continue
        }
        // A body line on a tilted page can reach a little into the note column; a line with a note in it runs well past its start.
        guard b.maxX > nearest.minX + 0.03 else { rows.append(whole); continue }
        // Word boxes, left to right.
        var words: [(Range<String.Index>, CGRect)] = []
        c.string.enumerateSubstrings(in: c.string.startIndex..., options: .byWords) { _, range, _, _ in
            if let box = try? c.boundingBox(for: range) { words.append((range, box.boundingBox)) }
        }
        let cut = words.dropFirst().min(by: { abs($0.1.minX - nearest.minX) < abs($1.1.minX - nearest.minX) })
        guard let (range, box) = cut, abs(Double(box.minX - nearest.minX)) < 0.012 else {
            FileHandle.standardError.write("not cut, no word starts at the note column: \(name)\t\(c.string)\n".data(using: .utf8)!)
            rows.append(whole); continue
        }
        let left = c.string[..<range.lowerBound].trimmingCharacters(in: .whitespaces)
        let right = String(c.string[range.lowerBound...])
        rows.append(Row(x: Double(b.minX), top: whole.top, w: Double(box.minX - b.minX) - 0.004, h: whole.h, confidence: c.confidence, text: left))
        // The note's own height on the page, which need not be the body line's.
        let noteBoxes = words.filter { $0.0.lowerBound >= range.lowerBound }.map { $0.1 }
        let top = noteBoxes.map { Double(1 - $0.maxY) }.min() ?? whole.top
        let bottom = noteBoxes.map { Double(1 - $0.minY) }.max() ?? whole.top + whole.h
        rows.append(Row(x: Double(box.minX), top: top, w: Double(b.maxX - box.minX), h: bottom - top, confidence: c.confidence, text: right))
    }
    // The same line: one box's middle lies inside the other's height. A strip's box is often taller than the page's.
    let overlapping = { (piece: Row) -> [Int] in
        let mid = { (r: Row) in r.top + r.h / 2 }
        return rows.indices.filter { i in
            let r = rows[i]
            let sameLine = (mid(piece) > r.top && mid(piece) < r.top + r.h) || (mid(r) > piece.top && mid(r) < piece.top + piece.h)
            return sameLine && r.x < piece.x + piece.w && piece.x < r.x + r.w
        }
    }
    for (b, c) in column {
        let note = Row(x: Double(b.minX), top: Double(1 - b.maxY), w: Double(b.width), h: Double(b.height), confidence: c.confidence, text: c.string)
        if overlapping(note).isEmpty { rows.append(note) }
    }
    for strip in strips {
        for (b, c) in (try? recognise(cg, strip: strip)) ?? [] where isLabel(c.string) {
            let label = Row(x: Double(b.minX), top: Double(1 - b.maxY), w: Double(b.width), h: Double(b.height), confidence: c.confidence, text: c.string)
            let over = overlapping(label)
            if over.isEmpty { rows.append(label); continue }
            if over.count == 1, let i = over.first, rows[i].text.count <= 5, !isLabel(rows[i].text) { rows[i].text = label.text }
        }
    }
    for r in rows {
        let f = { (v: Double) in String(format: "%.4f", v) }
        print([name, f(r.x), f(r.top), f(r.w), f(r.h), String(format: "%.2f", r.confidence), r.text].joined(separator: "\t"))
    }
}
