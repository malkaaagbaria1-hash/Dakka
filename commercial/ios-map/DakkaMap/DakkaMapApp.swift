import SwiftUI
import MapKit
import PhotosUI
import Vision

enum MapLanguage: String {
    case he, en
    var title: String { self == .he ? "דקה · מפת ההדגמה" : "Dakka · Demo map" }
    var instructions: String { self == .he ? "התחברו לרשת של ההדגמה ובחרו תמונה עם קוד QR או הדביקו קישור לחדר. כל המיקומים מדומים." : "Join the demo Wi-Fi, then choose a QR image or paste the room link. All locations are simulated." }
    var photo: String { self == .he ? "קריאת קוד מתמונה" : "Read QR from photo" }
    var room: String { self == .he ? "קישור לחדר" : "Room link" }
    var connect: String { self == .he ? "התחברות" : "Connect" }
    var invalid: String { self == .he ? "לא ניתן לקרוא את הקישור לחדר ההדגמה." : "Could not read the demo room link." }
    var pickup: String { self == .he ? "איסוף" : "Pickup" }
    var dropoff: String { self == .he ? "מסירה" : "Drop-off" }
    var header: String { self == .he ? "דקה · הדגמה" : "Dakka · Demo" }
    var center: String { self == .he ? "מרכוז" : "Recenter" }
    var exit: String { self == .he ? "יציאה" : "Exit" }
    var failure: String { self == .he ? "העדכון נפסק. בדקו את הרשת ואת קוד החדר." : "Updates stopped. Check your network and room code." }
    var updated: String { self == .he ? "עדכון אחרון %@ · מיקומים מדומים" : "Updated %@ · Simulated locations" }
    var order: String { self == .he ? "משלוח" : "Delivery" }
    var apple: String { self == .he ? "Apple Maps · %.1f ק״מ · %.0f דקות" : "Apple Maps · %.1f km · %.0f min" }
    var estimate: String { self == .he ? "אומדן בהדגמה · %.1f ק״מ · %.0f דקות" : "Demo estimate · %.1f km · %.0f min" }
    var routeError: String { self == .he ? "לא ניתן לחשב את מסלול הנסיעה." : "Unable to calculate the driving route." }
    var loading: String { self == .he ? "מחשב מסלול…" : "Calculating…" }
    var calculate: String { self == .he ? "חישוב מסלול" : "Get route" }
    var open: String { self == .he ? "פתיחה במפות" : "Open in Maps" }
    var privacy: String { self == .he ? "שני הכפתורים משתמשים בנקודות ההדגמה במפות Apple." : "Both buttons use demo coordinates with Apple Maps." }
    var waiting: String { self == .he ? "ממתינים להזמנה ממסך ההדגמה" : "Waiting for a delivery from the demo" }
    var language: String { self == .he ? "שפה" : "Language" }
    var pending: String { self == .he ? "ממתין לשיבוץ" : "Open" }
    var assigned: String { self == .he ? "שובץ שליח" : "Assigned" }
    var picked: String { self == .he ? "בדרך" : "In transit" }

    func status(_ value: String) -> String {
        switch value {
        case "open": return pending
        case "assigned": return assigned
        case "picked": return picked
        default: return order
        }
    }
}

@main
struct DakkaMapApp: App {
    @AppStorage("mapLanguage") private var lang: MapLanguage = .he

    var body: some Scene {
        WindowGroup {
            VStack(spacing: 0) {
                Picker(lang.language, selection: $lang) {
                    Text("עברית").tag(MapLanguage.he)
                    Text("English").tag(MapLanguage.en)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)
                .padding(.top, 8)
                .environment(\.layoutDirection, .leftToRight)
                RoomScreen(lang: lang)
            }
            .environment(\.locale, Locale(identifier: lang.rawValue))
            .environment(\.layoutDirection, lang == .he ? .rightToLeft : .leftToRight)
            .preferredColorScheme(.dark)
            .tint(Color(red: 0.65, green: 1, blue: 0.1))
        }
    }
}

struct RoomScreen: View {
    let lang: MapLanguage
    @State private var link = ""
    @State private var photo: PhotosPickerItem?
    @State private var room: Room?
    @State private var invalid = false

    private func connect(_ raw: String) {
        room = Room(raw)
        invalid = room == nil
        link = ""
    }

    var body: some View {
        if let current = room {
            FleetMap(lang: lang, room: current) { room = nil }
        } else {
            VStack(spacing: 22) {
                Image(systemName: "map.fill").font(.system(size: 50)).foregroundStyle(.purple)
                Text(lang.title).font(.title.bold())
                Text(lang.instructions)
                PhotosPicker(selection: $photo, matching: .images) {
                    Label(lang.photo, systemImage: "qrcode.viewfinder")
                }
                SecureField(lang.room, text: $link)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .textFieldStyle(.roundedBorder)
                Button(lang.connect) { connect(link) }.buttonStyle(.borderedProminent).disabled(link.isEmpty)
                if invalid { Text(lang.invalid).foregroundStyle(.orange) }
            }
            .padding(28)
            .task(id: photo) {
                guard let item = photo else { return }
                do {
                    guard let data = try await item.loadTransferable(type: Data.self) else { throw URLError(.badURL) }
                    let value = try await Task.detached(priority: .userInitiated) {
                        let request = VNDetectBarcodesRequest()
                        request.symbologies = [.qr]
                        try VNImageRequestHandler(data: data, options: [:]).perform([request])
                        return request.results?.first?.payloadStringValue ?? ""
                    }.value
                    if !Task.isCancelled { connect(value) }
                } catch { invalid = true }
                if !Task.isCancelled { photo = nil }
            }
        }
    }
}

extension Point {
    var coordinate: CLLocationCoordinate2D { .init(latitude: latitude, longitude: longitude) }
    func item(_ name: String) -> MKMapItem {
        let item = MKMapItem(placemark: MKPlacemark(coordinate: coordinate))
        item.name = name
        return item
    }
}

struct FleetMap: View {
    let lang: MapLanguage
    let room: Room
    let disconnect: () -> Void
    @Environment(\.scenePhase) private var phase
    @State private var data = Snapshot(couriers: [], orders: [])
    @State private var selected = ""
    @State private var camera: MapCameraPosition = .automatic
    @State private var updated: Date?
    @State private var failed = false
    @State private var route: MKRoute?
    @State private var loading = false
    @State private var routeFailed = false
    @State private var directions: MKDirections?

    private var order: Delivery? { data.orders.first(where: { $0.id == selected }) }

    private func resetRoute() {
        directions?.cancel()
        directions = nil
        route = nil
        routeFailed = false
        loading = false
        camera = .automatic
    }

    private func calculate(_ delivery: Delivery) {
        resetRoute()
        let request = MKDirections.Request()
        request.source = delivery.from.item(lang.pickup)
        request.destination = delivery.to.item(lang.dropoff)
        request.transportType = .automobile
        let search = MKDirections(request: request)
        directions = search
        loading = true
        search.calculate { response, _ in
            guard directions === search else { return }
            route = response?.routes.first
            routeFailed = route == nil
            loading = false
            directions = nil
            camera = .automatic
        }
    }

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Text(lang.header).font(.headline)
                Spacer()
                Button(lang.center) { camera = .automatic }
                Button(lang.exit, action: disconnect)
            }.padding(.horizontal)
            if failed {
                Text(lang.failure).foregroundStyle(.orange)
            } else if let updated {
                Text(String(format: lang.updated, updated.formatted(.dateTime.locale(Locale(identifier: lang.rawValue)).hour().minute().second()))).font(.caption)
            } else { ProgressView() }
            Map(position: $camera) {
                ForEach(data.couriers) { courier in
                    if let point = courier.location {
                        Marker(courier.name, systemImage: "bicycle", coordinate: point.coordinate)
                            .tint(courier.id == order?.courier ? .yellow : (courier.available ? .green : .gray))
                    }
                }
                if let d = order {
                    Marker(lang.pickup, coordinate: d.from.coordinate).tint(.green)
                    Marker(lang.dropoff, coordinate: d.to.coordinate).tint(.purple)
                }
                if let route {
                    MapPolyline(route.polyline).stroke(.purple, lineWidth: 5)
                }
            }
            .mapControls { MapCompass(); MapScaleView() }
            if let d = order {
                Picker(lang.order, selection: $selected) {
                    ForEach(data.orders) { o in
                        Text("#\(o.id.prefix(8)) · \(lang.status(o.status))").tag(o.id)
                    }
                }.onChange(of: selected) { _, _ in resetRoute() }
                if let route {
                    Text(String(format: lang.apple, route.distance / 1000, ceil(route.expectedTravelTime / 60)))
                } else {
                    Text(String(format: lang.estimate, d.meters / 1000, d.eta))
                }
                if routeFailed { Text(lang.routeError).foregroundStyle(.orange) }
                HStack {
                    Button(loading ? lang.loading : lang.calculate) { calculate(d) }.disabled(loading)
                    Button(lang.open) {
                        MKMapItem.openMaps(with: [d.from.item(lang.pickup), d.to.item(lang.dropoff)],
                            launchOptions: [MKLaunchOptionsDirectionsModeKey: MKLaunchOptionsDirectionsModeDriving])
                    }
                }.buttonStyle(.bordered)
                Text(lang.privacy).font(.caption)
            } else if !failed { Text(lang.waiting) }
        }
        .padding(.vertical, 8)
        .onDisappear { resetRoute() }
        .task(id: phase) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                do {
                    let next = try await RoomClient.read(room)
                    try Task.checkCancellation()
                    data = next
                    if !next.orders.contains(where: { $0.id == selected }) {
                        selected = next.orders.first?.id ?? ""
                        resetRoute()
                    }
                    updated = Date()
                    failed = false
                } catch {
                    if Task.isCancelled { return }
                    failed = true
                    data = Snapshot(couriers: [], orders: [])
                    resetRoute()
                }
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }
}
