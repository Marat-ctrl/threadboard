import type { Board, Note, Placement, Workspace } from './model.js';

type Mode = 'find'|'place';
type Actions = {
  getWorkspace():Workspace;
  currentBoard():string|null;
  create(title:string):void;
  open(id:string):void;
  goBoard(id:string):void;
  place(id:string):void;
  goPlacement(boardId:string,placementId:string):void;
};
type Recent = { kind:'note'|'board', id:string };
type SearchRow<T> = {title:string, details:string, value:T};
const RECENT_KEY = 'threadboard.palette.recents.v1';

function normalized(text:string):string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase().trim();
}

export function rankSearch<T>(rows:SearchRow<T>[], query:string):SearchRow<T>[] {
  const phrase = normalized(query);
  if (!phrase) return rows;
  const words = phrase.split(/\s+/);
  return rows.map(row => {
    const title = normalized(row.title);
    if (title === phrase) return {row,rank:0};
    if (title.startsWith(phrase)) return {row,rank:1};
    if (title.includes(phrase)) return {row,rank:2};
    if (words.every(word=>title.includes(word))) return {row,rank:3};
    const haystack = title + ' ' + normalized(row.details);
    return {row,rank:words.every(word => haystack.includes(word)) ? 4 : 5};
  }).filter(({rank})=>rank<5).sort((a,b)=>a.rank-b.rank).map(({row})=>row);
}

function element<K extends keyof HTMLElementTagNameMap>(tag:K, text?:string, className?:string):HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}
function button(title:string, action:()=>void, className?:string) {
  const control = element('button',title,className);
  control.type = 'button';
  control.addEventListener('click',action);
  return control;
}
function synopsis(note:Note):string {
  return note.body.replace(/\[\[([^|\]]+)(?:\|[^\]]+)?\]\]/g,'$1').replace(/^\s{0,3}(?:#{1,6}\s+|>\s+|[-*]\s+(?:\[[ xX]\]\s*)?)/gm, '').replace(/\s+/g,' ').trim().slice(0,82);
}

export class Palette {
  private mode:Mode = 'find';
  private title = element('h2');
  private input = element('input');
  private results = element('div',undefined,'tp-results');
  private message = element('p',undefined,'tp-message');
  private back:HTMLButtonElement;
  private locationNoteId:string|null = null;
  private defaultAction:HTMLButtonElement|null = null;
  private previousFocus:HTMLElement|null = null;

  private readonly host:HTMLDialogElement;
  private readonly callbacks:Actions;

  constructor(host:HTMLDialogElement,callbacks:Actions) {
    this.host=host;
    this.callbacks=callbacks;
    host.classList.add('thread-palette');
    host.setAttribute('aria-labelledby','picker-title');
    this.title.id = 'picker-title';
    const head = element('div',undefined,'tp-head');
    this.back = button('Back',()=>this.backToSearch(),'tp-subtle');
    this.back.hidden = true;
    const titleRow = element('div',undefined,'tp-heading');
    titleRow.append(this.back,this.title);
    const close = button('Esc',()=>this.host.close(),'tp-key');
    close.setAttribute('aria-label','Close search');
    head.append(titleRow,close);

    const field = element('label',undefined,'tp-field');
    field.append(element('span','⌕','tp-magnifier'),this.input);
    field.firstElementChild?.setAttribute('aria-hidden','true');
    this.input.id='picker-query';
    this.input.type='search';
    this.input.placeholder='Search title, text, or tags';
    this.input.autocomplete='off';
    this.input.spellcheck=false;
    this.input.setAttribute('aria-label','Search notes');
    this.input.setAttribute('aria-controls','picker-results');
    this.results.id='picker-results';
    this.results.setAttribute('role','list');
    this.results.setAttribute('aria-label','Results');
    this.message.setAttribute('role','status');
    const foot = element('div',undefined,'tp-foot');
    foot.append(this.message,element('span','↑ ↓  Select · ↵  Run','tp-hints'));
    host.replaceChildren(head,field,this.results,foot);

    this.input.addEventListener('input',()=>this.renderSearch());
    host.addEventListener('keydown',event=>{
      if (event.key === 'Escape' && this.locationNoteId) {
        event.preventDefault();
        event.stopPropagation();
        this.backToSearch();
      }
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
      if (event.key==='Enter' && document.activeElement===this.input) {
        event.preventDefault();
        this.defaultAction?.click();
      }
      if (event.key!=='ArrowDown' && event.key!=='ArrowUp') return;
      const actions = [...this.results.querySelectorAll<HTMLButtonElement>('button')];
      if (!actions.length || (document.activeElement!==this.input && !actions.includes(document.activeElement as HTMLButtonElement))) return;
      event.preventDefault();
      const position = actions.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key==='ArrowUp' && position===0 && !this.locationNoteId) this.input.focus();
      else {
        const next = position<0 ? (event.key==='ArrowDown' ? 0 : actions.length-1)
          : event.key==='ArrowDown' ? (position+1)%actions.length : (position+actions.length-1)%actions.length;
        actions[next]?.focus();
      }
    });
    host.addEventListener('close',()=>{
      if (this.host.open) return;
      const previous = this.previousFocus;
      this.locationNoteId=null;
      if (document.activeElement === document.body) previous?.focus({preventScroll:true});
    });
  }

  open(mode:Mode = 'find'):void {
    if (!this.host.open) {
      this.previousFocus = document.activeElement as HTMLElement|null;
      this.host.showModal();
    }
    this.mode = mode;
    this.input.value = '';
    this.backToSearch();
  }

  private backToSearch() {
    this.locationNoteId=null;
    this.back.hidden=true;
    (this.input.parentElement as HTMLElement).hidden=false;
    this.title.textContent = this.mode==='place' ? 'Add an existing note' : 'Find or create';
    this.renderSearch();
    this.input.focus();
  }

  private recents():Recent[] {
    try {
      const decoded:unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
      if (!Array.isArray(decoded)) return [];
      return decoded.filter(row => row && typeof row.id==='string' && (row.kind==='note'||row.kind==='board')).slice(0,8);
    } catch { return []; }
  }

  private remember(kind:Recent['kind'],id:string) {
    try {
      const recent = [{kind,id},...this.recents().filter(item=>item.id!==id || item.kind!==kind)].slice(0,8);
      localStorage.setItem(RECENT_KEY,JSON.stringify(recent));
    } catch { /* Search still works when storage is unavailable. */ }
  }

  private run(action:()=>void) {
    this.host.close();
    action();
  }

  private rowsHeading(title:string) {
    this.results.append(element('div',title,'tp-group'));
  }

  private noteRow(n:Note, workspace:Workspace, duplicate:boolean) {
    const row = element('div',undefined,'tp-row');
    row.setAttribute('role','listitem');
    const placed = workspace.placements.filter(item=>item.noteId===n.id);
    const boards = [...new Set(placed.map(item=>workspace.boards.find(board=>board.id===item.boardId)?.title ?? 'Board'))];
    const detail = [duplicate ? [boards.slice(0,2).join(', '),'#' + n.id.slice(0,8)].filter(Boolean).join(' · ') : '', synopsis(n) || n.tags.join(', ')].filter(Boolean).join('   ·   ');
    const run = button('',()=>this.run(()=>{
      this.remember('note',n.id);
      if (this.mode==='place') this.callbacks.place(n.id);
      else this.callbacks.open(n.id);
    }),'tp-entry');
    const label = n.title || 'Untitled note';
    run.setAttribute('aria-label',duplicate ? label + ' · ' + (boards[0] ?? 'Note') + ' · ' + n.id.slice(0,8) : label);
    this.fill(run,'N',label,detail,this.mode==='place' ? 'Add' : 'Open');
    row.append(run);
    if (this.mode==='find' && placed.length) {
      const locations = button('Locations',()=>this.locations(n,placed,workspace),'tp-locations');
      locations.setAttribute('aria-label','Show locations');
      locations.setAttribute('aria-description','Show locations of ' + label);
      row.append(locations);
    }
    this.results.append(row);
    return run;
  }

  private boardRow(board:Board, workspace:Workspace) {
    const row = element('div',undefined,'tp-row');
    row.setAttribute('role','listitem');
    const run = button('',()=>this.run(()=>{
      this.remember('board',board.id);
      this.callbacks.goBoard(board.id);
    }),'tp-entry');
    run.setAttribute('aria-label','Open board ' + board.title);
    const count = workspace.placements.filter(p=>p.boardId===board.id).length;
    const detail = count===1 ? '1 card' : String(count) + ' cards';
    this.fill(run,'B',board.title,detail,'Board');
    row.append(run);
    this.results.append(row);
    return run;
  }

  private fill(action:HTMLButtonElement,glyph:string,title:string,detail:string,meta:string) {
    const mark = element('span',glyph,'tp-mark');
    mark.setAttribute('aria-hidden','true');
    const copy = element('span',undefined,'tp-copy');
    copy.append(element('span',title,'tp-primary'));
    if (detail) copy.append(element('span',detail,'tp-description'));
    const description = element('span',meta,'tp-meta');
    description.setAttribute('aria-hidden','true');
    action.append(mark,copy,description);
  }

  private locations(note:Note, placements:Placement[], workspace:Workspace) {
    this.locationNoteId=note.id;
    this.title.textContent='Jump to a placement';
    this.back.hidden=false;
    (this.input.parentElement as HTMLElement).hidden=true;
    this.results.replaceChildren();
    this.rowsHeading(note.title || 'Untitled note');
    const group = new Map<string,number>();
    for (const p of placements) group.set(p.boardId,(group.get(p.boardId) ?? 0)+1);
    const seen = new Map<string,number>();
    const ordered = [...placements].sort((a,b)=>Number(b.boardId===this.callbacks.currentBoard())-Number(a.boardId===this.callbacks.currentBoard()));
    for (const p of ordered) {
      const board = workspace.boards.find(b=>b.id===p.boardId);
      if (!board) continue;
      const position = (seen.get(p.boardId) ?? 0) + 1;
      seen.set(p.boardId,position);
      const title = (group.get(p.boardId) ?? 0)>1 ? board.title + ' · card ' + position : board.title;
      const run = button('',()=>this.run(()=>{
        this.remember('note',note.id);
        this.callbacks.goPlacement(p.boardId,p.id);
      }),'tp-entry');
      run.setAttribute('aria-label','Jump to ' + title);
      this.fill(run,'B',title,p.boardId===this.callbacks.currentBoard() ? 'Current board' : '', 'Jump');
      const row = element('div',undefined,'tp-row');
      row.setAttribute('role','listitem');
      row.append(run);
      this.results.append(row);
    }
    this.message.textContent = 'Choose a board or card';
    this.results.querySelector('button')?.focus();
  }

  private renderSearch() {
    if (this.locationNoteId) return;
    const workspace = this.callbacks.getWorkspace();
    const query = this.input.value.trim();
    const phrase = normalized(query);
    this.defaultAction=null;
    this.results.replaceChildren();

    const recent = this.recents();
    const recently = (kind:Recent['kind'],id:string) => {
      const pos = recent.findIndex(item=>item.kind===kind && item.id===id);
      return pos<0 ? Number.POSITIVE_INFINITY : pos;
    };
    const notes = [...workspace.notes].sort((a,b)=>
      (recently('note',a.id)-recently('note',b.id)) ||
      b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));
    const noteResults = rankSearch(notes.map(n=>({title:n.title,details:n.body + ' ' + n.tags.join(' '),value:n})),query);
    const boardResults = this.mode==='find' && query
      ? rankSearch(workspace.boards.map(board=>({title:board.title,details:'',value:board})),query) : [];

    const exactNotes = noteResults.filter(({title})=>normalized(title)===phrase);
    const exactBoards = boardResults.filter(({title})=>normalized(title)===phrase);
    const prefixMatches = phrase.length >= 3 ? noteResults.filter(({title})=>normalized(title).startsWith(phrase)) : [];
    const directNote = exactNotes.length === 1 ? exactNotes[0] : !exactNotes.length && !exactBoards.length && prefixMatches.length === 1 ? prefixMatches[0] : undefined;
    const createTitle = query.slice(0,200).trim();

    if (this.mode==='find' && createTitle && !exactNotes.length && !exactBoards.length) {
      this.rowsHeading('Quick action');
      const create = button('',()=>this.run(()=>this.callbacks.create(createTitle)),'tp-entry');
      create.setAttribute('aria-label','Create note: ' + createTitle);
      this.fill(create,'+',createTitle,'New note','Create');
      const row = element('div',undefined,'tp-row');
      row.setAttribute('role','listitem');
      row.append(create);
      this.results.append(row);
      this.defaultAction=create;
    }

    const counts = new Map<string,number>();
    for (const {title} of noteResults) counts.set(title,(counts.get(title) ?? 0)+1);
    if (noteResults.length) {
      this.rowsHeading(query ? 'Notes' : 'Recent notes');
      for (const {value,title} of noteResults.slice(0,12)) {
        const action = this.noteRow(value,workspace,(counts.get(title) ?? 0)>1);
        if (this.mode==='place' && !this.defaultAction) this.defaultAction=action;
        if (this.mode==='find' && directNote?.value.id === value.id) this.defaultAction=action;
        if (this.mode==='find' && !query && !this.defaultAction) this.defaultAction=action;
      }
    }
    if (boardResults.length) {
      this.rowsHeading('Boards');
      for (const {value,title} of boardResults.slice(0,6)) {
        const action = this.boardRow(value,workspace);
        if (!this.defaultAction && normalized(title)===phrase) this.defaultAction=action;
      }
    }
    if (!query && this.mode==='find') {
      const boards = [...workspace.boards].sort((a,b)=>(recently('board',a.id)-recently('board',b.id)) || a.title.localeCompare(b.title));
      if (boards.length) {
        this.rowsHeading('Boards');
        for (const board of boards.slice(0,5)) {
          const action = this.boardRow(board,workspace);
          if (!this.defaultAction) this.defaultAction=action;
        }
      }
    }

    if (this.mode === 'find' && exactNotes.length > 1) this.defaultAction = null;
    this.defaultAction?.classList.add('tp-default');
    const hasRows = !!this.results.querySelector('button');
    if (!hasRows) this.results.append(element('p',query ? 'No matching notes.' : 'No notes yet.','tp-empty'));
    this.message.textContent = this.mode==='place'
      ? (noteResults.length ? String(noteResults.length) + ' matching notes' : 'No matching notes')
      : !query ? 'Type to search or create' : exactNotes.length > 1 ? 'Multiple notes share this title' : this.defaultAction ? 'Enter runs the default action' : '';
  }
}
