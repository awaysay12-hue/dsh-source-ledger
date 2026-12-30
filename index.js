/**
 * Source ledger — a local source and citation ledger for DeepSeek Harness.
 *
 * Registers one Host tool, `source_ledger`, backed by local JSON. No network
 * requests, no credentials, no build step.
 */
import { createSourceStore } from './lib/store.js';
import { createSourceLedgerTool } from './lib/tool.js';

export const name = 'source-ledger';
export const inject = ['tools'];

/**
 * Activate the bundle.
 * @param {object} ctx - Cordis context with the tools service.
 * @param {{ directory?: string }} [config] - optional ledger directory override.
 */
export function apply(ctx, config = {}) {
  const directory = config && typeof config.directory === 'string' && config.directory.trim()
    ? config.directory.trim()
    : undefined;
  const store = createSourceStore({ directory });
  ctx.effect(() => ctx.tools.register(createSourceLedgerTool(store)));
}

export { createSourceStore, createSourceLedgerTool };
