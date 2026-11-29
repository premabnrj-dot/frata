// =============================================================================
// FILE: src/domains/content/json-bytes.ts — jsonBytes, the size of a value as the database measures its jsonb text
// (S7a·6, moved unchanged from themes/layer.ts's layerBytes). A stored menu is capped by it (content/kinds.ts) and so
// is a look's layer (themes/layer.ts re-exports it as layerBytes). Pure.
// =============================================================================

/** jsonb's text adds a space after every `:` and `,` (the database measures that text): counted here, at most once
 *  per comma or colon in the JSON (those inside strings too, so never under: impact review). */
export function jsonBytes(value: unknown): number {
  const json = JSON.stringify(value)
  let seps = 0
  for (let i = 0; i < json.length; i++) { const c = json.charCodeAt(i); if (c === 44 || c === 58) seps++ }
  return new TextEncoder().encode(json).length + seps
}
