// Studio's entry state 1b: the passkey checks a sign-in needs, in order (owner 2026-11-23): the page's lines. Since
// passkeys, simpler P1 one staff passkey prompt makes both (ConfirmPasskeys); the two lines stay, as drawn (screen 14).
export const STUDIO_CHECKS = [
  { key: 'staff', line: 'Staff passkey', button: 'Confirm staff passkey', done: 'Staff passkey confirmed.', endpoint: '/admin/passkey' },
  { key: 'partner', line: 'Partner passkey', button: 'Confirm partner passkey', done: 'Partner passkey confirmed.', endpoint: '/partner/passkey' },
] as const
export type StudioCheck = (typeof STUDIO_CHECKS)[number]['key']
