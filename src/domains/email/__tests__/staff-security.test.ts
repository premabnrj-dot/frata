import { describe, expect, it } from 'vitest'
import { staffSecurityWords } from '../staff-security'

describe('staff security emails', () => {
  it('names who did what to whom, for every kind', () => {
    expect(staffSecurityWords({ kind: 'request_approved', about: 'ravi@frrata.com', by: 'asha@frrata.com', detail: null }))
      .toEqual({ subject: 'A new passkey was allowed for ravi@frrata.com', body: 'asha@frrata.com allowed a new passkey for ravi@frrata.com. They have 15 minutes to type the code, on the browser that asked.' })
    // Passkeys, simpler P2b: no call in any request email.
    for (const kind of ['partner_request_made', 'partner_request_approved', 'passkey_request_closed', 'request_approved'] as const) {
      expect(JSON.stringify(staffSecurityWords({ kind, about: 'a@p.in', by: 'o@p.in', detail: null }))).not.toMatch(/call|phone|read/i)
    }
    expect(staffSecurityWords({ kind: 'passkey_added', about: 'ravi@frrata.com', by: 'ravi@frrata.com', detail: "Ravi's phone" }).body).toContain('"Ravi\'s phone"')
    expect(staffSecurityWords({ kind: 'staff_removed', about: 'x@frrata.com', by: null, detail: null }).body).toMatch(/^Frrata removed x@frrata.com/)
    for (const kind of ['staff_added', 'staff_removed', 'request_approved', 'passkey_added', 'passkey_removed'] as const) {
      const w = staffSecurityWords({ kind, about: 'a@b.c', by: 'd@e.f', detail: 'n' })
      expect(w.subject.length).toBeGreaterThan(5)
      expect(w.body.length).toBeGreaterThan(5)
    }
  })
  it('passkeys off or on for everyone name the master admin (drizzle/0171)', () => {
    expect(staffSecurityWords({ kind: 'passkeys_off', about: 'asha@frrata.com', by: 'asha@frrata.com', detail: null }))
      .toEqual({ subject: 'Passkeys are off for all staff and partners', body: expect.stringMatching(/^asha@frrata.com turned passkeys off\. .*email code alone/) })
    expect(staffSecurityWords({ kind: 'passkeys_on', about: 'asha@frrata.com', by: null, detail: null }).body).toMatch(/^asha@frrata.com turned passkeys on\./)
  })
  it('a role change names the new role and that the stores stay (T1c)', () => {
    expect(staffSecurityWords({ kind: 'partner_role_changed', about: 'meera@pixelthread.in', by: 'ananya@pixelthread.in', detail: 'Builder' }))
      .toEqual({ subject: 'meera@pixelthread.in is now a Builder', body: 'ananya@pixelthread.in made meera@pixelthread.in a Builder. Their stores stay the same.' })
  })
  it('words the two store invitations (Settings › People), with a fallback for a missing sender or role', () => {
    expect(staffSecurityWords({ kind: 'store_invite', about: 'House Of Ayuda', by: 'prem@ayuda.in', detail: 'staff' }))
      .toEqual({ subject: 'prem@ayuda.in added you to House Of Ayuda', body: 'Sign in to join as Staff. This invitation expires in 14 days.' })
    expect(staffSecurityWords({ kind: 'store_invite', about: 'House Of Ayuda', by: null, detail: null }).body).toMatch(/as a member/)
    expect(staffSecurityWords({ kind: 'store_partner_invite', about: 'House Of Ayuda', by: 'prem@ayuda.in', detail: null }))
      .toEqual({ subject: 'House Of Ayuda wants you as its partner', body: 'prem@ayuda.in sent this invitation. It expires in 14 days.' })
  })
  it('words the four D·2 lifecycle mails, each to one person only', () => {
    expect(staffSecurityWords({ kind: 'application_approved', about: 'Pixelthread', by: null, detail: null }))
      .toEqual({ subject: 'Frrata approved your partner application', body: 'Sign in to set up your Studio.' })
    expect(staffSecurityWords({ kind: 'application_declined', about: 'Pixelthread', by: null, detail: 'Your work doesn’t yet show client sites you led end to end.' }).body)
      .toBe('Your work doesn’t yet show client sites you led end to end.')
    expect(staffSecurityWords({ kind: 'member_invited', about: 'Pixelthread', by: null, detail: 'lead' }))
      .toEqual({ subject: 'Pixelthread invited you to join as Lead', body: 'Sign in to join Pixelthread’s team.' })
    expect(staffSecurityWords({ kind: 'member_invited', about: 'Pixelthread', by: null, detail: 'builder' }).subject).toBe('Pixelthread invited you to join as Builder')
    expect(staffSecurityWords({ kind: 'member_removed', about: 'Pixelthread', by: null, detail: null }))
      .toEqual({ subject: 'Your access to Pixelthread ended', body: 'You can no longer sign in to its workspace.' })
  })
})
