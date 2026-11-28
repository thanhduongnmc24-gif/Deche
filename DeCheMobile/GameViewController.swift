import UIKit
import WebKit

final class GameViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private var webView: WKWebView!

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var shouldAutorotate: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.08, green: 0.09, blue: 0.07, alpha: 1.0)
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
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.allowsLinkPreview = false

        view.addSubview(webView)
    }

    private func loadGame() {
        guard let indexURL = Bundle.main.url(
            forResource: "index",
            withExtension: "html",
            subdirectory: "WebGame"
        ) else {
            let fallbackHTML = """
            <html><body style="background:#141612;color:#f5d78e;font-family:-apple-system;display:flex;align-items:center;justify-content:center;height:100vh;">
            <h2>Không tìm thấy tài nguyên WebGame/index.html</h2>
            </body></html>
            """
            webView.loadHTMLString(fallbackHTML, baseURL: nil)
            return
        }

        let readAccessURL = indexURL.deletingLastPathComponent()
        webView.loadFileURL(indexURL, allowingReadAccessTo: readAccessURL)
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == "haptic", let type = message.body as? String else { return }
        switch type {
        case "light":
            let gen = UIImpactFeedbackGenerator(style: .light)
            gen.impactOccurred()
        case "medium":
            let gen = UIImpactFeedbackGenerator(style: .medium)
            gen.impactOccurred()
        case "heavy":
            let gen = UIImpactFeedbackGenerator(style: .heavy)
            gen.impactOccurred()
        case "success":
            let gen = UINotificationFeedbackGenerator()
            gen.notificationOccurred(.success)
        case "warning":
            let gen = UINotificationFeedbackGenerator()
            gen.notificationOccurred(.warning)
        case "error":
            let gen = UINotificationFeedbackGenerator()
            gen.notificationOccurred(.error)
        default:
            break
        }
    }

    deinit {
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "haptic")
    }
}
