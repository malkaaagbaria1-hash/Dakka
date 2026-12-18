import Foundation
import Capacitor
import CoreLocation

private final class ShiftNetworkPolicy: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// Background courier location during a shift.
/// The web app calls start({origin, token, shift, lang}) after the courier consents; the token is shift-scoped
/// and can only post GPS for that shift (server: enableLocation / gps_ tokens). Stops on stop() or when the server
/// rejects the token (shift ended, password changed, account blocked).
@objc(ShiftLocationPlugin)
public class ShiftLocationPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "ShiftLocationPlugin"
    public let jsName = "ShiftLocation"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise)
    ]
    private let manager = CLLocationManager()
    private var endpoint: URL?
    private var token = ""
    private var shift = ""
    private var lastSent = Date.distantPast
    private var pendingCall: CAPPluginCall?
    private var inFlight: URLSessionDataTask?
    private let transport: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 14
        return URLSession(configuration: config, delegate: ShiftNetworkPolicy(), delegateQueue: nil)
    }()
    deinit {
        transport.invalidateAndCancel()
    }

    public override func load() {
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        manager.distanceFilter = kCLDistanceFilterNone
        manager.activityType = .automotiveNavigation
        manager.pausesLocationUpdatesAutomatically = false
    }

    @objc func start(_ call: CAPPluginCall) {
        #if targetEnvironment(simulator)
        let allowed = ["https://staging-188-191-147-129.sslip.io"]
        #else
        let allowed = ["https://dakka.co.il", "https://188-191-147-129.sslip.io"]
        #endif
        guard let origin = call.getString("origin"),
              allowed.contains(origin),
              let url = URL(string: origin + "/api"),
              let token = call.getString("token"), token.range(of: "^gps_[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil,
              let shift = call.getString("shift"), shift.range(of: "^[A-Za-z0-9_-]{1,128}$", options: .regularExpression) != nil else {
            call.reject("Invalid arguments"); return
        }
        DispatchQueue.main.async {
            guard self.pendingCall == nil else { call.reject("locationPending"); return }
            self.inFlight?.cancel()
            self.endpoint = url; self.token = token; self.shift = shift
            self.lastSent = .distantPast
            switch self.manager.authorizationStatus {
            case .authorizedAlways, .authorizedWhenInUse: self.begin(); call.resolve(["active": true])
            case .denied, .restricted: self.halt(); call.reject("locationPermission")
            default: self.pendingCall = call; self.manager.requestAlwaysAuthorization()
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.pendingCall?.reject("locationStopped")
            self.pendingCall = nil
            self.halt(); call.resolve(["active": false])
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["active": self.pendingCall == nil && self.endpoint != nil && !self.token.isEmpty])
        }
    }

    private func begin() {
        manager.allowsBackgroundLocationUpdates = true
        manager.showsBackgroundLocationIndicator = true
        manager.startUpdatingLocation()
    }

    private func halt() {
        manager.stopUpdatingLocation()
        inFlight?.cancel()
        inFlight = nil
        endpoint = nil; token = ""; shift = ""
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard let call = pendingCall else {
            if manager.authorizationStatus == .denied || manager.authorizationStatus == .restricted { halt() }
            return
        }
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: pendingCall = nil; begin(); call.resolve(["active": true])
        case .denied, .restricted: pendingCall = nil; halt(); call.reject("locationPermission")
        default: break
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last, let url = endpoint, Date().timeIntervalSince(lastSent) >= 15,
              loc.timestamp.timeIntervalSinceNow >= -60, loc.timestamp.timeIntervalSinceNow <= 10,
              loc.horizontalAccuracy >= 0, loc.horizontalAccuracy <= 200 else { return }
        lastSent = Date()
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(token, forHTTPHeaderField: "Authorization")
        let body: [String: Any] = ["action": "gps", "shift": shift, "at": Int(loc.timestamp.timeIntervalSince1970 * 1000),
                                   "location": [loc.coordinate.latitude, loc.coordinate.longitude]]
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        let sentToken = token
        inFlight = transport.dataTask(with: req) { [weak self] _, response, _ in
            if let http = response as? HTTPURLResponse, http.statusCode == 401 || http.statusCode == 403 {
                DispatchQueue.main.async { if self?.token == sentToken { self?.halt() } }
            }
        }
        inFlight?.resume()
    }
}
