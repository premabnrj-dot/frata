// =============================================================================
// FILE: src/domains/studio/preview-words.ts — THE PREVIEW CARD'S WORDS (V2a 1·10; words and design review 2026-12-01). Its own
// file so no page's first load takes them with words.ts (a module's unused object still ships in the chunk that holds it).
// The check rows' words (CHECK_WORDS) are used on the server only (src/domains/sites/preview.ts): the browser gets the
// sentences, never a code. Pure.
// =============================================================================

/** The preview card's words (workbench mockup screen 1 `.cbar`, Checks and Versions): a chip is a status, never a
 *  sentence. A build that did not finish says what happened and the next step on the chat's StopCard. */
export const PREVIEW_WORDS = {
  tag: 'Preview',
  open: 'Open preview in a new tab',
  /** The bar's one chip while a build is queued or running (grey, no time: the mockup's). */
  building: 'Building',
  notSetUp: 'Not set up yet',
  /** Versions rows for builds that did not finish (the bar draws none: the stop card says it). */
  row: { failed: 'Build failed', stale: 'Taking too long', canceled: 'Build cancelled', earlier: 'Earlier' },
  checksOn: 'Checks on',
  passed: 'Passed',
  /** "4 passed": the passed checks folded into one line (Studio screen mockup 2026-12-02). */
  passedCount: 'passed',
  /** Fills the chat box with the check, never sends (owner call 7, 2026-12-02). */
  askFix: 'Ask the agent to fix',
  toFix: 'to fix',
  fix: 'To fix',
  stop: {
    failed: 'We couldn’t build the preview.',
    stale: 'We didn’t hear back from this build.',
    canceled: 'The build stopped before it finished.',
    action: 'Build again',
    kept: 'Your last preview is still up.',
    /** Why a build stopped, the stop card's line (Studio pilot 2026-12-04; stopReason in src/domains/sites/preview.ts
     *  maps the stored code). A code with no words here says nothing more than the title. */
    why: {
      noChanges: 'Nothing changed since the last preview.',
      noArchive: 'The site wasn’t packaged in time. Build again.',
      pathPolicy: 'A change touched files Studio can’t change.',
      build: 'We couldn’t build this version.',
    },
  },
  /** Said through the shell's polite region when the build moves (design review finding 1). */
  said: { building: 'Building the preview', ready: 'Preview ready' },
} as const

/** One check row's name and its line (the gate's codes, src/domains/sites/gate.ts, in words). */
export const CHECK_WORDS = {
  host: 'Preview address',
  answers: 'Pages open',
  linked: 'Links to a product and a collection',
  own_scripts: 'Scripts from this site only',
  first_load: 'Phone speed',
  no_cost: 'No cost fields',
  no_key: 'No store keys',
  hidden: 'Hidden from search',
  passes: 'passes',
  page: { home: 'Home', product: 'Product', collection: 'Collection', robots: 'robots.txt', scripts: 'Scripts' },
  notOurs: 'Not this site’s address',
  noAnswer: 'no answer',
  /** A page that answered 401 or 403: the preview asks for a sign-in (protection on), said without its number. */
  locked: 'asks for a sign-in',
  noLink: 'No product link on Home',
  elsewhere: 'from elsewhere',
  firstLoad: 'kB first load',
  limit: 'The limit is',
  unread: 'scripts didn’t load',
  foundOn: 'Found on',
  notHidden: 'Shown on',
} as const
