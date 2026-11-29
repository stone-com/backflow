import type { Session } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import type { Organization, Profile } from './types'

interface AuthState {
  session: Session | null
  loading: boolean
  profile: Profile | null
  organization: Organization | null
  isOwner: boolean
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  const profileQuery = useQuery({
    queryKey: ['me', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data: profile, error } = await supabase.from('profiles').select('*').eq('id', userId!).maybeSingle()
      if (error) throw error
      if (!profile) return { profile: null, organization: null }
      const { data: organization, error: orgError } = await supabase
        .from('organizations').select('*').eq('id', profile.organization_id).single()
      if (orgError) throw orgError
      return { profile: profile as Profile, organization: organization as Organization }
    },
  })

  const value: AuthState = {
    session,
    loading: sessionLoading || (Boolean(userId) && profileQuery.isLoading),
    profile: profileQuery.data?.profile ?? null,
    organization: profileQuery.data?.organization ?? null,
    isOwner: profileQuery.data?.profile?.role === 'owner',
    signOut: async () => { await supabase.auth.signOut() },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
