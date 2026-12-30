/**
 * Local source ledger. A small JSON file records links, notes, tags, and
 * timestamps. URL normalization prevents the same page being filed twice.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LIMITS = Object.freeze({
  id: 64,
  title: 200,
  notes: 8000,
  tags: 12,
  tagLength: 32,
  url: 2048,
  query: 200,
  listed: 100,
  preview: 140,
});

const ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const STORE_FILE = 'sources.json';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function oneLine(value, field, max) {
  if (typeof value !== 'string') throw new Error(`${field} must be a string.`);
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error(`${field} cannot be empty.`);
  if (text.length > max) throw new Error(`${field} must be at most ${max} characters.`);
  return text;
}

/** Resolve the local data directory. Explicit config wins, then env, then DSH home. */
export function resolveDataDirectory(directory) {
  if (typeof directory === 'string' && directory.trim()) return path.resolve(directory.trim());
  if (typeof process.env.DSH_SOURCE_LEDGER_DIR === 'string' && process.env.DSH_SOURCE_LEDGER_DIR.trim()) {
    return path.resolve(process.env.DSH_SOURCE_LEDGER_DIR.trim());
  }
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim()
    ? process.env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh');
  return path.join(path.resolve(home), 'plugin-data', 'source-ledger');
}

/** Validate a record id used by get/delete. */
export function normalizeId(raw) {
  if (typeof raw !== 'string') throw new Error('id must be a string.');
  const id = raw.trim().toLowerCase();
  if (!id) throw new Error('id cannot be empty.');
  if (id.length > LIMITS.id || !ID_PATTERN.test(id)) {
    throw new Error('id may contain only lowercase letters, digits, and single inner hyphens (maximum 64 characters).');
  }
  return id;
}

/**
 * Return a canonical http(s) URL for de-duplication. Protocol and hostname are
 * lowercased by URL, default ports disappear, fragments are dropped, and
 * trailing slashes on a non-root path are removed so `/guide` and `/guide/`
 * identify the same page.
 */
export function canonicalizeUrl(raw) {
  if (typeof raw !== 'string') throw new Error('url must be a string.');
  const input = raw.trim();
  if (!input) throw new Error('url cannot be empty.');
  if (input.length > LIMITS.url) throw new Error(`url must be at most ${LIMITS.url} characters.`);
  let parsed;
  try { parsed = new URL(input); } catch { throw new Error('url must be a valid absolute http(s) URL.'); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('url must use http or https.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('url must not contain embedded credentials; remove the username and password before saving.');
  }
  parsed.hash = '';
  parsed.pathname = parsed.pathname.replace(/\/+$/u, '') || '/';
  return parsed.href;
}

/** Return a readable id base for a source. */
export function slugifyTitle(title, url = '') {
  const ascii = typeof title === 'string'
    ? title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 44).replace(/-+$/g, '')
    : '';
  if (ascii) return ascii;
  let host = 'source';
  try { host = new URL(url).hostname.replace(/^www\./, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); } catch { /* keep fallback */ }
  const digest = createHash('sha1').update(String(url || title || 'source')).digest('hex').slice(0, 6);
  return `${(host || 'source').slice(0, 36)}-${digest}`;
}

/** Normalize labels to trimmed lowercase tags. */
export function normalizeTags(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error('tags must be an array of strings.');
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') throw new Error('Each tag must be a string.');
    const tag = item.trim().replace(/^#+/, '').replace(/\s+/g, ' ').toLowerCase();
    if (!tag) continue;
    if (tag.length > LIMITS.tagLength) throw new Error(`Each tag must be at most ${LIMITS.tagLength} characters.`);
    if (!out.includes(tag)) out.push(tag);
  }
  if (out.length > LIMITS.tags) throw new Error(`A source may have at most ${LIMITS.tags} tags.`);
  return out;
}

/** Normalize optional notes. An empty string explicitly clears notes. */
function normalizeNotes(value) {
  if (typeof value !== 'string') throw new Error('notes must be a string.');
  const notes = value.replace(/\r\n?/g, '\n').trim();
  if (notes.length > LIMITS.notes) throw new Error(`notes must be at most ${LIMITS.notes} characters.`);
  return notes;
}

/** Escape link text for the small Markdown citation returned by the tool. */
export function citationFor(source) {
  const label = source.title.replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/\r?\n/g, ' ');
  return `[${label}](<${source.url}>)`;
}

function checkedRecord(value, index) {
  if (!isRecord(value)) throw new Error(`source at index ${index} is not an object`);
  for (const field of ['id', 'url', 'title', 'notes', 'createdAt', 'updatedAt']) {
    if (typeof value[field] !== 'string') throw new Error(`source at index ${index} is missing ${field}`);
  }
  if (!Array.isArray(value.tags) || value.tags.some((tag) => typeof tag !== 'string')) {
    throw new Error(`source at index ${index} has invalid tags`);
  }
  return value;
}

function readLibrary(directory) {
  const file = path.join(directory, STORE_FILE);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return { version: 1, sources: [] };
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Source ledger at ${file} contains invalid JSON. Repair it or restore a backup before using Source ledger.`);
  }
  if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.sources)) {
    throw new Error(`Source ledger at ${file} has an unsupported format. Expected {"version":1,"sources":[...]}.`);
  }
  return { version: 1, sources: parsed.sources.map(checkedRecord) };
}

function writeLibrary(directory, library) {
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, STORE_FILE);
  const temporary = path.join(directory, `.${STORE_FILE}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(library, null, 2)}\n`, 'utf8');
    fs.renameSync(temporary, file);
  } catch (error) {
    try { fs.rmSync(temporary, { force: true }); } catch { /* best-effort cleanup */ }
    throw error;
  }
}

function summary(source) {
  const compact = source.notes.replace(/\s+/g, ' ').trim();
  return {
    id: source.id,
    title: source.title,
    url: source.url,
    tags: source.tags,
    notesPreview: compact.length > LIMITS.preview ? `${compact.slice(0, LIMITS.preview - 1)}…` : compact,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  };
}

/**
 * Create a source store bound to one directory.
 * @param {{ directory?: string }} [options]
 */
export function createSourceStore(options = {}) {
  const directory = resolveDataDirectory(options.directory);

  /** Shared filter used by list and bibliography. */
  function filtered(query = '', tag = '') {
    if (typeof query !== 'string') throw new Error('query must be a string.');
    if (typeof tag !== 'string') throw new Error('tag must be a string.');
    const needle = query.replace(/\s+/g, ' ').trim().toLowerCase();
    if (needle.length > LIMITS.query) throw new Error(`query must be at most ${LIMITS.query} characters.`);
    const wantedTag = tag.trim().replace(/^#+/, '').replace(/\s+/g, ' ').toLowerCase();
    if (wantedTag.length > LIMITS.tagLength) throw new Error(`tag must be at most ${LIMITS.tagLength} characters.`);
    const library = readLibrary(directory);
    const matched = library.sources
      .filter((source) => !wantedTag || source.tags.includes(wantedTag))
      .filter((source) => !needle || [source.id, source.title, source.url, source.notes, ...source.tags]
        .join('\n').toLowerCase().includes(needle));
    return { library, matched };
  }

  return {
    directory,
    file: path.join(directory, STORE_FILE),

    /** List summaries, newest update first. */
    list(query = '', tag = '') {
      const { library, matched } = filtered(query, tag);
      const ordered = [...matched].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));
      const sources = ordered.slice(0, LIMITS.listed).map(summary);
      return {
        action: 'list',
        sources,
        total: ordered.length,
        saved: library.sources.length,
        truncated: ordered.length > sources.length,
        directory,
      };
    },

    /** Fetch one source with its Markdown link citation. */
    get(rawId) {
      const id = normalizeId(rawId);
      const library = readLibrary(directory);
      const source = library.sources.find((item) => item.id === id);
      if (!source) {
        const hint = library.sources.length === 0
          ? 'The ledger is empty; save a source first.'
          : 'Use action "list" to see the available ids.';
        throw new Error(`Source "${id}" was not found. ${hint}`);
      }
      return { ...summary(source), action: 'get', notes: source.notes, citation: citationFor(source) };
    },

    /** Add a source, or update the existing record with the same canonical URL. */
    save(args) {
      if (!isRecord(args)) throw new Error('save needs an object of source fields.');
      const library = readLibrary(directory);
      const url = canonicalizeUrl(args.url);
      const index = library.sources.findIndex((item) => item.url === url);
      const previous = index >= 0 ? library.sources[index] : undefined;
      const now = new Date().toISOString();

      let title;
      if (args.title !== undefined) title = oneLine(args.title, 'title', LIMITS.title);
      else if (previous) title = previous.title;
      else title = new URL(url).hostname.replace(/^www\./, '');
      if (!title) title = 'Untitled source';

      let notes;
      if (args.notes !== undefined) notes = normalizeNotes(args.notes);
      else notes = previous ? previous.notes : '';
      let tags;
      if (args.tags !== undefined) tags = normalizeTags(args.tags);
      else tags = previous ? previous.tags : [];

      let id;
      if (previous) {
        id = previous.id;
      } else {
        const base = slugifyTitle(title, url);
        id = base;
        let suffix = 2;
        while (library.sources.some((item) => item.id === id)) id = `${base}-${suffix++}`;
      }
      const source = {
        id,
        url,
        title,
        notes,
        tags,
        createdAt: previous ? previous.createdAt : now,
        updatedAt: now,
      };
      if (previous) library.sources[index] = source;
      else library.sources.push(source);
      writeLibrary(directory, library);
      return { action: 'save', ...summary(source), created: !previous, citation: citationFor(source), directory };
    },

    /** Remove one source by id. */
    delete(rawId) {
      const id = normalizeId(rawId);
      const library = readLibrary(directory);
      const index = library.sources.findIndex((item) => item.id === id);
      if (index < 0) throw new Error(`Source "${id}" was not found; nothing was deleted.`);
      const [removed] = library.sources.splice(index, 1);
      writeLibrary(directory, library);
      return { action: 'delete', id: removed.id, title: removed.title, deleted: true, directory };
    },

    /** Return a ready-to-paste Markdown bibliography, sorted by title. */
    bibliography(query = '', tag = '') {
      const { matched } = filtered(query, tag);
      const ordered = [...matched].sort((a, b) => a.title.localeCompare(b.title));
      const shown = ordered.slice(0, LIMITS.listed);
      return {
        action: 'bibliography',
        count: ordered.length,
        markdown: shown.map((source) => `- ${citationFor(source)}`).join('\n'),
        truncated: ordered.length > shown.length,
      };
    },
  };
}
