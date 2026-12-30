# Source ledger

A local source and citation ledger for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). It gives DeepSeek a `source_ledger` tool to remember links you found, keep your own notes and tags beside them, and turn them into Markdown references later.

No API keys, network requests, build step, or npm dependencies. The ledger is a small JSON file on your computer, and the plugin never contacts a saved URL.

## What you can ask

- “Save this source: https://example.com/research — title ‘Example research’, notes ‘Key finding: …’, tags research and climate.”
- “List my sources tagged climate.”
- “Find my saved sources that mention pricing.”
- “Read the `example-com` source and show its citation.”
- “Make a bibliography from my sources tagged climate.”
- “Delete the `example-com` source.”

DeepSeek chooses the `source_ledger` tool from the request. It has five actions:

| Action | Required fields | Optional fields | Result |
| --- | --- | --- | --- |
| `save` | `url` | `title`, `notes`, `tags` | Adds a source, or updates the existing record whose canonical URL matches. Returns its id and Markdown citation. |
| `list` | — | `query`, `tag` | Source summaries, newest update first, with id, URL, tags, and a short notes preview. |
| `get` | `id` | — | Full record, notes, and a ready-to-use Markdown citation. |
| `delete` | `id` | — | Removes one record. |
| `bibliography` | — | `query`, `tag` | Sorted Markdown bullet list of citation links. |

### Saving and updating

`url` must be an absolute `http://` or `https://` URL of at most 2,048 characters. It is normalized so `https://EXAMPLE.com:443/page/#section` and `https://example.com/page` identify the same source: the hostname is lowercased, default ports disappear, fragments are dropped, and trailing slashes on non-root paths are removed. URLs with embedded usernames or passwords are refused. Other schemes, including `javascript:` and `file:`, are refused.

Saving an existing normalized URL updates that record rather than adding a duplicate. Fields omitted on an update keep their previous values:

- To keep the title, notes, or tags, omit that field.
- To replace the title, pass a new non-empty `title`.
- To clear notes, pass `notes: ""`.
- To clear tags, pass `tags: []`.

A new record without a title uses the hostname as its display title. Its id is generated from the title (or from the hostname for a non-Latin title); colliding ids get a numeric suffix such as `-2`. Ids are stable and are returned by `save` and `list`.

Notes may contain up to 8,000 characters and are shown only by `get`; `list` shows a collapsed preview capped at 140 characters. Titles are at most 200 characters and are collapsed to one line. Up to 12 tags of up to 32 characters each are accepted; tags are trimmed, lowercased, and deduplicated. `query` is case-insensitive, accepts up to 200 characters, and searches id, title, URL, notes, and tags. `tag` keeps only records carrying that exact tag (a leading `#` is ignored).

### Citations and bibliography

`get` returns a Markdown link of the form `[Title](<https://example.com/page>)`. `bibliography` joins the same kind of links with `- ` bullets, sorted case-insensitively by title. It is a link-style reference list—not APA, MLA, BibTeX, or an automatically retrieved publisher citation. The plugin stores only metadata you supply, so include authors, dates, or a preferred citation in `notes` if you need them.

`list` and `bibliography` show at most 100 matching records and tell you when the result was truncated. Narrow the query or tag to see the rest.

## Where the ledger is stored

- Windows: `%USERPROFILE%\.dsh\plugin-data\source-ledger\sources.json`
- macOS / Linux: `~/.dsh/plugin-data/source-ledger/sources.json`

If `DSH_HOME` is set, its `plugin-data/source-ledger` folder is used instead. The plain JSON has a top-level `version` of `1` and a `sources` array. A missing file is an empty ledger; malformed JSON produces a clear error and is never silently overwritten. Each save validates input and atomically replaces the file. If you edit it by hand, stop Harness first so an in-memory save cannot overwrite your edits.

An advanced configuration can override the directory with an absolute row `config.directory` value after installation. `DSH_SOURCE_LEDGER_DIR` is also honored when no config directory is given. Most people never need either.

## Privacy and limits

- The plugin makes no network requests and sends no telemetry. It stores exactly the URL, title, notes, and tags you supply. It does not retrieve a page title, verify that a URL is live, check whether content changed, or archive a copy of the page.
- When DeepSeek calls `list`, `get`, `save`, or `bibliography`, the relevant ledger data enters that session's tool result and is processed by your configured model like any other context. Do not record secrets or sensitive links you would not share with your model provider.
- Deleting a source is permanent. Back up `sources.json` first if it matters.
- Turning the plugin off removes the tool but keeps `sources.json`; re-enabling it restores access. Uninstalling the bundle likewise leaves the data for you to keep or delete.

## Install

The bundle is a single Host-only package. It needs DeepSeek Harness `0.3.0-rc.4` or a compatible release in the `^0.3.0-rc.4` range, declared through `engines.dsh`.

1. Clone this repository or download its source into a folder.
2. In Harness, open **Plugins → Add plugin** and choose the folder containing this README and `package.json`.
3. Enable the inserted **Source ledger** row if needed. A new session picks up the `source_ledger` tool.

From a checkout, the folder to add is the repository root. There is no install script and no dependency to install.

The bundle inserts this row through `cordis.patch.yml`:

```yaml
- insert:
    - id: source-ledger
      name: '@awaysay12-hue/dsh-source-ledger'
      config: {}
```

The package is distributed as source through GitHub; it has not been published to npm. The scoped name is its unique package identity.

## Development and tests

Requires Node.js 20 or newer (tested with Node 26). No dependencies.

```sh
node --test
node --check index.js
```

Tests use Node's built-in test runner and a temporary ledger directory; they never touch a real library. They cover URL normalization and refusal cases, deduplication and partial updates, note clearing, tag filtering, search, citation escaping, bibliography ordering, validation, corrupt-file protection, and deletion.

## How it works

- `index.js` is the Host entry. It injects the `tools` service, creates the file-backed store, and registers one tool inside `ctx.effect`.
- `lib/store.js` validates input, canonicalizes URLs, reads/writes `sources.json`, and implements list/get/save/delete/bibliography.
- `lib/tool.js` defines the model-facing schema, action dispatch, and text rendering. It uses no Harness imports, which is why the bundle has zero dependencies.
- `cordis.patch.yml` inserts the Host row; `locale/en.json` supplies Plugin Manager display metadata; `icon.svg` is original artwork.

The code follows the installed DSH 0.3.0-rc.4 plugin contract: a Host-only bundle, local file persistence, tool-specific guidance inside the tool definition, and no custom session event types. See [LICENSE](LICENSE) for the MIT license covering this original code and artwork.
