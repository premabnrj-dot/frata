import { DataTableRow, Td } from '@/components/data/data-table'
import { Section } from '@/components/layout/section'
import { Tag } from '@/components/ui/badge'
import { FieldError } from '@/components/ui/field-error'
import { msWords, type JobRow } from '@/domains/admin/speed-view'
import { speedNumber } from '@/domains/admin/speed-words'
import { formatCount } from '@/lib/format'
import type { DatabaseSpeed } from '@/lib/admin/speed'
import { CardTable, Figs } from './parts'

// Background (mockup § 4): the queue and the scheduled jobs.

export function BackgroundTab({ db, jobs, connected }: { db: DatabaseSpeed | null; jobs: JobRow[]; connected: boolean }) {
  if (!db) return <Section ariaLabel="Background"><FieldError message="We couldn’t read the queue. Reload in a minute." className="!text-sm" /></Section>
  const late = jobs.filter((j) => j.late).length
  const runs = connected ? jobs.reduce((a, j) => a + (j.runs ?? 0), 0) : null
  return (
    <div className="space-y-4">
      <Figs items={[
        { label: 'Oldest message waiting', value: db.outboxOldestS === null ? '0 min' : speedNumber(db.outboxOldestS, 's'), note: 'outbox' },
        { label: 'Webhooks waiting', value: formatCount(db.webhooksWaiting), note: 'to apply' },
        { label: 'Jobs late', value: connected ? formatCount(late) : '—', note: `of ${jobs.length}` },
        { label: 'Job runs', value: runs === null ? '—' : formatCount(runs), note: '24 hours' },
      ]} />
      <Section flush title="Scheduled jobs" action={<Tag>24 hours</Tag>} ariaLabel="Scheduled jobs">
        <CardTable label="Scheduled jobs" head={<><th scope="col">Job</th><th scope="col" className="!text-right">Runs</th><th scope="col" className="!text-right">Server p75</th><th scope="col" className="!text-right">Server p95</th><th scope="col" className="!text-right">Schedule</th></>}>
          {jobs.map((j) => (
            <DataTableRow key={j.path}>
              <Td cell="a" className="font-medium">{j.name}</Td>
              <Td cell="b" className="text-right font-num">{j.runs === null ? '—' : formatCount(j.runs)}</Td>
              <Td cell="hide" className="text-right font-num">{j.p75 === null ? '—' : msWords(j.p75)}</Td>
              <Td cell="hide" className="text-right font-num">{j.p95 === null ? '—' : msWords(j.p95)}</Td>
              <Td cell="d" className="text-right">{j.every}</Td>
            </DataTableRow>
          ))}
        </CardTable>
      </Section>
    </div>
  )
}
