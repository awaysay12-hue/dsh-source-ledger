/** Model-facing tool and text renderer for Source ledger. */

const DESCRIPTION = [
  'Keep a local ledger of research sources, links, notes, and citation-ready Markdown links.',
  'Use action "save" after finding or discussing a source to remember its URL, title, notes, and tags; saving the same URL again updates that record.',
  'Use "list" to recall sources, optionally filtering by query or tag; "get" to read one record and its citation; "bibliography" to get a Markdown reference list; and "delete" to remove one record.',
  'The ledger stores only what you provide, persists only on this machine, and never fetches or verifies a URL.',
].join(' ');

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: {
      type: 'string',
      enum: ['list', 'get', 'save', 'delete', 'bibliography'],
      description: 'list = search summaries; get = read one source and citation; save = add or update a source; delete = remove one; bibliography = produce Markdown references.',
    },
    id: { type: 'string', description: 'Source id: required for get and delete. It is returned by save and list.' },
    url: { type: 'string', description: 'Required for save. Absolute http(s) URL; the same URL (ignoring a fragment) updates the existing record.' },
    title: { type: 'string', description: 'Optional human-readable title for save. Omit on a new source to use its hostname; omit on an update to keep the old title.' },
    notes: { type: 'string', description: 'Optional notes or key takeaway for save. Omit on an update to keep old notes; pass an empty string to clear them.' },
    tags: {
      type: 'array',
      items: { type: 'string' },
      description: 'Optional labels for save and filters. Omit on an update to keep old tags; pass [] to clear them.',
    },
    query: { type: 'string', description: 'For list or bibliography: case-insensitive text matched against id, title, URL, notes, and tags.' },
    tag: { type: 'string', description: 'For list or bibliography: keep only sources with this tag.' },
  },
  required: ['action'],
};

const OUTPUT_SCHEMA = { type: 'object', additionalProperties: true };

/** Convert a tool value into the conversation text block. */
export function renderSourceLedgerResult(value) {
  if (!value || typeof value !== 'object') return 'Source ledger returned no data.';
  switch (value.action) {
    case 'list': {
      if (value.total === 0) {
        return value.saved === 0
          ? 'No saved sources yet. Save one with action "save" and a URL.'
          : 'No saved sources match that filter.';
      }
      const lines = value.sources.map((source) => {
        const bits = [`- ${source.title}`, `${source.url}`, `(id: ${source.id})`];
        if (source.tags.length) bits.push(`[tags: ${source.tags.join(', ')}]`);
        if (source.notesPreview) bits.push(`— ${source.notesPreview}`);
        return bits.join(' ');
      });
      return [`Sources (${value.sources.length} of ${value.total} matching; ${value.saved} total):`, ...lines,
        ...(value.truncated ? ['[More matches exist; narrow the query or tag to see them.]'] : [])].join('\n');
    }
    case 'get':
      return [
        value.citation,
        `ID: ${value.id}`,
        `Tags: ${value.tags.length ? value.tags.join(', ') : '(none)'}`,
        'Notes:',
        value.notes || '(none)',
      ].join('\n');
    case 'save':
      return `${value.created ? 'Saved' : 'Updated'} source "${value.id}" — ${value.title} (${value.url}). Citation: ${value.citation}`;
    case 'delete':
      return `Deleted source "${value.id}" (${value.title}).`;
    case 'bibliography':
      if (value.count === 0) return 'No saved sources match that filter, so the bibliography is empty.';
      return `${value.markdown}${value.truncated ? '\n[Bibliography truncated at 100 entries; narrow the query or tag.]' : ''}`;
    default:
      return 'Source ledger completed the request.';
  }
}

/**
 * Build the `source_ledger` tool over a store created by createSourceStore.
 * Pure host definition: no Harness imports, so it installs without dependencies.
 */
export function createSourceLedgerTool(store) {
  return {
    name: 'source_ledger',
    host: 'independent',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render(_args, value) {
        return [{ type: 'text', text: renderSourceLedgerResult(value) }];
      },
    },
    async execute(args) {
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('source_ledger requires an object with an action.');
      switch (args.action) {
        case 'list':
          return store.list(args.query, args.tag);
        case 'get':
          return store.get(args.id);
        case 'save':
          return store.save(args);
        case 'delete':
          return store.delete(args.id);
        case 'bibliography':
          return store.bibliography(args.query, args.tag);
        default:
          throw new Error('source_ledger action must be one of: list, get, save, delete, bibliography.');
      }
    },
    presentCall(args) {
      if (!args || typeof args !== 'object') return undefined;
      const titles = {
        list: 'Search saved sources',
        get: 'Read a saved source',
        save: 'Save a source',
        delete: 'Delete a saved source',
        bibliography: 'Build a bibliography',
      };
      return {
        card: 'generic',
        title: titles[args.action] ?? 'Source ledger',
        kind: args.action === 'list' || args.action === 'get' || args.action === 'bibliography' ? 'read' : 'other',
        rawInput: args,
      };
    },
  };
}
