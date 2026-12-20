import type { Workspace } from './model.ts';
import { emptyWorkspace } from './model.ts';
import { demoWorkspace } from './demo.ts';

export const starterWorkspace = (): Workspace => ({
  ...emptyWorkspace(), boards: [{ id: 'production', title: 'My board' }],
});

export function removeLegacyExamples(workspace: Workspace): Workspace {
  const demo = demoWorkspace();
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const examples = new Set(workspace.notes.filter(n => same(n, demo.notes.find(d => d.id === n.id))).map(n => n.id));
  for (const p of workspace.placements) {
    if (!same(p, demo.placements.find(d => d.id === p.id))) examples.delete(p.noteId);
  }
  const cardNotes = new Map(workspace.placements.map(p => [p.id, p.noteId]));
  for (const e of workspace.edges) {
    if (same(e, demo.edges.find(d => d.id === e.id))) continue;
    examples.delete(cardNotes.get(e.from) ?? '');
    examples.delete(cardNotes.get(e.to) ?? '');
  }
  let changed: boolean;
  do {
    changed = false;
    for (const n of workspace.notes) {
      if (examples.has(n.id)) continue;
      for (const link of n.links) if (examples.delete(link.targetId)) changed = true;
    }
  } while (changed);
  if (!examples.size) return workspace;
  const notes = workspace.notes.filter(n => !examples.has(n.id));
  const placements = workspace.placements.filter(p => !examples.has(p.noteId));
  const kept = new Set(placements.map(p => p.id));
  const edges = workspace.edges.filter(e => kept.has(e.from) && kept.has(e.to));
  const used = new Set([...placements, ...(workspace.marks ?? [])].map(p => p.boardId));
  const boards = workspace.boards.filter(b => b.id !== 'launch' || b.title !== 'Launch plan' || used.has(b.id))
    .map(b => b.id === 'production' && b.title === 'Production' && !used.has(b.id) ? { ...b, title: 'My board' } : b);
  return { ...workspace, notes, placements, edges, boards: boards.length ? boards : starterWorkspace().boards };
}
