import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { ErrorNote, Field } from '../components/ui'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'password' | 'magic'>('password')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [sent, setSent] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const result = mode === 'password'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + import.meta.env.BASE_URL } })
    setBusy(false)
    if (result.error) setError(result.error)
    else if (mode === 'magic') setSent(true)
  }

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-700">Lacey Backflow</h1>
          <p className="text-sm text-slate-600">Sign in to continue</p>
        </div>
        {sent ? (
          <p className="rounded-lg bg-green-50 p-3 text-green-800">Check {email} for a sign-in link.</p>
        ) : (
          <>
            <Field label="Email">
              <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            {mode === 'password' && (
              <Field label="Password">
                <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
            )}
            <ErrorNote error={error} />
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? 'Signing in…' : mode === 'password' ? 'Sign in' : 'Email me a sign-in link'}
            </button>
            <button type="button" className="w-full text-sm text-brand-700 underline min-h-11"
              onClick={() => { setMode(mode === 'password' ? 'magic' : 'password'); setError(null) }}>
              {mode === 'password' ? 'Sign in with an email link instead' : 'Sign in with a password instead'}
            </button>
          </>
        )}
      </form>
    </div>
  )
}

export function NotConfiguredPage() {
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="card max-w-md space-y-2">
        <h1 className="text-xl font-bold">Supabase is not configured</h1>
        <p>Copy <code>.env.example</code> to <code>.env.local</code> and set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, then restart <code>npm run dev</code>.</p>
        <p className="text-sm text-slate-600">See docs/SETUP.md.</p>
      </div>
    </div>
  )
}

export function NoProfilePage({ onSignOut }: { onSignOut: () => void }) {
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="card max-w-md space-y-3">
        <h1 className="text-xl font-bold">Account not set up</h1>
        <p>You're signed in, but this login isn't linked to a company yet, or it has been deactivated. Ask the owner to invite you.</p>
        <button className="btn-secondary" onClick={onSignOut}>Sign out</button>
      </div>
    </div>
  )
}
