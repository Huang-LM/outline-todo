import AppKit
import WebKit
import UniformTypeIdentifiers

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    let fm = FileManager.default
    var window: NSWindow!
    var web: WKWebView!
    var child: Process?
    var serverURL: URL?
    var tempDirectory: URL?
    var timer: Timer?
    var stopping = false
    var allowClose = false
    var windowClosing = false

    func applicationDidFinishLaunching(_ note: Notification) {
        makeMenu()
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 818),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Outline Todo"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(srgbRed: 0.957, green: 0.953, blue: 0.925, alpha: 1)
        window.delegate = self
        window.minSize = NSSize(width: 750, height: 480)
        window.center()
        window.setFrameAutosaveName("OutlineTodoMainWindow")
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(self, name: "colorScheme")
        web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        window.contentView = web
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        do { try startServer() } catch { fail(error.localizedDescription) }
    }

    func makeMenu() {
        let bar = NSMenu()
        let appItem = NSMenuItem()
        bar.addItem(appItem)
        let appMenu = NSMenu()
        appItem.submenu = appMenu
        appMenu.addItem(withTitle: "关于 Outline Todo", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏 Outline Todo", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "退出 Outline Todo", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let editItem = NSMenuItem()
        bar.addItem(editItem)
        let edit = NSMenu(title: "编辑")
        editItem.submenu = edit
        for (name, action, key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("拷贝","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle: name, action: Selector(action), keyEquivalent: key)
        }
        edit.addItem(.separator())
        edit.addItem(withTitle: "跨清单搜索…", action: #selector(openTaskSearch), keyEquivalent: "k").target = self
        let winItem = NSMenuItem()
        bar.addItem(winItem)
        let winMenu = NSMenu(title: "窗口")
        winItem.submenu = winMenu
        winMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        winMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.windowsMenu = winMenu
        NSApp.mainMenu = bar
    }

    @objc func openTaskSearch() {
        web?.evaluateJavaScript("window.openTaskSearch?.()", completionHandler: nil)
    }

    func startServer() throws {
        guard let resources = Bundle.main.resourceURL else { throw CocoaError(.fileReadNoSuchFile) }
        let support = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let data = support.appendingPathComponent("Outline Todo", isDirectory: true)
        try fm.createDirectory(at: data, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let temp = fm.temporaryDirectory.appendingPathComponent("outline-todo-" + UUID().uuidString, isDirectory: true)
        try fm.createDirectory(at: temp, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        tempDirectory = temp
        let ready = temp.appendingPathComponent("ready.json")
        let process = Process()
        #if BUNDLED_PYTHON
        process.executableURL = Bundle.main.executableURL?.deletingLastPathComponent().appendingPathComponent("OutlinePython")
        var environment = ProcessInfo.processInfo.environment.filter { !$0.key.hasPrefix("PYTHON") }
        environment["PYTHONHOME"] = resources.appendingPathComponent("python").path
        process.environment = environment
        #else
        process.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        #endif
        process.arguments = ["-s", "-S", "-B", resources.appendingPathComponent("server.py").path,
                             "--db", data.appendingPathComponent("tasks.sqlite3").path,
                             "--preferred-port", String(UserDefaults.standard.integer(forKey: "servicePort")),
                             "--ready-file", ready.path]
        let log = data.appendingPathComponent("runtime.log")
        if !fm.fileExists(atPath: log.path) { fm.createFile(atPath: log.path, contents: nil, attributes: [.posixPermissions: 0o600]) }
        let handle = try FileHandle(forWritingTo: log)
        handle.seekToEndOfFile()
        process.standardError = handle
        process.standardOutput = handle
        process.terminationHandler = { [weak self] child in
            DispatchQueue.main.async {
                guard let self = self, !self.stopping else { return }
                self.timer?.invalidate()
                self.fail("本地数据服务已退出（状态 \(child.terminationStatus)）。请重新打开应用。")
            }
        }
        try process.run()
        child = process
        let deadline = Date().addingTimeInterval(18)
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] t in
            guard let self = self else { t.invalidate(); return }
            if let bytes = try? Data(contentsOf: ready),
               let info = try? JSONSerialization.jsonObject(with: bytes) as? [String:Any],
               let str = info["url"] as? String, let url = URL(string: str), url.host == "127.0.0.1", url.scheme == "http" {
                t.invalidate()
                self.serverURL = url
                if let port = url.port { UserDefaults.standard.set(port, forKey: "servicePort") }
                self.web.load(URLRequest(url: url))
            } else if Date() > deadline {
                t.invalidate()
                self.fail("本地服务启动超时。请重新打开应用。")
            }
        }
    }

    func fail(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "Outline Todo 未能打开"
        alert.informativeText = message
        alert.addButton(withTitle: "关闭")
        alert.runModal()
        NSApp.terminate(nil)
    }
    func flush(_ completion: @escaping (Bool) -> Void) {
        guard let view = web, serverURL != nil else { completion(true); return }
        view.callAsyncJavaScript("if (window.flushTaskEdits) await window.flushTaskEdits(); return true;",
                                 arguments: [:], in: nil, in: .page) { result in
            if case .failure(_) = result {
                let alert = NSAlert()
                alert.messageText = "最后的编辑尚未确认保存"
                alert.informativeText = "可以返回清单后再试一次。"
                alert.addButton(withTitle: "返回清单")
                alert.addButton(withTitle: "仍然退出")
                completion(alert.runModal() == .alertSecondButtonReturn)
            } else { completion(true) }
        }
    }
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if allowClose || stopping { return true }
        if !windowClosing {
            windowClosing = true
            flush { [weak self] saved in
                guard let self = self else { return }
                self.windowClosing = false
                if saved { self.allowClose = true; sender.close() }
            }
        }
        return false
    }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if allowClose || stopping || serverURL == nil { return .terminateNow }
        flush { [weak self] saved in
            self?.allowClose = saved
            sender.reply(toApplicationShouldTerminate: saved)
        }
        return .terminateLater
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ note: Notification) {
        stopping = true
        timer?.invalidate()
        if let c = child, c.isRunning { c.terminate(); c.waitUntilExit() }
        if let tmp = tempDirectory { try? fm.removeItem(at: tmp) }
    }
    func sameService(_ url: URL) -> Bool {
        guard let origin = serverURL else { return false }
        return url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "colorScheme", message.frameInfo.isMainFrame,
              let url = message.frameInfo.request.url, sameService(url) else { return }
        let body = message.body as? [String: Any]
        guard let scheme = (body?["scheme"] ?? message.body) as? String, ["light", "dark"].contains(scheme) else { return }
        window.appearance = NSAppearance(named: scheme == "dark" ? .darkAqua : .aqua)
        if let hex = body?["background"] as? String, let color = Self.color(hex: hex) {
            window.backgroundColor = color
        }
    }
    static func color(hex: String) -> NSColor? {
        guard hex.count == 7, hex.hasPrefix("#"), let value = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        return NSColor(srgbRed: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255,
                       blue: CGFloat(value & 0xff) / 255, alpha: 1)
    }
    func openExternal(_ url: URL) {
        if ["https","http"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if sameService(url) {
            decisionHandler(action.shouldPerformDownload || url.path.hasSuffix("/markdown") ? .download : .allow)
        } else if url.scheme == "blob", action.shouldPerformDownload {
            decisionHandler(.download)
        } else {
            if action.navigationType == .linkActivated { openExternal(url) }
            decisionHandler(.cancel)
        }
    }
    func webView(_ webView: WKWebView, createWebViewWith config: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if sameService(url) { webView.load(action.request) } else { openExternal(url) }
        }
        return nil
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for: window) { status in completionHandler(status == .OK ? panel.url : nil) }
    }
    func webView(_ webView: WKWebView, runOpenPanelWith params: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = params.allowsMultipleSelection
        panel.beginSheetModal(for: window) { status in completionHandler(status == .OK ? panel.urls : nil) }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { result in completionHandler(result == .alertFirstButtonReturn) }
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }
}
let app = NSApplication.shared
let delegate = AppDelegate()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
