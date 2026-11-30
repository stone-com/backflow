import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import type { Organization } from '../../lib/types'
import { ErrorNote, Field, PageHeader, SavedNote, Toggle } from '../../components/ui'

const optional = z.string().trim().transform((v) => (v === '' ? null : v))
const schema = z.object({
  name: z.string().trim().min(1, 'Required'),
  legal_name: optional, address_line1: optional, address_line2: optional, city: optional, state: optional, zip: optional,
  phone: optional, email: optional, website: optional, contractor_license_number: optional,
  default_invoice_terms: optional, report_footer_text: optional, default_start_address: optional,
  owner_notification_email: z.string().trim().email('Enter a valid email').or(z.literal('')).transform((v) => (v === '' ? null : v)),
  business_licenses: z.string(),
})
type FormIn = z.input<typeof schema>
type FormOut = z.output<typeof schema>

const TEXT_FIELDS: { key: keyof FormIn; label: string; type?: string; hint?: string }[] = [
  { key: 'name', label: 'Company name (on reports)' },
  { key: 'legal_name', label: 'Legal name' },
  { key: 'phone', label: 'Phone', type: 'tel' },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'website', label: 'Website' },
  { key: 'contractor_license_number', label: 'Contractor / business license #' },
  { key: 'address_line1', label: 'Address' },
  { key: 'address_line2', label: 'Address line 2' },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State' },
  { key: 'zip', label: 'ZIP' },
  { key: 'default_start_address', label: 'Default route start (home or shop)', hint: 'Used for route planning later.' },
]

function parseLicenses(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const [city, ...rest] = line.split(':')
    if (city?.trim() && rest.join(':').trim()) out[city.trim()] = rest.join(':').trim()
  }
  return out
}

export function CompanySettingsPage() {
  const { organization } = useAuth()
  const qc = useQueryClient()
  const [saved, setSaved] = useState(false)
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const org = organization!

  const { register, handleSubmit, formState: { errors } } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: {
      ...Object.fromEntries(TEXT_FIELDS.map((f) => [f.key, (org[f.key as keyof Organization] as string | null) ?? ''])),
      default_invoice_terms: org.default_invoice_terms ?? '',
      report_footer_text: org.report_footer_text ?? '',
      owner_notification_email: org.owner_notification_email ?? '',
      business_licenses: Object.entries(org.business_license_numbers ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n'),
    } as FormIn,
  })

  useEffect(() => {
    if (!org.logo_path) return
    supabase.storage.from('branding').createSignedUrl(org.logo_path, 3600).then(({ data }) => setLogoUrl(data?.signedUrl ?? null))
  }, [org.logo_path])

  const save = useMutation({
    mutationFn: async (values: FormOut) => {
      const { business_licenses, ...rest } = values
      const { error } = await supabase.from('organizations')
        .update({ ...rest, business_license_numbers: parseLicenses(business_licenses) }).eq('id', org.id)
      if (error) throw error
    },
    onSuccess: () => { setSaved(true); setTimeout(() => setSaved(false), 2500); qc.invalidateQueries({ queryKey: ['me'] }) },
  })

  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      const path = `${org.id}/logo-${Date.now()}.${file.name.split('.').pop()?.toLowerCase() || 'png'}`
      const { error } = await supabase.storage.from('branding').upload(path, file)
      if (error) throw error
      const { error: e2 } = await supabase.from('organizations').update({ logo_path: path }).eq('id', org.id)
      if (e2) throw e2
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  })

  return (
    <div>
      <PageHeader title="Company" subtitle="These details appear on reports and invoices." />
      <form className="card space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))}>
        <div className="grid gap-4 sm:grid-cols-2">
          {TEXT_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint} error={errors[f.key]?.message}>
              <input className="input" type={f.type ?? 'text'} {...register(f.key)} />
            </Field>
          ))}
        </div>
        <Field label="Where test-mode emails go" hint="Until a purveyor is switched live, its report emails are sent here instead." error={errors.owner_notification_email?.message}>
          <input className="input" type="email" {...register('owner_notification_email')} />
        </Field>
        <Field label="City business license numbers" hint='One per line, like "Lacey: 12345".'>
          <textarea className="input min-h-24" {...register('business_licenses')} />
        </Field>
        <Field label="Default invoice terms"><input className="input" placeholder="Net 30" {...register('default_invoice_terms')} /></Field>
        <Field label="Report footer text"><textarea className="input min-h-20" {...register('report_footer_text')} /></Field>
        <ErrorNote error={save.error} />
        <div className="flex items-center gap-3">
          <button className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
          <SavedNote show={saved} />
        </div>
      </form>

      <ServicesCard org={org} />

      <section className="card mt-6 space-y-3">
        <h2 className="text-lg font-semibold">Logo</h2>
        {logoUrl ? <img src={logoUrl} alt="Company logo" className="max-h-24" /> : <p className="text-slate-600">No logo uploaded.</p>}
        <input className="input" type="file" accept="image/png,image/jpeg,image/svg+xml"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLogo.mutate(f) }} />
        <ErrorNote error={uploadLogo.error} />
      </section>
    </div>
  )
}

function ServicesCard({ org }: { org: Organization }) {
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: async (offersRepairs: boolean) => {
      const { error } = await supabase.from('organizations')
        .update({ settings: { ...(org.settings ?? {}), offers_repairs: offersRepairs } }).eq('id', org.id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries(),
  })
  return (
    <section className="card mt-6 space-y-2">
      <h2 className="text-lg font-semibold">Services</h2>
      <Toggle label="We repair assemblies" checked={org.settings?.offers_repairs === true} disabled={save.isPending}
        onChange={(v) => save.mutate(v)} />
      <p className="text-sm text-slate-600">
        Off: testing only. A failed assembly is recorded as failed and its job is marked needs retest; the repair section of the
        test form is hidden. On: testers can record repairs and a test after repair.
      </p>
      <ErrorNote error={save.error} />
    </section>
  )
}
