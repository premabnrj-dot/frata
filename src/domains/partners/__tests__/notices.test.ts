import { describe, expect, it } from 'vitest'
import { partnerNoticeTone, partnerNoticeWords, PARTNER_NOTICE_KINDS } from '../notices'

describe('partner notice words', () => {
  it('words every kind', () => {
    expect(partnerNoticeWords({ kind: 'approved', client: 'Vibe Clothing', detail: 'Added a new hero banner.' }))
      .toEqual({ title: 'Vibe Clothing approved your change', body: 'Added a new hero banner.' })
    expect(partnerNoticeWords({ kind: 'declined', client: 'Vibe Clothing', detail: 'Wrong colours.' }))
      .toEqual({ title: 'Vibe Clothing declined your change', body: 'Wrong colours.' })
    expect(partnerNoticeWords({ kind: 'ended', client: 'Vibe Clothing', detail: '' })).toEqual({ title: 'Vibe Clothing ended the engagement', body: '' })
    expect(partnerNoticeWords({ kind: 'assigned', client: 'Vibe Clothing', detail: '' }))
      .toEqual({ title: 'You were assigned to Vibe Clothing', body: 'You can now build and review for this client.' })
    expect(partnerNoticeWords({ kind: 'budget_raised', client: 'Vibe Clothing', detail: '2,500' }))
      .toEqual({ title: "Vibe Clothing's budget is now 2,500 credits", body: '' })
  })
  it('member_joined names the joined person and their role, to the owner (D·2)', () => {
    expect(partnerNoticeWords({ kind: 'member_joined', client: 'arjun@pixelthread.in', detail: 'lead' }))
      .toEqual({ title: 'arjun@pixelthread.in joined your team', body: "They're now a Lead on your team." })
    expect(partnerNoticeWords({ kind: 'member_joined', client: 'priya@pixelthread.in', detail: 'builder' }).body)
      .toBe("They're now a Builder on your team.")
  })
  it('only approved reads ok; every other kind, member_joined included, reads neutral', () => {
    for (const kind of PARTNER_NOTICE_KINDS) expect(partnerNoticeTone(kind)).toBe(kind === 'approved' ? 'ok' : 'neutral')
  })
})
