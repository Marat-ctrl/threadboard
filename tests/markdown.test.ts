import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportMarkdown, noteLinks, safeHref } from '../src/editor.ts'
import type { Note, Workspace } from '../src/model.ts'

const makeNote = (id: string, title: string, body = ''): Note =>
  ({id,title,body,tags:[],status:'todo',updatedAt:'2026-01-01T00:00:00.000Z',links:[]})
const alice = makeNote('a-12345678','Renamed')
const other = makeNote('b-12345678','Renamed')
const source = makeNote('s-12345678','Source')
const workspace: Workspace = {version:1,notes:[alice,other,source],boards:[],placements:[],edges:[]}

test('selected links keep their target when renamed, even with two identical current names', () => {
  source.body = 'See [[Original title|a-12345678]] and [[Renamed]].'
  assert.deepEqual(noteLinks(source.body,workspace,[]),[{targetId:'a-12345678',label:'Original title'}])
  assert.match(exportMarkdown(source,workspace), /See \[\[Renamed\]\] and \[\[Renamed\]\]/)
})

test('literal links in code are not treated as relationships', () => {
  const body = '`[[Renamed|a-12345678]]`\n\n```md\n[[Renamed|b-12345678]]\n```\n'
  assert.deepEqual(noteLinks(body,workspace,[]),[])
})

test('active URL schemes and relative paths are not published as links', () => {
  assert.equal(safeHref(' javascript:alert(1)'),null)
  assert.equal(safeHref('data:text/html,<script>'),null)
  assert.equal(safeHref('/private'),null)
  assert.equal(safeHref('https://example.org/docs'),'https://example.org/docs')
})
