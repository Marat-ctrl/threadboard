import test from 'node:test';
import assert from 'node:assert/strict';
import { backlinks, createNote, emptyWorkspace, parseWorkspace } from '../src/model.ts';
import { demoWorkspace } from '../src/demo.ts';

test('a round trip keeps one note in two independent placements', () => {
  const state = demoWorkspace();
  const note = state.notes.find(note => note.title === 'Railcar R211T')!;
  const copies = state.placements.filter(card => card.noteId === note.id);
  assert.equal(copies.length, 2);
  assert.notEqual(copies[0].boardId, copies[1].boardId);
  assert.notEqual(copies[0].x, copies[1].x);
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
  state.placements = state.placements.filter(card => card.id !== copies[1].id);
  state.edges = state.edges.filter(edge => edge.from !== copies[1].id && edge.to !== copies[1].id);
  assert.equal(parseWorkspace(JSON.stringify(state)).notes.find(row => row.id === note.id)?.title, note.title);
});

test('backlinks survive a rename and duplicate titles resolve by ID', () => {
  const state = demoWorkspace();
  const target = state.notes.find(note => note.title === 'Railcar R211T')!;
  const original = backlinks(state, target.id).map(note => note.id);
  assert.ok(original.length > 0);
  target.title = 'Ready to ship';
  const differentNote = createNote(state, target.title);
  state.notes.push(differentNote);
  assert.notEqual(differentNote.id, target.id);
  const imported = parseWorkspace(JSON.stringify(state));
  assert.deepEqual(backlinks(imported, target.id).map(note => note.id), original);
  assert.deepEqual(backlinks(imported, differentNote.id), []);
});

test('malformed and incompatible backups fail without modifying current data', () => {
  const state = demoWorkspace();
  const backup = JSON.stringify(state);
  assert.throws(() => parseWorkspace('{'));
  assert.throws(() => parseWorkspace(backup.replace('"version":1', '"version":2')));
  assert.throws(() => parseWorkspace('{"__proto__":{"polluted":true}}'));
  assert.throws(() => parseWorkspace('x'.repeat(16 * 1024 * 1024 + 1)), /too large/i);
  assert.equal(JSON.stringify(state), backup);
});

test('import rejects invalid references, duplicate records and CSS functions', () => {
  const state = demoWorkspace();
  assert.throws(() => parseWorkspace(JSON.stringify({...state, notes: [...state.notes, state.notes[0]]})), /duplicate/i);
  assert.throws(() => parseWorkspace(JSON.stringify({...state, placements: [{...state.placements[0], noteId:'bad'}, ...state.placements.slice(1)]})), /note/i);
  assert.throws(() => parseWorkspace(JSON.stringify({...state, edges:[{...state.edges[0], boardId:state.boards[1].id}]})), /edge/i);
  assert.throws(() => parseWorkspace(JSON.stringify({...state, notes: [{...state.notes[0], links:[{targetId:'missing', label:'Missing'}]}, ...state.notes.slice(1)]})), /link/i);
  assert.throws(() => parseWorkspace(JSON.stringify({...state, placements:[{...state.placements[0], color:'url(https://test.invalid/)'}]})), /color/i);
});

test('markdown stays inert in storage, including code containing literal HTML', () => {
  const state = emptyWorkspace();
  const note = createNote(state, 'Snippets');
  note.body = '```html\n<script>alert(1)</script>\n```';
  state.notes.push(note);
  assert.equal(parseWorkspace(JSON.stringify(state)).notes[0].body, note.body);
});

test('version 1 backups round-trip marks without changing old backup shape', () => {
  const old = demoWorkspace();
  assert.equal(Object.hasOwn(parseWorkspace(JSON.stringify(old)), 'marks'), false);
  const common = { boardId: 'production', color: '#172554', stroke: 3 };
  const marks = [
    { ...common, id: 'pen1', kind: 'pen', points: [{x: 0, y: -40}, {x: 30, y: 45}] },
    { ...common, id: 'line1', kind: 'line', x: 0, y: 1, x2: 2, y2: 3 },
    { ...common, id: 'rect1', kind: 'rect', x: 0, y: 1, x2: 2, y2: 3 },
    { ...common, id: 'ellipse1', kind: 'ellipse', x: 0, y: 1, x2: 2, y2: 3 },
    { ...common, id: 'text1', kind: 'text', x: 0, y: 1, text: '<b>literal</b>' },
  ];
  assert.deepEqual(parseWorkspace(JSON.stringify({ ...old, marks })).marks, marks);
  assert.deepEqual(parseWorkspace(JSON.stringify({ ...old, marks: [] })).marks, []);
});

test('mark records reject invalid geometry, references, properties and IDs', () => {
  const old = demoWorkspace();
  const common = { id: 'pen1', boardId: 'production', color: 'mint', stroke: 3 };
  const pen = { ...common, kind: 'pen', points: [{ x: 0, y: 0 }] };
  const parse = (marks: unknown[]) => parseWorkspace(JSON.stringify({ ...old, marks }));
  assert.throws(() => parse([pen, pen]), /duplicate/i);
  assert.throws(() => parse([{ ...pen, boardId: 'missing' }]), /board/i);
  assert.throws(() => parse([{ ...pen, color: 'url(https://test.invalid/)' }]), /color/i);
  assert.throws(() => parse([{ ...pen, stroke: 100 }]), /stroke/i);
  assert.throws(() => parse([{ ...pen, points: [{ x: Infinity, y: 0 }] }]), /points/i);
  assert.throws(() => parse([{ ...pen, points: [] }]), /points/i);
  assert.throws(() => parse([{ ...pen, points: Array.from({length: 2001}, () => ({ x: 1, y: 1 })) }]), /points/i);
  assert.throws(() => parse([{ ...pen, extra: 1 }]), /fields/i);
  assert.throws(() => parse([{ ...pen, kind: 'unknown' }]), /kind/i);
  assert.throws(() => parse([{ ...common, kind: 'text', x: 0, y: 0, text: 'x'.repeat(501) }]), /text/i);
});

test('new shapes and explicitly styled text survive backup roundtrips', () => {
  const old = demoWorkspace();
  const common = { boardId:'production', color:'#536da4', stroke:4 };
  const marks = ['arrow','triangle','diamond','pentagon','hexagon','star','pill'].map(kind=>({
    ...common,id:kind,kind,x:40,y:20,x2:-30,y2:-70,
  }));
  const text = { ...common,id:'styled',kind:'text',x:10,y:20,text:'Hello',font:'mono',fontSize:32 };
  assert.deepEqual(parseWorkspace(JSON.stringify({...old,marks:[...marks,text]})).marks,[...marks,text]);
  assert.throws(()=>parseWorkspace(JSON.stringify({...old,marks:[{...text,font:'url(https://example.invalid)'}]})),/font/i);
  assert.throws(()=>parseWorkspace(JSON.stringify({...old,marks:[{...text,fontSize:120}]})),/fontSize/i);
});
