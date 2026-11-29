import { istDayKey } from '@/domains/time/day'
import { dayIN, dayMonthIN } from '@/lib/format-date'

/** "Today", "Yesterday", "26 Nov", or with the year when it isn't this year: a customer's last or first order. */
export function dayWords(iso: string, now: Date): string {
  const d = new Date(iso)
  const day = istDayKey(d), today = istDayKey(now), yesterday = istDayKey(new Date(now.getTime() - 86_400_000))
  if (day === today) return 'Today'
  if (day === yesterday) return 'Yesterday'
  return day.slice(0, 4) === today.slice(0, 4) ? dayMonthIN(d) : dayIN(d)
}
