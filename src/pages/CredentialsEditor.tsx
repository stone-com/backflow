import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useRuleSet } from '../lib/useRuleSet'
import { certStatus, defaultCertExpiry, kitCalibrationStatus } from '../lib/compliance'
import { todayIn } from '../lib/dates'
import type { Profile, TestKit } from '../lib/types'
import { ComplianceBadge, ErrorNote, Field, Loading, SavedNote, Toggle } from '../components/ui'

/** Upload a credential document to credentials/<org>/<user>/<name> and return its path. */
async function uploadCredential(orgId: string, userId: string, name: string, file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf'
  const path = `${orgId}/${userId}/${name}-${Date.now()}.${ext}`
  const { error } = await supabase.storage.from('credentials').upload(path, file, { upsert: false })
  if (error) throw error
  return path
}

async function openStoredFile(path: string) {
  const { data, error } = await supabase.storage.from('credentials').createSignedUrl(path, 60)
  if (error) throw error
  window.open(data.signedUrl, '_blank', 'noopener')
}

export function CredentialsEditor({ userId }: { userId: string }) {
  const { organization } = useAuth()
  const ruleSet = useRuleSet()
  const qc = useQueryClient()
  const today = todayIn(organization?.timezone)

  const profileQ = useQuery({
    queryKey: ['profile', userId],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
      if (error) throw error
      return data as Profile
    },
  })
  const kitsQ = useQuery({
    queryKey: ['kits', userId],
    queryFn: async () => {
      const { data, error } = await supabase.from('test_kits').select('*').eq('user_id', userId)
        .is('deleted_at', null).order('is_primary', { ascending: false }).order('created_at')
      if (error) throw error
      return data as TestKit[]
    },
  })

  if (profileQ.isLoading || kitsQ.isLoading || ruleSet.isLoading) return <Loading />
  if (profileQ.error) return <ErrorNote error={profileQ.error} />
  const profile = profileQ.data!
  const rules = ruleSet.data ?? { calibration_max_age_days: 365, expiry_alert_days: [60, 30], cert_expiry_rule: 'dec31' }

  return (
    <div className="space-y-6">
      <CertForm profile={profile} today={today} rules={rules} onSaved={() => {
        qc.invalidateQueries({ queryKey: ['profile', userId] })
        qc.invalidateQueries({ queryKey: ['me'] })
        qc.invalidateQueries({ queryKey: ['team'] })
      }} />

      <section className="card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Test kits (gauges)</h2>
        </div>
        <ErrorNote error={kitsQ.error} />
        {kitsQ.data?.length === 0 && <p className="text-slate-600">No test kits yet. Add the gauge you test with.</p>}
        <ul className="space-y-3">
          {kitsQ.data?.map((kit) => (
            <li key={kit.id}>
              <KitForm kit={kit} profile={profile} today={today} rules={rules}
                onSaved={() => qc.invalidateQueries({ queryKey: ['kits', userId] })} />
            </li>
          ))}
        </ul>
        <KitForm profile={profile} today={today} rules={rules}
          onSaved={() => qc.invalidateQueries({ queryKey: ['kits', userId] })} />
      </section>
    </div>
  )
}

type Rules = { calibration_max_age_days: number; expiry_alert_days: number[]; cert_expiry_rule: string }

function CertForm({ profile, today, rules, onSaved }: { profile: Profile; today: string; rules: Rules; onSaved: () => void }) {
  const [name, setName] = useState(profile.name)
  const [phone, setPhone] = useState(profile.phone ?? '')
  const [certNumber, setCertNumber] = useState(profile.bat_cert_number ?? '')
  const [certExpiry, setCertExpiry] = useState(profile.bat_cert_expiry ?? '')
  const [cardFile, setCardFile] = useState<File | null>(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => { if (saved) { const t = setTimeout(() => setSaved(false), 2500); return () => clearTimeout(t) } }, [saved])

  const save = useMutation({
    mutationFn: async () => {
      let cardPath = profile.bat_cert_card_path
      if (cardFile) cardPath = await uploadCredential(profile.organization_id, profile.id, 'bat-cert-card', cardFile)
      const { error } = await supabase.from('profiles').update({
        name: name.trim(), phone: phone.trim() || null,
        bat_cert_number: certNumber.trim() || null, bat_cert_expiry: certExpiry || null, bat_cert_card_path: cardPath,
      }).eq('id', profile.id)
      if (error) throw error
    },
    onSuccess: () => { setCardFile(null); setSaved(true); onSaved() },
  })

  const status = certStatus(certExpiry || null, today, rules)

  return (
    <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">BAT certification</h2>
        <ComplianceBadge result={status} kind="cert" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Phone"><input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="DOH BAT certification #"><input className="input" value={certNumber} onChange={(e) => setCertNumber(e.target.value)} /></Field>
        <Field label="Certification expires" hint={
          <button type="button" className="text-brand-700 underline" onClick={() => setCertExpiry(defaultCertExpiry(rules.cert_expiry_rule, today) ?? '')}>
            Set to Dec 31 this year
          </button>}>
          <input className="input" type="date" value={certExpiry} onChange={(e) => setCertExpiry(e.target.value)} />
        </Field>
      </div>
      <Field label="Certification card (photo or PDF)" hint={profile.bat_cert_card_path
        ? <button type="button" className="text-brand-700 underline" onClick={() => openStoredFile(profile.bat_cert_card_path!)}>View current card</button>
        : 'No card uploaded yet. Some purveyors require it with each report.'}>
        <input className="input" type="file" accept="image/*,application/pdf" onChange={(e) => setCardFile(e.target.files?.[0] ?? null)} />
      </Field>
      <ErrorNote error={save.error} />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
        <SavedNote show={saved} />
      </div>
    </form>
  )
}

function KitForm({ kit, profile, today, rules, onSaved }: { kit?: TestKit; profile: Profile; today: string; rules: Rules; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [make, setMake] = useState(kit?.make ?? '')
  const [model, setModel] = useState(kit?.model ?? '')
  const [serial, setSerial] = useState(kit?.serial_number ?? '')
  const [verified, setVerified] = useState(kit?.last_lab_verification_date ?? '')
  const [primary, setPrimary] = useState(kit?.is_primary ?? false)
  const [docFile, setDocFile] = useState<File | null>(null)

  const save = useMutation({
    mutationFn: async (opts: { remove?: boolean } = {}) => {
      if (opts.remove && kit) {
        const { error } = await supabase.from('test_kits').update({ deleted_at: new Date().toISOString(), active: false, is_primary: false }).eq('id', kit.id)
        if (error) throw error
        return
      }
      let docPath = kit?.lab_document_path ?? null
      if (docFile) docPath = await uploadCredential(profile.organization_id, profile.id, 'kit-verification', docFile)
      if (primary) {
        // only one primary kit per tester
        const { error } = await supabase.from('test_kits').update({ is_primary: false })
          .eq('user_id', profile.id).eq('is_primary', true).neq('id', kit?.id ?? '00000000-0000-0000-0000-000000000000')
        if (error) throw error
      }
      const row = {
        make: make.trim(), model: model.trim() || null, serial_number: serial.trim(),
        last_lab_verification_date: verified || null, lab_document_path: docPath, is_primary: primary,
      }
      const { error } = kit
        ? await supabase.from('test_kits').update(row).eq('id', kit.id)
        : await supabase.from('test_kits').insert({ ...row, organization_id: profile.organization_id, user_id: profile.id })
      if (error) throw error
    },
    onSuccess: () => {
      setDocFile(null); setOpen(false); onSaved()
      if (!kit) { setMake(''); setModel(''); setSerial(''); setVerified(''); setPrimary(false) }
    },
  })

  if (!open) {
    if (!kit) return <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>Add test kit</button>
    const status = kitCalibrationStatus(kit.last_lab_verification_date, today, rules)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
        <div>
          <div className="font-semibold">{kit.make} {kit.model} {kit.is_primary && <span className="badge ml-1 bg-brand-100 text-brand-800">Primary</span>}</div>
          <div className="text-sm text-slate-600">Serial {kit.serial_number}</div>
        </div>
        <div className="flex items-center gap-3">
          <ComplianceBadge result={status} kind="kit" />
          <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>Edit</button>
        </div>
      </div>
    )
  }

  return (
    <form className="space-y-4 rounded-lg border border-brand-100 bg-brand-50 p-3" onSubmit={(e) => { e.preventDefault(); save.mutate({}) }}>
      <h3 className="font-semibold">{kit ? 'Edit test kit' : 'New test kit'}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Make"><input className="input" required value={make} onChange={(e) => setMake(e.target.value)} /></Field>
        <Field label="Model"><input className="input" value={model} onChange={(e) => setModel(e.target.value)} /></Field>
        <Field label="Serial number"><input className="input" required value={serial} onChange={(e) => setSerial(e.target.value)} /></Field>
        <Field label="Last lab accuracy verification" hint={`Must be within ${rules.calibration_max_age_days} days before a test.`}>
          <input className="input" type="date" value={verified} onChange={(e) => setVerified(e.target.value)} />
        </Field>
      </div>
      <Field label="Lab verification document" hint={kit?.lab_document_path
        ? <button type="button" className="text-brand-700 underline" onClick={() => openStoredFile(kit.lab_document_path!)}>View current document</button>
        : undefined}>
        <input className="input" type="file" accept="image/*,application/pdf" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} />
      </Field>
      <Toggle checked={primary} onChange={setPrimary} label="Primary kit (selected by default on tests)" />
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save kit'}</button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
        {kit && <button type="button" className="btn-danger ml-auto" disabled={save.isPending}
          onClick={() => save.mutate({ remove: true })}>Remove kit</button>}
      </div>
    </form>
  )
}
