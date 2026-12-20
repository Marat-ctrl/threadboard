import AppKit
import WebKit

@MainActor
final class Runner: NSObject {
    let window: NSWindow
    let web: WKWebView
    let folder: URL
    let url: URL
    let mode: String
    var deadline: Timer?
    init(url: URL, folder: URL, width: Double, height: Double, mode: String) {
        self.url = url
        self.folder = folder
        self.mode = mode
        let rect = NSRect(x: 0, y: 0, width: width, height: height)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: rect, configuration: config)
        window = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = web
        window.isOpaque = true
        window.setFrameOrigin(NSPoint(x: -10000, y: 0))
        super.init()
    }
    func run() async throws {
        web.load(URLRequest(url: url))
        if mode == "welcome" {
            try await waitFor("!document.querySelector('.tb-canvas-empty')?.hidden && document.querySelector('.tb-canvas-empty')?.innerText.includes('Welcome to Threadboard') && !document.querySelector('.tb-canvas-card')")
            try await shot("welcome")
            try await js("document.querySelector('.tb-canvas-empty button').click()")
            try await waitFor("!document.getElementById('guide')?.hidden && document.getElementById('guide').innerText.includes('Scroll to zoom')")
            try await shot("guide")
            try await js("document.getElementById('guide-close').click(); document.getElementById('guide-open').click()")
            try await waitFor("!document.getElementById('guide').hidden")
            print("WebKit: empty board, guide opens and reopens")
            return
        }
        if mode != "before" {
            try await waitFor("document.getElementById('view-title')?.textContent.length > 0")
            try await js("""
            globalThis.seedComplete = false;
            Promise.all([import('/js/demo.js'), import('/js/storage.js')]).then(async ([fixture, storage]) => {
              await storage.saveWorkspace(fixture.demoWorkspace());
              localStorage.setItem('threadboard.welcome.v1','1');
              localStorage.removeItem('threadboard.view.v1');
              globalThis.seedComplete = true;
            }).catch(() => {});
            """)
            try await waitFor("globalThis.seedComplete === true")
            web.reload()
        }
        try await waitFor("document.querySelectorAll('.tb-canvas-card').length > 0")
        if mode == "before" { try await shot("before"); return }
        if mode == "qa" { try await interactions(); return }
        if mode == "polish" { try await polish(); return }
        if mode == "polish-qa" { try await polishInteractions(); try await interactions(); return }
        try await js("document.getElementById('appearance').open=true; document.getElementById('theme-choice').value='light'; document.getElementById('theme-choice').dispatchEvent(new Event('change')); document.getElementById('appearance').open=false")
        try await shot("board-light")
        try await js("document.getElementById('appearance').open=true; document.getElementById('theme-choice').value='dark'; document.getElementById('theme-choice').dispatchEvent(new Event('change')); document.getElementById('appearance').open=false")
        try await shot("board-dark")
        try await js("document.querySelector('[data-placement-id=p-railcar]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:320,clientY:250})); [...document.querySelectorAll('#editor-host button')].find(x=>x.textContent==='Preview').click()")
        try await waitFor("document.querySelector('.ed-preview').innerText.includes('Open-gangway')")
        try await js("document.querySelector('[aria-label=\"Fit board\"]').click()")
        try await shot("editor-dark")
        try await js("[...document.querySelectorAll('#editor-host button')].find(x=>x.textContent==='Close').click(); document.getElementById('table-tab').click()")
        try await waitFor("document.querySelectorAll('tbody tr').length >= 4")
        try await js("document.getElementById('appearance').open=true; document.getElementById('theme-choice').value='light'; document.getElementById('theme-choice').dispatchEvent(new Event('change')); document.getElementById('appearance').open=false")
        try await shot("table-light")
        print("WebKit extracted visible board, editor and table")
    }
    func polish() async throws {
        try await shot("board");
        try await js("document.querySelector('[data-placement-id=p-railcar]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:320,clientY:250})); [...document.querySelectorAll('#editor-host button')].find(x=>x.textContent==='Preview').click(); document.querySelector('[aria-label=\"Fit board\"]').click()");
        try await waitFor("document.querySelector('.ed-preview').innerText.includes('Open-gangway')");
        try await shot("inspector");
        try await js("[...document.querySelectorAll('#editor-host button')].find(x=>x.textContent==='Close').click(); window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true})); document.getElementById('picker-query').value='Railcar'; document.getElementById('picker-query').dispatchEvent(new Event('input',{bubbles:true}))");
        try await waitFor("document.getElementById('picker').open&&document.getElementById('picker-results').innerText.includes('Railcar')");
        try await shot("palette");
    }

    func polishInteractions() async throws {
        try await js("""
          window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}));
          var q=document.getElementById('picker-query');
          q.value='WebKit capture test'; q.dispatchEvent(new Event('input',{bubbles:true}));
          q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        """)
        try await waitFor("document.querySelector('[aria-label=\"Note title\"]')?.value==='WebKit capture test' && !document.getElementById('editor-host').hidden")
        try await js("""
        [...document.querySelectorAll('#editor-host button')].find(x=>x.textContent==='Close').click();
        const world=document.querySelector('.tb-canvas-world');
        document.querySelector('[aria-label="Zoom in"]').click();
        sessionStorage.setItem('qa.camera',world.style.transform);
        """)
        try await waitFor("document.getElementById('save-status').textContent==='Saved on this device'")
        let captureOrigin = (try await js("performance.timeOrigin")) as? Double ?? 0
        web.reload()
        try await waitFor("performance.timeOrigin > \(captureOrigin) && document.querySelector('.tb-canvas-world')?.style.transform===sessionStorage.getItem('qa.camera')")
        try await js("""
        window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}));
        var searchNotes=document.getElementById('picker-query');
        searchNotes.value='Railcar R211T';searchNotes.dispatchEvent(new Event('input',{bubbles:true}));
        document.querySelector('#picker-results [aria-label="Show locations"]').click();
        document.querySelector('#picker-results [aria-label="Jump to Launch plan"]').click();
        """)
        try await waitFor("document.querySelector('[data-placement-id=l-railcar].is-selected')!==null")
        try await js("""
        const invalid=new File(['{unreadable'],'bad.json',{type:'application/json'});
        const broken=new DataTransfer();broken.items.add(invalid);
        const restoreInput=document.getElementById('backup-input');restoreInput.files=broken.files;restoreInput.dispatchEvent(new Event('change'));
        """)
        try await waitFor("document.getElementById('toast').textContent.includes('Import failed')")
        try await waitFor("document.getElementById('view-title').textContent==='Launch plan' && document.querySelector('[data-placement-id=l-railcar]')!==null")
        try await js("[...document.querySelectorAll('#board-list button')].find(x=>x.textContent==='Production').click()");
        print("WebKit polish: keyboard capture, camera reload, location choice, invalid backup preserved the view")
    }

    func interactions() async throws {
        try await js("""
        (() => {
          const card = document.querySelector('[data-placement-id=p-railcar]');
          const rect = card.getBoundingClientRect();
          card.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:rect.x+16,clientY:rect.y+16}));
        })()
        """)
        try await waitFor("document.querySelector('[aria-label=\"Note title\"]').value==='Railcar R211T'")
        try await js("""
        [...document.querySelectorAll('#editor-host button')].find(x=>x.textContent==='Close').click();
        document.getElementById('table-tab').click();
        const status = document.querySelector('select[aria-label="Status for Railcar R211T"]');
        status.value='done'; status.dispatchEvent(new Event('change',{bubbles:true}));
        document.getElementById('canvas-tab').click();
        [...document.querySelectorAll('#board-list button')].find(x=>x.textContent==='Launch plan').click();
        """)
        try await waitFor("document.querySelector('[data-placement-id=l-railcar] [data-status]').dataset.status==='done'")
        try await waitFor("document.getElementById('save-status').textContent==='Saved on this device'")
        let sharedOrigin = (try await js("performance.timeOrigin")) as? Double ?? 0
        web.reload()
        try await waitFor("performance.timeOrigin > \(sharedOrigin) && document.querySelector('[data-placement-id=l-railcar] [data-status]')?.dataset.status==='done'")
        try await js("[...document.querySelectorAll('#board-list button')].find(x=>x.textContent==='Production').click()");
        try await waitFor("document.querySelector('[data-placement-id=p-railcar] [data-status]')?.dataset.status==='done'")
        print("WebKit persistence: shared status on two boards and reload")
        try await js("""
        const notes=[],placements=[],edges=[];
        for(let i=0;i<200;i++){
          notes.push({id:'n'+i,title:'Card '+i,body:'Synthetic verification data',tags:['Test'],status:'todo',updatedAt:'2026-12-20T00:00:00Z',links:[]});
          placements.push({id:'p'+i,boardId:'stress',noteId:'n'+i,x:38+(i%12)*230,y:45+Math.floor(i/12)*155,width:211,height:122,color:'paper'});
          if(i%12)edges.push({id:'e'+i,boardId:'stress',from:'p'+(i-1),to:'p'+i});
        }
        window.confirm=()=>true;
        const backup = new File([JSON.stringify({version:1,boards:[{id:'stress',title:'Capacity check'}],notes,placements,edges})],'stress.json',{type:'application/json'});
        const files = new DataTransfer();files.items.add(backup);
        const input=document.getElementById('backup-input');input.files=files.files; input.dispatchEvent(new Event('change'));
        """)
        try await waitFor("document.getElementById('confirm-change')?.open===true")
        try await js("document.getElementById('confirm-apply').click()")
        try await waitFor("document.querySelectorAll('.tb-canvas-card').length===200")
        for glass in [true,false] {
            let flag = glass ? "true" : "false"
            let result = try await js("""
            (() => {
              const pick=document.getElementById('glass-choice');
              pick.checked=\(flag); pick.dispatchEvent(new Event('change'));
              const stage=document.querySelector('.tb-canvas'), world=document.querySelector('.tb-canvas-world');
              const t0=performance.now(), before=world.style.transform;
              stage.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-160,clientX:390,clientY:270}));
              const zoomed=world.style.transform!==before;
              document.querySelector('[aria-label="Fit board"]').click();
              const card=document.querySelector('[data-placement-id=p1]'), pos=card.getBoundingClientRect();
              const x=pos.left+8,y=pos.top+10, left=card.style.left;
              const event=(phase,x,y)=>new PointerEvent(phase,{bubbles:true,cancelable:true,pointerId:19,pointerType:'mouse',button:0,buttons:phase==='pointerup'?0:1,clientX:x,clientY:y,isPrimary:true});
              // Synthetic pointer IDs cannot acquire native pointer capture.
              stage.setPointerCapture=()=>{};
              card.dispatchEvent(event('pointerdown',x,y));
              for(let i=1;i<=10;i++) stage.dispatchEvent(event('pointermove',x+i*2,y+i));
              stage.dispatchEvent(event('pointerup',x+20,y+10));
              const moved=document.querySelector('[data-placement-id=p1]').style.left!==left;
              const blur=getComputedStyle(document.querySelector('.tb-canvas-tools')).backdropFilter;
              document.getElementById('undo').click();
              const undone=document.querySelector('[data-placement-id=p1]').style.left===left;
              return {zoomed,moved,undone,blur,ms:Math.round(performance.now()-t0)};
            })()
            """)
            let detail = result as? [String: Any] ?? [:]
            guard detail["zoomed"] as? Bool == true, detail["moved"] as? Bool == true,
                detail["undone"] as? Bool == true,
                let blur = detail["blur"] as? String, glass ? blur.contains("blur(") : blur == "none" else {
                throw NSError(domain:"WebKit interaction",code:5,userInfo:[NSLocalizedDescriptionKey:"glass=\(glass), \(detail)"])
            }
            print("WebKit: 200 cards, glass=\(glass), \(detail), synthetic event timing, not FPS")
        }
    }
    @discardableResult func js(_ script: String) async throws -> Any? {
        try await web.evaluateJavaScript(script)
    }
    func waitFor(_ script: String) async throws {
        for _ in 0..<80 {
            if let value = try? await js(script), value as? Bool == true { return }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw NSError(domain: "Threadboard screenshot", code: 3, userInfo: [NSLocalizedDescriptionKey: script])
    }
    func shot(_ name: String) async throws {
        try await Task.sleep(for: .milliseconds(280))
        let cfg = WKSnapshotConfiguration()
        cfg.rect = web.bounds
        cfg.snapshotWidth = NSNumber(value: web.bounds.width)
        cfg.afterScreenUpdates = true
        let img = try await web.takeSnapshot(configuration: cfg)
        guard let tiff = img.tiffRepresentation, let b = NSBitmapImageRep(data:tiff),
          let png = b.representation(using:.png,properties:[:]) else { throw NSError(domain:"Threadboard screenshot",code:4) }
        try png.write(to: folder.appendingPathComponent(name+".png"))
        print(name, b.pixelsWide,b.pixelsHigh)
    }
}
@main struct Main {
    @MainActor static func main() {
        let args=CommandLine.arguments
        guard args.count == 6, let url=URL(string:args[1]), let w=Double(args[3]), let h=Double(args[4]) else { exit(64) }
        let app=NSApplication.shared
        app.setActivationPolicy(.prohibited)
        let runner=Runner(url:url,folder:URL(fileURLWithPath:args[2]),width:w,height:h,mode:args[5])
        Task {
            do { try await runner.run(); exit(0) }
            catch { fputs("\(error)\n",stderr); exit(1) }
        }
        app.run()
    }
}
