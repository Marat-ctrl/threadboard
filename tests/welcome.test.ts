import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoWorkspace } from '../src/demo.ts';
import { starterWorkspace, removeLegacyExamples } from '../src/welcome.ts';

test('the starter workspace has one board and no stored onboarding cards', () => {
  const workspace = starterWorkspace();
  assert.equal(workspace.boards.length, 1);
  assert.deepEqual([workspace.notes, workspace.placements, workspace.edges], [[], [], []]);
});

test('old examples are removed without touching the original workspace', () => {
  const old = demoWorkspace();
  const next = removeLegacyExamples(old);
  assert.equal(old.notes.length, 6);
  assert.equal(next.notes.length, 0);
  assert.equal(next.placements.length, 0);
  assert.equal(next.edges.length, 0);
  assert.deepEqual(next.boards.map(b => b.title), ['My board']);
  assert.equal(removeLegacyExamples(next), next);
});

test('cleanup keeps new notes, edited examples, and their references', () => {
  const old = demoWorkspace();
  old.notes.find(n => n.id === 'railcar')!.body = 'My actual work';
  old.notes.push({id:'mine', title:'Personal', body:'Keep this', status:'todo', tags:[], updatedAt:'2026-12-20T18:00:00.000Z', links:[]});
  old.placements.push({ ...old.placements[0], id:'mine-card', noteId:'mine' });
  old.marks = [{id:'my-mark', boardId:'launch', kind:'text', x:5, y:5, text:'Mine', color:'#536da4', stroke:4}];
  const next = removeLegacyExamples(old);
  assert.deepEqual(next.notes.map(n=>n.id), ['railcar','references','mine']);
  assert.equal(next.marks?.[0].id, 'my-mark');
  assert.equal(next.boards.length, 2);
  assert.ok(next.placements.some(p=>p.id==='mine-card'));
});
