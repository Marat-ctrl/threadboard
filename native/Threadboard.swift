import AppKit
import UniformTypeIdentifiers
import WebKit

@MainActor
final class Desktop: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    private static let fileLimit = 20 * 1024 * 1024
    private var window: NSWindow!
    private(set) var web: WKWebView!
    private var requests: [UUID: Task<Void, Never>] = [:]
    private var filePanelOpen = false
    private var closing = false
    private var checkedClose = false
    #if THREADBOARD_QA
    var qa: DesktopQA?
    #endif

    func applicationDidFinishLaunching(_ notification: Notification) {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(Assets(base: Bundle.main.resourceURL!.appendingPathComponent("board",isDirectory:true)), forURLScheme: appScheme)
        #if THREADBOARD_QA
        if let qa { configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: qa.profile) }
        #endif
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "threadboard")
        web = WKWebView(frame:.zero, configuration:configuration)
        web.navigationDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.underPageBackgroundColor = .windowBackgroundColor
        window = NSWindow(contentRect:NSRect(x:0,y:0,width:1250,height:790),
                          styleMask:[.titled,.closable,.miniaturizable,.resizable,.fullSizeContentView],
                          backing:.buffered,defer:false)
        window.title = "Threadboard"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width:710,height:520)
        window.setFrameAutosaveName("ThreadboardWindow")
        window.delegate = self
        window.collectionBehavior = [.fullScreenPrimary]
        let content = NSView()
        window.contentView = content
        content.addSubview(web)
        web.translatesAutoresizingMaskIntoConstraints = false
        let top = (window.contentLayoutGuide as? NSLayoutGuide)?.topAnchor ?? content.safeAreaLayoutGuide.topAnchor
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo:content.leadingAnchor), web.trailingAnchor.constraint(equalTo:content.trailingAnchor),
            web.topAnchor.constraint(equalTo:top), web.bottomAnchor.constraint(equalTo:content.bottomAnchor),
        ])
        makeMenus()
        window.makeKeyAndOrderFront(nil)
        web.load(URLRequest(url:startURL))
        #if THREADBOARD_QA
        qa?.start(on: self)
        #endif
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { true }
    func applicationShouldHandleReopen(_ sender:NSApplication, hasVisibleWindows flag:Bool) -> Bool {
        window?.makeKeyAndOrderFront(nil)
        return true
    }

    func windowShouldClose(_ sender:NSWindow) -> Bool {
        if checkedClose { checkedClose = false; return true }
        guard !filePanelOpen, !closing else { return false }
        checkEdits { [self] canClose in
            guard canClose else { return }
            checkedClose = true
            sender.performClose(nil)
        }
        return false
    }

    func applicationShouldTerminate(_ sender:NSApplication) -> NSApplication.TerminateReply {
        guard !filePanelOpen, !closing else { return .terminateCancel }
        checkEdits { success in sender.reply(toApplicationShouldTerminate:success) }
        return .terminateLater
    }

    private func checkEdits(_ completion:@escaping (Bool)->Void) {
        closing = true
        Task {
            let js = """
            for(let attempt=0; attempt<50; attempt++){
              if (document.getElementById('save-dot')?.dataset.state !== 'saving' && !document.getElementById('confirm-apply')?.matches(':disabled')) {
                return document.getElementById('save-dot')?.dataset.state !== 'failed';
              }
              await new Promise(resolve=>setTimeout(resolve,100));
            }
            return false;
            """
            let safe = (try? await web.callAsyncJavaScript(js,arguments:[:],in:nil,contentWorld:.page)) as? Bool
            closing = false
            if safe == true { completion(true); return }
            let alert = NSAlert()
            alert.messageText = "Some changes may not be saved"
            alert.informativeText = "Keep Threadboard open to retry saving or export your workspace."
            alert.addButton(withTitle:"Keep Open")
            alert.addButton(withTitle:"Close Anyway")
            alert.beginSheetModal(for:window) { result in completion(result == .alertSecondButtonReturn) }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.targetFrame?.isMainFrame == true && isWorkspaceURL(url) {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated, let url, ["https","http","mailto"].contains(url.scheme ?? "") {
            NSWorkspace.shared.open(url)
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, isWorkspaceURL(message.frameInfo.request.url),
              let data = message.body as? [String:Any], let action = data["action"] as? String else {
            reply(nil,"Unsupported request."); return
        }
        switch action {
        case "open":
            #if THREADBOARD_QA
            if let qa, let url = qa.importURL {
                do { reply(try Self.backupPayload(url),nil) }
                catch { reply(nil,"Could not read QA backup.") }
                return
            }
            #endif
            openBackup(reply)
        case "save":
            guard let name = data["name"] as? String, let text = data["text"] as? String,
                  text.utf8.count <= Self.fileLimit else { reply(nil,"Invalid export."); return }
            #if THREADBOARD_QA
            if let qa, let url = qa.exportURL {
                do { try Self.writeExport(text,to:url); reply(true,nil) }
                catch { reply(nil,"Could not write QA export.") }
                return
            }
            #endif
            saveDocument(name: name, text:text, reply:reply)
        case "clipboard":
            guard let value = data["text"] as? String, value.utf8.count <= 1024 * 1024 else { reply(nil,"Invalid clipboard text."); return }
            let clipboard = NSPasteboard.general
            clipboard.clearContents()
            if clipboard.setString(value,forType:.string) { reply(true,nil) }
            else { reply(nil,"Could not copy text.") }
        case "ai":
            guard let value = data["id"] as? String, let id = UUID(uuidString:value), requests.isEmpty,
                  let request = data["request"] as? [String:Any] else { reply(nil,"Invalid assistant request."); return }
            requests[id] = Task {
                let output = await Assistant.send(request)
                requests[id] = nil
                reply(output,nil)
            }
        case "cancelAI":
            if let value = data["id"] as? String, let id = UUID(uuidString:value) { requests[id]?.cancel() }
            reply(true,nil)
        default: reply(nil,"Unsupported request.")
        }
    }

    static func backupPayload(_ url: URL) throws -> [String:String] {
        let values = try url.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey])
        guard values.isRegularFile == true, let size = values.fileSize, size <= fileLimit else { throw CocoaError(.fileReadTooLarge) }
        let data = try Data(contentsOf:url)
        guard data.count <= fileLimit, let text = String(data:data,encoding:.utf8) else { throw CocoaError(.fileReadCorruptFile) }
        return ["name":url.lastPathComponent,"text":text]
    }

    private func openBackup(_ reply:@escaping (Any?,String?) -> Void) {
        guard !filePanelOpen else { reply(nil,"A file dialog is already open."); return }
        let panel = NSOpenPanel()
        panel.title = "Import from Threadboard"
        panel.prompt = "Review backup"
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        filePanelOpen = true
        panel.beginSheetModal(for:window) { [self] response in
            filePanelOpen = false
            guard response == .OK, let url = panel.url else { reply(NSNull(),nil); return }
            do { reply(try Self.backupPayload(url),nil) }
            catch { reply(nil,"Could not read a UTF-8 JSON backup under 20 MB.") }
        }
    }

    private static func writeExport(_ text:String,to url:URL) throws {
        try text.write(to:url,atomically:true,encoding:.utf8)
    }

    private func saveDocument(name:String,text:String,reply:@escaping (Any?,String?) -> Void) {
        let filename = (name as NSString).lastPathComponent
        let ext = (filename as NSString).pathExtension.lowercased()
        guard !filePanelOpen, ["json","md"].contains(ext) else { reply(nil,"Invalid export."); return }
        let panel = NSSavePanel()
        panel.allowedContentTypes = ext == "json" ? [.json] : [UTType(filenameExtension:"md") ?? .plainText]
        panel.nameFieldStringValue = filename
        filePanelOpen = true
        panel.beginSheetModal(for:window) { [self] response in
            filePanelOpen = false
            guard response == .OK, let url = panel.url else { reply(NSNull(),nil); return }
            do { try Self.writeExport(text,to:url); reply(true,nil) }
            catch { reply(nil,"Could not save the selected file.") }
        }
    }

    private func click(_ id:String) {
        web.callAsyncJavaScript("if (!document.querySelector('dialog[open], #guide:not([hidden]), #app[aria-busy]')) document.getElementById(id)?.click()",
                                arguments:["id":id],in:nil,in:.page,completionHandler:nil)
    }
    @objc private func newNote() { click("new-note") }
    @objc private func importBackup() { click("import-workspace") }
    @objc private func exportBackup() { click("export-workspace") }
    @objc private func showGuide() { click("guide-open") }
    @objc private func showBoards() { click("sidebar-toggle") }

    private func makeMenus() {
        func add(_ root:NSMenu,_ title:String) -> NSMenu {
            let heading = NSMenuItem()
            let menu = NSMenu(title:title)
            root.addItem(heading)
            heading.submenu = menu
            return menu
        }
        func action(_ inMenu:NSMenu,_ title:String,_ selector:Selector,_ key:String = "",_ target:AnyObject? = nil) -> NSMenuItem {
            let item = NSMenuItem(title:title,action:selector,keyEquivalent:key)
            item.target = target
            inMenu.addItem(item)
            return item
        }
        let root = NSMenu()
        let app = add(root,"Threadboard")
        _ = action(app,"About Threadboard",#selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        app.addItem(.separator())
        _ = action(app,"Hide Threadboard",#selector(NSApplication.hide(_:)),"h")
        _ = action(app,"Quit Threadboard",#selector(NSApplication.terminate(_:)),"q")
        let file = add(root,"File")
        _ = action(file,"New Note",#selector(newNote),"n",self)
        file.addItem(.separator())
        _ = action(file,"Import from Threadboard…",#selector(importBackup),"o",self)
        _ = action(file,"Export Workspace…",#selector(exportBackup),"s",self)
        let edit = add(root,"Edit")
        for (title,command,key) in [("Cut","cut:","x"),("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")] {
            _ = action(edit,title,Selector(command),key)
        }
        let view = add(root,"View")
        _ = action(view,"Toggle Sidebar",#selector(showBoards),"",self)
        let full = action(view,"Toggle Full Screen",#selector(NSWindow.toggleFullScreen(_:)),"f")
        full.keyEquivalentModifierMask = [.command,.control]
        let windows = add(root,"Window")
        NSApplication.shared.windowsMenu = windows
        _ = action(windows,"Minimize",#selector(NSWindow.performMiniaturize(_:)),"m")
        let help = add(root,"Help")
        NSApplication.shared.helpMenu = help
        _ = action(help,"Threadboard Quick Guide",#selector(showGuide),"",self)
        NSApplication.shared.mainMenu = root
    }
}

@main struct Main {
    @MainActor static func main() {
        let app = NSApplication.shared
        let desktop = Desktop()
        #if THREADBOARD_QA
        desktop.qa = DesktopQA.fromArguments()
        #endif
        app.setActivationPolicy(.regular)
        app.delegate = desktop
        withExtendedLifetime(desktop) { app.run() }
    }
}
