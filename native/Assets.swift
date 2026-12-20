import Foundation
import WebKit

let appScheme = "threadboard"
let appHost = "workspace"
let startURL = URL(string: "threadboard://workspace/index.html")!

func isWorkspaceURL(_ url: URL?) -> Bool {
    guard let url else { return false }
    return url.scheme == appScheme && url.host == appHost && url.port == nil && url.user == nil && url.password == nil
}

final class Assets: NSObject, WKURLSchemeHandler {
    private let base: URL
    private let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8",
                         "css": "text/css; charset=utf-8", "svg": "image/svg+xml", "png": "image/png"]
    private let policy = "default-src 'self'; object-src 'none'; connect-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'none'; base-uri 'none'; form-action 'none'"

    init(base: URL) { self.base = base.resolvingSymlinksInPath() }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, isWorkspaceURL(url), task.request.httpMethod == "GET" else {
            task.didFailWithError(URLError(.unsupportedURL)); return
        }
        let components = url.path.split(separator: "/")
        let safe = components.allSatisfy { $0.range(of: #"^[A-Za-z0-9_.-]+$"#,options:.regularExpression) != nil && !$0.hasPrefix(".") }
        let file = base.appendingPathComponent(components.isEmpty ? "index.html" : components.joined(separator: "/")).resolvingSymlinksInPath()
        guard safe, file.path.hasPrefix(base.path + "/"), let type = types[file.pathExtension],
              let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": type, "Content-Security-Policy": policy,
            "X-Content-Type-Options": "nosniff",
            "Access-Control-Allow-Origin": "threadboard://workspace",
        ])!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}
