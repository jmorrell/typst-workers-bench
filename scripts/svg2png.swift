import Cocoa
import WebKit

final class SvgRenderer: NSObject, WKNavigationDelegate {
    let webView: WKWebView
    let outPath: String
    let width: CGFloat
    let height: CGFloat
    var exitCode: Int32 = 1

    init(svgPath: String, outPath: String, width: CGFloat, height: CGFloat) {
        self.outPath = outPath
        self.width = width
        self.height = height
        let cfg = WKWebViewConfiguration()
        self.webView = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: cfg)
        super.init()
        self.webView.navigationDelegate = self
        self.webView.setValue(false, forKey: "drawsBackground")

        guard let svg = try? String(contentsOfFile: svgPath, encoding: .utf8) else {
            fputs("Error: could not read SVG file: \(svgPath)\n", stderr)
            exit(1)
        }
        let html = "<!doctype html><html><body style='margin:0;padding:0;overflow:hidden;background:white;'>\(svg)</body></html>"
        self.webView.loadHTMLString(html, baseURL: nil)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fputs("WebKit navigation error: \(error)\n", stderr)
        exit(1)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let cfg = WKSnapshotConfiguration()
        cfg.rect = CGRect(x: 0, y: 0, width: width, height: height)
        cfg.snapshotWidth = NSNumber(value: Double(width * 2.0))
        webView.takeSnapshot(with: cfg) { image, err in
            if let img = image,
               let tiff = img.tiffRepresentation,
               let rep = NSBitmapImageRep(data: tiff),
               let png = rep.representation(using: .png, properties: [:]) {
                do {
                    try png.write(to: URL(fileURLWithPath: self.outPath))
                    print("Rendered \(self.outPath) (\(Int(self.width * 2))x\(Int(self.height * 2)))")
                    self.exitCode = 0
                } catch {
                    fputs("Write error: \(error)\n", stderr)
                    self.exitCode = 1
                }
            } else {
                fputs("Snapshot error: \(String(describing: err))\n", stderr)
                self.exitCode = 1
            }
            exit(self.exitCode)
        }
    }
}

let args = CommandLine.arguments
if args.count != 5 {
    fputs("Usage: svg2png <input.svg> <output.png> <width> <height>\n", stderr)
    exit(2)
}

guard let w = Double(args[3]), let h = Double(args[4]), w > 0, h > 0 else {
    fputs("Error: width and height must be positive numbers\n", stderr)
    exit(2)
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let renderer = SvgRenderer(svgPath: args[1], outPath: args[2], width: CGFloat(w), height: CGFloat(h))
withExtendedLifetime(renderer) {
    app.run()
}
