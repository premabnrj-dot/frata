// =============================================================================
// FILE: src/domains/studio/preview-words.ts — THE PREVIEW CARD'S WORDS (V2a 1·10). Its own file so no page's first load takes
// them with words.ts (a module's unused object still ships in the chunk that holds it). Pure.
// =============================================================================

/** The preview card's words (V2a 1·10; workbench mockup screen 1 `.cbar` and Versions): a chip is a status, never a
 *  sentence. A build that did not finish says so with its action, as a limit does (the chat's StopCard). */
export const PREVIEW_WORDS = {
  tag: 'Preview',
  open: 'Open preview in a new tab',
  chip: { queued: 'Queued', building: 'Building · about 1–2 min', failed: 'Build failed', stale: 'No answer', canceled: 'Build cancelled', not_set_up: 'Not set up yet' },
  checks: { passed: 'Passed', fix: 'To fix' },
  checksRow: 'Checks on the preview',
  stop: {
    failed: { title: 'The preview didn’t build', action: 'Try again' },
    stale: { title: 'The preview is taking too long', action: 'Try again' },
    canceled: { title: 'The build was cancelled', action: 'Try again' },
    kept: 'The last preview is kept.',
  },
} as const
