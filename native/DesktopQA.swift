import AppKit
import WebKit

@MainActor
final class DesktopQA {
    let profile: UUID
    let output: URL
    let phase: String
    private var web: WKWebView!
    var importURL: URL?
    var exportURL: URL?
    init(profile:UUID,output:URL,phase:String) {
        self.profile = profile; self.output = output; self.phase = phase
    }
    static func fromArguments() -> DesktopQA? {
        let args = CommandLine.arguments
        guard args.count == 5, args[1] == "--qa", let id = UUID(uuidString:args[3]) else { return nil }
        return DesktopQA(profile:id,output:URL(fileURLWithPath:args[4],isDirectory:true),phase:args[2])
    }
    func start(on desktop:Desktop) {
        web = desktop.web
        Task {
            do {
                try await wait("document.getElementById('save-status')?.textContent === 'Saved on this device'")
                if phase == "create" { try await create() }
                else if phase == "reopen" { try await reopen() }
                else if phase == "gallery" { try await gallery() }
                else if phase == "idle" {
                    try await wait("document.querySelector('.tb-canvas-empty') || document.querySelector('.tb-canvas-card')")
                    try Data().write(to:output.appendingPathComponent("idle.ready"))
                    try await Task.sleep(for:.seconds(12))
                }
                try Data("PASS".utf8).write(to:output.appendingPathComponent(phase + ".result"))
                exit(0)
            } catch {
                let explanation = "\(error) \((error as NSError).userInfo)"
                try? Data(explanation.utf8).write(to:output.appendingPathComponent(phase + ".result"))
                exit(1)
            }
        }
    }

    private func create() async throws {
        try await wait("location.origin==='threadboard://workspace' && document.querySelector('.tb-canvas-empty')?.textContent.includes('Welcome to Threadboard') && document.querySelectorAll('.tb-canvas-card').length === 0")
        try await wait("!document.getElementById('guide')?.hidden && document.querySelectorAll('#guide-cards article').length===11")
        try await shot("01-start-board")
        try await run("document.querySelector('#guide-cards article:nth-child(2) summary').click();")
        try await wait("document.querySelector('#guide-cards article:nth-child(2) details').open")
        try await shot("02-guide-cards")
        try await run("document.getElementById('guide-new-board').click();")
        try await wait("document.getElementById('edit-board').open")
        try await run("document.getElementById('board-cancel').click();")
        try await wait("!document.getElementById('edit-board').open && !document.getElementById('guide').hidden")
        try await run("""
        document.getElementById('guide-new-board').click();
        document.getElementById('board-name').value='Fresh workspace';
        document.getElementById('board-form').requestSubmit();
        """)
        try await wait("document.getElementById('guide').hidden && document.getElementById('view-title').textContent==='Fresh workspace' && document.querySelectorAll('.tb-canvas-card').length===0")
        try await run("document.getElementById('new-note').click();")
        try await wait("Boolean(document.querySelector('[aria-label=\"Note title\"]'))")
        try await run("""
        const field=document.querySelector('[aria-label="Note title"]');
        field.value='Offline native note'; field.dispatchEvent(new Event('input',{bubbles:true}));
        const body=document.querySelector('[aria-label="Note body"]');
        body.value='Offline **Markdown** from the packaged app.'; body.dispatchEvent(new Event('input',{bubbles:true}));
        """)
        try await shot("03-inspector")
        try await run("""
        [...document.querySelectorAll('#editor-host button')].find(b=>b.textContent==='Close').click();
        document.getElementById('table-tab').click();
        document.querySelector('button[aria-label="Status for Offline native note"]').click();
        [...document.querySelectorAll('[role=option]')].find(item=>item.textContent.trim().endsWith('Done')).click();
        document.getElementById('table-status-button').click();
        """)
        try await wait("document.querySelector('[role=listbox]:popover-open')?.getAttribute('aria-label')==='Filter by status'")
        try await shot("05-table-dropdown")
        try await run("""
        const list=document.querySelector('[role=listbox]:popover-open');
        list.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));
        list.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        """)
        try await wait("document.getElementById('table-status').value==='done' && document.querySelectorAll('#table-body tr').length===1 && document.getElementById('save-status').textContent==='Saved on this device'")
        try await run("""
        const {loadWorkspace}=await import('/js/storage.js');
        const value=await loadWorkspace();
        const old=value.placements[0];
        value.boards.push({id:'second',title:'Second board'});
        value.placements.push({...old,id:'shared',boardId:'second'});
        window.fixture=value;
        """)
        let backup = try await run("return JSON.stringify(window.fixture);") as! String
        let fixture = output.appendingPathComponent("fixture.json")
        try backup.write(to:fixture,atomically:true,encoding:.utf8)
        try await review(fixture)
        try await wait("document.getElementById('confirm-change').open")
        try await run("document.getElementById('confirm-apply').click();")
        try await wait("!document.getElementById('confirm-change').open && document.getElementById('save-status').textContent==='Saved on this device'")
        try await run("""
        [...document.querySelectorAll('#board-list button')].find(b=>b.textContent==='Second board').click();
        """)
        try await wait("document.querySelector('[data-placement-id=shared] [data-status]')?.dataset.status==='done'")
        let broken = output.appendingPathComponent("invalid.json")
        try "{broken".write(to:broken,atomically:true,encoding:.utf8)
        try await review(broken)
        try await wait("document.getElementById('toast').textContent.includes('Import failed') && document.getElementById('view-title').textContent === 'Second board'")
        let roundtrip = output.appendingPathComponent("roundtrip.json")
        exportURL = roundtrip
        try await run("document.getElementById('export-workspace').click();")
        for _ in 0..<100 {
            if FileManager.default.fileExists(atPath:roundtrip.path) { break }
            try await Task.sleep(for:.milliseconds(50))
        }
        try check(FileManager.default.fileExists(atPath:roundtrip.path), "The desktop bridge did not produce an export")
        try await wait("document.querySelector('[data-placement-id=shared] [data-status]')?.dataset.status==='done'")
    }

    private func reopen() async throws {
        try await wait("!document.getElementById('guide').hidden && [...document.querySelectorAll('#guide-board-list button')].some(b=>b.textContent==='Second board')")
        try await run("document.getElementById('guide-boards').open=true; [...document.querySelectorAll('#guide-board-list button')].find(b=>b.textContent==='Second board').click();")
        try await wait("document.getElementById('guide').hidden && document.getElementById('view-title').textContent==='Second board' && document.querySelector('[data-placement-id=shared] [data-status]')?.dataset.status==='done'")
        let durable = try await run("""
        const {loadWorkspace,listRecovery}=await import('/js/storage.js');
        return (await loadWorkspace()).notes[0].body.includes('Offline **Markdown**') && (await listRecovery()).length === 1;
        """)
        try check(durable as? Bool == true, "Could not read the saved workspace and recovery across launches")
        let stress = try await run("""
        const notes=[],placements=[],edges=[];
        for(let i=0;i<200;i++){
          notes.push({id:'n'+i,title:'Card '+i,body:'UI test card',tags:[],status:'todo',updatedAt:'2026-12-20T00:00:00Z',links:[]});
          placements.push({id:'p'+i,boardId:'stress',noteId:'n'+i,x:38+(i%12)*230,y:45+Math.floor(i/12)*155,width:211,height:122,color:'paper'});
          if(i%12) edges.push({id:'e'+i,boardId:'stress',from:'p'+(i-1),to:'p'+i});
        }
        return JSON.stringify({version:1,boards:[{id:'stress',title:'200 cards'}],notes,placements,edges});
        """) as! String
        let stressFile = output.appendingPathComponent("stress.json")
        try stress.write(to:stressFile,atomically:true,encoding:.utf8)
        try await review(stressFile)
        try await wait("document.getElementById('confirm-change').open")
        try await run("document.getElementById('confirm-apply').click();")
        try await wait("document.querySelectorAll('.tb-canvas-card').length===200")
        for glass in [true,false] {
            let result = try await run("""
            const pick=document.getElementById('glass-choice');
            pick.checked=glass; pick.dispatchEvent(new Event('change'));
            const stage=document.querySelector('.tb-canvas'), world=document.querySelector('.tb-canvas-world');
            const before=world.style.transform;
            stage.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-160,clientX:390,clientY:270}));
            const zoomed=world.style.transform!==before;
            document.querySelector('[aria-label="Fit board"]').click();
            const card=document.querySelector('[data-placement-id=p1]'), pos=card.getBoundingClientRect();
            const x=pos.left+8,y=pos.top+10,left=card.style.left;
            const event=(phase,x,y)=>new PointerEvent(phase,{bubbles:true,cancelable:true,pointerId:19,pointerType:'mouse',button:0,buttons:phase==='pointerup'?0:1,clientX:x,clientY:y,isPrimary:true});
            stage.setPointerCapture=()=>{};
            card.dispatchEvent(event('pointerdown',x,y));
            for(let i=1;i<=10;i++) stage.dispatchEvent(event('pointermove',x+i*2,y+i));
            stage.dispatchEvent(event('pointerup',x+20,y+10));
            const moved=document.querySelector('[data-placement-id=p1]').style.left!==left;
            document.getElementById('undo').click();
            const undone=document.querySelector('[data-placement-id=p1]').style.left===left;
            const blur=getComputedStyle(document.querySelector('.tb-canvas-tools')).backdropFilter;
            return zoomed && moved && undone && (glass ? blur.includes('blur(') : blur==='none');
            """,["glass":glass])
            try check(result as? Bool == true,"200-card interaction failed, glass = \(glass)")
        }
        let benchmark = try await run("""
        const id='p2', node=document.querySelector('[data-placement-id="'+id+'"]');
        node.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
        const body=document.querySelector('[aria-label="Note body"]');
        const canvas=document.querySelector('.tb-canvas');
        const observer=new MutationObserver(()=>{});
        observer.observe(canvas,{subtree:true,childList:true});
        const samples=[];
        for(let i=0;i<36;i++){
          const start=performance.now();
          body.value='Benchmark '+i+' '.repeat(i)+'steady text';
          body.dispatchEvent(new Event('input',{bubbles:true}));
          if(i>=6) samples.push(performance.now()-start);
        }
        const mutations=observer.takeRecords().length;
        observer.disconnect();
        samples.sort((a,b)=>a-b);
        [...document.querySelectorAll('#editor-host button')].find(b=>b.textContent==='Close').click();
        return JSON.stringify({median:samples[15],p95:samples[28],mutations});
        """) as! String
        try benchmark.write(to:output.appendingPathComponent("benchmark.json"),atomically:true,encoding:.utf8)
        try await run("""
        const first=document.querySelector('[data-placement-id=p0]'),second=document.querySelector('[data-placement-id=p2]');
        const stage=document.querySelector('.tb-canvas');
        const pointer=(phase,x,y)=>new PointerEvent(phase,{bubbles:true,cancelable:true,pointerId:20,pointerType:'mouse',button:0,buttons:phase==='pointerup'?0:1,clientX:x,clientY:y,isPrimary:true});
        const click=card=>{const r=card.getBoundingClientRect();card.dispatchEvent(pointer('pointerdown',r.left+8,r.top+8));stage.dispatchEvent(pointer('pointerup',r.left+8,r.top+8));};
        document.querySelector('[data-tool=link]').click();
        click(first); click(second);
        document.querySelector('button[data-tool=pen]').click();
        stage.dispatchEvent(pointer('pointerdown',390,570));
        stage.dispatchEvent(pointer('pointermove',420,583));
        stage.dispatchEvent(pointer('pointerup',420,583));
        """)
        try await wait("document.querySelectorAll('[data-edge-id]').length >= 184 && document.querySelector('[data-mark-id]') !== null")
        try await run("document.querySelector('button[data-tool=select]').click(); document.querySelector('[aria-label=\"Fit board\"]').click();")
        try await shot("04-board")
        try await run("""
        document.querySelector('button[data-tool=pen]').click();
        document.querySelector('button[aria-label="Annotation color"]').click();
        """)
        try await wait("document.getElementById('annotation-colors').matches(':popover-open')")
        try await shot("06-ink-palette")
        try await run("""
        document.querySelector('#annotation-colors button[aria-label="Plum"]').click();
        document.querySelector('button[aria-label="More shapes"]').click();
        """)
        try await wait("document.querySelector('[role=listbox]:popover-open')?.getAttribute('aria-label')==='More shapes'")
        try await shot("07-shape-menu")
        try await run("""
        [...document.querySelectorAll('[role=option]')].find(item=>item.textContent.endsWith('Hexagon')).click();
        const stage=document.querySelector('.tb-canvas');
        const pointer=(phase,x,y)=>new PointerEvent(phase,{bubbles:true,cancelable:true,pointerId:23,pointerType:'mouse',button:0,buttons:phase==='pointerup'?0:1,clientX:x,clientY:y,isPrimary:true});
        stage.dispatchEvent(pointer('pointerdown',500,240));
        stage.dispatchEvent(pointer('pointermove',590,330));
        stage.dispatchEvent(pointer('pointerup',590,330));
        document.querySelector('button[data-tool=text]').click();
        document.querySelector('button[aria-label="Font family"]').click();
        [...document.querySelectorAll('[role=option]')].find(item=>item.textContent.endsWith('Georgia')).click();
        stage.dispatchEvent(pointer('pointerdown',510,355));
        const input=document.querySelector('[aria-label="Annotation text"]');
        input.value='Georgia canvas text';
        input.form.requestSubmit();
        """)
        try await wait("document.querySelector('[data-mark-kind=hexagon] polygon.tb-canvas-mark-shape')?.getAttribute('stroke')==='#85558f' && document.querySelector('[data-mark-kind=text] text')?.style.fontFamily.includes('Georgia')")
        try await shot("08-shape-and-type")
        try await run("""
        document.querySelector('#board-actions summary').click();
        document.getElementById('delete-board').click();
        """)
        try await wait("document.getElementById('confirm-change').open")
        try await shot("09-delete-board")
        try await run("document.getElementById('confirm-apply').click();")
        try await wait("document.getElementById('view-title').textContent==='All notes' && document.querySelectorAll('#table-body tr').length===200")
        try await run("""
        document.getElementById('sidebar-toggle').click();
        document.getElementById('recovery-menu').click();
        """)
        try await wait(#"Boolean(document.querySelector('[aria-label="Review Deleted board: 200 cards"]'))"#)
        try await run(#"document.querySelector('[aria-label="Review Deleted board: 200 cards"]').click();"#)
        try await wait("document.getElementById('confirm-apply').textContent==='Restore boards'")
        try await run("document.getElementById('confirm-apply').click();")
        try await wait("document.getElementById('view-title').textContent==='200 cards' && document.querySelectorAll('.tb-canvas-card').length===200")

    }

    private func gallery() async throws {
        try await wait("!document.getElementById('guide').hidden")
        try await run("document.getElementById('guide-close').click();")
        let plan = try await run("""
        const boardId='studio';
        const rows=[
          ['brief','The brief','Design a quiet place to collect ideas, make notes, and see how they connect.','done',['Planning'],'sky'],
          ['research','What to keep','A good interface has room to breathe. Keep only the controls you reach for.','doing',['Research'],'lilac'],
          ['layout','First layout','Sketch a full-window board, a side inspector, and a single row of tools.','doing',['Design'],'paper'],
          ['type','Typography','Pair the system font with a compact reading measure. Test the dark theme before release.','todo',['Design'],'peach'],
          ['review','Prototype checks','Test search, shared notes on two boards, export, and undo. Try a crowded map.','todo',['Testing'],'sage'],
          ['release','Release notes','Record what changed and give readers one clear way to try the app.','todo',['Release'],'paper'],
        ];
        const notes=rows.map(([id,title,body,status,tags])=>({id,title,body,status,tags,links:[],updatedAt:'2026-12-20T12:00:00Z'}));
        const placements=rows.map(([noteId,,,,,color],i)=>({id:'p-'+noteId,boardId,noteId,x:90+i%3*330,y:110+Math.floor(i/3)*220,width:254,height:159,color}));
        const edges=[['brief','research'],['research','layout'],['type','review'],['layout','release'],['review','release']]
          .map(([from,to],i)=>({id:'e-'+i,boardId,from:'p-'+from,to:'p-'+to}));
        return JSON.stringify({version:1,notes,placements,edges,boards:[{id:boardId,title:'Studio wall'}]});
        """) as! String
        let studio = output.appendingPathComponent("studio-gallery.json")
        try plan.write(to:studio,atomically:true,encoding:.utf8)
        try await review(studio)
        try await wait("document.getElementById('confirm-change').open")
        try await run("document.getElementById('confirm-apply').click();")
        try await wait("document.querySelectorAll('.tb-canvas-card').length===6 && !document.getElementById('toast').hidden")
        try await wait("document.getElementById('toast').hidden")
        try await run(#"document.querySelector('[aria-label="Fit board"]').click();"#)
        try await shot("10-studio-wall")
        try await run("""
        const card=document.querySelector('[data-placement-id=p-brief]');
        card.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
        document.getElementById('theme-choice').value='dark';
        document.getElementById('theme-choice').dispatchEvent(new Event('change'));
        [...document.querySelectorAll('#editor-host button')].find(b=>b.textContent==='Preview').click();
        document.querySelector('[aria-label="Fit board"]').click();
        """)
        try await shot("11-studio-dark")
    }

    private func review(_ url:URL) async throws {
        importURL = url
        _ = try await run("document.getElementById('import-workspace').click();")
    }
    @discardableResult private func run(_ js:String,_ args:[String:Any]=[:]) async throws -> Any? {
        try await web.callAsyncJavaScript(js,arguments:args,in:nil,contentWorld:.page)
    }
    private func wait(_ condition:String) async throws {
        for _ in 0..<100 {
            if (try? await run("return Boolean(" + condition + ");")) as? Bool == true { return }
            try await Task.sleep(for:.milliseconds(90))
        }
        try check(false,"Timed out: " + condition)
    }
    private func check(_ success:Bool,_ reason:String) throws {
        if !success { throw NSError(domain:"Threadboard QA",code:1,userInfo:[NSLocalizedDescriptionKey:reason]) }
    }
    private func shot(_ name:String) async throws {
        try await Task.sleep(for:.milliseconds(250))
        let image = try await web.takeSnapshot(configuration:nil)
        guard let data=image.tiffRepresentation,let png=NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:]) else {
            throw CocoaError(.fileWriteUnknown)
        }
        try png.write(to:output.appendingPathComponent(name + ".png"))
    }
}
