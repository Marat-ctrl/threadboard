import { mountDropdown, syncDropdown } from './dropdown.ts';
import type { Note, Workspace } from './model.js'

type NotePatch = Partial<Pick<Note, 'title' | 'body' | 'tags' | 'status' | 'links'>>
type NoteHandlers = {
  save(noteId: string, patch: NotePatch): void
  open(noteId: string): void
  delete(noteId: string): void
  close(): void
  export(noteId: string): void
}
type Reference = { label: string, id?: string }
type Link = Note['links'][number]

function reference(token: string): Reference {
  const split = token.lastIndexOf('|')
  if (split >= 0) return {label: token.slice(0,split).trim(), id: token.slice(split+1).trim()}
  return {label: token.trim()}
}

function target(ref: Reference, workspace: Workspace, prior: Link[]): Note | undefined {
  if (ref.id !== undefined) return workspace.notes.find(note => note.id === ref.id)
  const matchingLinks = prior.filter(link => link.label === ref.label)
  if (matchingLinks.length === 1) {
    const stable = workspace.notes.find(note => note.id === matchingLinks[0].targetId)
    if (stable) return stable
  }
  const matches = workspace.notes.filter(note => note.title === ref.label)
  return matches.length === 1 ? matches[0] : undefined
}

function mapWiki(body: string, mapper: (token: string, ref: Reference) => string): string {
  let fence = false
  return body.split('\n').map(line => {
    if (/^\s*\x60{3}/.test(line)) { fence = !fence; return line }
    if (fence) return line
    return line.replace(/\x60[^\x60\n]*\x60|\[\[([^[\]\r\n]{1,430})\]\]/g, (token, inside: string | undefined) =>
      inside === undefined ? token : mapper(token, reference(inside)))
  }).join('\n')
}

export function noteLinks(body: string, workspace: Workspace, prior: Link[] = []): Link[] {
  const links = new Map<string, Link>()
  mapWiki(body, (token, ref) => {
    const note = target(ref, workspace, prior)
    if (note && ref.label) links.set(note.id + '\u0000' + ref.label,{targetId: note.id, label: ref.label})
    return token
  })
  return [...links.values()]
}

export function exportMarkdown(note: Note, workspace: Workspace): string {
  return '# ' + note.title.trim().replace(/[\r\n]+/g, ' ') + '\n\n' + mapWiki(note.body, (token, ref) => {
    const found = target(ref, workspace, note.links)
    return found ? '[[' + found.title.replace(/[\[\]\r\n]/g, '').trim() + ']]' : token
  }) + '\n'
}

export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw.trim())
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch { return null }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const item = document.createElement(tag)
  if (text !== undefined) item.textContent = text
  if (className) item.className = className
  return item
}

function button(text: string, action: () => void, className?: string): HTMLButtonElement {
  const item = el('button', text, className)
  item.type = 'button'
  item.addEventListener('click', action)
  return item
}

function inline(text: string, parent: HTMLElement, workspace: Workspace, note: Note, open: (id: string) => void): void {
  const pattern = /\x60([^\x60\n]+)\x60|\[\[([^[\]\r\n]{1,430})\]\]|\[([^\[\]\n]+)\]\(([^)\n]+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g
  let position = 0
  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0
    parent.append(document.createTextNode(text.slice(position,idx)))
    if (match[1] !== undefined) parent.append(el('code', match[1]))
    else if (match[2] !== undefined) {
      const ref = reference(match[2])
      const candidate = target(ref, workspace, note.links)
      if (candidate) {
        const openLink = button(candidate.title, () => open(candidate.id), 'ed-wikilink')
        openLink.title = 'Open linked note'
        parent.append(openLink)
      } else {
        const missing = el('span', '[[' + ref.label + ']]', 'ed-unresolved')
        missing.title = 'No unique note matches this link'
        parent.append(missing)
      }
    } else if (match[3] !== undefined) {
      const href = safeHref(match[4])
      if (href) {
        const anchor = el('a', match[3])
        anchor.href = href
        anchor.target = '_blank'
        anchor.rel = 'noopener noreferrer'
        parent.append(anchor)
      } else parent.append(document.createTextNode(match[3]))
    } else if (match[5] !== undefined) parent.append(el('strong', match[5]))
    else if (match[6] !== undefined) parent.append(el('em', match[6]))
    position = idx + match[0].length
  }
  parent.append(document.createTextNode(text.slice(position)))
}

function markdown(note: Note, workspace: Workspace, open: (id: string) => void): HTMLElement {
  const doc = el('article', undefined, 'ed-markdown')
  let list: HTMLUListElement | HTMLOListElement | null = null
  let paragraph: HTMLParagraphElement | null = null
  let block: string[] | null = null
  const add = (item: HTMLElement, content: string) => inline(content, item, workspace, note, open)
  const appendCode = (lines: string[]): void => {
    const pre = el('pre')
    pre.append(el('code', lines.join('\n')))
    doc.append(pre)
  }
  for (const line of note.body.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*\x60{3}/.test(line)) {
      if (block === null) block = []
      else { appendCode(block); block = null }
      list = null
      paragraph = null
      continue
    }
    if (block !== null) { block.push(line); continue }
    if (!line.trim()) { list = null; paragraph = null; continue }
    const heading = /^(#{1,6})[ \t]+(.+)$/.exec(line)
    if (heading) {
      const item = el(('h' + heading[1].length) as 'h1')
      add(item, heading[2])
      doc.append(item)
      list = null
      paragraph = null
      continue
    }
    const listMatch = /^\s*([-*+]|\d+\.)\s+(.+)$/.exec(line)
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[1])
      if (list?.localName !== (ordered ? 'ol' : 'ul')) {
        list = ordered ? el('ol') : el('ul')
        doc.append(list)
      }
      const li = el('li')
      const task = /^\[([ xX])\]\s+(.+)$/.exec(listMatch[2])
      if (task) {
        const checkbox = el('input')
        checkbox.type = 'checkbox'
        checkbox.checked = task[1] !== ' '
        checkbox.disabled = true
        checkbox.setAttribute('aria-label', 'Task')
        li.classList.add('ed-task')
        li.append(checkbox)
        add(li, task[2])
      } else add(li, listMatch[2])
      list?.append(li)
      paragraph = null
      continue
    }
    list = null
    if (!paragraph) {
      paragraph = el('p')
      doc.append(paragraph)
    } else paragraph.append(el('br'))
    add(paragraph, line)
  }
  if (block !== null) appendCode(block)
  if (!note.body.trim()) doc.append(el('p','This note is empty.','ed-muted'))
  return doc
}

const statuses: { id: Note['status'], label: string }[] = [
  {id:'todo',label:'To do'},{id:'doing',label:'In progress'},{id:'done',label:'Done'}
]

function input(label: string, placeholder?: string): HTMLInputElement {
  const field = el('input')
  field.type = 'text'
  field.setAttribute('aria-label', label)
  if (placeholder) field.placeholder = placeholder
  field.spellcheck = false
  return field
}

export class Editor {
  private host: HTMLElement
  private handlers: NoteHandlers
  private workspace: Workspace | null = null
  private noteId: string | null = null
  private mode: 'edit' | 'preview' = 'edit'
  private header = el('div',undefined,'ed-header')
  private title = input('Note title','Untitled note')
  private status = el('select')
  private tags = input('Tags','e.g. design, models')
  private body = el('textarea')
  private preview = el('div',undefined,'ed-preview')
  private backlinksBox = el('section',undefined,'ed-backlinks')
  private linkResult = el('div',undefined,'ed-link-results')
  private linkSearch = input('Find note to link','Search notes…')
  private picker = el('div',undefined,'ed-link-picker')
  private modeEdit: HTMLButtonElement
  private modePreview: HTMLButtonElement
  private openLinkPicker: HTMLButtonElement
  private selection = {start:0,end:0}

  constructor(host: HTMLElement, handlers: NoteHandlers) {
    this.host = host
    this.handlers = handlers
    host.classList.add('thread-editor')
    host.setAttribute('aria-label','Note editor')
    this.header.append(el('span','Note','ed-kicker'),button('Close', handlers.close,'ed-subtle'))
    this.title.className = 'ed-title'
    this.title.maxLength = 200
    this.title.addEventListener('input', () => this.save({title:this.title.value}))
    this.status.id = 'ed-status'
    this.tags.id = 'ed-tags'
    this.status.setAttribute('aria-label','Status')
    for (const status of statuses) {
      const option = el('option', status.label)
      option.value = status.id
      this.status.append(option)
    }
    this.status.addEventListener('change', () => this.save({status:this.status.value as Note['status']}))
    this.tags.addEventListener('change', () => this.save({tags:[...new Set(this.tags.value.split(',').map(tag => tag.trim()).filter(Boolean))]}))
    this.body.className = 'ed-body'
    this.body.placeholder = 'Start writing in Markdown…'
    this.body.setAttribute('aria-label','Note body')
    this.body.addEventListener('input', () => this.saveBody())
    this.body.addEventListener('keydown', e => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyL') { e.preventDefault(); this.showPicker() }
    })
    this.modeEdit = button('Write', () => this.setMode('edit'),'ed-tab')
    this.modePreview = button('Preview', () => this.setMode('preview'),'ed-tab')
    this.openLinkPicker = button('Link note', () => this.showPicker(),'ed-subtle ed-add-link')
    this.openLinkPicker.title = 'Insert an internal link (Alt+L)'
    const bar = el('div',undefined,'ed-bar')
    const tabs = el('div',undefined,'ed-tabs')
    tabs.setAttribute('aria-label','Editor mode')
    tabs.append(this.modeEdit,this.modePreview)
    bar.append(tabs,this.openLinkPicker)

    this.picker.hidden = true
    this.picker.setAttribute('aria-label','Choose a note to link')
    const searchRow = el('div',undefined,'ed-link-search')
    searchRow.append(this.linkSearch,button('Cancel',()=>this.hidePicker(true),'ed-subtle'))
    this.picker.append(searchRow,this.linkResult)
    this.linkSearch.addEventListener('input', () => this.showLinkResults())
    this.linkSearch.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); this.hidePicker(true) }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        this.linkResult.querySelector('button')?.focus()
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        this.linkResult.querySelector('button')?.click()
      }
    })
    const fields = el('div',undefined,'ed-fields')
    const field = (name: string, control: HTMLElement) => {
      const label = el('label',name,'ed-field')
      label.htmlFor = control.id
      label.append(control)
      return label
    }
    fields.append(field('Status',this.status),field('Tags',this.tags))

    const content = el('div',undefined,'ed-content')
    content.append(this.title,bar,this.picker,this.body,this.preview,this.backlinksBox,fields)
    const footer = el('div',undefined,'ed-footer')
    footer.append(button('Download Markdown',() => this.noteId && this.handlers.export(this.noteId),'ed-subtle'),
      button('Delete note',()=>this.noteId && this.handlers.delete(this.noteId),'ed-danger'))
    host.append(this.header,content,footer)
    host.hidden = true
    this.setMode('edit')
  }

  render(workspace: Workspace, noteId: string | null): void {
    this.workspace = workspace
    const note = workspace.notes.find(candidate => candidate.id === noteId)
    const changed = this.noteId !== note?.id
    this.noteId = note?.id ?? null
    this.host.hidden = !note
    if (!note) return
    if (changed) {
      this.title.value = note.title
      this.body.value = note.body
      this.tags.value = note.tags.join(', ')
      this.status.value = note.status
      this.hidePicker(false)
      this.setMode('edit')
    } else {
      if (document.activeElement !== this.title && this.title.value !== note.title) this.title.value = note.title
      if (document.activeElement !== this.tags && this.tags.value !== note.tags.join(', ')) this.tags.value = note.tags.join(', ')
      if (document.activeElement !== this.body && this.body.value !== note.body) this.body.value = note.body
      if (this.status.value !== note.status) this.status.value = note.status
    }
    mountDropdown(this.status);
    syncDropdown(this.status);
    if (changed || this.mode === 'preview') this.renderPreview()
    this.renderBacklinks()
    if (!this.picker.hidden && !this.linkResult.contains(document.activeElement)) this.showLinkResults()
  }

  private save(patch: NotePatch): void {
    if (this.noteId) this.handlers.save(this.noteId,patch)
  }

  private saveBody(): void {
    const note = this.workspace?.notes.find(note => note.id === this.noteId)
    if (!note || !this.workspace) return
    const body = this.body.value
    this.save({body,links:noteLinks(body,this.workspace,note.links)})
  }

  private setMode(mode: 'edit' | 'preview'): void {
    this.mode = mode
    this.body.hidden = mode !== 'edit'
    this.preview.hidden = mode !== 'preview'
    this.openLinkPicker.hidden = mode !== 'edit'
    this.modeEdit.setAttribute('aria-pressed',String(mode === 'edit'))
    this.modePreview.setAttribute('aria-pressed',String(mode === 'preview'))
    if (mode === 'preview') { this.hidePicker(false); this.renderPreview() }
  }

  private renderPreview(): void {
    const note = this.workspace?.notes.find(note => note.id === this.noteId)
    if (note && this.workspace) this.preview.replaceChildren(markdown(note,this.workspace,this.handlers.open))
  }

  private renderBacklinks(): void {
    const priorFocused = (document.activeElement as HTMLElement | null)?.dataset?.sourceId
    const incoming = this.workspace?.notes.filter(note => note.id !== this.noteId && note.links.some(link => link.targetId === this.noteId)) ?? []
    const heading = el('h3','Backlinks')
    const count = el('span',String(incoming.length),'ed-muted')
    heading.append(' ',count)
    this.backlinksBox.replaceChildren(heading)
    if (!incoming.length) this.backlinksBox.append(el('p','No linked mentions yet.','ed-muted'))
    for (const note of incoming) {
      const item = button(note.title,()=>this.handlers.open(note.id),'ed-wikilink ed-mention')
      item.dataset.sourceId = note.id
      this.backlinksBox.append(item)
      if (priorFocused === note.id) item.focus({preventScroll:true})
    }
  }

  private showPicker(): void {
    if (!this.noteId) return
    this.selection = {start:this.body.selectionStart,end:this.body.selectionEnd}
    this.linkSearch.value = ''
    this.picker.hidden = false
    this.showLinkResults()
    this.linkSearch.focus()
  }

  private hidePicker(refocus: boolean): void {
    this.picker.hidden = true
    if (refocus) this.body.focus()
  }

  private showLinkResults(): void {
    const query = this.linkSearch.value.trim().toLocaleLowerCase()
    const candidates = this.workspace?.notes.filter(note => note.id !== this.noteId
      && (!query || [note.title,...note.tags].join(' ').toLocaleLowerCase().includes(query))) ?? []
    this.linkResult.replaceChildren()
    if (!candidates.length) { this.linkResult.append(el('p','No matching notes.','ed-muted')); return }
    const titleCount = new Map<string,number>()
    for (const candidate of candidates) titleCount.set(candidate.title,(titleCount.get(candidate.title) ?? 0)+1)
    for (const candidate of candidates.slice(0,24)) {
      const title = candidate.title || 'Untitled note'
      const alternate = (titleCount.get(candidate.title) ?? 0)>1
      const choice = button(title,()=>this.insertLink(candidate),'ed-link-choice')
      if (alternate || candidate.tags.length) {
        const context = candidate.tags.join(', ') || candidate.body.replace(/\s+/g,' ').trim().slice(0,54)
        const details = alternate ? [context, '#' + candidate.id.slice(0,8)].filter(Boolean).join(' · ') : context
        choice.append(el('span',details,'ed-muted'))
      }
      if (alternate) choice.title = title + ' · ' + candidate.id
      choice.addEventListener('keydown', event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); (choice.nextElementSibling as HTMLElement | null)?.focus() }
        if (event.key === 'ArrowUp') { event.preventDefault(); ((choice.previousElementSibling as HTMLElement | null) ?? this.linkSearch).focus() }
        if (event.key === 'Escape') { event.stopPropagation(); this.hidePicker(true) }
      })
      this.linkResult.append(choice)
    }
  }

  private insertLink(note: Note): void {
    const display = note.title.replace(/[[\]|\n\r]/g,'').trim() || 'Untitled note'
    this.body.setRangeText('[[' + display + '|' + note.id + ']]',this.selection.start,this.selection.end,'end')
    this.hidePicker(true)
    this.saveBody()
  }
}
