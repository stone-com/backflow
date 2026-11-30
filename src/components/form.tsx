import { Field } from './ui'

type Draft = Record<string, unknown>

export function TextField<T extends Draft>({ draft, set, k, label, type = 'text', hint, required, inputMode, placeholder }: {
  draft: T; set: (k: keyof T, v: T[keyof T]) => void; k: keyof T & string; label: string; type?: string; hint?: string
  required?: boolean; inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email'; placeholder?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <input className="input" type={type} required={required} inputMode={inputMode} placeholder={placeholder}
        value={(draft[k] as string | number | null | undefined) ?? ''}
        onChange={(e) => set(k, (type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value) as T[keyof T])} />
    </Field>
  )
}

export function TextArea<T extends Draft>({ draft, set, k, label, hint }: {
  draft: T; set: (k: keyof T, v: T[keyof T]) => void; k: keyof T & string; label: string; hint?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <textarea className="input min-h-20" value={(draft[k] as string | null) ?? ''} onChange={(e) => set(k, e.target.value as T[keyof T])} />
    </Field>
  )
}

export function SelectField<T extends Draft>({ draft, set, k, label, options, hint, allowEmpty }: {
  draft: T; set: (k: keyof T, v: T[keyof T]) => void; k: keyof T & string; label: string
  options: { value: string; label: string }[]; hint?: string; allowEmpty?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <select className="input" value={(draft[k] as string | null) ?? ''} onChange={(e) => set(k, (e.target.value || null) as T[keyof T])}>
        {allowEmpty !== undefined && <option value="">{allowEmpty}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  )
}

/** Yes / No / Unknown for nullable booleans (e.g. "WA approved"). */
export function TriState<T extends Draft>({ draft, set, k, label }: {
  draft: T; set: (k: keyof T, v: T[keyof T]) => void; k: keyof T & string; label: string
}) {
  const v = draft[k] as boolean | null
  return (
    <Field label={label}>
      <select className="input" value={v === true ? 'yes' : v === false ? 'no' : ''}
        onChange={(e) => set(k, (e.target.value === 'yes' ? true : e.target.value === 'no' ? false : null) as T[keyof T])}>
        <option value="">Unknown</option><option value="yes">Yes</option><option value="no">No</option>
      </select>
    </Field>
  )
}
