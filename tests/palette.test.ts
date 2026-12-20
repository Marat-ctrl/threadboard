import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankSearch } from '../src/palette.ts';

const examples = [
  { title:'Routing', details:'Satin rails', value:'id1' },
  { title:'Rail profile', details:'Routing and grading', value:'id2' },
  { title:'Timetable draft', details:'routing metrics; time windows', value:'id3' },
  { title:'Routing setup', details:'Gradient', value:'id4' },
];

test('exact title ranks before prefix and content matches', () => {
  assert.deepEqual(rankSearch(examples,'Routing').map(row=>row.value),['id1','id4','id2','id3']);
});

test('accent-insensitive matching respects all query words', () => {
  assert.deepEqual(rankSearch(examples, 'Róuting time').map(row=>row.value), ['id3']);
});

test('ambiguous duplicate names stay independently selectable', () => {
  const copy = { title:'Routing',details:'other board',value:'id5' };
  assert.equal(rankSearch([...examples,copy],'Routing').filter(row=>row.title==='Routing').length,2);
});
