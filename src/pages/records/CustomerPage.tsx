import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { addressLine, blankToNull, CUSTOMER_TYPE_LABELS } from '../../lib/format'
import type { Customer, Site } from '../../lib/types'
import { ErrorNote, Field, Loading, PageHeader, SavedNote, Toggle } from '../../components/ui'
import { SelectField, TextArea, TextField } from '../../components/form'
import { useDraft } from '../../lib/useDraft'

type CustomerDraft = Omit<Customer, 'id' | 'organization_id' | 'created_at' | 'deleted_at'>

const EMPTY: CustomerDraft = {
  name: '', type: 'residential_owner', contact_name: null, phone: null, phone_alt: null, email: null, email_alt: null,
  billing_street: null, billing_city: null, billing_state: 'WA', billing_zip: null,
  mailing_street: null, mailing_city: null, mailing_state: null, mailing_zip: null,
  auto_renew_annual_service: false, consolidated_billing: false, preferred_contact_method: null,
  reminder_opt_out_email: false, reminder_opt_out_sms: false, legacy_id: null, notes: null,
}

export function CustomerPage() {
  const { id } = useParams()
  const isNew = !id || id === 'new'
  const q = useQuery({
    queryKey: ['customer', id],
    enabled: !isNew,
    queryFn: async () => {
      const [c, s] = await Promise.all([
        supabase.from('customers').select('*').eq('id', id!).maybeSingle(),
        supabase.from('sites').select('*, assemblies(id, status, deleted_at)').eq('customer_id', id!).is('deleted_at', null).order('street'),
      ])
      if (c.error) throw c.error
      if (s.error) throw s.error
      return { customer: c.data as Customer | null, sites: s.data as (Site & { assemblies: { id: string; status: string; deleted_at: string | null }[] })[] }
    },
  })
  if (!isNew && q.isLoading) return <Loading />
  if (!isNew && !q.data?.customer) return <ErrorNote error={q.error ?? 'Customer not found.'} />
  const customer = q.data?.customer ?? null
  return (
    <div className="space-y-6">
      <PageHeader title={customer?.name ?? 'New customer'} subtitle={<Link to="/customers" className="text-brand-700 underline">All customers</Link>} />
      {customer && <SitesList customer={customer} sites={q.data!.sites} />}
      <CustomerForm key={customer?.id ?? 'new'} customer={customer} />
    </div>
  )
}

function SitesList({ customer, sites }: { customer: Customer; sites: (Site & { assemblies: { id: string; status: string; deleted_at: string | null }[] })[] }) {
  const { isOwner } = useAuth()
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Sites</h2>
        {isOwner && <Link to={`/customers/${customer.id}/sites/new`} className="btn-secondary">Add site</Link>}
      </div>
      {sites.length === 0 && <p className="text-slate-600">No sites yet.</p>}
      <ul className="divide-y divide-slate-100">
        {sites.map((s) => {
          const active = s.assemblies.filter((a) => a.status === 'active' && !a.deleted_at).length
          return (
            <li key={s.id}>
              <Link to={`/sites/${s.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 hover:bg-slate-50">
                <span>
                  <span className="block font-medium">{s.facility_name ? `${s.facility_name} · ` : ''}{addressLine(s)}</span>
                  <span className="block text-sm text-slate-600">{active} assembl{active === 1 ? 'y' : 'ies'}</span>
                </span>
                <span className={`badge ${s.site_class === 'commercial' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}`}>
                  {s.site_class === 'commercial' ? 'Commercial' : 'Residential'}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function CustomerForm({ customer }: { customer: Customer | null }) {
  const { isOwner, organization } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { draft, set } = useDraft<CustomerDraft>(customer ? { ...EMPTY, ...customer } : EMPTY)
  const [saved, setSaved] = useState(false)
  const [showMailing, setShowMailing] = useState(Boolean(customer?.mailing_street))

  const save = useMutation({
    mutationFn: async () => {
      const row = blankToNull({ ...draft })
      if (!row.name) throw new Error('Name is required.')
      if (customer) {
        const { error } = await supabase.from('customers').update(row).eq('id', customer.id)
        if (error) throw error
        return customer.id
      }
      const { data, error } = await supabase.from('customers').insert({ ...row, organization_id: organization!.id }).select('id').single()
      if (error) throw error
      return data.id as string
    },
    onSuccess: (newId) => {
      qc.invalidateQueries({ queryKey: ['customer', newId] }); qc.invalidateQueries({ queryKey: ['customers'] })
      if (!customer) navigate(`/customers/${newId}/sites/new`, { replace: true })
      else { setSaved(true); setTimeout(() => setSaved(false), 2500) }
    },
  })

  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('customers').update({ deleted_at: new Date().toISOString() }).eq('id', customer!.id)
      if (error) throw error
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['customers'] }); navigate('/customers') },
  })

  const p = { draft, set }
  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <fieldset disabled={!isOwner} className="space-y-6">
        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">Customer</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField {...p} k="name" label="Name" required />
            <SelectField {...p} k="type" label="Type" options={Object.entries(CUSTOMER_TYPE_LABELS).map(([value, label]) => ({ value, label }))} />
            <TextField {...p} k="contact_name" label="Contact person" hint="If different from the name, e.g. a property manager." />
            <SelectField {...p} k="preferred_contact_method" label="Preferred contact" allowEmpty="No preference"
              options={[{ value: 'email', label: 'Email' }, { value: 'phone', label: 'Phone call' }, { value: 'text', label: 'Text' }, { value: 'mail', label: 'Mail' }]} />
            <TextField {...p} k="phone" label="Phone" type="tel" inputMode="tel" />
            <TextField {...p} k="phone_alt" label="Other phone" type="tel" inputMode="tel" />
            <TextField {...p} k="email" label="Email" type="email" />
            <TextField {...p} k="email_alt" label="Other email" type="email" />
          </div>
        </section>

        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">Billing</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField {...p} k="billing_street" label="Billing street" />
            <TextField {...p} k="billing_city" label="City" />
            <TextField {...p} k="billing_state" label="State" />
            <TextField {...p} k="billing_zip" label="ZIP" inputMode="numeric" />
          </div>
          {showMailing ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField {...p} k="mailing_street" label="Mailing street" />
              <TextField {...p} k="mailing_city" label="City" />
              <TextField {...p} k="mailing_state" label="State" />
              <TextField {...p} k="mailing_zip" label="ZIP" inputMode="numeric" />
            </div>
          ) : (
            <button type="button" className="text-sm text-brand-700 underline" onClick={() => setShowMailing(true)}>Add a separate mailing address</button>
          )}
          <Toggle label="Auto: come out every year and send the bill without asking" checked={draft.auto_renew_annual_service}
            onChange={(v) => set('auto_renew_annual_service', v)} />
          <Toggle label="One consolidated invoice for all sites (property managers, HOAs)" checked={draft.consolidated_billing}
            onChange={(v) => set('consolidated_billing', v)} />
        </section>

        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">Reminders and notes</h2>
          <Toggle label="No reminder emails" checked={draft.reminder_opt_out_email} onChange={(v) => set('reminder_opt_out_email', v)} />
          <Toggle label="No reminder texts" checked={draft.reminder_opt_out_sms} onChange={(v) => set('reminder_opt_out_sms', v)} />
          <TextArea {...p} k="notes" label="Notes" />
          <Field label="Old system ID"><input className="input" value={draft.legacy_id ?? ''} onChange={(e) => set('legacy_id', e.target.value)} /></Field>
        </section>
      </fieldset>

      <ErrorNote error={save.error ?? remove.error} />
      {isOwner && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50/95 py-3">
          <button className="btn-primary" disabled={save.isPending}>{customer ? 'Save' : 'Create customer'}</button>
          <SavedNote show={saved} />
          {customer && <button type="button" className="btn-secondary ml-auto" disabled={remove.isPending}
            onClick={() => { if (window.confirm(`Delete ${customer.name}? Its records are hidden, not erased.`)) remove.mutate() }}>Delete</button>}
        </div>
      )}
    </form>
  )
}
