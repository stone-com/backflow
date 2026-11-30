import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { addressLine, blankToNull, monthName } from '../../lib/format'
import type { Assembly, Customer, Purveyor, Site } from '../../lib/types'
import { requestGeocode } from '../../lib/geocode'
import { ErrorNote, Field, Loading, PageHeader, SavedNote, Toggle } from '../../components/ui'
import { SelectField, TextArea, TextField } from '../../components/form'
import { useDraft } from '../../lib/useDraft'
import { JOB_TYPE_LABELS, whenLabel } from '../../lib/jobs'
import type { Job } from '../../lib/types'
import { JobStatusBadge } from '../jobs/JobsPage'

type SiteDraft = Omit<Site, 'id' | 'organization_id' | 'customer_id' | 'created_at' | 'deleted_at' | 'geocode_status'>

const EMPTY: SiteDraft = {
  facility_name: null, street: '', city: null, state: 'WA', zip: null, lat: null, lng: null, site_class: 'residential',
  purveyor_id: null, purveyor_account_number: null, pws_id_override: null, meter_numbers: null,
  contact_name: null, contact_phone: null, contact_email: null, access_notes: null, gate_code: null,
  hazard_warnings: null, confined_space: false, preferred_time_window: null, notes: null,
}

export function SitePage() {
  const { id, customerId } = useParams()
  const isNew = !id
  const q = useQuery({
    queryKey: ['site', id ?? `new-${customerId}`],
    queryFn: async () => {
      const purveyors = await supabase.from('purveyors').select('id, name').is('deleted_at', null).order('name')
      if (purveyors.error) throw purveyors.error
      if (isNew) {
        const c = await supabase.from('customers').select('*').eq('id', customerId!).maybeSingle()
        if (c.error) throw c.error
        return { site: null, customer: c.data as Customer | null, assemblies: [] as Assembly[], purveyors: purveyors.data as Pick<Purveyor, 'id' | 'name'>[] }
      }
      const s = await supabase.from('sites').select('*, customer:customers(*)').eq('id', id!).maybeSingle()
      if (s.error) throw s.error
      const a = await supabase.from('assemblies').select('*').eq('site_id', id!).is('deleted_at', null)
        .order('status').order('assembly_type')
      if (a.error) throw a.error
      const site = s.data as (Site & { customer: Customer }) | null
      return { site, customer: site?.customer ?? null, assemblies: a.data as Assembly[], purveyors: purveyors.data as Pick<Purveyor, 'id' | 'name'>[] }
    },
  })
  if (q.isLoading) return <Loading />
  if (!q.data?.customer || (!isNew && !q.data.site)) return <ErrorNote error={q.error ?? 'Site not found.'} />
  const { site, customer, assemblies, purveyors } = q.data
  return (
    <div className="space-y-6">
      <PageHeader title={site ? (site.facility_name || site.street) : 'New site'}
        subtitle={<Link to={`/customers/${customer.id}`} className="text-brand-700 underline">{customer.name}</Link>} />
      {site && <AssembliesList site={site} assemblies={assemblies} />}
      {site && <SiteJobs siteId={site.id} />}
      <SiteForm key={site?.id ?? 'new'} site={site} customer={customer} purveyors={purveyors} />
    </div>
  )
}

function AssembliesList({ site, assemblies }: { site: Site; assemblies: Assembly[] }) {
  const active = assemblies.filter((a) => a.status === 'active')
  const past = assemblies.filter((a) => a.status !== 'active')
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Assemblies</h2>
        <Link to={`/sites/${site.id}/assemblies/new`} className="btn-secondary">Add assembly</Link>
      </div>
      {active.length === 0 && <p className="text-slate-600">No active assemblies at this site.</p>}
      <ul className="divide-y divide-slate-100">
        {[...active, ...past].map((a) => (
          <li key={a.id}>
            <Link to={`/assemblies/${a.id}`} className={`flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 hover:bg-slate-50 ${a.status !== 'active' ? 'opacity-60' : ''}`}>
              <span>
                <span className="block font-medium">{a.assembly_type} · {[a.manufacturer, a.model].filter(Boolean).join(' ') || 'Make unknown'}{a.size ? ` · ${a.size}"` : ''}</span>
                <span className="block text-sm text-slate-600">
                  {[a.serial_number ? `SN ${a.serial_number}` : 'No serial', a.location, a.service_month ? `Tested in ${monthName(a.service_month)}` : null].filter(Boolean).join(' · ')}
                </span>
              </span>
              {a.status !== 'active' && <span className="badge bg-slate-200 capitalize text-slate-700">{a.status}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function SiteJobs({ siteId }: { siteId: string }) {
  const { isOwner } = useAuth()
  const q = useQuery({
    queryKey: ['site-jobs', siteId],
    queryFn: async () => {
      const { data, error } = await supabase.from('jobs').select('*, tester:profiles(name)').eq('site_id', siteId).is('deleted_at', null)
        .order('created_at', { ascending: false }).limit(20)
      if (error) throw error
      return data as (Job & { tester: { name: string } | null })[]
    },
  })
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Jobs</h2>
        {isOwner && <Link to={`/jobs/new?site=${siteId}`} className="btn-secondary">New job</Link>}
      </div>
      <ErrorNote error={q.error} />
      {q.data?.length === 0 && <p className="text-slate-600">No jobs at this site yet.</p>}
      <ul className="divide-y divide-slate-100">
        {q.data?.map((j) => (
          <li key={j.id}>
            <Link to={`/jobs/${j.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 hover:bg-slate-50">
              <span>
                <span className="block font-medium">#{j.job_number} · {JOB_TYPE_LABELS[j.job_type] ?? j.job_type}</span>
                <span className="block text-sm text-slate-600">{[whenLabel(j), j.tester?.name].filter(Boolean).join(' · ')}</span>
              </span>
              <JobStatusBadge status={j.status} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function SiteForm({ site, customer, purveyors }: { site: Site | null; customer: Customer; purveyors: Pick<Purveyor, 'id' | 'name'>[] }) {
  const { isOwner, organization } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { draft, set } = useDraft<SiteDraft>(site ? { ...EMPTY, ...site } : {
    ...EMPTY,
    // a new site often is the billing address
    street: customer.billing_street ?? '', city: customer.billing_city, state: customer.billing_state ?? 'WA', zip: customer.billing_zip,
    site_class: customer.type === 'business' ? 'commercial' : 'residential',
  })
  const [saved, setSaved] = useState(false)
  const [manualPin, setManualPin] = useState(site?.geocode_status === 'manual')

  const save = useMutation({
    mutationFn: async () => {
      const row: Record<string, unknown> = blankToNull({ ...draft })
      if (!row.street) throw new Error('Street address is required.')
      if (manualPin) {
        if (row.lat == null || row.lng == null) throw new Error('Enter both latitude and longitude, or turn off the manual pin.')
        row.geocode_status = 'manual'
      } else if (!site || site.geocode_status === 'manual') {
        delete row.lat; delete row.lng
        row.geocode_status = 'pending'
      } else {
        delete row.lat; delete row.lng // the database re-queues geocoding when the address changes
      }
      let siteId = site?.id
      if (site) {
        const { error } = await supabase.from('sites').update(row).eq('id', site.id)
        if (error) throw error
      } else {
        const { data, error } = await supabase.from('sites')
          .insert({ ...row, organization_id: organization!.id, customer_id: customer.id }).select('id').single()
        if (error) throw error
        siteId = data.id
      }
      if (!manualPin) {
        const { data } = await supabase.from('sites').select('geocode_status').eq('id', siteId!).single()
        if (data?.geocode_status === 'pending') void requestGeocode(siteId!)
      }
      return siteId!
    },
    onSuccess: (siteId) => {
      qc.invalidateQueries({ queryKey: ['site', siteId] }); qc.invalidateQueries({ queryKey: ['customer', customer.id] })
      if (!site) navigate(`/sites/${siteId}/assemblies/new`, { replace: true })
      else { setSaved(true); setTimeout(() => setSaved(false), 2500) }
    },
  })

  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('sites').update({ deleted_at: new Date().toISOString() }).eq('id', site!.id)
      if (error) throw error
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['customer', customer.id] }); navigate(`/customers/${customer.id}`) },
  })

  const p = { draft, set }
  const geocodeText = !site ? null
    : site.geocode_status === 'ok' ? `Located on the map (${site.lat?.toFixed(5)}, ${site.lng?.toFixed(5)})`
    : site.geocode_status === 'manual' ? 'Pin set by hand'
    : site.geocode_status === 'failed' ? "Couldn't find this address on the map. Check it, or set the pin by hand."
    : 'Waiting to be located on the map'

  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <fieldset disabled={!isOwner} className="space-y-6">
        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">Service address</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField {...p} k="facility_name" label="Facility name" hint="Optional, e.g. a business or building name." />
            <SelectField {...p} k="site_class" label="Commercial or residential"
              options={[{ value: 'residential', label: 'Residential' }, { value: 'commercial', label: 'Commercial' }]} />
            <TextField {...p} k="street" label="Street" required />
            <TextField {...p} k="city" label="City" />
            <TextField {...p} k="state" label="State" />
            <TextField {...p} k="zip" label="ZIP" inputMode="numeric" />
          </div>
          {geocodeText && <p className="text-sm text-slate-600">{geocodeText}</p>}
          <Toggle label="Set the map pin by hand" checked={manualPin} onChange={setManualPin} />
          {manualPin && (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField {...p} k="lat" label="Latitude" type="number" inputMode="decimal" />
              <TextField {...p} k="lng" label="Longitude" type="number" inputMode="decimal" />
            </div>
          )}
        </section>

        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">Water purveyor</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField {...p} k="purveyor_id" label="Purveyor" allowEmpty="Not set" options={purveyors.map((x) => ({ value: x.id, label: x.name }))} />
            <TextField {...p} k="purveyor_account_number" label="Purveyor account / file #" />
            <TextField {...p} k="meter_numbers" label="Meter #" hint="Separate several with commas." />
            <TextField {...p} k="pws_id_override" label="PWS ID (if different from the purveyor's)" />
          </div>
        </section>

        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">On-site contact and access</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField {...p} k="contact_name" label="Site contact" hint="If different from the customer." />
            <TextField {...p} k="contact_phone" label="Phone" type="tel" inputMode="tel" />
            <TextField {...p} k="contact_email" label="Email" type="email" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField {...p} k="gate_code" label="Gate code" />
            <TextField {...p} k="preferred_time_window" label="Preferred time" placeholder="e.g. mornings, call ahead" />
          </div>
          <TextArea {...p} k="access_notes" label="Access notes" hint="Where to park, how to get to the assemblies." />
          <TextField {...p} k="hazard_warnings" label="Warnings" placeholder="e.g. dog in yard" />
          <Toggle label="Confined space" checked={draft.confined_space} onChange={(v) => set('confined_space', v)} />
          <TextArea {...p} k="notes" label="Notes" />
        </section>
      </fieldset>

      <ErrorNote error={save.error ?? remove.error} />
      {isOwner && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50/95 py-3">
          <button className="btn-primary" disabled={save.isPending}>{site ? 'Save' : 'Create site'}</button>
          <SavedNote show={saved} />
          {site && <button type="button" className="btn-secondary ml-auto" disabled={remove.isPending}
            onClick={() => { if (window.confirm(`Delete ${addressLine(site)}? Its records are hidden, not erased.`)) remove.mutate() }}>Delete</button>}
        </div>
      )}
      {!isOwner && <Field label=""><span className="text-sm text-slate-500">Only the owner can change site details.</span></Field>}
    </form>
  )
}
