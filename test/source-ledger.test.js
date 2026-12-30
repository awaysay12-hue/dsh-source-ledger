import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  canonicalizeUrl, citationFor, createSourceStore, normalizeTags, resolveDataDirectory, slugifyTitle,
} from '../lib/store.js';
import { createSourceLedgerTool, renderSourceLedgerResult } from '../lib/tool.js';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-source-ledger-test-'));
  const store = createSourceStore({ directory: path.join(root, 'ledger') });
  return { root, store, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('missing ledger lists empty and guides the user', (t) => {
  const { store, cleanup } = fixture(); t.after(cleanup);
  assert.deepEqual(store.list(), { action: 'list', sources: [], total: 0, saved: 0, truncated: false, directory: store.directory });
  assert.match(renderSourceLedgerResult(store.list()), /No saved sources yet/);
  assert.equal(store.bibliography().count, 0);
});

test('URLs are canonicalized for deduplication and unsafe schemes are refused', () => {
  assert.equal(canonicalizeUrl('  HTTPS://EXAMPLE.com:443/page/?x=1#part  '), 'https://example.com/page?x=1');
  assert.equal(canonicalizeUrl('http://Example.com:80'), 'http://example.com/');
  assert.equal(canonicalizeUrl('https://example.com/guide/'), canonicalizeUrl('https://example.com/guide'));
  assert.equal(canonicalizeUrl('https://example.com///'), 'https://example.com/');
  assert.throws(() => canonicalizeUrl('ftp://example.com/a'), /must use http or https/);
  assert.throws(() => canonicalizeUrl('javascript:alert(1)'), /must use http or https/);
  assert.throws(() => canonicalizeUrl('file:///C:/secret.txt'), /must use http or https/);
  assert.throws(() => canonicalizeUrl('https://user:pass@example.com/'), /embedded credentials/);
  assert.throws(() => canonicalizeUrl('not a url'), /valid absolute/);
  assert.throws(() => canonicalizeUrl(''), /cannot be empty/);
});

test('save creates, updates by canonical URL, and preserves omitted fields', (t) => {
  const { store, cleanup } = fixture(); t.after(cleanup);
  const created = store.save({ url: 'https://Example.com/docs/#start', title: 'Example docs', notes: 'First note', tags: ['#Docs', 'Reference'] });
  assert.equal(created.created, true);
  assert.equal(created.id, 'example-docs');
  assert.equal(created.url, 'https://example.com/docs');
  assert.deepEqual(created.tags, ['docs', 'reference']);
  assert.equal(created.citation, '[Example docs](<https://example.com/docs>)');
  assert.match(fs.readFileSync(store.file, 'utf8'), /"version": 1/);

  const updated = store.save({ url: 'https://example.com/docs/', notes: 'Better note' });
  assert.equal(updated.created, false);
  assert.equal(updated.id, created.id);
  assert.equal(updated.title, 'Example docs');
  assert.deepEqual(updated.tags, ['docs', 'reference']);
  assert.equal(updated.notesPreview, 'Better note');
  assert.equal(updated.createdAt, created.createdAt);
  assert.equal(store.list().saved, 1);
  assert.equal(store.get('example-docs').notes, 'Better note');

  const cleared = store.save({ url: 'https://example.com/docs/', notes: '', tags: [] });
  assert.equal(store.get(cleared.id).notes, '');
  assert.deepEqual(store.get(cleared.id).tags, []);
  assert.equal(store.save({ url: 'https://example.com/docs/', title: 'Renamed' }).id, created.id);
  assert.equal(store.get(created.id).title, 'Renamed');
});

test('new records derive titles and unique readable ids', (t) => {
  const { store, cleanup } = fixture(); t.after(cleanup);
  const first = store.save({ url: 'https://www.example.org/a' });
  assert.equal(first.title, 'example.org');
  assert.equal(first.id, 'example-org');
  const second = store.save({ url: 'https://example.net/a', title: 'Example org' });
  assert.equal(second.id, 'example-org-2');
  const khmer = store.save({ url: 'https://example.com/kh', title: 'ការស្រាវជ្រាវ' });
  assert.match(khmer.id, /^example-com-[0-9a-f]{6}$/);
  assert.equal(citationFor({ title: 'A [bracket] \\ title', url: 'https://example.com/a(b)' }), '[A \\[bracket\\] \\\\ title](<https://example.com/a(b)>)');
  assert.equal(canonicalizeUrl('https://example.com/guide///'), 'https://example.com/guide');
  assert.equal(slugifyTitle('Café & Tea'), 'cafe-tea');
});

test('search, filter, previews and truncation are bounded', (t) => {
  const { store, cleanup } = fixture(); t.after(cleanup);
  const longNote = 'word '.repeat(80) + 'needle';
  store.save({ url: 'https://one.example/a', title: 'One', notes: longNote, tags: ['Research'] });
  store.save({ url: 'https://two.example/b', title: 'Two', notes: 'budget', tags: ['business'] });
  const found = store.list('research');
  assert.deepEqual(found.sources.map((s) => s.id), ['one']);
  assert.deepEqual(store.list('', '#research').sources.map((s) => s.id), ['one']);
  assert.deepEqual(store.list('budget').sources.map((s) => s.id), ['two']);
  assert.ok(found.sources[0].notesPreview.length <= 140);
  assert.ok(found.sources[0].notesPreview.endsWith('…'));
  assert.equal('notes' in found.sources[0], false);
  for (let i = 0; i < 102; i++) store.save({ url: `https://bulk${i}.example/`, title: `Bulk ${i}` });
  const page = store.list('bulk');
  assert.equal(page.total, 102);
  assert.equal(page.sources.length, 100);
  assert.equal(page.truncated, true);
  assert.match(renderSourceLedgerResult(page), /truncated|narrow the query/);
});

test('get returns notes and citation; bibliography is sorted and filterable', (t) => {
  const { store, cleanup } = fixture(); t.after(cleanup);
  store.save({ url: 'https://z.example/', title: 'Zebra research', notes: 'Z note', tags: ['research'] });
  store.save({ url: 'https://a.example/', title: 'Alpha research', notes: 'A note', tags: ['research'] });
  store.save({ url: 'https://b.example/', title: 'Business note', notes: 'B note', tags: ['business'] });
  const got = store.get('zebra-research');
  assert.equal(got.notes, 'Z note');
  assert.equal(got.citation, '[Zebra research](<https://z.example/>)');
  assert.match(renderSourceLedgerResult(got), /^\[Zebra research\]\(<https:\/\/z\.example\/>\)\nID: zebra-research/);
  assert.equal(store.bibliography().markdown, [
    '- [Alpha research](<https://a.example/>)',
    '- [Business note](<https://b.example/>)',
    '- [Zebra research](<https://z.example/>)',
  ].join('\n'));
  const filtered = store.bibliography('', 'research');
  assert.equal(filtered.count, 2);
  assert.equal(filtered.markdown, '- [Alpha research](<https://a.example/>)\n- [Zebra research](<https://z.example/>)');
  assert.equal(store.bibliography('alpha').count, 1);
  const text = renderSourceLedgerResult(store.bibliography('', 'research'));
  assert.match(text, /^- \[Alpha research\]/);
});

test('invalid input and stored data are never silently replaced', (t) => {
  const { store, cleanup } = fixture(); t.after(cleanup);
  assert.throws(() => store.save({ title: 'Missing URL' }), /url must be a string/);
  assert.throws(() => store.save({ url: 'https://example.com', title: '' }), /title cannot be empty/);
  assert.throws(() => store.save({ url: 'https://example.com', notes: 7 }), /notes must be a string/);
  assert.throws(() => store.save({ url: 'https://example.com', tags: 'bad' }), /tags must be an array/);
  assert.throws(() => normalizeTags(['ok', 7]), /Each tag must be a string/);
  assert.equal(fs.existsSync(store.file), false);
  fs.mkdirSync(store.directory, { recursive: true });
  fs.writeFileSync(store.file, '{ broken', 'utf8');
  assert.throws(() => store.list(), /contains invalid JSON/);
  assert.throws(() => store.save({ url: 'https://example.com' }), /contains invalid JSON/);
  assert.equal(fs.readFileSync(store.file, 'utf8'), '{ broken');
});

test('delete is exact and reports a missing id', (t) => {
  const { store, cleanup } = fixture(); t.after(cleanup);
  store.save({ url: 'https://keep.example/', title: 'Keep' });
  store.save({ url: 'https://drop.example/', title: 'Drop' });
  assert.deepEqual(store.delete('drop'), { action: 'delete', id: 'drop', title: 'Drop', deleted: true, directory: store.directory });
  assert.deepEqual(store.list().sources.map((s) => s.id), ['keep']);
  assert.throws(() => store.delete('drop'), /nothing was deleted/);
});

test('tool definition dispatches every action and renders text blocks', async (t) => {
  const { store, cleanup } = fixture(); t.after(cleanup);
  const tool = createSourceLedgerTool(store);
  assert.equal(tool.name, 'source_ledger');
  assert.equal(tool.host, 'independent');
  assert.deepEqual(tool.parameters.required, ['action']);
  assert.equal(tool.presentCall({ action: 'save', url: 'https://a.example/' }).title, 'Save a source');
  const saved = await tool.execute({ action: 'save', url: 'https://a.example/', title: 'A', notes: 'a note' });
  assert.equal(saved.created, true);
  assert.match(tool.output.render({}, saved)[0].text, /^Saved source "a"/);
  assert.match(tool.output.render({}, await tool.execute({ action: 'list' }))[0].text, /A https:\/\/a\.example\//);
  assert.match(tool.output.render({}, await tool.execute({ action: 'get', id: 'a' }))[0].text, /Notes:\na note/);
  assert.match(tool.output.render({}, await tool.execute({ action: 'bibliography' }))[0].text, /^- \[A\]/);
  assert.match(tool.output.render({}, await tool.execute({ action: 'delete', id: 'a' }))[0].text, /^Deleted source "a"/);
  await assert.rejects(tool.execute({ action: 'explode' }), /action must be one of/);
});

test('default directory lives under DSH home', () => {
  const before = process.env.DSH_SOURCE_LEDGER_DIR;
  delete process.env.DSH_SOURCE_LEDGER_DIR;
  assert.equal(resolveDataDirectory(), path.join(path.resolve(process.env.DSH_HOME || path.join(os.homedir(), '.dsh')), 'plugin-data', 'source-ledger'));
  if (before !== undefined) process.env.DSH_SOURCE_LEDGER_DIR = before;
});
