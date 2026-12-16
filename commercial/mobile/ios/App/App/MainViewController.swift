import UIKit
import Capacitor

/// Registers Dakka's local native plugins with the Capacitor bridge.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ShiftLocationPlugin())
    }
}
