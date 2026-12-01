/** The store the page in front of the person was drawn for: the shell's `data-tenant` (AppShell, drawn by the server with
 *  the page; a store switch or a refresh redraws both, and empties the browser's kept pages). A whole-form save sends it
 *  as `store` and asMember refuses a mismatch (security review 2026-11-29 M3, 2026-11-30 MED-1). '' with no shell, which
 *  asMember refuses too. A form whose page hands it the tenant id (Settings sections, the product editor) sends that. */
export const drawnStore = (): string =>
  (typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-shell][data-tenant]'))?.dataset.tenant ?? ''
