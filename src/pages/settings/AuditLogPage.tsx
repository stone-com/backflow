import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { formatDateTime } from '../../lib/dates'
import type { AuditEntry, Profile } from '../../lib/types'
import { ErrorNote, Loading, PageHeader } from '../../components/ui'

const PAGE = 50
const HIDDEN_KEYS = new Set(['updated_at', 'updated_by', 'created_at', 'created_by'])

function changedFields(e: AuditEntry): string[] {
  if (!e.before || !e.after) return []
  return Object.keys(e.after).filter((k) => !HIDDEN_KEYS.has(k) && JSON.stringify(e.before![k]) !== JSON.stringify(e.after![k]))
}

function describe(e: AuditEntry): string {
  const row = e.after ?? e.before ?? {}
  const name = (row.name ?? row.serial_number ?? row.reading_key ?? '') as string
  const entity = e.entity.replace(/_/g, ' ')
  return `${e.action.replace('_', ' ')} ${entity}${name ? `: ${name}` : ''}`
}

export function AuditLogPage() {
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const q = useQuery({
    queryKey: ['audit', page],
    queryFn: async () => {
      const [log, people] = await Promise.all([
        supabase.from('audit_log').select('*').order('id', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1),
        supabase.from('profiles').select('id, name'),
      ])
      if (log.error) throw log.error
      if (people.error) throw people.error
      return { entries: log.data as AuditEntry[], names: new Map((people.data as Pick<Profile, 'id' | 'name'>[]).map((p) => [p.id, p.name])) }
    },
  })

  return (
    <div>
      <PageHeader title="Audit log" subtitle="Every change, who made it and when. Entries can't be edited or deleted." />
      {q.isLoading ? <Loading /> : <ErrorNote error={q.error} />}
      <ul className="card divide-y divide-slate-100 p-0">
        {q.data?.entries.map((e) => {
          const fields = changedFields(e)
          return (
            <li key={e.id} className="p-3">
              <button className="w-full text-left min-h-11" onClick={() => setOpen(open === e.id ? null : e.id)}>
                <div className="font-medium capitalize">{describe(e)}</div>
                <div className="text-sm text-slate-600">
                  {formatDateTime(e.created_at)} · {e.actor_id ? q.data.names.get(e.actor_id) ?? 'Unknown user' : 'System'}
                  {fields.length > 0 && ` · changed ${fields.join(', ')}`}
                </div>
              </button>
              {open === e.id && (
                <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                  <pre className="overflow-auto rounded bg-slate-100 p-2">{JSON.stringify(e.before, null, 2) ?? '—'}</pre>
                  <pre className="overflow-auto rounded bg-slate-100 p-2">{JSON.stringify(e.after, null, 2) ?? '—'}</pre>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <div className="mt-4 flex gap-2">
        <button className="btn-secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
        <button className="btn-secondary" disabled={(q.data?.entries.length ?? 0) < PAGE} onClick={() => setPage(page + 1)}>Older</button>
      </div>
    </div>
  )
}
