import { makeInkPalette } from './ink.js';
import { mountDropdown, syncDropdown } from './dropdown.js';
import type { Edge, Mark, Note, Placement, TextFont, Workspace } from './model.js';
import { annotationTools, canvasFonts, extraShapes, makeMarkGroup, markBounds, type MarkTool } from './annotations.js';

type Point = { x: number; y: number };
type Camera = Point & { scale: number };
type Bounds = Point & { width: number; height: number };

export const CAMERA_STORAGE_KEY = 'threadboard.camera.v1';
const BASE_CAMERA: Camera = { x: 0, y: 0, scale: 1 };
const CAMERA_LIMIT = 30_000_000;
const MIN_ZOOM = 0.24;
const MAX_ZOOM = 2.5;
const CAMERA_COUNT = 1000;
const BOARD_ID = /^[A-Za-z0-9_-]{1,128}$/;

function validCamera(input: unknown): input is Camera {
  if (!input || typeof input !== 'object') return false;
  const value = input as Partial<Camera>;
  return typeof value.x === 'number' && Number.isFinite(value.x) && Math.abs(value.x) <= CAMERA_LIMIT
    && typeof value.y === 'number' && Number.isFinite(value.y) && Math.abs(value.y) <= CAMERA_LIMIT
    && typeof value.scale === 'number' && Number.isFinite(value.scale) && value.scale >= MIN_ZOOM && value.scale <= MAX_ZOOM;
}

function readCameras(): Map<string, Camera> {
  const cameras = new Map<string, Camera>();
  try {
    const saved = localStorage.getItem(CAMERA_STORAGE_KEY);
    if (!saved || saved.length > 260_000) return cameras;
    const entries: unknown = JSON.parse(saved);
    if (!Array.isArray(entries) || entries.length > CAMERA_COUNT) return cameras;
    for (const pair of entries) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [id, value] = pair;
      if (typeof id === 'string' && BOARD_ID.test(id) && validCamera(value)) {
        cameras.set(id, { x: value.x, y: value.y, scale: value.scale });
      }
    }
  } catch {
    // The board still works with an in-memory camera when browser storage is unavailable.
  }
  return cameras;
}
type Tool = 'select' | 'pan' | 'link' | MarkTool;
type Drawing = { pointer: number; mark: Exclude<Mark, { kind: 'text' }>; start: Point };
type Patch = Partial<Pick<Placement, 'width' | 'height' | 'color'>>;
type Move = Point & { id: string };
type CardContent = Pick<Note, 'id' | 'title' | 'body' | 'tags' | 'status'>;
type EdgeView = { from: string; to: string; group: SVGGElement; path: SVGPathElement; hit: SVGPathElement; shape?: number[] };
type Callbacks = {
  create(x: number, y: number): void;
  open(noteId: string): void;
  move(moves: Move[]): void;
  style(id: string, patch: Patch): void;
  remove(ids: string[]): void;
  connect(from: string, to: string): void;
  removeEdge(id: string): void;
  annotate(mark: Mark): void;
  removeMark(id: string): void;
  visibleInsets?(): { left: number; right: number; top: number; bottom: number };
};
type Drag = {
  pointer: number;
  state: 'pan' | 'move' | 'box' | 'size';
  start: Point;
  camera: Camera;
  origins: Map<string, Placement>;
  selection: Set<string>;
  moved: boolean;
};
const svgNS = 'http://www.w3.org/2000/svg';
const colors = ['paper', 'sage', 'peach', 'lilac', 'sky'];
const statusLabel: Record<Note['status'], string> = { todo: 'To do', doing: 'In progress', done: 'Done' };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, value = '') {
  const html = document.createElement(tag);
  html.className = cls;
  if (value) html.textContent = value;
  return html;
}
function button(value: string, name: string, action: () => void) {
  const control = el('button', 'tb-canvas-button', value);
  control.type = 'button';
  control.title = name;
  control.setAttribute('aria-label', name);
  control.addEventListener('click', action);
  return control;
}
function preview(markdown: string) {
  return markdown.replace(/^\s*[-*>#]+\s*/gm, '').replace(/\[([^\]]+)\]\([^\n)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1').replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim();
}

export class Canvas {
  private stage = el('div', 'tb-canvas');
  private world = el('div', 'tb-canvas-world');
  private edges = document.createElementNS(svgNS, 'svg');
  private cards = el('div', 'tb-canvas-cards');
  private annotations = document.createElementNS(svgNS, 'svg');
  private markViews = document.createElementNS(svgNS, 'g');
  private markPreview = document.createElementNS(svgNS, 'g');
  private drawTools = el('div', 'tb-canvas-draw-tools');
  private drawStyle = el('div', 'tb-canvas-draw-style');
  private textEntry: HTMLFormElement | null = null;
  private marquee = el('div', 'tb-canvas-marquee');
  private empty = el('div', 'tb-canvas-empty');
  private tools = el('div', 'tb-canvas-tools');
  private selectionTools = el('div', 'tb-canvas-selection-tools');
  private zoomLabel = el('span', 'tb-canvas-zoom', '100%');
  private camera: Camera = { ...BASE_CAMERA };
  private readonly cameras = readCameras();
  private cameraTimer: ReturnType<typeof setTimeout> | null = null;
  private cameraDirty = false;
  private fitSelectionButton: HTMLButtonElement | null = null;
  private placements = new Map<string, Placement>();
  private notes = new Map<string, Note>();
  private edgeList: Edge[] = [];
  private marks: Mark[] = [];
  private chosenMark: string | null = null;
  private drawing: Drawing | null = null;
  private stroke = 4;
  private font: TextFont = 'system';
  private fontSize = 24;
  private shapeChoice: HTMLSelectElement | null = null;
  private strokeChoice: HTMLSelectElement | null = null;
  private textControls: HTMLElement | null = null;
  private closeInk: (() => void) | null = null;
  private ink = '#536da4';
  private cardViews = new Map<string, HTMLElement>();
  private cardContent = new Map<string, CardContent>();
  private edgeViews = new Map<string, EdgeView>();
  private ids = new Set<string>();
  private chosenEdge: string | null = null;
  private from: string | null = null;
  private tool: Tool = 'select';
  private toolButtons = new Map<string, HTMLButtonElement>();
  private board: string | null = null;
  private drag: Drag | null = null;
  private keyedPan = false;
  private blockDoubleClick = false;

  constructor(private readonly host: HTMLElement, private readonly callbacks: Callbacks) {
    this.stage.tabIndex = 0;
    this.stage.setAttribute('aria-label', 'Board canvas');
    this.edges.setAttribute('class', 'tb-canvas-edges');
    this.edges.setAttribute('width', '1');
    this.edges.setAttribute('height', '1');
    const defs = document.createElementNS(svgNS, 'defs');
    const arrow = document.createElementNS(svgNS, 'marker');
    arrow.id = 'tb-canvas-arrow';
    arrow.setAttribute('viewBox', '0 0 10 10');
    arrow.setAttribute('refX', '9');
    arrow.setAttribute('refY', '5');
    arrow.setAttribute('markerWidth', '7');
    arrow.setAttribute('markerHeight', '7');
    arrow.setAttribute('orient', 'auto-start-reverse');
    const tip = document.createElementNS(svgNS, 'path');
    tip.setAttribute('d', 'M 0 1 L 9 5 L 0 9');
    tip.setAttribute('fill', 'none');
    tip.setAttribute('class', 'tb-canvas-edge-tip');
    arrow.append(tip);
    defs.append(arrow);
    this.edges.append(defs);
    this.annotations.setAttribute('class', 'tb-canvas-annotations');
    this.annotations.setAttribute('width', '1');
    this.annotations.setAttribute('height', '1');
    this.annotations.append(this.markViews, this.markPreview);
    this.world.append(this.edges, this.cards, this.annotations);
    this.marquee.hidden = true;
    this.stage.append(this.world, this.marquee, this.empty, this.tools, this.drawStyle, this.selectionTools);
    host.append(this.stage);
    this.makeTools();
    this.makeDrawingTools();
    this.stage.addEventListener('wheel', this.wheel, { passive: false });
    this.stage.addEventListener('pointerdown', this.down);
    this.stage.addEventListener('pointermove', this.motion);
    this.stage.addEventListener('pointerup', this.up);
    this.stage.addEventListener('pointercancel', this.cancel);
    this.stage.addEventListener('pointerleave', event => { if (!this.drawing && !this.drag?.moved) this.cancel(event); });
    this.stage.addEventListener('lostpointercapture', this.cancel);
    this.stage.addEventListener('dblclick', this.doubleClick);
    this.stage.addEventListener('keydown', this.keyboardDown);
    this.stage.addEventListener('keyup', this.keyboardUp);
    this.stage.addEventListener('focusout', () => { this.keyedPan = false; this.reflectTool(); });
    this.stage.addEventListener('contextmenu', event => event.preventDefault());
    window.addEventListener('pagehide', this.flushCameras);
    this.applyCamera();
  }

  render(workspace: Workspace, boardId: string | null) {
    if (this.board !== boardId) {
      this.flushCameras();
      this.board = boardId;
      this.camera = { ...(boardId ? this.cameras.get(boardId) : undefined) ?? BASE_CAMERA };
      this.ids.clear();
      this.chosenEdge = null;
      this.from = null;
      this.chosenMark = null;
      this.endDrawing();
      this.dismissText();
    }
    this.notes = new Map(workspace.notes.map(note => [note.id, note]));
    this.placements = new Map(workspace.placements.filter(p => p.boardId === boardId).map(p => [p.id, p]));
    this.edgeList = workspace.edges.filter(edge => edge.boardId === boardId);
    const marks = (workspace.marks || []).filter(mark => mark.boardId === boardId);
    const marksChanged = marks.length !== this.marks.length || marks.some((m, i) => m !== this.marks[i]);
    this.marks = marks;
    if (this.chosenMark && !marks.some(mark => mark.id === this.chosenMark)) this.chosenMark = null;
    if (marksChanged) this.renderMarks();
    this.ids = new Set([...this.ids].filter(id => this.placements.has(id)));
    if (this.from && !this.placements.has(this.from)) this.from = null;
    if (this.chosenEdge && !this.edgeList.some(edge => edge.id === this.chosenEdge)) this.chosenEdge = null;
    this.renderCards();
    this.renderEdges();
    const empty = this.placements.size === 0 && this.marks.length === 0;
    if (this.empty.hidden === empty || !this.empty.hasChildNodes()) {
      this.empty.hidden = !empty;
      if (empty && !this.empty.hasChildNodes()) {
        this.empty.append(el('strong', '', 'Welcome to Threadboard'),
          el('p', '', 'Double-click the board to add a note, or open the guide.'));
        this.empty.append(button('Quick guide', 'Read the quick guide', () => {
          this.stage.dispatchEvent(new Event('open-guide', { bubbles: true }));
        }));
      }
    }
    this.applyCamera();
    this.reflectSelection();
  }

  private makeTools() {
    const modes: ['select' | 'pan' | 'link', string, string][] = [
      ['select', 'M4 2.5v11l3.2-3.1 2.2 4.3 1.5-.8-2.2-4.2 4.3-.7z', 'Select cards'],
      ['pan', 'M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6 2 8l2 2M12 6l2 2-2 2', 'Pan board'],
      ['link', 'M2.5 8h11m-4-3.5L13 8l-3.5 3.5', 'Connect cards'],
    ];
    for (const [mode, pathData, name] of modes) {
      const next = this.toolButton(mode, pathData, name);
      next.dataset.tool = mode;
      this.toolButtons.set(mode, next);
      this.tools.append(next);
    }
    this.fitSelectionButton = button('', 'Fit selection', () => this.fitSelection());
    this.fitSelectionButton.disabled = true;
    this.fitSelectionButton.append(this.controlIcon('M6 2.5H2.5V6m7.5-3.5h3.5V6M2.5 10v3.5H6m7.5-3.5v3.5H10M6 6h4v4H6z'));
    this.tools.append(el('span', 'tb-canvas-tool-divider'), this.drawTools, el('span', 'tb-canvas-tool-divider'),
      button('−', 'Zoom out', () => this.zoomBy(1 / 1.2)), this.zoomLabel,
      button('+', 'Zoom in', () => this.zoomBy(1.2)),
      button('⌗', 'Fit board', () => this.fit()), this.fitSelectionButton);
    this.reflectTool();
  }

  private toolButton(mode: Tool, pathData: string, label: string) {
    const control = button('', label, () => this.useTool(this.tool === mode ? 'select' : mode));
    control.append(this.controlIcon(pathData));
    control.dataset.tool = mode;
    this.toolButtons.set(mode, control);
    return control;
  }

  private controlIcon(pathData: string) {
    const icon = document.createElementNS(svgNS, 'svg');
    icon.setAttribute('viewBox', '0 0 16 16');
    icon.setAttribute('width', '16');
    icon.setAttribute('height', '16');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', pathData);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.25');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    icon.append(path);
    return icon;
  }

  private makeDrawingTools() {
    this.drawTools.setAttribute('role', 'toolbar');
    this.drawTools.setAttribute('aria-label', 'Drawing tools');
    const shapes = el('select','tool-shapes');
    this.shapeChoice = shapes;
    shapes.setAttribute('aria-label','More shapes');
    shapes.add(new Option('Shapes',''));
    for (const {kind,title,glyph} of extraShapes) {
      const option = new Option(title,kind);
      option.dataset.glyph = glyph;
      shapes.add(option);
    }
    shapes.addEventListener('change',()=>{
      const selected = extraShapes.find(shape=>shape.kind===shapes.value);
      this.useTool(selected?.kind ?? 'select');
    });
    for (const item of annotationTools) {
      if (item.tool === 'text') {
        this.drawTools.append(shapes);
        mountDropdown(shapes);
      }
      this.drawTools.append(this.toolButton(item.tool, item.icon, item.label));
    }
    const ink = makeInkPalette(this.ink,value=>{ this.ink = value; this.refreshTextPreview(); });
    this.closeInk = ink.close;
    const width = el('select','tb-canvas-draw-width');
    this.strokeChoice = width;
    width.setAttribute('aria-label','Annotation size');
    width.title = 'Stroke width';
    for (const n of [1, 2, 4, 7, 11, 16, 24]) {
      const option = new Option(`${n} px`, String(n));
      option.dataset.stroke = String(n);
      width.add(option);
    }
    width.value = String(this.stroke);
    width.addEventListener('change',()=>{ this.stroke = Number(width.value); });
    const textControls = el('div','canvas-font-controls');
    this.textControls = textControls;
    const fonts = el('select','canvas-font');
    fonts.setAttribute('aria-label','Font family');
    for (const [value,font] of Object.entries(canvasFonts)) {
      const option = new Option(font.name,value);
      option.dataset.fontStyle = font.family;
      fonts.add(option);
    }
    fonts.addEventListener('change',()=>{
      this.font = fonts.value as TextFont;
      this.refreshTextPreview();
    });
    const size = el('select','canvas-font-size');
    size.setAttribute('aria-label','Font size');
    for (const n of [14,18,24,32,42,56,72]) size.add(new Option(`${n} px`,String(n)));
    size.value = String(this.fontSize);
    size.addEventListener('change',()=>{ this.fontSize = Number(size.value); this.refreshTextPreview(); });
    textControls.append(fonts,size);
    this.drawStyle.append(ink.root,width,textControls);
    for (const select of [width,fonts,size]) mountDropdown(select);
    this.reflectTool();
  }

  private refreshTextPreview() {
    const input = this.textEntry?.querySelector('textarea');
    if (!input) return;
    input.style.fontFamily = canvasFonts[this.font].family;
    input.style.fontSize = `${Math.min(26,this.fontSize)}px`;
  }

  private useTool(tool: Tool) {
    this.closeInk?.();
    this.tool = tool;
    this.from = null;
    this.endDrawing();
    this.dismissText();
    if (this.isMarkTool(tool)) {
      this.ids.clear(); this.chosenEdge = null; this.chosenMark = null;
      this.refreshEdgePaths();
    }
    this.reflectTool();
    this.reflectSelection();
    this.stage.focus({ preventScroll: true });
  }

  private isMarkTool(tool: Tool): tool is MarkTool {
    return tool !== 'select' && tool !== 'pan' && tool !== 'link';
  }

  private renderMarks() {
    this.markViews.replaceChildren(...this.marks.map(mark => makeMarkGroup(mark, this.chosenMark === mark.id)));
  }

  private selectMark(id: string | null) {
    this.chosenMark = id;
    for (const group of this.markViews.children) {
      const active = (group as SVGGElement).dataset.markId === id;
      group.setAttribute('aria-pressed', String(active));
    }
    if (id) {
      this.ids.clear();
      this.chosenEdge = null;
      this.refreshEdgePaths();
    }
    this.reflectSelection();
  }

  private beginDrawing(event: PointerEvent, screen: Point, boardId: string, tool: MarkTool, id: string | null) {
    const at = this.annotationPoint(screen);
    if (tool === 'erase') {
      if (id) { if (this.chosenMark === id) this.selectMark(null); this.callbacks.removeMark(id); }
      return;
    }
    const base = { id: crypto.randomUUID(), boardId, color: this.ink, stroke: this.stroke };
    if (tool === 'text') {
      this.openText(screen, { ...base, kind: 'text', x: at.x, y: at.y, text: '' });
      return;
    }
    const mark: Drawing['mark'] = tool === 'pen'
      ? { ...base, kind: 'pen', points: [at] }
      : { ...base, kind: tool, x: at.x, y: at.y, x2: at.x, y2: at.y };
    this.drawing = { pointer: event.pointerId, mark, start: at };
    this.stage.setPointerCapture(event.pointerId);
    this.markPreview.replaceChildren(makeMarkGroup(mark, false, true));
  }

  private moveDrawing(event: PointerEvent) {
    const drawing = this.drawing;
    if (!drawing || drawing.pointer !== event.pointerId) return;
    const at = this.annotationPoint(this.screen(event));
    const mark = drawing.mark;
    if (mark.kind === 'pen') {
      const last = mark.points.at(-1)!;
      if (mark.points.length >= 1200 || Math.hypot(last.x - at.x, last.y - at.y) * this.camera.scale < 1.8) return;
      mark.points.push(at);
    } else { mark.x2 = at.x; mark.y2 = at.y; }
    this.markPreview.replaceChildren(makeMarkGroup(mark, false, true));
  }

  private endDrawing() {
    const active = this.drawing;
    this.drawing = null;
    this.markPreview.replaceChildren();
    if (active && this.stage.hasPointerCapture(active.pointer)) this.stage.releasePointerCapture(active.pointer);
  }

  private annotationPoint(screen: Point) {
    const at = this.fromScreen(screen);
    return { x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 };
  }

  private dismissText() {
    this.textEntry?.remove();
    this.textEntry = null;
  }

  private openText(screen: Point, mark: Extract<Mark, { kind: 'text' }>) {
    this.dismissText();
    const form = el('form', 'tb-canvas-text-entry');
    form.setAttribute('aria-label', 'Add a text annotation');
    form.style.left = `${Math.max(8, Math.min(this.stage.clientWidth - 239, screen.x))}px`;
    form.style.top = `${Math.max(8, Math.min(this.stage.clientHeight - 138, screen.y))}px`;
    const input = el('textarea', '');
    input.rows = 2;
    input.maxLength = 500;
    input.placeholder = 'Write something…';
    input.setAttribute('aria-label', 'Annotation text');
    const actions = el('div', 'tb-canvas-text-actions');
    const cancel = button('Cancel', 'Cancel canvas text', () => {
      this.dismissText(); this.stage.focus({ preventScroll: true });
    });
    const submit = el('button', 'tb-canvas-button tb-canvas-text-done', 'Add text');
    submit.type = 'submit';
    actions.append(cancel, submit);
    form.append(input, actions);
    form.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        cancel.click();
      } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) { input.focus(); return; }
      this.dismissText();
      this.callbacks.annotate({ ...mark, text: value, color: this.ink, font: this.font, fontSize: this.fontSize });
      this.stage.focus({ preventScroll: true });
    });
    this.textEntry = form;
    this.stage.append(form);
    this.refreshTextPreview();
    input.focus({ preventScroll: true });
  }

  private renderCards() {
    for (const [id, card] of this.cardViews) {
      if (this.placements.has(id)) continue;
      card.remove();
      this.cardViews.delete(id);
      this.cardContent.delete(id);
    }
    for (const p of this.placements.values()) {
      const note = this.notes.get(p.noteId);
      if (!note) continue;
      const old = this.cardViews.get(p.id);
      const content = this.cardContent.get(p.id);
      const unchanged = content?.id === note.id && content.title === note.title &&
        content.body === note.body && content.status === note.status && content.tags === note.tags;
      if (old && unchanged) {
        this.setCardRect(p, old);
        continue;
      }
      const card = this.makeCard(p,note);
      if (old) {
        const focused = old.contains(document.activeElement);
        old.replaceWith(card);
        if (focused) card.focus({preventScroll:true});
      } else this.cards.append(card);
      this.cardViews.set(p.id,card);
      this.cardContent.set(p.id,{id:note.id,title:note.title,body:note.body,tags:note.tags,status:note.status});
    }
  }

  private makeCard(p: Placement, note: Note) {
    const card = el('article', 'tb-canvas-card');
    card.tabIndex = 0;
    card.dataset.placementId = p.id;
    card.dataset.noteId = note.id;
    card.setAttribute('aria-label', note.title || 'Untitled note');
    this.setCardRect(p, card);
    const head = el('div', 'tb-canvas-card-head');
    const status = el('span', 'tb-canvas-card-status', statusLabel[note.status]);
    status.dataset.status = note.status;
    head.append(status, el('span', 'tb-canvas-card-grip', '···'));
    card.append(head, el('h3', 'tb-canvas-card-title', note.title || 'Untitled note'));
    const snippet = preview(note.body);
    if (snippet) card.append(el('p', 'tb-canvas-card-preview', snippet));
    if (note.tags.length) {
      const tags = el('div', 'tb-canvas-card-tags');
      for (const tag of note.tags.slice(0, 4)) tags.append(el('span', '', tag));
      card.append(tags);
    }
    const handle = el('span', 'tb-canvas-resizer');
    handle.dataset.resize = 'true';
    handle.title = 'Resize card';
    card.append(handle);
    return card;
  }

  private setCardRect(p: Placement, card = this.cardViews.get(p.id)) {
    if (!card) return;
    const left = `${p.x}px`, top = `${p.y}px`, width = `${p.width}px`, height = `${p.height}px`;
    if (card.style.left !== left) card.style.left = left;
    if (card.style.top !== top) card.style.top = top;
    if (card.style.width !== width) card.style.width = width;
    if (card.style.height !== height) card.style.height = height;
    const color = colors.includes(p.color) ? p.color : 'paper';
    if (card.dataset.color !== color) card.dataset.color = color;
  }

  private renderEdges() {
    const active = new Set(this.edgeList.map(e=>e.id));
    for (const [id,view] of this.edgeViews) {
      if (!active.has(id)) { view.group.remove(); this.edgeViews.delete(id); }
    }
    for (const edge of this.edgeList) {
      if (!this.placements.has(edge.from) || !this.placements.has(edge.to)) continue;
      const existing = this.edgeViews.get(edge.id);
      if (existing?.from === edge.from && existing.to === edge.to) continue;
      const group = document.createElementNS(svgNS, 'g');
      group.dataset.edgeId = edge.id;
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('class', 'tb-canvas-edge-line');
      path.setAttribute('marker-end', 'url(#tb-canvas-arrow)');
      const hit = document.createElementNS(svgNS, 'path');
      hit.setAttribute('class', 'tb-canvas-edge-hit');
      group.append(path, hit);
      if (existing) existing.group.replaceWith(group);
      else this.edges.append(group);
      this.edgeViews.set(edge.id, { from:edge.from, to:edge.to, group, path, hit });
    }
    this.refreshEdgePaths();
  }

  private refreshEdgePaths(moved?: ReadonlyMap<string, Placement>) {
    for (const edge of this.edgeList) {
      if (moved && !moved.has(edge.from) && !moved.has(edge.to)) continue;
      const view = this.edgeViews.get(edge.id);
      const a = this.placements.get(edge.from), b = this.placements.get(edge.to);
      if (!view || !a || !b) continue;
      view.path.classList.toggle('is-selected', edge.id === this.chosenEdge);
      const previous = view.shape;
      if (previous && previous[0] === a.x && previous[1] === a.y && previous[2] === a.width && previous[3] === a.height &&
          previous[4] === b.x && previous[5] === b.y && previous[6] === b.width && previous[7] === b.height) continue;
      view.shape = [a.x,a.y,a.width,a.height,b.x,b.y,b.width,b.height];
      const ax = a.x + a.width / 2, ay = a.y + a.height / 2;
      const bx = b.x + b.width / 2, by = b.y + b.height / 2;
      const dx = bx - ax, dy = by - ay;
      const horizontal = Math.abs(dx) > Math.abs(dy) * 0.85;
      const sx = horizontal ? Math.sign(dx) || 1 : 0;
      const sy = horizontal ? 0 : Math.sign(dy) || 1;
      const start = { x: ax + sx * (a.width / 2), y: ay + sy * (a.height / 2) };
      const end = { x: bx - sx * (b.width / 2 + 1), y: by - sy * (b.height / 2 + 1) };
      const control = Math.max(34, Math.min(140, Math.hypot(end.x - start.x, end.y - start.y) * 0.42));
      const d = `M ${start.x},${start.y} C ${start.x + sx * control},${start.y + sy * control} ${end.x - sx * control},${end.y - sy * control} ${end.x},${end.y}`;
      view.path.setAttribute('d', d);
      view.hit.setAttribute('d', d);
    }
  }

  private applyCamera(remember = false) {
    const { x, y, scale } = this.camera;
    if (remember) this.rememberCamera();
    const detail = scale < 0.48 ? 'title' : scale < 0.68 ? 'brief' : scale < 0.84 ? 'summary' : 'full';
    if (this.stage.dataset.cardDetail !== detail) this.stage.dataset.cardDetail = detail;
    this.stage.style.setProperty('--tb-canvas-title-size', `${Math.max(15, 8.5 / scale)}px`);
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    const grid = Math.max(8, 26 * scale);
    this.stage.style.backgroundSize = `${grid}px ${grid}px`;
    this.stage.style.backgroundPosition = `${x % grid}px ${y % grid}px`;
    this.zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  }

  private rememberCamera() {
    if (!this.board || !BOARD_ID.test(this.board) || !validCamera(this.camera)) return;
    const old = this.cameras.get(this.board);
    if (old?.x === this.camera.x && old.y === this.camera.y && old.scale === this.camera.scale) return;
    this.cameras.delete(this.board);
    this.cameras.set(this.board, { ...this.camera });
    if (this.cameras.size > CAMERA_COUNT) {
      const oldest = this.cameras.keys().next().value;
      if (oldest !== undefined) this.cameras.delete(oldest);
    }
    this.cameraDirty = true;
    if (this.cameraTimer !== null) clearTimeout(this.cameraTimer);
    this.cameraTimer = setTimeout(this.flushCameras, 280);
  }

  private flushCameras = () => {
    if (this.cameraTimer !== null) clearTimeout(this.cameraTimer);
    this.cameraTimer = null;
    if (!this.cameraDirty) return;
    try {
      localStorage.setItem(CAMERA_STORAGE_KEY, JSON.stringify([...this.cameras]));
      this.cameraDirty = false;
    } catch {
      // Keep the live viewport usable when storage is denied or full.
    }
  };

  private reflectTool() {
    this.stage.dataset.tool = this.keyedPan ? 'pan' : this.tool;
    for (const [name, control] of this.toolButtons) control.setAttribute('aria-pressed', String(name === this.tool));
    this.drawStyle.hidden = !this.isMarkTool(this.tool) || this.tool === 'erase';
    this.stage.toggleAttribute('data-drawing-tool',!this.drawStyle.hidden);
    if (this.textControls) this.textControls.hidden = this.tool !== 'text';
    if (this.strokeChoice) {
      const trigger = this.strokeChoice.nextElementSibling as HTMLElement | null;
      if (trigger) trigger.hidden = this.tool === 'text';
    }
    if (this.shapeChoice) {
      this.shapeChoice.value = extraShapes.some(shape=>shape.kind===this.tool) ? this.tool : '';
      syncDropdown(this.shapeChoice);
    }
  }

  private reflectSelection() {
    if (this.fitSelectionButton) this.fitSelectionButton.disabled = !this.ids.size && !this.chosenMark && !this.chosenEdge;
    for (const [id, view] of this.cardViews) {
      view.classList.toggle('is-selected', this.ids.has(id));
      view.classList.toggle('is-link-source', id === this.from);
    }
    this.selectionTools.replaceChildren();
    this.selectionTools.hidden = this.ids.size === 0 && this.chosenEdge === null && this.chosenMark === null && this.tool !== 'link';
    if (this.tool === 'link') {
      this.selectionTools.append(el('span', '', this.from ? 'Choose the destination card' : 'Choose the source card'));
      this.selectionTools.append(button('×', 'Cancel linking', () => {
        this.tool = 'select'; this.from = null; this.reflectTool(); this.reflectSelection();
      }));
    } else if (this.chosenMark) {
      this.selectionTools.append(el('span', '', 'Annotation selected'),
        button('Remove', 'Remove annotation', () => this.removeSelection()));
    } else if (this.chosenEdge) {
      this.selectionTools.append(el('span', '', 'Arrow selected'),
        button('Remove', 'Remove arrow', () => this.removeSelection()));
    } else if (this.ids.size) {
      this.selectionTools.append(el('span', '', `${this.ids.size} selected`));
      if (this.ids.size === 1) {
        const id = [...this.ids][0];
        for (const color of colors) {
          const swatch = button('', `Card color: ${color}`, () => this.callbacks.style(id, { color }));
          swatch.classList.add('tb-canvas-swatch');
          swatch.dataset.color = color;
          this.selectionTools.append(swatch);
        }
      }
      this.selectionTools.append(button('Remove', 'Remove from board', () => this.removeSelection()));
    }
  }

  private zoomAt(anchor: Point, ratio: number) {
    const target = this.fromScreen(anchor);
    const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.camera.scale * ratio));
    this.camera = { scale, x: anchor.x - target.x * scale, y: anchor.y - target.y * scale };
    this.applyCamera(true);
  }

  private wheel = (event: WheelEvent) => {
    if ((event.target as Element | null)?.closest('.tb-canvas-tools,.tb-canvas-draw-tools,.tb-canvas-draw-style,.tb-canvas-text-entry,.tb-canvas-selection-tools,.tb-canvas-empty')) return;
    event.preventDefault();
    const delta = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.stage.clientHeight : 1;
    if (!event.ctrlKey && !event.metaKey && (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY))) {
      this.camera.x -= (event.deltaX || event.deltaY) * delta;
      this.camera.y -= (event.deltaX && !event.shiftKey ? event.deltaY : 0) * delta;
      this.applyCamera(true);
    } else this.zoomAt(this.screen(event), Math.exp(-event.deltaY * delta * (event.ctrlKey ? 0.009 : 0.002)));
  };

  private down = (event: PointerEvent) => {
    if (!this.board || this.drag || this.drawing || (event.button !== 0 && event.button !== 1)) return;
    const target = event.target as Element;
    if (target.closest('.tb-canvas-tools,.tb-canvas-draw-tools,.tb-canvas-draw-style,.tb-canvas-text-entry,.tb-canvas-selection-tools,.tb-canvas-empty button')) return;
    const point = this.screen(event);
    const card = target.closest<HTMLElement>('[data-placement-id]');
    const edge = target.closest<SVGGElement>('[data-edge-id]');
    const id = card?.dataset.placementId;
    const edgeId = edge?.dataset.edgeId;
    const markId = target.closest<SVGGElement>('[data-mark-id]')?.dataset.markId ?? null;
    const previous = new Set(this.ids);
    let state: Drag['state'];
    this.stage.focus({ preventScroll: true });
    if (event.button === 1 || this.tool === 'pan' || this.keyedPan) {
      state = 'pan';
    } else if (this.isMarkTool(this.tool)) {
      this.beginDrawing(event, point, this.board, this.tool, markId);
      event.preventDefault();
      return;
    } else if (markId && this.tool === 'select') {
      this.selectMark(markId);
      return;
    } else if (id && this.tool === 'link') {
      if (!this.from) this.from = id;
      else if (this.from !== id) {
        const from = this.from;
        this.from = null;
        this.tool = 'select';
        this.callbacks.connect(from, id);
      }
      this.reflectTool();
      this.reflectSelection();
      return;
    } else if (edgeId && !id) {
      this.selectMark(null);
      this.ids.clear();
      this.chosenEdge = edgeId;
      this.refreshEdgePaths();
      this.reflectSelection();
      return;
    } else if (id) {
      this.chosenEdge = null;
      if (target.closest('[data-resize]')) {
        this.ids = new Set([id]);
        state = 'size';
      } else {
        const multi = event.shiftKey || event.metaKey || event.ctrlKey;
        if (multi) {
          if (this.ids.has(id)) this.ids.delete(id);
          else this.ids.add(id);
        } else if (!this.ids.has(id)) this.ids = new Set([id]);
        if (!this.ids.has(id)) { this.reflectSelection(); return; }
        state = 'move';
      }
    } else {
      this.chosenEdge = null;
      if (!event.shiftKey) { this.ids.clear(); previous.clear(); }
      state = 'box';
    }
    if (state !== 'pan' && this.chosenMark) this.selectMark(null);
    this.refreshEdgePaths();
    this.reflectSelection();
    this.drag = { pointer: event.pointerId, state, start: point, camera: { ...this.camera }, moved: false,
      origins: new Map([...this.ids].flatMap(id => {
        const item = this.placements.get(id);
        return item ? [[id, { ...item }]] : [];
      })), selection: previous };
    event.preventDefault();
  };

  private motion = (event: PointerEvent) => {
    if (this.drawing) { this.moveDrawing(event); return; }
    const drag = this.drag;
    if (!drag || drag.pointer !== event.pointerId) return;
    const here = this.screen(event);
    const dx = here.x - drag.start.x, dy = here.y - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (!drag.moved) {
      drag.moved = true;
      this.stage.dataset.drag = drag.state;
      this.stage.setPointerCapture(event.pointerId);
    }
    if (drag.state === 'pan') {
      this.camera = { ...drag.camera, x: drag.camera.x + dx, y: drag.camera.y + dy };
      this.applyCamera(true);
      return;
    }
    if (drag.state === 'box') {
      const x = Math.min(drag.start.x, here.x), y = Math.min(drag.start.y, here.y);
      this.marquee.hidden = false;
      this.marquee.style.cssText = `left:${x}px;top:${y}px;width:${Math.abs(dx)}px;height:${Math.abs(dy)}px`;
      const a = this.fromScreen({ x, y });
      const b = this.fromScreen({ x: Math.max(drag.start.x, here.x), y: Math.max(drag.start.y, here.y) });
      this.ids = new Set(drag.selection);
      for (const p of this.placements.values()) {
        if (p.x < b.x && p.y < b.y && p.x + p.width > a.x && p.y + p.height > a.y) this.ids.add(p.id);
      }
      this.reflectSelection();
      return;
    }
    for (const origin of drag.origins.values()) {
      const next = drag.state === 'move'
        ? { ...origin, x: Math.round(origin.x + dx / this.camera.scale), y: Math.round(origin.y + dy / this.camera.scale) }
        : { ...origin, width: Math.max(160, Math.min(900, Math.round(origin.width + dx / this.camera.scale))),
            height: Math.max(105, Math.min(700, Math.round(origin.height + dy / this.camera.scale))) };
      this.placements.set(next.id, next);
      this.setCardRect(next);
    }
    this.refreshEdgePaths(drag.origins);
  };

  private up = (event: PointerEvent) => {
    if (this.drawing?.pointer === event.pointerId) {
      this.moveDrawing(event);
      const drawing = this.drawing;
      const mark = drawing.mark;
      this.endDrawing();
      if (mark.kind === 'pen' || Math.hypot(mark.x2 - drawing.start.x, mark.y2 - drawing.start.y) * this.camera.scale >= 3) {
        this.callbacks.annotate(mark);
      }
      return;
    }
    const drag = this.drag;
    if (!drag || drag.pointer !== event.pointerId) return;
    this.drag = null;
    delete this.stage.dataset.drag;
    this.marquee.hidden = true;
    if (this.stage.hasPointerCapture(event.pointerId)) this.stage.releasePointerCapture(event.pointerId);
    if (!drag.moved) return;
    this.blockDoubleClick = true;
    window.setTimeout(() => { this.blockDoubleClick = false; }, 80);
    if (drag.state === 'move') {
      const moves: Move[] = [];
      for (const id of drag.origins.keys()) {
        const p = this.placements.get(id);
        if (p) moves.push({ id, x: p.x, y: p.y });
      }
      if (moves.length) this.callbacks.move(moves);
    }
    if (drag.state === 'size') {
      const id = [...drag.origins.keys()][0];
      const p = this.placements.get(id);
      if (p) this.callbacks.style(id, { width: p.width, height: p.height });
    }
  };

  private cancel = (event: PointerEvent) => {
    if (this.drawing?.pointer === event.pointerId) { this.endDrawing(); return; }
    const drag = this.drag;
    if (!drag || drag.pointer !== event.pointerId) return;
    this.drag = null;
    delete this.stage.dataset.drag;
    this.marquee.hidden = true;
    for (const p of drag.origins.values()) {
      this.placements.set(p.id, p);
      this.setCardRect(p);
    }
    if (drag.state === 'pan') { this.camera = drag.camera; this.applyCamera(true); }
    this.refreshEdgePaths();
  };

  private doubleClick = (event: MouseEvent) => {
    if (!this.board || this.tool !== 'select' || this.blockDoubleClick) return;
    const target = event.target as Element;
    if (target.closest('button,[data-edge-id],[data-mark-id],[data-resize]')) return;
    const note = target.closest<HTMLElement>('[data-note-id]')?.dataset.noteId;
    if (note) this.callbacks.open(note);
    else {
      const at = this.fromScreen(this.screen(event));
      this.callbacks.create(Math.round(at.x), Math.round(at.y));
    }
  };

  private keyboardDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('input,textarea,select,button,[contenteditable]')) return;
    if (event.code === 'Space') {
      event.preventDefault();
      this.keyedPan = true;
      this.reflectTool();
    } else if (event.key === 'Enter') {
      const markId = target.closest<SVGGElement>('[data-mark-id]')?.dataset.markId;
      if (markId) { this.selectMark(markId); return; }
      const noteId = target.closest<HTMLElement>('[data-note-id]')?.dataset.noteId;
      if (noteId) this.callbacks.open(noteId);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      const markId = target.closest<SVGGElement>('[data-mark-id]')?.dataset.markId;
      if (markId) this.selectMark(markId);
      if (!this.ids.size && !this.chosenEdge && !this.chosenMark) return;
      event.preventDefault();
      event.stopPropagation();
      this.removeSelection();
    } else if (event.key === 'Escape') {
      this.ids.clear(); this.chosenEdge = null; this.selectMark(null); this.useTool('select');
      this.refreshEdgePaths(); this.reflectTool(); this.reflectSelection();
    }
  };

  private keyboardUp = (event: KeyboardEvent) => {
    if (event.code === 'Space') { this.keyedPan = false; this.reflectTool(); }
  };

  private removeSelection() {
    if (this.chosenMark) {
      const id = this.chosenMark;
      this.selectMark(null);
      this.callbacks.removeMark(id);
    } else if (this.chosenEdge) {
      const edge = this.chosenEdge;
      this.chosenEdge = null;
      this.callbacks.removeEdge(edge);
    } else if (this.ids.size) {
      const ids = [...this.ids];
      this.ids.clear();
      this.callbacks.remove(ids);
    }
    this.reflectSelection();
    this.stage.focus({ preventScroll: true });
  }

  private screen(event: { clientX: number; clientY: number }): Point {
    const rect = this.stage.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private fromScreen(p: Point): Point {
    return { x: (p.x - this.camera.x) / this.camera.scale, y: (p.y - this.camera.y) / this.camera.scale };
  }

  private visibleViewport() {
    const i = this.callbacks.visibleInsets?.() ?? {left:0,right:0,top:0,bottom:0};
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    const bounds = { left: i.left, right: w - i.right, top: i.top, bottom: h - i.bottom };
    if (bounds.right - bounds.left < 100) { bounds.left = 0; bounds.right = w; }
    if (bounds.bottom - bounds.top < 100) { bounds.top = 0; bounds.bottom = h; }
    return bounds;
  }

  private centerPoint(): Point {
    const v = this.visibleViewport();
    return {x:(v.left+v.right)/2,y:(v.top+v.bottom)/2};
  }

  center(): Point { return this.fromScreen(this.centerPoint()); }

  selected(): string[] { return [...this.ids]; }

  zoomBy(factor: number) { this.zoomAt(this.centerPoint(), factor); }

  fit() {
    const all = [...this.placements.values(), ...this.marks.map(markBounds)];
    if (!all.length) {
      this.camera = { ...BASE_CAMERA };
      this.applyCamera(true);
    } else this.fitBounds(all);
  }

  fitSelection() {
    const ids = new Set(this.ids);
    const edge = this.edgeList.find(item => item.id === this.chosenEdge);
    if (edge) { ids.add(edge.from); ids.add(edge.to); }
    const bounds: Bounds[] = [];
    for (const id of ids) {
      const item = this.placements.get(id);
      if (item) bounds.push(item);
    }
    const mark = this.marks.find(item => item.id === this.chosenMark);
    if (mark) {
      const area = markBounds(mark);
      const pad = mark.stroke / 2;
      bounds.push({ x: area.x - pad, y: area.y - pad, width: area.width + 2 * pad, height: area.height + 2 * pad });
    }
    if (bounds.length) this.fitBounds(bounds, 2.1);
  }

  private fitBounds(all: Bounds[], maxZoom = 1.35) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const item of all) {
      minX = Math.min(minX, item.x);
      minY = Math.min(minY, item.y);
      maxX = Math.max(maxX, item.x + item.width);
      maxY = Math.max(maxY, item.y + item.height);
    }
    const v = this.visibleViewport();
    const center = this.centerPoint();
    const scale = Math.min(maxZoom, Math.max(MIN_ZOOM, Math.min(
      (v.right - v.left - 64) / Math.max(1, maxX - minX),
      (v.bottom - v.top - 56) / Math.max(1, maxY - minY))));
    this.camera = { x: center.x - (maxX + minX) * scale / 2,
      y: center.y - (maxY + minY) * scale / 2, scale };
    this.applyCamera(true);
  }

  focusPlacement(id: string) {
    const p = this.placements.get(id);
    if (!p) return;
    this.selectMark(null);
    this.ids = new Set([id]);
    this.chosenEdge = null;
    const scale = this.camera.scale;
    const center = this.centerPoint();
    this.camera = { scale, x: center.x - (p.x + p.width / 2) * scale,
      y: center.y - (p.y + p.height / 2) * scale };
    this.applyCamera(true);
    this.refreshEdgePaths();
    this.reflectSelection();
  }
}
