export type NoteStatus = 'todo' | 'doing' | 'done';
export type NoteLink = { targetId: string; label: string };
export type Note = {
  id: string; title: string; body: string; tags: string[];
  status: NoteStatus; updatedAt: string; links: NoteLink[];
};
export type Board = { id: string; title: string };
export type Placement = {
  id: string; boardId: string; noteId: string;
  x: number; y: number; width: number; height: number; color: string;
};
export type Edge = { id: string; boardId: string; from: string; to: string };
export const shapeKinds = ['line','rect','ellipse','arrow','triangle','diamond','pentagon','hexagon','star','pill'] as const;
export const textFonts = ['system','avenir','serif','mono','rounded'] as const;
export type TextFont = typeof textFonts[number];
export type ShapeKind = typeof shapeKinds[number];
const isShapeKind = (kind: unknown): kind is ShapeKind => shapeKinds.some(value => value === kind);
const isTextFont = (font: unknown): font is TextFont => textFonts.some(value => value === font);

export type Mark = { id: string; boardId: string; color: string; stroke: number } & (
  | { kind: 'pen'; points: { x: number; y: number }[] }
  | { kind: ShapeKind; x: number; y: number; x2: number; y2: number }
  | { kind: 'text'; x: number; y: number; text: string; font?: TextFont; fontSize?: number }
);
export type Workspace = { version: 1; notes: Note[]; boards: Board[]; placements: Placement[]; edges: Edge[]; marks?: Mark[] };

export const uid = () => globalThis.crypto.randomUUID();
export const emptyWorkspace = (): Workspace => ({ version: 1, notes: [], boards: [], placements: [], edges: [] });
export const createNote = (workspace: Workspace, title = 'Untitled'): Note => {
  let id = uid();
  const ids = new Set(workspace.notes.map(note => note.id));
  while (ids.has(id)) id = uid();
  return { id, title, body: '', tags: [], status: 'todo', updatedAt: new Date().toISOString(), links: [] };
};
export function backlinks(workspace: Workspace, noteId: string): Note[] {
  return workspace.notes.filter(note => note.id !== noteId && note.links.some(link => link.targetId === noteId));
}

const MAX_BACKUP_UNITS = 16 * 1024 * 1024;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const COLOR_PATTERN = /^(?:#[a-f0-9]{3,8}|[a-z][a-z0-9_-]{0,39})$/i;

function fail(field: string, message = 'unexpected value'): never {
  throw new Error(`Invalid backup at ${field}: ${message}`);
}

function record(input: unknown, keys: readonly string[], field: string, optional: readonly string[] = []): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(field, 'expected an object');
  const object = input as Record<string, unknown>;
  const own = Object.keys(object);
  if (!keys.every(key => Object.hasOwn(object, key)) ||
      !own.every(key => keys.includes(key) || optional.includes(key))) return fail(field, 'unexpected fields');
  return object;
}

function array(input: unknown, max: number, field: string): unknown[] {
  if (!Array.isArray(input) || input.length > max) return fail(field, `expected an array with up to ${max} entries`);
  return input;
}

function string(input: unknown, max: number, field: string): string {
  if (typeof input !== 'string' || input.length > max) return fail(field, `expected text up to ${max} characters`);
  return input;
}

function id(input: unknown, field: string): string {
  const value = string(input, 128, field);
  if (!ID_PATTERN.test(value)) return fail(field, 'invalid ID');
  return value;
}

function number(input: unknown, min: number, max: number, field: string): number {
  if (typeof input !== 'number' || !Number.isFinite(input) || input < min || input > max) {
    return fail(field, `expected a number between ${min} and ${max}`);
  }
  return input;
}

function noteFrom(input: unknown, field: string): Note {
  const row = record(input, ['id','title','body','tags','status','updatedAt','links'], field);
  const status = row.status;
  if (status !== 'todo' && status !== 'doing' && status !== 'done') fail(`${field}.status`);
  const updatedAt = string(row.updatedAt, 48, `${field}.updatedAt`);
  if (!Number.isFinite(Date.parse(updatedAt))) fail(`${field}.updatedAt`, 'expected a date');
  return {
    id: id(row.id, `${field}.id`), title: string(row.title, 300, `${field}.title`),
    body: string(row.body, 1_000_000, `${field}.body`),
    tags: array(row.tags, 80, `${field}.tags`).map((tag, i) => string(tag, 100, `${field}.tags[${i}]`)),
    status, updatedAt,
    links: array(row.links, 5000, `${field}.links`).map((item, i) => {
      const path = `${field}.links[${i}]`;
      const link = record(item, ['targetId','label'], path);
      return { targetId: id(link.targetId, `${path}.targetId`), label: string(link.label, 300, `${path}.label`) };
    }),
  };
}

function boardFrom(input: unknown, field: string): Board {
  const row = record(input, ['id','title'], field);
  return { id: id(row.id, `${field}.id`), title: string(row.title, 300, `${field}.title`) };
}

function placementFrom(input: unknown, field: string): Placement {
  const row = record(input, ['id','boardId','noteId','x','y','width','height','color'], field);
  const color = string(row.color, 48, `${field}.color`);
  if (!COLOR_PATTERN.test(color)) return fail(`${field}.color`, 'expected a color name or hex');
  return {
    id: id(row.id, `${field}.id`), boardId: id(row.boardId, `${field}.boardId`), noteId: id(row.noteId, `${field}.noteId`),
    x: number(row.x, -10_000_000, 10_000_000, `${field}.x`),
    y: number(row.y, -10_000_000, 10_000_000, `${field}.y`),
    width: number(row.width, 1, 10_000, `${field}.width`),
    height: number(row.height, 1, 10_000, `${field}.height`),
    color
  };
}

function edgeFrom(input: unknown, field: string): Edge {
  const row = record(input, ['id','boardId','from','to'], field);
  return { id: id(row.id, `${field}.id`), boardId: id(row.boardId, `${field}.boardId`), from: id(row.from, `${field}.from`), to: id(row.to, `${field}.to`) };
}

function markFrom(input: unknown, field: string): Mark {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(field, 'expected an object');
  const kind = (input as Record<string, unknown>).kind;
  const core = ['id','boardId','kind','stroke','color'];
  let fields: string[];
  if (kind === 'pen') fields = ['points'];
  else if (kind === 'text') {
    const row = input as Record<string, unknown>;
    fields = ['x','y','text'];
    if (Object.hasOwn(row,'font')) fields.push('font');
    if (Object.hasOwn(row,'fontSize')) fields.push('fontSize');
  }
  else if (isShapeKind(kind)) fields = ['x','y','x2','y2'];
  else return fail(`${field}.kind`, 'unknown mark type');

  const row = record(input, [...core, ...fields], field);
  const color = string(row.color, 48, `${field}.color`);
  if (!COLOR_PATTERN.test(color)) return fail(`${field}.color`, 'expected a color name or hex');
  const base = {
    id: id(row.id, `${field}.id`), boardId: id(row.boardId, `${field}.boardId`),
    color, stroke: number(row.stroke, 1, 24, `${field}.stroke`),
  };
  const coordinate = (value: unknown, path: string) => number(value, -10_000_000, 10_000_000, path);
  if (kind === 'pen') {
    const points = array(row.points, 2000, `${field}.points`);
    if (!points.length) return fail(`${field}.points`, 'expected at least one point');
    return { ...base, kind, points: points.map((inputPoint, index) => {
      const path = `${field}.points[${index}]`;
      const point = record(inputPoint, ['x','y'], path);
      return { x: coordinate(point.x, `${path}.x`), y: coordinate(point.y, `${path}.y`) };
    }) };
  }
  const x = coordinate(row.x, `${field}.x`), y = coordinate(row.y, `${field}.y`);
  if (kind === 'text') {
    const font = row.font;
    if (font !== undefined && !isTextFont(font)) return fail(`${field}.font`, 'unsupported font');
    return { ...base, kind, x, y, text: string(row.text, 500, `${field}.text`),
      ...(font === undefined ? {} : {font}),
      ...(row.fontSize === undefined ? {} : {fontSize:number(row.fontSize, 12, 72, `${field}.fontSize`)}),
    };
  }
  return { ...base, kind, x, y, x2: coordinate(row.x2, `${field}.x2`), y2: coordinate(row.y2, `${field}.y2`) };
}

function indexed<T extends { id: string }>(items: T[], field: string): Map<string, T> {
  const result = new Map<string, T>();
  for (const item of items) {
    if (result.has(item.id)) fail(field, `duplicate ID ${item.id}`);
    result.set(item.id, item);
  }
  return result;
}

export function parseWorkspace(input: string): Workspace {
  if (typeof input !== 'string' || input.length > MAX_BACKUP_UNITS) throw new Error('Backup is too large.');
  let decoded: unknown;
  try {
    decoded = JSON.parse(input);
  } catch {
    throw new Error('Backup is not valid JSON.');
  }
  const root = record(decoded, ['version','notes','boards','placements','edges'], 'workspace', ['marks']);
  if (root.version !== 1) fail('version', 'expected workspace version 1');
  const notes = array(root.notes, 20_000, 'notes').map((item, i) => noteFrom(item, `notes[${i}]`));
  const boards = array(root.boards, 1_000, 'boards').map((item, i) => boardFrom(item, `boards[${i}]`));
  const placements = array(root.placements, 100_000, 'placements').map((item, i) => placementFrom(item, `placements[${i}]`));
  const edges = array(root.edges, 100_000, 'edges').map((item, i) => edgeFrom(item, `edges[${i}]`));
  const marks = Object.hasOwn(root, 'marks') ? array(root.marks, 20_000, 'marks').map((item, i) => markFrom(item, `marks[${i}]`)) : undefined;
  const noteMap = indexed(notes, 'notes'), boardMap = indexed(boards, 'boards');
  const placementMap = indexed(placements, 'placements');
  indexed(edges, 'edges');
  for (const note of notes) {
    if (note.links.some(link => !noteMap.has(link.targetId))) fail(`note ${note.id}.links`, 'missing target note');
  }
  for (const placement of placements) {
    if (!boardMap.has(placement.boardId)) fail(`placement ${placement.id}`, 'missing board');
    if (!noteMap.has(placement.noteId)) fail(`placement ${placement.id}`, 'missing note');
  }
  for (const edge of edges) {
    if (!boardMap.has(edge.boardId) ||
        placementMap.get(edge.from)?.boardId !== edge.boardId ||
        placementMap.get(edge.to)?.boardId !== edge.boardId) {
      fail(`edge ${edge.id}`, 'both placements must be on its board');
    }
  }
  const workspace: Workspace = { version: 1, notes, boards, placements, edges };
  if (marks) {
    indexed(marks, 'marks');
    for (const mark of marks) {
      if (!boardMap.has(mark.boardId)) fail(`mark ${mark.id}`, 'missing board');
    }
    workspace.marks = marks;
  }
  return workspace;
}
