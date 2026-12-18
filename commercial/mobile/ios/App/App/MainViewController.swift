import UIKit
import WebKit
import Capacitor

/// Registers Dakka's local native plugins with the Capacitor bridge.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ShiftLocationPlugin())
#if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.environment["DAKKA_SMOKE"] == "1" {
            checkLogin(remaining: 50)
        }
#endif
    }
#if DEBUG && targetEnvironment(simulator)
    private func checkLogin(remaining: Int) {
        guard remaining > 0 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self = self else { return }
            guard self.view.window?.windowScene?.activationState == .foregroundActive,
                  let web = self.webView,
                  web.url?.scheme == "https",
                  web.url?.host == "staging-188-191-147-129.sslip.io" else {
                self.checkLogin(remaining: remaining - 1)
                return
            }
            web.evaluateJavaScript("['input[name=email]', 'input[name=password]', 'button[data-action=login]'].every(s => Array.from(document.querySelectorAll(s)).some(e => e.offsetWidth && e.offsetHeight))") { result, _ in
                if result as? Bool == true {
                    try? "ready".write(toFile: NSTemporaryDirectory() + "dakka-ready", atomically: true, encoding: .utf8)
                } else { self.checkLogin(remaining: remaining - 1) }
            }
        }
    }
#endif
}
