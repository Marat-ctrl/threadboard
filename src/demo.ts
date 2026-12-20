import type { Note, Placement, Workspace } from './model.ts';

export function demoWorkspace(): Workspace {
  const updated = '2026-12-20T12:00:00.000Z';
  const make = (id: string, title: string, body: string, tags: string[], status: Note['status'], links: Note['links'] = []): Note =>
    ({ id, title, body, tags, status, updatedAt: updated, links });
  const notes = [
    make('railcar', 'Railcar R211T',
      '## Open-gangway railcar\n\nMatch the brushed steel, cab window proportions, and inter-car bellows to reference photos.\n\n- [x] Block out the shell\n- [ ] Check interior signage\n- [ ] Bake materials\n\nSee [[Reference library|references]].', ['Rolling stock', 'Art'], 'doing',
      [{ targetId: 'references', label: 'Reference library' }]),
    make('station', 'Station lighting',
      '## Platform test\n\nCheck wayfinding contrast in daylight and at night. Run a walkthrough from both ends before changing the light mix.\n\nSee [[Release checklist|checks]].', ['Environment'], 'doing',
      [{ targetId: 'checks', label: 'Release checklist' }]),
    make('references', 'Reference library',
      '## Sources\n\nKeep one confirmed reference for each major material and silhouette. Flag any part that does not have a clear photograph.', ['Research'], 'done'),
    make('checks', 'Release checklist',
      '## Before a build goes out\n\n- [ ] Confirm train paths on both tracks\n- [ ] Check controls from a fresh profile\n- [ ] Capture the release screenshots\n\nReview [[Railcar R211T]] before freezing the asset list.', ['QA', 'Launch'], 'todo',
      [{ targetId: 'railcar', label: 'Railcar R211T' }]),
    make('notes', 'Release notes',
      '## First preview\n\nLead with the short route and the walk-through railcar. Explain what’s missing without promising a date.\n\nSee [[Railcar R211T|railcar]] and [[Release checklist|checks]].', ['Launch'], 'todo',
      [{ targetId: 'railcar', label: 'Railcar R211T' }, { targetId: 'checks', label: 'Release checklist' }]),
    make('controls', 'Controls & camera',
      '## Controls\n\nUse consistent bindings for zoom and movement. Confirm there’s a visible keyboard guide on the first run.', ['Gameplay'], 'done'),
  ];
  const production = 'production', launch = 'launch';
  const card = (id: string, boardId: string, noteId: string, x: number, y: number, color: string, width = 224, height = 149): Placement =>
    ({ id, boardId, noteId, x, y, width, height, color });
  return {
    version: 1,
    notes,
    boards: [{ id: production, title: 'Production' }, { id: launch, title: 'Launch plan' }],
    placements: [
      card('p-railcar', production, 'railcar', 74, 88, 'sage'),
      card('p-station', production, 'station', 362, 88, 'peach'),
      card('p-references', production, 'references', 74, 270, 'paper'),
      card('p-controls', production, 'controls', 362, 270, 'sky'),
      card('p-checks', production, 'checks', 648, 88, 'paper'),
      card('p-notes', production, 'notes', 648, 270, 'lilac'),
      card('l-checks', launch, 'checks', 70, 90, 'peach'),
      card('l-railcar', launch, 'railcar', 354, 96, 'sage'),
      card('l-notes', launch, 'notes', 70, 271, 'paper'),
    ],
    edges: [
      { id: 'e-references', boardId: production, from: 'p-references', to: 'p-railcar' },
      { id: 'e-controls', boardId: production, from: 'p-controls', to: 'p-station' },
      { id: 'e-review-production', boardId: production, from: 'p-station', to: 'p-checks' },
      { id: 'e-notes-production', boardId: production, from: 'p-checks', to: 'p-notes' },
      { id: 'e-review', boardId: launch, from: 'l-checks', to: 'l-railcar' },
      { id: 'e-notes', boardId: launch, from: 'l-checks', to: 'l-notes' },
    ]
  };
}
