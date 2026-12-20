import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoWorkspace } from '../src/demo.ts';
import { removeBoards, restoreBoards } from '../src/board-recovery.ts';
import { parseWorkspace } from '../src/model.ts';

test('deleting one or every board keeps the shared notes and only removes owned geometry', () => {
  const saved = demoWorkspace();
  saved.marks = [{id:'drawing',boardId:'production',kind:'text',x:4,y:5,color:'#536da4',stroke:4,text:'Keep with board'}];
  const once = removeBoards(saved,['production']);
  assert.deepEqual(once.notes,saved.notes);
  assert.equal(once.marks?.length,0);
  assert.ok(once.placements.every(p=>p.boardId==='launch'));
  assert.ok(once.edges.every(e=>e.boardId==='launch'));
  assert.deepEqual(once.boards.map(b=>b.id),['launch']);
  const all = removeBoards(once,['launch']);
  assert.equal(all.boards.length,0);
  assert.equal(all.placements.length,0);
  assert.equal(all.edges.length,0);
  assert.equal(all.notes.length,saved.notes.length);
  assert.doesNotThrow(()=>parseWorkspace(JSON.stringify(all)));
});

test('board recovery does not undo newer edits, restore other boards, or resurrect notes', () => {
  const saved = demoWorkspace();
  saved.marks = [{id:'drawing',boardId:'production',kind:'text',x:4,y:5,color:'#536da4',stroke:4,text:'Recovered'}];
  const workspace = structuredClone(removeBoards(saved,['production','launch']));
  workspace.boards.push({id:'new',title:'My later board'});
  workspace.notes.find(note=>note.id==='railcar')!.body='Newer edit';
  workspace.notes = workspace.notes.filter(note=>note.id!=='controls');
  const recovered = restoreBoards(workspace, saved, ['production']);
  assert.deepEqual(recovered.boards.map(b=>b.id),['new','production']);
  assert.equal(recovered.notes.find(note=>note.id==='railcar')?.body,'Newer edit');
  assert.equal(recovered.placements.some(placement=>placement.noteId==='controls'),false);
  assert.equal(recovered.edges.some(edge=>edge.from==='p-controls'),false);
  assert.equal(recovered.marks?.[0].id,'drawing');
  assert.equal(recovered.placements.some(placement=>placement.boardId==='launch'),false);
  assert.doesNotThrow(()=>parseWorkspace(JSON.stringify(recovered)));
});
