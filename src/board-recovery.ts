import type { Workspace } from './model.ts';

export function removeBoards(workspace:Workspace, ids:readonly string[]): Workspace {
  const removed = new Set(ids);
  return {
    ...workspace,
    boards: workspace.boards.filter(board=>!removed.has(board.id)),
    placements: workspace.placements.filter(card=>!removed.has(card.boardId)),
    edges: workspace.edges.filter(edge=>!removed.has(edge.boardId)),
    ...(workspace.marks ? {marks:workspace.marks.filter(mark=>!removed.has(mark.boardId))} : {}),
  };
}

export function restoreBoards(current:Workspace, original:Workspace, ids:readonly string[]): Workspace {
  const wanted = new Set(ids);
  const existing = new Set(current.boards.map(b=>b.id));
  const boards = original.boards.filter(b=>wanted.has(b.id) && !existing.has(b.id));
  const restored = new Set(boards.map(b=>b.id));
  if (!restored.size) return current;
  const notes = new Set(current.notes.map(n=>n.id));
  const occupied = new Set(current.placements.map(p=>p.id));
  const placements = original.placements.filter(p=>restored.has(p.boardId) && notes.has(p.noteId) && !occupied.has(p.id));
  const restoredCards = new Set(placements.map(p=>p.id));
  const edgeIds = new Set(current.edges.map(edge=>edge.id));
  const edges = original.edges.filter(edge=>restored.has(edge.boardId) && !edgeIds.has(edge.id) &&
    restoredCards.has(edge.from) && restoredCards.has(edge.to));
  const markIds = new Set(current.marks?.map(mark=>mark.id));
  const marks = (original.marks ?? []).filter(mark=>restored.has(mark.boardId) && !markIds.has(mark.id));
  return {
    ...current,
    boards:[...current.boards,...boards], placements:[...current.placements,...placements], edges:[...current.edges,...edges],
    ...(current.marks || marks.length ? {marks:[...(current.marks ?? []),...marks]} : {}),
  };
}
