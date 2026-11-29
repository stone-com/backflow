import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import type { RuleSet } from './types'
import { useAuth } from './auth'

/** The active rule set for the organization: its own if it has one, otherwise the jurisdiction default. */
export function useRuleSet() {
  const { organization } = useAuth()
  return useQuery({
    queryKey: ['rule-set', organization?.id, organization?.jurisdiction],
    enabled: Boolean(organization),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rule_sets').select('*')
        .eq('jurisdiction', organization!.jurisdiction).eq('active', true)
        .order('organization_id', { ascending: true, nullsFirst: false })
        .order('effective_date', { ascending: false })
      if (error) throw error
      return (data?.[0] ?? null) as RuleSet | null
    },
  })
}
