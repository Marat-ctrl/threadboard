import { removeBoards, restoreBoards } from './board-recovery.js';
import type { Board, Note, Placement, Workspace } from './model.js';
import { uid, emptyWorkspace, parseWorkspace } from './model.js';
import { loadWorkspace, saveWorkspace, saveWithRecovery, loadRecovery, listRecovery } from './storage.js';
import type { RecoveryReason, RecoveryEntry } from './storage.js';
import { Palette } from './palette.js';
import { starterWorkspace, removeLegacyExamples } from './welcome.js';
import { Canvas } from './canvas.js';
import { Editor, exportMarkdown } from './editor.js';
import { AIPanel } from './ai.js';
import { desktopBridge } from './desktop.js';
import { mountGuide } from './guide.js';
import { mountDropdown, syncDropdown } from './dropdown.js';

const app = document.querySelector<HTMLDivElement>('#app')!;
const glyph = {
  add: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  board: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 9h3v3H8zM14 12h3v3h-3z"/>',
  stack: '<rect x="6" y="4" width="12" height="15" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
  table: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16M4 14h16M10 10v9"/>',
  undo: '<path d="M9 9 5 5m0 0v7m0-7h8a6 6 0 1 1 0 12h-3"/>',
  redo: '<path d="m15 9 4-4m0 0v7m0-7h-8a6 6 0 1 0 0 12h3"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  download: '<path d="M12 4v11m-4-4 4 4 4-4M5 17v3h14v-3"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  sidebar: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9 5v14M6 9h1m-1 3h1m-1 3h1"/>',
  inspector: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M15 5v14m2-10h1m-1 3h1m-1 3h1"/>',
  appearance: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" stroke="none"/>',
} as const;

type Icon = keyof typeof glyph;
const icon = (name: Icon) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${glyph[name]}</svg>`;

app.innerHTML = `
  <aside id="sidebar" class="sidebar drawer" aria-label="Workspace" inert>
    <div class="brand"><img src="/mark.svg" alt=""><strong>Threadboard</strong><button id="sidebar-close" class="square small" title="Hide sidebar" aria-label="Hide sidebar">${icon('close')}</button></div>
    <button id="global-search" class="search-trigger">${icon('search')} <span>Find a note</span><kbd>⌘ K</kbd></button>
    <nav class="side-section" aria-label="Library">
      <p class="eyebrow">WORKSPACE</p>
      <button id="all-notes" class="side-link">${icon('stack')} <span>All notes</span><span id="note-count" class="side-count"></span></button>
    </nav>
    <nav class="side-section board-section" aria-label="Boards">
      <button id="start-page" class="side-link"><span>Start here</span></button>
      <div class="section-title"><p class="eyebrow">BOARDS</p><button id="add-board" class="square small" title="New board" aria-label="New board">${icon('add')}</button></div>
      <div id="board-list"></div>
    </nav>
    <div class="side-bottom">
      <span class="workspace-state">This device</span>
      <div class="sidebar-controls">
      <details id="appearance" class="menu">
        <summary class="square" title="Appearance" aria-label="Appearance">${icon('appearance')}</summary>
        <div class="menu-items from-bottom appearance-menu" aria-label="Appearance preferences">
          <strong>Appearance</strong>
          <label for="theme-choice">Theme</label>
          <select id="theme-choice" aria-label="Theme">
            <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
          <label class="glass-setting"><input type="checkbox" id="glass-choice"> Glass controls</label>
        </div>
      </details>
      <details id="workspace-menu" class="menu">
        <summary class="square" title="Workspace actions" aria-label="Workspace actions">${icon('more')}</summary>
        <div class="menu-items from-bottom">
          <button id="export-workspace">Export workspace JSON</button>
          <button id="import-workspace">Import workspace JSON</button>
          <button id="recovery-menu">Recover earlier work</button>
          <button id="delete-all-boards" class="destructive">Delete all boards…</button>
          <button id="empty-workspace" class="destructive">Start an empty workspace</button>
        </div>
      </details>
      </div><input id="backup-input" type="file" accept=".json,application/json" hidden>
    </div>
  </aside>
  <main id="workspace-main" class="main">
    <header class="topbar">
      <div class="title-island">
        <button id="sidebar-toggle" class="square" title="Show boards" aria-label="Show boards" aria-controls="sidebar" aria-expanded="false">${icon('sidebar')}</button>
        <span class="wordmark">Threadboard</span>
      <div class="heading-copy" aria-label="Current view">
        <div class="title-row"><h1 id="view-title"></h1><details id="board-actions" class="menu">
          <summary class="square" title="Board actions" aria-label="Board actions">${icon('more')}</summary>
          <div class="menu-items below-board">
            <button id="rename-board">Rename board…</button>
            <button id="delete-board" class="destructive">Delete board…</button>
          </div>
        </details><button id="save-dot" class="save-control" data-state="saving" title="Opening workspace" aria-label="Opening workspace"><span aria-hidden="true"></span><span id="save-status" class="sr-only" role="status">Opening workspace…</span></button></div>
        <p id="view-detail" class="view-detail"></p>
      </div>
      </div>
      <div class="top-actions">
        <div class="view-switch" aria-label="View">
          <button id="canvas-tab">${icon('board')} Board</button>
          <button id="table-tab">${icon('table')} Table</button>
        </div>
        <div class="history-tools">
          <button id="undo" class="square" title="Undo (⌘Z)" aria-label="Undo">${icon('undo')}</button>
          <button id="redo" class="square" title="Redo (⇧⌘Z)" aria-label="Redo">${icon('redo')}</button>
        </div>
        <button id="add-existing" class="button quiet" title="Place an existing note on this board">${icon('stack')} Add existing</button>
        <button id="assistant-open" class="button quiet ai-button" title="AI assistant" aria-label="AI assistant">AI</button>
        <button id="guide-open" class="square" title="Quick guide" aria-label="Quick guide">?</button>
        <button id="new-note" class="button primary">${icon('add')} New note</button>
      </div>
    </header>
    <div class="work-area">
      <div id="canvas-wrap" class="canvas-wrap">
        <div id="canvas-host"></div>
        <div class="canvas-hint"><span class="keycap">Space</span> drag to pan <span class="hint-divider"></span> Scroll to zoom</div>
      </div>
      <section id="table-wrap" class="table-wrap" hidden aria-label="Notes table">
        <div class="table-tools">
          <label class="inline-search">${icon('search')}<input id="table-query" type="search" placeholder="Filter notes" aria-label="Filter notes"></label>
          <label class="filter-label"><span>Status</span><select id="table-status" aria-label="Filter by status"><option value="">All statuses</option><option value="todo">To do</option><option value="doing">In progress</option><option value="done">Done</option></select></label>
          <label class="filter-label"><span>Tag</span><select id="table-tag" aria-label="Filter by tag"><option value="">All tags</option></select></label>
          <span id="table-count" class="table-count"></span>
        </div>
        <div class="table-scroll">
          <table><thead><tr><th><button data-sort="title">Note</button></th><th><button data-sort="status">Status</button></th><th><button data-sort="tags">Tags</button></th><th><button data-sort="updatedAt">Edited</button></th></tr></thead><tbody id="table-body"></tbody></table>
          <p id="table-empty" class="table-empty" hidden></p>
        </div>
      </section>
      <button id="inspector-toggle" class="square inspector-handle" title="Show note inspector" aria-label="Show note inspector" aria-controls="editor-host" aria-expanded="false" hidden>${icon('inspector')}</button>
      <aside id="editor-host" class="editor-host drawer" aria-label="Note editor" hidden></aside>
    </div>
  </main>
  <dialog id="picker" class="picker"></dialog>
  <dialog id="recovery-dialog" class="picker recovery-dialog" aria-labelledby="recovery-title">
    <div class="dialog-heading">
      <div><p class="eyebrow">ON THIS DEVICE</p><h2 id="recovery-title">Recover earlier work</h2></div>
      <button id="recovery-close" class="square" aria-label="Close recovery">${icon('close')}</button>
    </div>
    <p class="recovery-summary">Saved before replacing your workspace or deleting a note.</p>
    <div id="recovery-list" class="recovery-list" aria-live="polite"></div>
  </dialog>
  <dialog id="confirm-change" class="picker recovery-dialog" aria-labelledby="confirm-title">
    <div class="dialog-heading"><div><p class="eyebrow">ON THIS DEVICE</p><h2 id="confirm-title"></h2></div></div>
    <p id="confirm-summary" class="recovery-summary"></p>
    <dl id="confirm-counts" class="recovery-counts"></dl>
    <p id="confirm-note" class="recovery-notice">A local recovery copy of your current workspace is saved before any changes.</p>
    <div class="dialog-actions"><button id="confirm-cancel" class="button quiet">Cancel</button><button id="confirm-apply" class="button primary">Apply</button></div>
  </dialog>
  <dialog id="edit-board" class="picker name-dialog" aria-labelledby="board-dialog-heading">
    <form id="board-form"><div class="dialog-heading"><div><p class="eyebrow">BOARD</p><h2 id="board-dialog-heading">New board</h2></div></div>
    <label class="name-field">Board name<input id="board-name" maxlength="120" required></label>
    <div class="dialog-actions"><button type="button" class="button quiet" id="board-cancel">Cancel</button><button type="submit" class="button green" id="board-submit">Create board</button></div></form>
  </dialog>
  <section id="guide" class="guide-board" aria-labelledby="guide-title" hidden>
    <header class="guide-bar">
      <h2 id="guide-title">Quick guide</h2>
      <div class="guide-nav">
        <details id="guide-boards" class="guide-board-menu">
          <summary>My boards</summary>
          <div id="guide-board-list"></div>
        </details>
        <button id="guide-close" class="button quiet">Last view</button>
        <button id="guide-new-board" class="button primary">+ New board</button>
      </div>
    </header>
    <div class="guide-scroll">
      <div id="guide-cards" class="guide-cards"></div>
    </div>
  </section>
  <dialog id="ai-panel"></dialog>
  <div id="toast" role="status" aria-live="polite" hidden></div>
`;

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function respond(id: string, cb: () => void) { byId(id).addEventListener('click', cb); }
function plural(count: number, word: string) { return `${count} ${word}${count === 1 ? '' : 's'}`; }
const statuses = { todo: 'To do', doing: 'In progress', done: 'Done' };

let workspace: Workspace;
let boardId: string | null = null;
let view: 'canvas' | 'table' = 'canvas';
let openId: string | null = null;
let lastNoteId: string | null = null;
let sidebarShown = false;
let lastEdit: {key: string, at: number} | null = null;
const undo: Workspace[] = [];
const redo: Workspace[] = [];
let saveNext: Workspace | null = null;
let saveBusy = false;
let saveTask: Promise<void> | null = null;
let recoveryBusy = false;
let saveFailed = false;
let ready = false;
let mirror: BroadcastChannel | null = null;
try { mirror = new BroadcastChannel('threadboard-workspace'); } catch { /* A single tab still works. */ }
const tabId = uid();

const picker = byId<HTMLDialogElement>('picker');
const tableQuery = byId<HTMLInputElement>('table-query');
const tableStatus = byId<HTMLSelectElement>('table-status');
const tableTag = byId<HTMLSelectElement>('table-tag');
let sort: keyof Pick<Note, 'title'|'status'|'tags'|'updatedAt'> = 'updatedAt';
let order = -1;
let toastTimer = 0;

function message(text: string, error = false) {
  const toast = byId('toast');
  clearTimeout(toastTimer);
  toast.textContent = text;
  toast.classList.toggle('error', error);
  toast.hidden = false;
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, error ? 7500 : 3400);
}

function saveState(stage: 'saving'|'saved'|'failed', label: string) {
  const button = byId<HTMLButtonElement>('save-dot');
  button.dataset.state = stage;
  button.setAttribute('aria-label',stage === 'failed' ? label + '. Retry saving.' : label);
  button.title = stage === 'failed' ? label + ' · Click to retry' : label;
  button.disabled = stage !== 'failed';
  byId('save-status').textContent = label;
}

function requestSave() {
  saveNext = structuredClone(workspace);
  if (!saveBusy && !recoveryBusy) saveTask = flushSave();
}
async function flushSave() {
  saveBusy = true;
  saveFailed = false;
  saveState('saving', 'Saving…');
  try {
    while (saveNext) {
      const snapshot = saveNext;
      saveNext = null;
      try { await saveWorkspace(snapshot); }
      catch(error) { saveNext ??= snapshot; throw error; }
    }
    saveState('saved', 'Saved on this device');
    mirror?.postMessage({ sender: tabId });
  } catch {
    saveFailed = true;
    saveState('failed', 'Not saved');
    message('Could not save locally. Export a backup before closing.', true);
  } finally { saveBusy = false; }
}

window.addEventListener('beforeunload', event => {
  if (saveBusy || saveFailed || saveNext || recoveryBusy) { event.preventDefault(); event.returnValue = ''; }
});
mirror?.addEventListener('message', async (ev: MessageEvent) => {
  if (!ready || ev.data?.sender === tabId || saveBusy || recoveryBusy) return;
  try {
    const remote = await loadWorkspace();
    if (!remote || saveBusy || recoveryBusy) return;
    workspace = remote; undo.length = 0; redo.length = 0; lastEdit = null;
    if (boardId && !workspace.boards.some(b => b.id === boardId)) boardId = workspace.boards[0]?.id ?? null;
    render();
  } catch { message('Could not refresh from the other tab.', true); }
});

function change(action: () => void, key?: string) {
  if (recoveryBusy) return;
  const now = performance.now();
  if (!key || key !== lastEdit?.key || now - lastEdit.at > 650) {
    undo.push(structuredClone(workspace));
    if (undo.length > 45) undo.shift();
  }
  lastEdit = key ? {key, at: now} : null;
  redo.length = 0;
  action();
  requestSave();
  render();
}
function history(value: 'undo' | 'redo') {
  if (recoveryBusy) return;
  const from = value === 'undo' ? undo : redo;
  const to = value === 'undo' ? redo : undo;
  const snapshot = from.pop();
  if (!snapshot) return;
  to.push(structuredClone(workspace));
  workspace = snapshot;
  lastEdit = null;
  if (boardId && !workspace.boards.some(b => b.id === boardId)) boardId = workspace.boards[0]?.id ?? null;
  requestSave(); render();
}

function buildPlacement(id: string, noteId: string, x: number, y: number): Placement {
  return {id: uid(), boardId: id, noteId, x, y, width: 235, height: 149, color: 'paper'};
}
function create(x?: number, y?: number, name?: string) {
  if (!ready) return;
  const note: Note = { id: uid(), title: name?.trim().slice(0,200) || 'Untitled note', body: '', tags: [], status: 'todo', updatedAt: new Date().toISOString(), links: [] };
  change(() => {
    workspace.notes.push(note);
    if (boardId && view === 'canvas') {
      const center = canvas.center();
      workspace.placements.push(buildPlacement(boardId, note.id, x ?? center.x - 112, y ?? center.y - 62));
    }
    openId = note.id;
  });
  requestAnimationFrame(() => {
    if (name) {
      const body = byId('editor-host').querySelector<HTMLTextAreaElement>('[aria-label="Note body"]');
      body?.focus();
    } else {
      const field = byId('editor-host').querySelector<HTMLInputElement>('input');
      field?.focus(); field?.select();
    }
  });
}
function showNote(id: string) {
  if (!workspace.notes.some(n => n.id === id)) return;
  lastEdit = null;
  openId = id;
  render();
}
function placeNote(noteId: string) {
  if (!boardId) return;
  const old = workspace.placements.find(p => p.noteId === noteId && p.boardId === boardId);
  if (old) { canvas.focusPlacement(old.id); message('This note is already on the board.'); return; }
  const p = canvas.center();
  const placement = buildPlacement(boardId, noteId, p.x - 110, p.y - 60);
  change(() => workspace.placements.push(placement));
  canvas.focusPlacement(placement.id);
  message('Note added to this board.');
}
function updateNote(id: string, patch: Partial<Pick<Note,'title'|'body'|'tags'|'status'|'links'>>, fromEditor = false) {
  const note = workspace.notes.find(n => n.id === id);
  if (!note) return;
  if (Object.entries(patch).every(([key, value]) => JSON.stringify(note[key as keyof Note]) === JSON.stringify(value))) return;
  change(() => Object.assign(note, patch, {updatedAt: new Date().toISOString()}),
    fromEditor ? `note:${id}:${Object.keys(patch).sort().join(',')}` : undefined);
}
function deleteNote(id: string) {
  const note = workspace.notes.find(n => n.id === id);
  if (!note) return;
  resetConfirmNote();
  confirmAction({
    title: 'Delete note?',
    text: `“${note.title || 'Untitled note'}” and its placements will be removed. Recover earlier work can restore the note later.`,
    action: 'Delete note',
    apply: async () => {
      const next = structuredClone(workspace);
      const ids = new Set(next.placements.filter(p => p.noteId === id).map(p => p.id));
      next.placements = next.placements.filter(p => !ids.has(p.id));
      next.edges = next.edges.filter(e => !ids.has(e.from) && !ids.has(e.to));
      next.notes = next.notes.filter(n => n.id !== id);
      for (const n of next.notes) n.links = n.links.filter(link => link.targetId !== id);
      await commitRecovery(next, 'delete', `Deleted note: ${note.title || 'Untitled note'}`, false);
      message('Note deleted. A recovery copy was saved.');
    },
  });
}
function download(data: string, name: string, type: string) {
  if (desktopBridge) {
    void desktopBridge.postMessage({action:'save',name,text:data})
      .catch(() => message('The file could not be saved.', true));
    return;
  }
  const url = URL.createObjectURL(new Blob([data], {type}));
  const link = element('a');
  link.href = url; link.download = name; link.hidden = true;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const assistant = new AIPanel(byId<HTMLDialogElement>('ai-panel'));
const canvas = new Canvas(byId('canvas-host'), {
  create: (x, y) => create(x, y), open: showNote,
  visibleInsets: () => ({
    left: sidebarShown ? byId('sidebar').getBoundingClientRect().width + 24 : 0,
    right: openId ? byId('editor-host').getBoundingClientRect().width + 24 : 0,
    top: byId('sidebar-toggle').getBoundingClientRect().bottom + 8,
    bottom: 62,
  }),
  move: moves => {
    if (!moves.some(m => workspace.placements.some(p => p.id === m.id && (m.x !== p.x || m.y !== p.y)))) return;
    const byKey = new Map(moves.map(m => [m.id, m]));
    change(() => { for (const p of workspace.placements) { const m = byKey.get(p.id); if (m) {p.x = m.x; p.y = m.y;} } });
  },
  style: (id, patch) => {
    const p = workspace.placements.find(p => p.id === id);
    if (p) change(() => Object.assign(p, patch));
  },
  remove: ids => {
    if (!ids.length) return;
    const targets = new Set(ids);
    change(() => {
      workspace.placements = workspace.placements.filter(p => !targets.has(p.id));
      workspace.edges = workspace.edges.filter(e => !targets.has(e.from) && !targets.has(e.to));
    });
    message(`${plural(ids.length, 'card')} removed from board.`);
  },
  connect: (from, to) => {
    const a = workspace.placements.find(p => p.id === from);
    const b = workspace.placements.find(p => p.id === to);
    if (!a || !b || a.boardId !== b.boardId || from === to || workspace.edges.some(e => e.from === from && e.to === to)) return;
    change(() => workspace.edges.push({id: uid(), boardId: a.boardId, from, to}));
  },
  annotate: mark => {
    if (mark.boardId !== boardId || !workspace.boards.some(b => b.id === mark.boardId)) return;
    if ((workspace.marks?.length ?? 0) >= 20_000) { message('Too many annotations. Remove some marks to keep drawing.', true); return; }
    change(() => { (workspace.marks ??= []).push(mark); });
  },
  removeMark: id => {
    if (!workspace.marks?.some(mark=>mark.id===id)) return;
    change(() => { workspace.marks = workspace.marks?.filter(mark=>mark.id!==id); });
  },
  removeEdge: id => {
    if (workspace.edges.some(e => e.id === id)) change(() => {
      workspace.edges = workspace.edges.filter(e => e.id !== id);
    });
  },
});
const editor = new Editor(byId('editor-host'), {
  save: (id, patch) => updateNote(id, patch, true), open: showNote, delete: deleteNote, close: () => { openId = null; render(); },
  export: id => {
    const n = workspace.notes.find(n => n.id === id);
    if (!n) return;
    download(exportMarkdown(n, workspace), (n.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim() || 'note') + '.md', 'text/markdown;charset=utf-8');
  },
});

function showSidebar(show: boolean) {
  sidebarShown = show;
  app.dataset.sidebar = show ? 'open' : 'closed';
  const sidebar = byId('sidebar');
  sidebar.inert = !show;
  const button = byId('sidebar-toggle');
  button.setAttribute('aria-expanded',String(show));
  button.setAttribute('title',show ? 'Hide boards' : 'Show boards');
  if (!show) {
    byId<HTMLDetailsElement>('appearance').open=false;
    byId<HTMLDetailsElement>('workspace-menu').open=false;
    if (sidebar.contains(document.activeElement)) button.focus();
  }
}
function selectBoard(id: string | null) {
  boardId = id;
  view = id ? 'canvas' : 'table';
  tableQuery.value = ''; tableStatus.value = ''; tableTag.value = '';
  render();
}
function render() {
  if (!ready) return;
  const board = workspace.boards.find(b => b.id === boardId);
  app.dataset.view = view;
  try { localStorage.setItem('threadboard.view.v1',JSON.stringify({boardId,view})); } catch { /* Navigation still works. */ }
  const title = board?.title ?? 'All notes';
  if (openId && !workspace.notes.some(n => n.id === openId)) openId = null;
  byId('view-title').textContent = title;
  const placements = workspace.placements.filter(p => p.boardId === boardId);
  byId('view-detail').textContent = board
    ? (placements.length ? `${plural(placements.length, 'card')} · ${plural(workspace.edges.filter(e => e.boardId === boardId).length, 'connection')}` : 'A blank board. Double-click to add your first note.')
    : `${plural(workspace.notes.length, 'note')} · Every note, across all boards`;
  byId<HTMLButtonElement>('undo').disabled = !undo.length;
  byId<HTMLButtonElement>('redo').disabled = !redo.length;
  byId('board-actions').hidden = !board;
  byId<HTMLButtonElement>('delete-all-boards').disabled = workspace.boards.length === 0;
  byId('add-existing').hidden = !board || view !== 'canvas';
  byId('note-count').textContent = String(workspace.notes.length);
  byId('all-notes').classList.toggle('active', !board);
  byId<HTMLButtonElement>('canvas-tab').disabled = !board;
  byId('canvas-tab').setAttribute('aria-pressed', String(view === 'canvas'));
  byId('table-tab').setAttribute('aria-pressed', String(view === 'table'));
  const boardList = byId('board-list');
  if (document.activeElement?.closest('#board-list') == null) {
    boardList.replaceChildren(...workspace.boards.map((b) => {
      const button = element('button', undefined, 'side-link board-link');
      button.type = 'button';
      button.innerHTML = icon('board');
      const name = element('span', b.title);
      button.append(name);
      button.classList.toggle('active', b.id === boardId);
      if (b.id === boardId) button.setAttribute('aria-current','page');
      button.onclick = () => { button.blur(); selectBoard(b.id); };
      return button;
    }));
  }
  byId('canvas-wrap').hidden = view !== 'canvas';
  byId('table-wrap').hidden = view !== 'table';
  if (openId) lastNoteId = openId;
  const handle = byId('inspector-toggle');
  handle.hidden = !lastNoteId || !!openId || !workspace.notes.some(n => n.id === lastNoteId);
  handle.setAttribute('aria-expanded',String(!!openId));
  byId('editor-host').hidden = !openId;
  app.dataset.inspector = openId ? 'open' : 'closed';
  if (view === 'canvas') canvas.render(workspace, boardId);
  if (view === 'table') renderTable();
  editor.render(workspace, openId);
}

function baseNotes() {
  if (!boardId) return workspace.notes;
  const ids = new Set(workspace.placements.filter(p => p.boardId === boardId).map(p => p.noteId));
  return workspace.notes.filter(n => ids.has(n.id));
}
function matchNote(n: Note, phrase: string) {
  const pieces = phrase.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return pieces.every(word => (n.title + ' ' + n.body + ' ' + n.tags.join(' ')).toLowerCase().includes(word));
}
function renderTable() {
  const body = byId<HTMLTableSectionElement>('table-body');
  if (document.activeElement?.closest('tbody') instanceof HTMLElement) return;
  const base = baseNotes();
  const tags = [...new Set(base.flatMap(n => n.tags))].sort((a,b)=>a.localeCompare(b));
  const activeTag = tableTag.value;
  tableTag.replaceChildren(new Option('All tags', ''), ...tags.map(tag => new Option(tag,tag)));
  if (tags.includes(activeTag)) tableTag.value = activeTag;
  syncDropdown(tableTag);
  const notes = base.filter(n => matchNote(n,tableQuery.value) && (!tableStatus.value || n.status === tableStatus.value) && (!tableTag.value || n.tags.includes(tableTag.value)))
    .sort((a,b) => String(a[sort]).localeCompare(String(b[sort])) * order);
  const format = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', year: 'numeric'});
  body.replaceChildren(...notes.map(n => {
    const row = element('tr');
    row.dataset.noteId = n.id;
    const title = element('td'), state = element('td'), tags = element('td'), date = element('td');
    const open = element('button',n.title || 'Untitled note','table-title');
    open.type = 'button'; open.onclick = () => { open.blur(); showNote(n.id); };
    const subtitle = element('span', n.body.replace(/[#*_`]/g,'').replace(/\s+/g,' ').trim().slice(0,65), 'table-excerpt');
    title.append(open,subtitle);
    const select = element('select',undefined,'status-select status-' + n.status);
    select.setAttribute('aria-label',`Status for ${n.title}`);
    select.dataset.dropdownKey = 'table-status-' + n.id;
    for (const [k,v] of Object.entries(statuses)) select.add(new Option(v,k,k===n.status,k===n.status));
    select.onchange = () => { const value = select.value as Note['status']; select.blur(); updateNote(n.id,{status:value}); };
    state.append(select);
    mountDropdown(select);
    tags.className = 'table-tags';
    const field = element('input');
    field.value = n.tags.join(', ');
    field.placeholder = 'Add tags'; field.maxLength = 400;
    field.setAttribute('aria-label',`Tags for ${n.title}`);
    field.onblur = () => { const value = [...new Set(field.value.split(',').map(t=>t.trim()).filter(Boolean))].slice(0,16); updateNote(n.id,{tags:value}); };
    field.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); field.blur(); } };
    tags.append(field);
    date.textContent = Number.isNaN(Date.parse(n.updatedAt)) ? '—' : format.format(new Date(n.updatedAt));
    date.className = 'date-cell';
    row.append(title,state,tags,date);
    return row;
  }));
  byId('table-count').textContent = plural(notes.length,'note');
  byId('table-empty').textContent = base.length ? 'No notes match these filters.' : 'No notes here yet. Create one to get started.';
  byId('table-empty').hidden = notes.length > 0;
  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-sort]')) {
    button.parentElement?.setAttribute('aria-sort',button.dataset.sort === sort ? order > 0 ? 'ascending':'descending':'none');
  }
}

const palette = new Palette(picker, {
  getWorkspace:()=>workspace,
  currentBoard:()=>boardId,
  create:title=>create(undefined,undefined,title),
  open:showNote,
  goBoard:id=>selectBoard(id),
  place:placeNote,
  goPlacement:(targetBoard,id)=>{
    openId=null;
    selectBoard(targetBoard);
    showSidebar(false);
    canvas.focusPlacement(id);
  },
});
function launchPicker(mode: 'find'|'place') { if (ready && !confirmDialog.open && !recoveryDialog.open) palette.open(mode); }

const confirmDialog = byId<HTMLDialogElement>('confirm-change');
const recoveryDialog = byId<HTMLDialogElement>('recovery-dialog');
type Confirmation = {title:string; text:string; action:string; contents?:Workspace; apply:()=>Promise<void>};
let pendingConfirmation: Confirmation | null = null;

function confirmAction(c: Confirmation) {
  if (recoveryBusy) return;
  if (recoveryDialog.open) recoveryDialog.close();
  pendingConfirmation = c;
  byId('confirm-title').textContent = c.title;
  byId('confirm-summary').textContent = c.text;
  byId('confirm-apply').textContent = c.action;
  const counts = byId('confirm-counts');
  counts.replaceChildren();
  if (c.contents) {
    const stats = [['Notes', c.contents.notes.length], ['Boards', c.contents.boards.length], ['Drawings', c.contents.marks?.length ?? 0]] as const;
    for (const [label,value] of stats) {
      const stat = element('div');
      stat.append(element('dt',label), element('dd',String(value)));
      counts.append(stat);
    }
  }
  counts.hidden = !c.contents;
  if (!confirmDialog.open) confirmDialog.showModal();
  byId('confirm-cancel').focus();
}
respond('confirm-cancel',()=>confirmDialog.close());
respond('recovery-close',()=>recoveryDialog.close());
confirmDialog.addEventListener('cancel',e=>{ if(recoveryBusy) e.preventDefault(); });
confirmDialog.addEventListener('close',()=>{ if(!recoveryBusy) pendingConfirmation=null; });
respond('confirm-apply',()=>{
  const confirmation = pendingConfirmation;
  if (!confirmation || recoveryBusy) return;
  const apply = byId<HTMLButtonElement>('confirm-apply'), cancel = byId<HTMLButtonElement>('confirm-cancel');
  apply.disabled=true; cancel.disabled=true;
  void confirmation.apply().then(()=>{
    pendingConfirmation=null;
    if(confirmDialog.open)confirmDialog.close();
  }).catch(()=>{
    byId('confirm-note').textContent='Could not save the recovery copy. No changes were applied.';
    byId('confirm-note').classList.add('recovery-error');
  }).finally(()=>{apply.disabled=false;cancel.disabled=false;});
});
function resetConfirmNote() {
  byId('confirm-note').textContent='A local recovery copy of your current workspace is saved before any changes.';
  byId('confirm-note').classList.remove('recovery-error');
}
async function commitRecovery(next: Workspace, reason: RecoveryReason, label: string, replaceView: boolean, boardIds?: readonly string[]) {
  if (recoveryBusy) throw Error('Recovery is already in progress.');
  recoveryBusy = true;
  try {
    await saveTask;
    if (saveNext || saveFailed) throw Error('Unsaved local changes');
    const previous = structuredClone(workspace);
    saveState('saving','Saving a recovery copy…');
    try {
      if (!await saveWithRecovery(next, previous, reason, label, Boolean(boardIds), boardIds)) {
        throw Error('The workspace changed in another window');
      }
    }
    catch(error) { saveState('saved','Saved on this device'); throw error; }
    undo.push(previous);
    if(undo.length>45) undo.shift();
    redo.length=0;
    lastEdit=null;
    workspace=next;
    if (replaceView || (boardId && !next.boards.some(board=>board.id===boardId))) {
      boardId=next.boards[0]?.id ?? null;
      tableQuery.value=''; tableStatus.value=''; tableTag.value='';
      openId=null; lastNoteId=null;
      view=boardId ? 'canvas':'table';
    }
    saveState('saved','Saved on this device');
    mirror?.postMessage({sender:tabId});
    render();
  } finally { recoveryBusy=false; }
}
function confirmBoardDeletion(all:boolean) {
  if (!ready) return;
  const targets = all ? [...workspace.boards] : workspace.boards.filter(b=>b.id===boardId);
  if (!targets.length) return;
  const ids = targets.map(b=>b.id);
  const subject = all ? 'all boards' : '“' + targets[0].title + '”';
  resetConfirmNote();
  confirmAction({
    title: all ? 'Delete all boards?' : 'Delete board?',
    text: `Remove ${subject} and the associated layouts, arrows and drawings. Notes stay in All notes. You can bring back deleted boards from Recovery.`,
    action: all ? 'Delete all boards' : 'Delete board',
    apply: async () => {
      const next = removeBoards(workspace,ids);
      await commitRecovery(next,'delete-boards', all ? 'Deleted all boards' : `Deleted board: ${targets[0].title}`,false,ids);
      message(all ? 'All boards removed. Your notes are still in All notes.' : 'Board removed. Your notes are still in All notes.');
    },
  });
}
function replaceWorkspace(value: Workspace, title: string, reason: 'import'|'reset'|'restore', label: string) {
  resetConfirmNote();
  confirmAction({
    title, contents:value, action:reason==='import'?'Import backup':reason==='reset'?'Replace workspace':'Restore snapshot',
    text:reason==='import'?'This backup is valid. Importing replaces the current workspace.':'This replaces the current workspace.',
    apply:async()=>{
      await commitRecovery(value,reason,label,true);
      message(reason==='import'?'Backup imported. Previous workspace saved in Recovery.':'Workspace replaced. Previous workspace saved in Recovery.');
    },
  });
}
async function openRecovery() {
  if (!ready) return;
  const list=byId('recovery-list');
  list.replaceChildren(element('p','Loading recovery copies…'));
  if (!recoveryDialog.open) recoveryDialog.showModal();
  try {
    const records=await listRecovery();
    if (!recoveryDialog.open) return;
    list.replaceChildren();
    if (!records.length) list.append(element('p','No recovery copies yet. They appear after a note or board is deleted or a workspace is replaced.','recovery-empty'));
    for (const entry of records) {
      const row=element('div',undefined,'recovery-row');
      const info=element('div',undefined,'recovery-info');
      const date=new Date(entry.createdAt);
      const when=Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(date);
      info.append(element('strong',entry.label),element('small',[when,plural(entry.notes,'note'),plural(entry.boards,'board'),plural(entry.marks,'drawing')].filter(Boolean).join(' · ')));
      const button=element('button','Review','button quiet');
      button.setAttribute('aria-label',`Review ${entry.label}`);
      button.onclick=()=>void reviewRecovery(entry);
      row.append(info,button);list.append(row);
    }
  } catch { list.replaceChildren(element('p','Could not read recovery copies. Your workspace was not changed.','recovery-error')); }
}
async function reviewRecovery(entry: RecoveryEntry) {
  try {
    const snapshot=await loadRecovery(entry.id);
    if (!snapshot || !recoveryDialog.open) { if (recoveryDialog.open) message('This copy is no longer available.', true); return; }
    if (entry.reason==='delete-boards' && entry.boardIds?.length) {
      const ids = entry.boardIds;
      const restorable = snapshot.boards.filter(b=>ids.includes(b.id) && !workspace.boards.some(current=>current.id===b.id));
      if (!restorable.length) { message('These boards are already present.'); return; }
      resetConfirmNote();
      confirmAction({
        title: 'Restore deleted boards?',
        text: `Bring back ${plural(restorable.length,'board')} with its layout, arrows and drawings. Current notes and other boards stay as they are.`,
        action: 'Restore boards',
        apply: async () => {
          const next = restoreBoards(workspace,snapshot,ids);
          if (next===workspace) return;
          await commitRecovery(next,'restore','Before restoring deleted boards',false,ids);
          selectBoard(restorable[0].id);
          message('Boards restored without replacing your current work.');
        },
      });
      return;
    }
    if (entry.reason==='delete') {
      const name=entry.label.slice('Deleted note: '.length);
      const candidates=snapshot.notes.filter(note=>!workspace.notes.some(n=>n.id===note.id) && (note.title || 'Untitled note')===name);
      if(candidates.length===1){
        const restored=candidates[0];
        resetConfirmNote();
        confirmAction({
          title:'Restore deleted note?', text:`Bring back “${restored.title || 'Untitled note'}” without replacing your current work. Its cards come back on boards that still exist.`,
          action:'Restore note', apply:async()=>{
            if (workspace.notes.some(n=>n.id===restored.id)) throw Error('Note already exists');
            const next=structuredClone(workspace);
            const note=structuredClone(restored);
            const present=new Set(next.notes.map(n=>n.id)); present.add(note.id);
            note.links=note.links.filter(link=>present.has(link.targetId));
            next.notes.push(note);
            const boards=new Set(next.boards.map(b=>b.id));
            const placed=new Set(next.placements.map(p=>p.id));
            const recovered=new Set<string>();
            for(const placement of snapshot.placements){
              if(placement.noteId!==note.id || !boards.has(placement.boardId) || placed.has(placement.id))continue;
              next.placements.push(placement);placed.add(placement.id);recovered.add(placement.id);
            }
            const edges=new Set(next.edges.map(e=>e.id));
            for(const edge of snapshot.edges){
              if(edges.has(edge.id)||(!recovered.has(edge.from)&&!recovered.has(edge.to))||!placed.has(edge.from)||!placed.has(edge.to))continue;
              const from=next.placements.find(p=>p.id===edge.from),to=next.placements.find(p=>p.id===edge.to);
              if(from?.boardId===edge.boardId&&to?.boardId===edge.boardId) {next.edges.push(edge);edges.add(edge.id);}
            }
            for(const current of next.notes){
              const original=snapshot.notes.find(n=>n.id===current.id);
              if(!original||original.body!==current.body||current.id===note.id)continue;
              for(const link of original.links)if(link.targetId===note.id&&!current.links.some(l=>l.targetId===note.id&&l.label===link.label))current.links.push(link);
            }
            await commitRecovery(next,'restore',`Before restoring: ${note.title || 'Untitled note'}`,false);
            showNote(note.id); message('Deleted note restored.');
          },
        });
        return;
      }
    }
    replaceWorkspace(snapshot,'Restore recovery copy?', 'restore', 'Before restoring a recovery copy');
  } catch { message('Could not read this recovery copy. Your workspace was not changed.',true); }
}

const boardDialog = byId<HTMLDialogElement>('edit-board');
const boardName = byId<HTMLInputElement>('board-name');
let renaming: Board | null = null;
function editBoard(board: Board | null) {
  renaming = board;
  byId('board-dialog-heading').textContent = board ? 'Rename board' : 'New board';
  byId('board-submit').textContent = board ? 'Save name' : 'Create board';
  boardName.value = board?.title ?? '';
  boardDialog.showModal();
  boardName.focus();
  boardName.select();
}
byId<HTMLFormElement>('board-form').onsubmit = e => {
  e.preventDefault();
  const title = boardName.value.trim();
  if (!title) return;
  boardDialog.close();
  if (renaming) {
    const id = renaming.id;
    if (title !== renaming.title) change(() => { const b = workspace.boards.find(b=>b.id===id); if (b) b.title = title; });
  } else {
    closeGuide(false);
    change(() => { const id = uid(); workspace.boards.push({id,title}); boardId = id; view = 'canvas'; openId = null; lastNoteId = null; });
    byId('new-note').focus({preventScroll:true});
  }
};
respond('board-cancel',()=>boardDialog.close());
showSidebar(false);
respond('sidebar-toggle',()=>showSidebar(!sidebarShown));
respond('sidebar-close',()=>showSidebar(false));
respond('inspector-toggle',()=>{ if (lastNoteId) showNote(lastNoteId); });
function openAssistant() {
  if (!ready) return;
  const selected = canvas.selected();
  const id = openId ?? (view === 'canvas' && selected.length === 1 ? workspace.placements.find(p=>p.id===selected[0])?.noteId : null);
  assistant.open(workspace.notes.find(n=>n.id===id) ?? null);
}
respond('assistant-open',openAssistant);
const askInline = element('button','Ask AI','ed-subtle');
askInline.type = 'button';
askInline.onclick = openAssistant;
byId('editor-host').querySelector('.ed-header button')?.before(askInline);
respond('add-board',()=>editBoard(null));
const boardActions = byId<HTMLDetailsElement>('board-actions');
respond('rename-board',()=>{
  boardActions.open=false;
  const board = workspace.boards.find(b=>b.id===boardId);
  if (board) editBoard(board);
});
respond('delete-board',()=>{ boardActions.open=false; confirmBoardDeletion(false); });
respond('delete-all-boards',()=>{ workspaceMenu.open=false; confirmBoardDeletion(true); });
respond('all-notes',()=>selectBoard(null));
respond('new-note',()=>create());
respond('add-existing',()=>launchPicker('place'));
respond('global-search',()=>launchPicker('find'));
respond('save-dot',()=>{ if(saveFailed && !saveBusy && !recoveryBusy && saveNext) saveTask=flushSave(); });
respond('undo',()=>history('undo')); respond('redo',()=>history('redo'));

respond('canvas-tab',()=>{ if(boardId) {view='canvas';render();} });
respond('table-tab',()=>{ view='table';render(); });
for (const input of [tableQuery,tableStatus,tableTag]) input.addEventListener(input===tableQuery?'input':'change',renderTable);
for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-sort]')) {
  button.onclick = () => {
    const next = button.dataset.sort as typeof sort;
    order = next === sort ? -order : 1;
    sort = next; renderTable();
  };
}
const workspaceMenu = byId<HTMLDetailsElement>('workspace-menu');
const appearanceMenu = byId<HTMLDetailsElement>('appearance');
const themeInput = byId<HTMLSelectElement>('theme-choice');
for (const select of [tableStatus,tableTag,themeInput]) mountDropdown(select);
const glassInput = byId<HTMLInputElement>('glass-choice');
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const appearanceStorageKey = 'threadboard.appearance.v1';
function applyAppearance(persist = false) {
  syncDropdown(themeInput);
  const preference = themeInput.value;
  document.documentElement.dataset.theme = preference === 'dark' || (preference === 'system' && prefersDark.matches) ? 'dark' : 'light';
  document.documentElement.dataset.glass = glassInput.checked ? 'on' : 'off';
  if (persist) {
    try { localStorage.setItem(appearanceStorageKey, JSON.stringify({ theme: preference, glass: glassInput.checked })); } catch { /* Keep the setting for this session. */ }
  }
}
try {
  const saved = JSON.parse(localStorage.getItem(appearanceStorageKey) ?? '{}') as {theme?:unknown;glass?:unknown} | null;
  themeInput.value = saved?.theme === 'light' || saved?.theme === 'dark' ? saved.theme : 'system';
  glassInput.checked = saved?.glass !== false;
} catch { themeInput.value = 'system'; glassInput.checked = true; }
themeInput.addEventListener('change',()=>applyAppearance(true));
glassInput.addEventListener('change',()=>applyAppearance(true));
prefersDark.addEventListener('change',()=>applyAppearance());
applyAppearance();
document.addEventListener('click', e => {
  if (!(e.target instanceof Node) || (e.target instanceof Element && e.target.closest('.guide-action'))) return;
  for (const menu of [workspaceMenu, appearanceMenu, boardActions]) if (menu.open && !menu.contains(e.target)) menu.open = false;
});
respond('export-workspace',()=>{workspaceMenu.open=false; download(JSON.stringify(workspace,null,2),'threadboard.backup.json','application/json');});
respond('recovery-menu',()=>{workspaceMenu.open=false;void openRecovery();});
respond('import-workspace',()=>{
  workspaceMenu.open=false;
  if (!desktopBridge) { byId<HTMLInputElement>('backup-input').click(); return; }
  void desktopBridge.postMessage({action:'open'}).then(result => {
    if (result && typeof result === 'object' && 'text' in result && 'name' in result &&
        typeof result.text === 'string' && typeof result.name === 'string') {
      reviewBackup(result.text, result.name);
    }
  }).catch(() => message('Import failed. Your notes were not changed.', true));
});
respond('empty-workspace',()=>{workspaceMenu.open=false;replaceWorkspace(emptyWorkspace(),'Start empty?','reset','Before starting an empty workspace');});
const guide = byId('guide');
let guideReturnFocus: HTMLElement | null = null;
let guideMounted = false;
function closeGuide(restore = true) {
  if (guide.hidden) return;
  guide.hidden = true;
  byId<HTMLDetailsElement>('guide-boards').open = false;
  byId('workspace-main').inert = false;
  byId('sidebar').inert = !sidebarShown;
  if (restore) (guideReturnFocus?.isConnected ? guideReturnFocus : byId('guide-open')).focus();
  guideReturnFocus = null;
}
function showGuide() {
  if (!ready || !guide.hidden || document.querySelector('dialog[open]')) return;
  if (!guideMounted) {
    mountGuide(byId('guide-cards'), command => {
      closeGuide(command === 'board');
      if (command === 'search') launchPicker('find');
      if (command === 'table') { byId('table-tab').click(); byId('table-query').focus(); }
      if (command === 'settings' || command === 'backups') {
        showSidebar(true);
        const target = byId<HTMLDetailsElement>(command === 'settings' ? 'appearance' : 'workspace-menu');
        target.open = true;
        target.querySelector('summary')?.focus();
      }
    });
    guideMounted = true;
  }
  guideReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const boards = workspace.boards.map(board => {
    const button = element('button', board.title, 'side-link');
    button.type = 'button';
    if (board.id === boardId && view === 'canvas') button.setAttribute('aria-current','page');
    button.onclick = () => {
      closeGuide(false);
      openId = null;
      lastNoteId = null;
      selectBoard(board.id);
      byId('new-note').focus({preventScroll:true});
    };
    return button;
  });
  byId('guide-board-list').replaceChildren(...boards);
  guide.hidden = false;
  byId('workspace-main').inert = true;
  byId('sidebar').inert = true;
  byId('guide-new-board').focus({preventScroll:true});
}
respond('guide-open', showGuide);
respond('start-page', showGuide);
respond('guide-new-board', () => { if (ready && !recoveryBusy && !boardDialog.open) editBoard(null); });
respond('guide-close', () => closeGuide());
app.addEventListener('open-guide', showGuide);
function reviewBackup(text: string, name: string) {
  try {
    const parsed = parseWorkspace(text);
    replaceWorkspace(parsed, 'Review backup', 'import', `Before importing ${name.slice(0,130)}`);
  } catch (err) { message('Import failed. Your notes were not changed. ' + (err instanceof Error ? err.message : ''), true); }
}
byId<HTMLInputElement>('backup-input').addEventListener('change',async () => {
  const input = byId<HTMLInputElement>('backup-input');
  const file = input.files?.[0]; input.value = '';
  if (!file) return;
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error('Backup exceeds 20 MB.');
    reviewBackup(await file.text(), file.name);
  } catch (err) { message('Import failed. Your notes were not changed. ' + (err instanceof Error ? err.message : ''), true); }
});
window.addEventListener('keydown',e=>{
  if (!ready) return;
  const target = e.target instanceof Element ? e.target : null;
  const typing = !!target?.closest('input,textarea,select,[contenteditable="true"]');
  if (!guide.hidden) {
    if (e.key === 'Escape' && !boardDialog.open) {
      e.preventDefault();
      const boards = byId<HTMLDetailsElement>('guide-boards');
      if (boards.open) { boards.open = false; boards.querySelector('summary')?.focus(); }
      else closeGuide();
    }
    return;
  }
  if ((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='k') { e.preventDefault(); launchPicker('find'); return; }
  if (typing || picker.open || boardDialog.open || confirmDialog.open || recoveryDialog.open || e.defaultPrevented) return;
  if ((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='z') { e.preventDefault(); history(e.shiftKey?'redo':'undo'); }
  if ((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='y') { e.preventDefault(); history('redo'); }
  if (e.key==='Escape' && openId) { openId=null; render(); }
});
async function boot() {
  app.setAttribute('aria-busy','true');
  let initial: Workspace | null;
  try { initial = await loadWorkspace(); }
  catch { app.replaceChildren(element('div','Could not open local storage. Check browser permissions and reload. No existing data was replaced.','boot')); return; }
  let migrated = false;
  const welcomeKey = 'threadboard.welcome.v1';
  try {
    if (!localStorage.getItem(welcomeKey)) {
      if (initial) {
        const cleaned = removeLegacyExamples(initial);
        if (cleaned !== initial) {
          migrated = await saveWithRecovery(cleaned, initial, 'reset', 'Before removing built-in examples', true);
          initial = migrated ? cleaned : await loadWorkspace();
        }
      }
      localStorage.setItem(welcomeKey, '1');
    }
  } catch { message('Example cleanup could not be saved. Your notes were not changed.', true); }
  workspace = initial ?? starterWorkspace();
  boardId = workspace.boards[0]?.id ?? null;
  view = boardId ? 'canvas' : 'table';
  try {
    const last=JSON.parse(localStorage.getItem('threadboard.view.v1') ?? 'null');
    if(last && (last.boardId === null || workspace.boards.some(b=>b.id===last.boardId))){
      boardId=last.boardId;view=boardId && last.view!=='table'?'canvas':'table';
    }
  } catch { /* Use the first board on a fresh profile. */ }
  ready = true;
  app.removeAttribute('aria-busy');
  saveState('saved', 'Saved on this device');
  render();
  if (!initial) requestSave();
  if (migrated) mirror?.postMessage({ sender: tabId });
  if (desktopBridge) showGuide();
}
void boot();
