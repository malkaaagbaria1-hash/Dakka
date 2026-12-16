import Foundation

struct Room: Equatable {
    let origin: String
    let key: String
    init?(_ link: String) {
        let raw = link.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let u = URLComponents(string: raw),
              u.scheme == "http", let host = u.host, let port = u.port, (1...65535).contains(port),
              let fragment = u.fragment, fragment.hasPrefix("room=") else { return nil }
        let octets = host.split(separator: ".").compactMap { UInt8($0) }
        guard octets.count == 4, octets.map({ String($0) }).joined(separator: ".") == host,
              octets[0] == 10 || (octets[0] == 192 && octets[1] == 168) ||
              (octets[0] == 172 && (16...31).contains(octets[1])) else { return nil }
        let token = String(fragment.dropFirst(5))
        let base = "http://\(host):\(port)"
        guard token.range(of: "^[A-Za-z0-9_-]{24}$", options: .regularExpression) != nil,
              raw == base + "/#room=" + token else { return nil }
        origin = base
        key = token
    }

    func request() throws -> URLRequest {
        guard let url = URL(string: origin + "/api") else { throw URLError(.badURL) }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 6)
        req.httpMethod = "POST"
        req.setValue(origin, forHTTPHeaderField: "Origin")
        req.setValue(key, forHTTPHeaderField: "X-Room")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(["action": "mapSnapshot"])
        return req
    }
}

struct Point: Decodable, Equatable {
    let latitude: Double
    let longitude: Double
    init(from decoder: Decoder) throws {
        let pair = try [Double](from: decoder)
        guard pair.count == 2, (-90...90).contains(pair[0]), (-180...180).contains(pair[1])
        else { throw URLError(.cannotParseResponse) }
        latitude = pair[0]
        longitude = pair[1]
    }
}

struct Courier: Decodable, Identifiable {
    let id, name: String
    let location: Point?
    let available: Bool
}

struct Delivery: Decodable, Identifiable {
    let id, status: String
    let courier: String?
    let from, to: Point
    let meters, eta: Double
}

struct Snapshot: Decodable {
    let couriers: [Courier]
    let orders: [Delivery]
}

private final class LocalOnly: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

enum RoomClient {
    static let session = URLSession(configuration: .ephemeral, delegate: LocalOnly(), delegateQueue: nil)
    static func read(_ room: Room) async throws -> Snapshot {
        let (data, response) = try await session.data(for: room.request())
        guard let http = response as? HTTPURLResponse, http.statusCode == 200,
              data.count < 2_000_000 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(Snapshot.self, from: data)
    }
}
