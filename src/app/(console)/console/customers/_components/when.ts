import { dayMonthIN, dayIN } from '@/lib/format-date'

const IST_MS = 330 * 60_000
const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10)

/** "Today", "Yesterday", "26 Nov", or with the year when it isn't this year: a customer's last or first order. */
export function dayWords(iso: string, now: Date): string {
  const d = new Date(iso)
  const day = istDay(d), today = istDay(now), yesterday = istDay(new Date(now.getTime() - 86_400_000))
  if (day === today) return 'Today'
  if (day === yesterday) return 'Yesterday'
  return day.slice(0, 4) === today.slice(0, 4) ? dayMonthIN(d) : dayIN(d)
}
