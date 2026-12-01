import { DataTableRow, Td } from '@/components/data/data-table'
import { Section } from '@/components/layout/section'
import { Tag } from '@/components/ui/badge'
import { NoMatch } from '@/components/ui/empty'
import { meanWords, newConnections, statementName } from '@/domains/admin/speed-view'
import { formatCount } from '@/lib/format'
import { dayMonthIN } from '@/lib/format-date'
import type { DatabaseSpeed } from '@/lib/admin/speed'
import { CardTable, Figs, ReadFailed } from './parts'

// Database (mockup § 3): four figures, then the statements by total time.

const pct = (v: number | null, digits = 0) => v === null ? '—' : `${v.toFixed(digits).replace(/\.0+$/, '')} %`

export function DatabaseTab({ db, foreignKeys }: { db: DatabaseSpeed | null; foreignKeys: number | null }) {
  if (!db) return <ReadFailed what="the database" />
  const open = db.connections.reduce((a, c) => a + c.open, 0)
  const conns = newConnections(db.sinceReset.statements)
  const since = db.sinceReset.at ? dayMonthIN(new Date(db.sinceReset.at)) : null
  return (
    <div className="space-y-4">
      <Figs items={[
        { label: 'Connections', value: `${open} / ${db.maxConnections}`, note: 'now' },
        { label: 'New connections', value: conns === null ? '—' : formatCount(conns), note: since ? `since ${since}` : 'since the last reset' },
        { label: 'Cache hit', value: pct(db.cacheHit), note: `index ${pct(db.indexHit, 2)}` },
        { label: 'Foreign keys without an index', value: foreignKeys === null ? '—' : formatCount(foreignKeys), note: 'public tables' },
      ]} />
      <Section flush title="Statements by total time" action={<Tag>{since ? `since ${since}` : 'since the last reset'}</Tag>} ariaLabel="Statements">
        {db.sinceReset.statements.length ? null : <div className="p-4"><NoMatch title="No statements yet" /></div>}
        <CardTable label="Statements by total time" head={<><th scope="col">Statement</th><th scope="col" className="!text-right">Calls</th><th scope="col" className="!text-right">Mean</th><th scope="col" className="!text-right">Max</th><th scope="col" className="!text-right">Role</th></>}>
          {db.sinceReset.statements.slice(0, 10).map((s) => (
            <DataTableRow key={`${s.role}:${s.id}`}>
              <Td cell="a" className="font-medium [overflow-wrap:anywhere]">{statementName(s)}</Td>
              <Td cell="b" className="text-right font-num">{formatCount(s.calls)}</Td>
              <Td cell="hide" className="text-right font-num">{meanWords(s.meanMs)}</Td>
              <Td cell="hide" className="text-right font-num">{Math.round(s.maxMs).toLocaleString('en-IN')} ms</Td>
              <Td cell="d" className="text-right"><Tag>{s.role}</Tag></Td>
            </DataTableRow>
          ))}
        </CardTable>
      </Section>
    </div>
  )
}
