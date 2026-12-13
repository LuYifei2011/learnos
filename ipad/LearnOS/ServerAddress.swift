import Foundation

struct ServerAddress: Equatable {
    let url: URL

    init?(_ address: String) {
        let input = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard var parts = URLComponents(string: input.contains("://") ? input : "https://" + input),
              let host = parts.host?.lowercased(), !host.isEmpty,
              let scheme = parts.scheme?.lowercased(),
              scheme == "https" || (scheme == "http" && Self.isLocal(host)),
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.path.isEmpty || parts.path == "/", (1...65535).contains(parts.port ?? 443)
        else { return nil }
        parts.host = host
        parts.scheme = scheme
        if parts.port == Self.defaultPort(scheme) { parts.port = nil }
        parts.path = "/"
        guard let url = parts.url else { return nil }
        self.url = url
    }

    private static func isLocal(_ host: String) -> Bool {
        if ["localhost", "[::1]", "::1"].contains(host) || host.hasSuffix(".local") { return true }
        let components = host.split(separator: ".", omittingEmptySubsequences: false)
        let bytes = components.compactMap { UInt8($0) }
        guard components.count == 4, bytes.map(String.init).joined(separator: ".") == host else { return false }
        return host == "127.0.0.1" || bytes[0] == 10 ||
            (bytes[0] == 172 && (16...31).contains(bytes[1])) || (bytes[0] == 192 && bytes[1] == 168)
    }

    private static func defaultPort(_ scheme: String) -> Int { scheme == "https" ? 443 : 80 }

    func matches(_ scheme: String, _ host: String, _ port: Int?) -> Bool {
        let standard = Self.defaultPort(scheme)
        let normalized = host.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).lowercased()
        return scheme == url.scheme && normalized == url.host?.lowercased() &&
            (port ?? standard) == (url.port ?? standard)
    }

    func contains(_ other: URL?) -> Bool {
        guard let other, let scheme = other.scheme, let host = other.host else { return false }
        return matches(scheme, host, other.port)
    }
}
