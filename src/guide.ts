type GuideCommand = 'board' | 'search' | 'table' | 'settings' | 'backups';
type GuideCard = {
  category: string;
  title: string;
  summary: string;
  detail: string;
  action?: { title: string; command: GuideCommand };
};

const cards: GuideCard[] = [
  { category:'Start', title:'Welcome to Threadboard', summary:'Keep notes, sketch ideas and link them together.', detail:'Use New board for a clean workspace, or My boards to open an existing one. These cards are only the guide and never change your notes.', action:{title:'Open last view',command:'board'} },
  { category:'Write', title:'Notes and Markdown', summary:'Create a card with a double-click on empty space.', detail:'Double-click a card to open its note. Write in Markdown; use Preview to read it. From the inspector you can also export one note as Markdown.' },
  { category:'Organize', title:'Boards and shared notes', summary:'One note can appear on several boards.', detail:'Show boards opens the library and lets you create or rename a board. Use Add existing to place a shared note. Moving or removing a card does not delete its note.' },
  { category:'Navigate', title:'Pan, zoom and find your place', summary:'Hold Space and drag. Scroll to zoom at the pointer.', detail:'Fit board frames everything. Fit selection frames selected cards or drawings. Threadboard remembers the camera for each board.' },
  { category:'Connect', title:'Arrows, links and backlinks', summary:'Connect cards visually or link their Markdown.', detail:'Pick Connect cards and click two cards. For a link that also works in the note, type [[Note title]] or use Link note. Backlinks show which notes reference it.' },
  { category:'Draw', title:'Drawing and text', summary:'Use the bottom toolbar to mark up the board.', detail:'Choose an ink color or enter a HEX code. Shapes adds arrows, polygons and more. For text, pick a font and size. Use the eraser to remove an annotation.' },
  { category:'Find', title:'Search and shortcuts', summary:'⌘K finds notes and their board locations.', detail:'Search by title, body or tag. Use Locations to jump to a specific placement. ⌘Z undoes board changes; ⇧⌘Z redoes them.', action:{title:'Open search',command:'search'} },
  { category:'Review', title:'Table, statuses and tags', summary:'Edit note fields without leaving the table.', detail:'Switch between Board and Table. Filter by tag or status, sort by column and edit directly in the cells. Changes appear everywhere that note is used.', action:{title:'Open table',command:'table'} },
  { category:'Private by default', title:'Backups and recovery', summary:'Save a JSON copy before moving to another Mac.', detail:'Workspace actions exports and imports JSON. Import shows a preview and saves the current workspace first. Recover earlier work can restore a deleted note or an earlier snapshot.', action:{title:'Open workspace actions',command:'backups'} },
  { category:'Optional', title:'AI drafts', summary:'Copy a prompt without sending a note anywhere.', detail:'With a note open, choose Ask AI. Copy prompt works offline. A provider receives the selected note only when you press Send after setting it up. The answer is a draft, not an edit.' },
  { category:'Appearance', title:'Light, dark and glass', summary:'Match macOS or choose a theme yourself.', detail:'Open Appearance from the sidebar. Turn off Glass controls if you prefer a solid interface. The app also respects your system’s transparency settings.', action:{title:'Open appearance',command:'settings'} },
];

export function mountGuide(host: HTMLElement, perform: (command: GuideCommand) => void) {
  host.replaceChildren(...cards.map((data, index) => {
    const card = document.createElement('article');
    if (index === 0) card.className = 'guide-welcome';
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const category = document.createElement('span');
    category.className = 'guide-category';
    category.textContent = data.category;
    const title = document.createElement('h3');
    title.textContent = data.title;
    const lead = document.createElement('p');
    lead.textContent = data.summary;
    summary.append(category,title,lead);
    const detail = document.createElement('p');
    detail.className = 'guide-detail';
    detail.textContent = data.detail;
    details.append(summary,detail);
    card.append(details);
    const action = data.action;
    if (action) {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'guide-action';
      control.textContent = action.title;
      control.onclick = () => perform(action.command);
      card.append(control);
    }
    return card;
  }));
}
