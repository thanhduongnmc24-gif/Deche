import UIKit
import WebKit

/// Serves bundled WebGame files over `aoe://app/...` so ES6 modules, fetch(),
/// Web Audio decodeAudioData, and WebGL2 texImage2D run cleanly on iOS without file:// CORS limits.
final class WebGameSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootURL: URL

    init(rootURL: URL) {
        self.rootURL = rootURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let reqURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "WebGame", code: 400))
            return
        }

        var relPath = reqURL.path
        if relPath.hasPrefix("/") { relPath.removeFirst() }
        if relPath.isEmpty { relPath = "index.html" }

        let fileURL = rootURL.appendingPathComponent(relPath).standardizedFileURL
        guard fileURL.path.hasPrefix(rootURL.standardizedFileURL.path),
              let data = try? Data(contentsOf: fileURL) else {
            let notFound = HTTPURLResponse(
                url: reqURL,
                statusCode: 404,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "text/plain"]
            )!
            urlSchemeTask.didReceive(notFound)
            urlSchemeTask.didReceive(Data("Not Found: \(relPath)".utf8))
            urlSchemeTask.didFinish()
            return
        }

        let mime = Self.mimeType(for: fileURL.pathExtension.lowercased())
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Cache-Control": "public, max-age=31536000",
            "Access-Control-Allow-Origin": "*"
        ]
        let response = HTTPURLResponse(
            url: reqURL,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        )!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private static func mimeType(for ext: String) -> String {
        switch ext {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs":   return "application/javascript; charset=utf-8"
        case "css":         return "text/css; charset=utf-8"
        case "json":        return "application/json; charset=utf-8"
        case "webp":        return "image/webp"
        case "png":         return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg":         return "image/svg+xml"
        case "wav":         return "audio/wav"
        case "mp3":         return "audio/mpeg"
        case "ogg":         return "audio/ogg"
        default:            return "application/octet-stream"
        }
    }
}

final class GameViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private var webView: WKWebView!
    private let lightImpact = UIImpactFeedbackGenerator(style: .light)
    private let mediumImpact = UIImpactFeedbackGenerator(style: .medium)
    private let heavyImpact = UIImpactFeedbackGenerator(style: .heavy)
    private let notifFeedback = UINotificationFeedbackGenerator()

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var shouldAutorotate: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.06, green: 0.07, blue: 0.05, alpha: 1.0)
        lightImpact.prepare()
        mediumImpact.prepare()
        setupWebView()
        loadGame()
    }

    private func setupWebView() {
        let userContentController = WKUserContentController()
        userContentController.add(self, name: "haptic")

        let config = WKWebViewConfiguration()
        config.userContentController = userContentController
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        if let webRoot = Bundle.main.resourceURL?.appendingPathComponent("WebGame") {
            config.setURLSchemeHandler(WebGameSchemeHandler(rootURL: webRoot), forURLScheme: "aoe")
        }

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.isOpaque = true
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.scrollView.delaysContentTouches = false
        webView.allowsLinkPreview = false
        webView.allowsBackForwardNavigationGestures = false

        view.addSubview(webView)
    }

    private func loadGame() {
        guard let url = URL(string: "aoe://app/index.html") else { return }
        webView.load(URLRequest(url: url))
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == "haptic", let type = message.body as? String else { return }
        switch type {
        case "light":
            lightImpact.impactOccurred()
            lightImpact.prepare()
        case "medium":
            mediumImpact.impactOccurred()
            mediumImpact.prepare()
        case "heavy":
            heavyImpact.impactOccurred()
            heavyImpact.prepare()
        case "success":
            notifFeedback.notificationOccurred(.success)
            notifFeedback.prepare()
        case "warning":
            notifFeedback.notificationOccurred(.warning)
            notifFeedback.prepare()
        case "error":
            notifFeedback.notificationOccurred(.error)
            notifFeedback.prepare()
        default:
            break
        }
    }

    deinit {
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "haptic")
    }
}
