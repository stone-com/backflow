import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { formatDate, todayIn } from '../../lib/dates'
import { appleMapsUrl, googleMapsUrl, isAppleDevice, windowLabel } from '../../lib/jobs'
import { hasCoords, StopsMap } from '../../components/StopsMap'
import type { Customer, Job, Profile, Site } from '../../lib/types'
import { ErrorNote, Field, Loading, PageHeader } from '../../components/ui'
import { JobStatusBadge, testProgress } from './JobsPage'
import { SiteAccess } from './JobPage'

type Stop = Job & {
  site: Site & { customer: Pick<Customer, 'id' | 'name' | 'phone'> }
  job_assemblies: { assembly_id: string; deleted_at: string | null; assembly: { assembly_type: string } | null }[]
  tests: { id: string; assembly_id: string; review_status: string; overall_result: string | null; deleted_at: string | null; amended_by_test_id: string | null }[]
}

/** Today's jobs in order, with access notes and one-tap navigation (spec M11, 6.1 step 1). */
export function TodayPage() {
  const { profile, organization, isOwner } = useAuth()
  const qc = useQueryClient()
  const [date, setDate] = useState(todayIn(organization?.timezone))
  const [testerId, setTesterId] = useState(profile!.id)

  const testers = useQuery({
    queryKey: ['testers'],
    enabled: isOwner,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('id, name, role').eq('active', true).is('deleted_at', null).order('name')
      if (error) throw error
      return data as Pick<Profile, 'id' | 'name' | 'role'>[]
    },
  })

  const q = useQuery({
    queryKey: ['today', testerId, date],
    queryFn: async () => {
      const { data, error } = await supabase.from('jobs')
        .select('*, site:sites(*, customer:customers(id, name, phone)), job_assemblies(assembly_id, deleted_at, assembly:assemblies(assembly_type)), tests(id, assembly_id, review_status, overall_result, deleted_at, amended_by_test_id)')
        .eq('assigned_tester_id', testerId).eq('scheduled_date', date).is('deleted_at', null).neq('status', 'cancelled')
        .order('stop_order', { ascending: true, nullsFirst: false }).order('window_start', { ascending: true, nullsFirst: false })
      if (error) throw error
      return data as unknown as Stop[]
    },
  })

  // Reorder: move one stop up or down, then number every stop 1..n.
  const move = useMutation({
    mutationFn: async ({ index, delta }: { index: number; delta: -1 | 1 }) => {
      const list = [...(q.data ?? [])]
      const [item] = list.splice(index, 1)
      list.splice(index + delta, 0, item)
      for (const [i, j] of list.entries()) {
        if (j.stop_order === i + 1) continue
        const { error } = await supabase.from('jobs').update({ stop_order: i + 1 }).eq('id', j.id)
        if (error) throw error
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['today', testerId, date] }),
  })

  const stops = q.data ?? []
  const isToday = date === todayIn(organization?.timezone)
  const canReorder = testerId === profile!.id || isOwner

  return (
    <div className="space-y-4">
      <PageHeader title={isToday ? 'Today' : formatDate(date)}
        subtitle={stops.length ? `${stops.length} stop${stops.length === 1 ? '' : 's'}` : undefined} />
      <section className="card grid gap-3 sm:grid-cols-2">
        <Field label="Day"><input className="input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        {isOwner && (
          <Field label="Tester">
            <select className="input" value={testerId} onChange={(e) => setTesterId(e.target.value)}>
              {testers.data?.map((t) => <option key={t.id} value={t.id}>{t.name}{t.id === profile!.id ? ' (me)' : ''}</option>)}
            </select>
          </Field>
        )}
      </section>
      <ErrorNote error={q.error ?? move.error} />
      {q.isLoading ? <Loading /> : stops.length === 0 ? (
        <section className="card text-slate-600">
          No jobs {isToday ? 'today' : 'on this day'}.{isOwner && <> Give a job a date and a tester on the <Link className="text-brand-700 underline" to="/jobs">Jobs</Link> page.</>}
        </section>
      ) : (
        <>
        <section className="card space-y-2">
          <StopsMap className="h-72" stops={stops.flatMap((s, i) => hasCoords(s.site)
            ? [{ id: s.id, lat: s.site.lat!, lng: s.site.lng!, number: i + 1, label: `${i + 1}. ${s.site.facility_name || s.site.street}, ${s.site.city ?? ''}` }] : [])} />
          {stops.some((s) => !hasCoords(s.site)) && (
            <p className="text-sm text-slate-600">Not on the map yet (address not located): {stops.map((s, i) => (hasCoords(s.site) ? null : `stop ${i + 1}`)).filter(Boolean).join(', ')}.</p>
          )}
        </section>
        <ol className="space-y-3">
          {stops.map((s, i) => {
            const p = testProgress(s)
            const types = s.job_assemblies.filter((a) => !a.deleted_at).map((a) => a.assembly?.assembly_type).filter(Boolean)
            return (
              <li key={s.id} className="card space-y-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-700 font-bold text-white">{i + 1}</span>
                  <Link to={`/jobs/${s.id}`} className="min-w-0 flex-1">
                    <span className="block text-lg font-semibold leading-tight">{s.site.facility_name || s.site.street}</span>
                    <span className="block text-slate-700">{s.site.facility_name ? `${s.site.street}, ` : ''}{s.site.city}</span>
                    <span className="block text-sm text-slate-600">
                      {[s.site.customer.name, windowLabel(s), types.length ? types.join(', ') : null].filter(Boolean).join(' · ')}
                    </span>
                  </Link>
                  <div className="flex flex-col items-end gap-1">
                    <JobStatusBadge status={s.status} />
                    {p.total > 0 && <span className="text-xs text-slate-600">{p.signed}/{p.total} tested</span>}
                  </div>
                </div>
                <SiteAccess site={s.site} />
                <div className="flex flex-wrap items-center gap-2">
                  <a className="btn-primary flex-1 sm:flex-none" href={googleMapsUrl(s.site)} target="_blank" rel="noreferrer">Navigate</a>
                  {isAppleDevice() && <a className="btn-secondary" href={appleMapsUrl(s.site)} target="_blank" rel="noreferrer">Apple Maps</a>}
                  <Link className="btn-secondary" to={`/jobs/${s.id}`}>Open</Link>
                  {canReorder && stops.length > 1 && (
                    <span className="ml-auto flex gap-1">
                      <button className="btn-secondary px-3" aria-label="Move up" disabled={i === 0 || move.isPending} onClick={() => move.mutate({ index: i, delta: -1 })}>↑</button>
                      <button className="btn-secondary px-3" aria-label="Move down" disabled={i === stops.length - 1 || move.isPending} onClick={() => move.mutate({ index: i, delta: 1 })}>↓</button>
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
        </>
      )}
    </div>
  )
}
