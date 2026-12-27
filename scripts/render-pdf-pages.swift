import Foundation
import PDFKit
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

// Usage: swift scripts/render-pdf-pages.swift <pdf_path> <out_dir> <page1> [page2 ...]
// Page indices are 1-based. Prints JSON summary including verified PDFKit page count.

let args = CommandLine.arguments
guard args.count >= 4 else {
    fputs("Usage: render-pdf-pages.swift <pdf> <outDir> <page1> [page2 ...]\n", stderr)
    exit(2)
}

let pdfPath = args[1]
let outDir = args[2]
let pageNums = args[3...].compactMap { Int($0) }

guard let doc = PDFDocument(url: URL(fileURLWithPath: pdfPath)) else {
    fputs("ERROR: PDFKit failed to parse \(pdfPath)\n", stderr)
    exit(1)
}

let fm = FileManager.default
try? fm.createDirectory(atPath: outDir, withIntermediateDirectories: true)

let base = URL(fileURLWithPath: pdfPath).deletingPathExtension().lastPathComponent
var rendered: [String] = []

for p in pageNums {
    guard p >= 1 && p <= doc.pageCount, let page = doc.page(at: p - 1) else {
        continue
    }
    let bounds = page.bounds(for: .mediaBox)
    let scale: CGFloat = 1.5
    let w = Int(bounds.width * scale)
    let h = Int(bounds.height * scale)
    let cs = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
        space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { continue }
    ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.scaleBy(x: scale, y: scale)
    page.draw(with: .mediaBox, to: ctx)
    guard let img = ctx.makeImage() else { continue }
    let outPath = "\(outDir)/\(base).p\(p).png"
    let url = URL(fileURLWithPath: outPath)
    if let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) {
        CGImageDestinationAddImage(dest, img, nil)
        CGImageDestinationFinalize(dest)
        rendered.append(outPath)
    }
}

print("{\"file\":\"\(pdfPath)\",\"pdfKitPages\":\(doc.pageCount),\"rendered\":\(rendered)}")
