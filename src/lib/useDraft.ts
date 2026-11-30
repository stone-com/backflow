import { useState } from 'react'

/** Local editable copy of a record. */
export function useDraft<T extends object>(initial: T) {
  const [draft, setDraft] = useState<T>(initial)
  const set = <K extends keyof T>(key: K, value: T[K]) => setDraft((d) => ({ ...d, [key]: value }))
  return { draft, set, setDraft }
}
