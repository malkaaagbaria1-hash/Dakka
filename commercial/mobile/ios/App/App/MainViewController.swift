import UIKit
import WebKit
import Capacitor
import MapKit

/// Registers Dakka's local native plugins with the Capacitor bridge.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ShiftLocationPlugin())
        bridge?.registerPluginInstance(DakkaRoutePlugin())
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
            let locale = ProcessInfo.processInfo.environment["DAKKA_SMOKE_LOCALE"] == "en" ? "en" : "he"
            web.evaluateJavaScript("""
                (() => {
                    const target = '\(locale)'
                    const select = document.querySelector('#lang')
                    const login = ['input[name=email]', 'input[name=password]', 'button[data-action=login]']
                    if (!select || !login.every(s => Array.from(document.querySelectorAll(s)).some(e => e.offsetWidth && e.offsetHeight))) return false
                    if (document.documentElement.lang !== target) {
                        if (select.value !== target) {
                            select.value = target
                            select.dispatchEvent(new Event('change', {bubbles:true}))
                        }
                        return false
                    }
                    return select.value === target && document.documentElement.dir === (target === 'en' ? 'ltr' : 'rtl')
                })()
                """) { result, _ in
                if result as? Bool == true {
                    try? locale.write(toFile: NSTemporaryDirectory() + "dakka-ready", atomically: true, encoding: .utf8)
                    self.waitForLoginCapture(remaining: 185)
                } else { self.checkLogin(remaining: remaining - 1) }
            }
        }
    }
    // simctl can take longer than the UI transition on a cold simulator.
    private func waitForLoginCapture(remaining: Int) {
        guard remaining > 0 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self = self, let web = self.webView,
                  web.url?.scheme == "https", (web.url?.port ?? 443) == 443,
                  web.url?.host == "staging-188-191-147-129.sslip.io" else { return }
            guard FileManager.default.fileExists(atPath: NSTemporaryDirectory() + "dakka-login-captured") else {
                self.waitForLoginCapture(remaining: remaining - 1)
                return
            }
            web.evaluateJavaScript("""
                (() => {
                    const button = document.querySelector('button[data-action=nativeRoute]')
                    if (!button || button.disabled || !button.offsetWidth || !button.offsetHeight) return false
                    button.scrollIntoView({block:'center'})
                    button.click()
                    return true
                })()
                """) { clicked, _ in
                    if clicked as? Bool == true {
                        try? "clicked".write(toFile: NSTemporaryDirectory() + "dakka-route-click", atomically: true, encoding: .utf8)
                    }
                }
        }
    }
#endif
}

/// Native route preview. No device location permission or account data needed.
@objc(DakkaRoutePlugin)
public class DakkaRoutePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DakkaRoutePlugin"
    public let jsName = "DakkaRoute"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise)]

    @objc func show(_ call: CAPPluginCall) {
        guard let a = call.getDouble("a"), let b = call.getDouble("b"),
              let c = call.getDouble("c"), let d = call.getDouble("d") else {
            call.reject("Missing route coordinates")
            return
        }
        let start = CLLocationCoordinate2D(latitude: a, longitude: b)
        let end = CLLocationCoordinate2D(latitude: c, longitude: d)
        guard CLLocationCoordinate2DIsValid(start), CLLocationCoordinate2DIsValid(end) else {
            call.reject("Invalid route coordinates")
            return
        }
        DispatchQueue.main.async { [weak self] in
            #if targetEnvironment(simulator)
            let allowed = ["staging-188-191-147-129.sslip.io"]
            #else
            let allowed = ["dakka.co.il", "www.dakka.co.il"]
            #endif
            guard let host = self?.bridge?.viewController,
                  let url = self?.bridge?.webView?.url, url.scheme == "https",
                  allowed.contains(url.host ?? ""), (url.port ?? 443) == 443,
                  host.presentedViewController == nil, host.view.window != nil else {
                call.reject("Route unavailable")
                return
            }
            let screen = DeliveryRouteController()
            screen.points = [start, end]
            screen.english = call.getString("lang") == "en"
            let nav = UINavigationController(rootViewController: screen)
            nav.overrideUserInterfaceStyle = .dark
            host.present(nav, animated: true) { call.resolve() }
        }
    }
}

private final class DeliveryRouteController: UIViewController, MKMapViewDelegate {
    var points: [CLLocationCoordinate2D] = []
    var english = false
    private let map = MKMapView()
    private var directions: MKDirections?
    private var timeout: DispatchWorkItem?
    private var hasRoute = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        navigationItem.title = english ? "Driving route" : "מסלול נסיעה"
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .close, target: self, action: #selector(closeRoute))
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: english ? "Navigate" : "ניווט", style: .plain, target: self, action: #selector(navigate))
        navigationController?.navigationBar.tintColor = UIColor(red: 0.65, green: 1, blue: 0.08, alpha: 1)
        map.delegate = self
        map.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(map)
        let area = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([map.topAnchor.constraint(equalTo: area.topAnchor),
            map.bottomAnchor.constraint(equalTo: area.bottomAnchor), map.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            map.trailingAnchor.constraint(equalTo: area.trailingAnchor)])
        for (i, point) in points.enumerated() {
            let pin = MKPointAnnotation()
            pin.coordinate = point
            pin.title = i == 0 ? "A" : "B"
            map.addAnnotation(pin)
        }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !hasRoute, directions == nil, points.count == 2 else { return }
        map.showAnnotations(map.annotations, animated: false)
        requestRoute(retries: 1)
    }

    private func requestRoute(retries: Int) {
        guard view.window != nil, points.count == 2, directions == nil, !hasRoute else { return }
        navigationItem.title = english ? "Finding route…" : "מחפש מסלול…"
        let request = MKDirections.Request()
        request.source = MKMapItem(placemark: MKPlacemark(coordinate: points[0]))
        request.destination = MKMapItem(placemark: MKPlacemark(coordinate: points[1]))
        request.transportType = .automobile
        let query = MKDirections(request: request)
        directions = query
        // A cold simulator or a poor connection can leave directions pending indefinitely.
        let deadline = DispatchWorkItem { [weak self, weak query] in
            guard let self = self, let query = query, self.directions === query else { return }
            self.cancelRequest()
            self.routeFailed(retries: retries)
        }
        timeout = deadline
        DispatchQueue.main.asyncAfter(deadline: .now() + 28, execute: deadline)
        query.calculate { [weak self, weak query] response, error in
            guard let self = self, let query = query, self.directions === query else { return }
            self.timeout?.cancel()
            self.timeout = nil
            self.directions = nil
            guard self.view.window != nil else { return }
            guard let route = response?.routes.first, route.polyline.pointCount > 1 else {
                let transient = (error as NSError?)?.domain == NSURLErrorDomain
                self.routeFailed(retries: transient ? retries : 0)
                return
            }
            self.hasRoute = true
            self.map.addOverlay(route.polyline)
            self.map.setVisibleMapRect(route.polyline.boundingMapRect, edgePadding: UIEdgeInsets(top: 85, left: 45, bottom: 60, right: 45), animated: false)
            self.navigationItem.title = String(format: "%.1f %@", route.distance / 1000, self.english ? "km" : "ק״מ")
            #if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.environment["DAKKA_SMOKE"] == "1" &&
                self.map.annotations.compactMap({ ($0 as? MKPointAnnotation)?.title }).sorted() == ["A", "B"] &&
                self.map.overlays.contains(where: { $0 is MKPolyline }) {
                try? (self.english ? "en" : "he").write(toFile: NSTemporaryDirectory() + "dakka-map-ready", atomically: true, encoding: .utf8)
            }
            #endif
        }
    }
    private func cancelRequest() {
        timeout?.cancel()
        timeout = nil
        let current = directions
        directions = nil
        current?.cancel()
    }
    private func routeFailed(retries: Int) {
        guard view.window != nil else { return }
        if retries > 0 {
            requestRoute(retries: retries - 1)
            return
        }
        let retry = UIButton(type: .system)
        retry.setTitle(english ? "Retry route" : "נסה שוב", for: .normal)
        retry.addTarget(self, action: #selector(retryRoute), for: .touchUpInside)
        retry.sizeToFit()
        navigationItem.titleView = retry
        navigationItem.title = english ? "Route unavailable" : "המסלול אינו זמין"
    }
    @objc private func retryRoute() {
        navigationItem.titleView = nil
        requestRoute(retries: 0)
    }
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        cancelRequest()
    }
    @objc private func closeRoute() { cancelRequest(); dismiss(animated: true) }
    @objc private func navigate() {
        let items = points.map { MKMapItem(placemark: MKPlacemark(coordinate: $0)) }
        MKMapItem.openMaps(with: items, launchOptions: [MKLaunchOptionsDirectionsModeKey: MKLaunchOptionsDirectionsModeDriving])
    }
    func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
        guard let pin = annotation as? MKPointAnnotation else { return nil }
        let marker = MKMarkerAnnotationView(annotation: pin, reuseIdentifier: nil)
        marker.displayPriority = .required
        marker.glyphText = pin.title
        marker.markerTintColor = pin.title == "A" ? UIColor(red: 0.46, green: 0.27, blue: 0.81, alpha: 1) : UIColor(red: 0.22, green: 0.52, blue: 0, alpha: 1)
        return marker
    }
    func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
        guard let line = overlay as? MKPolyline else { return MKOverlayRenderer(overlay: overlay) }
        let renderer = MKPolylineRenderer(polyline: line)
        renderer.strokeColor = UIColor(red: 0.65, green: 1, blue: 0.08, alpha: 1)
        renderer.lineWidth = 5
        return renderer
    }
}
