// =============================================================================
// FILE: src/domains/studio/screen-keys.ts — the Studio screen's `?` list (mockup 2026-12-02). Its own file so the list
// loads with the key sheet, never with the screen's first paint (the page's script pin). Pure.
// =============================================================================

/** The `?` list on this screen (Code is hidden, so 1, 3 and 4 open the panel's three tabs). */
export const SCREEN_KEYS: readonly { key: string; label: string }[] = [
  { key: '[', label: 'Show or hide the chat' },
  { key: ']', label: 'Show or hide design, checks and versions' },
  { key: '\\', label: 'Show only the preview' },
  { key: 'F6', label: 'Go to the next panel' },
  { key: 'Shift+F6', label: 'Go to the previous panel' },
  { key: '1, 3, 4', label: 'Open Design, Checks or Versions' },
  { key: '?', label: 'Show shortcuts' },
]
