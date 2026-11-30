import { useAuth } from './auth'

/** Whether the company repairs assemblies (Settings > Company). Off by default: testing only. */
export function useOffersRepairs(): boolean {
  const { organization } = useAuth()
  return organization?.settings?.offers_repairs === true
}
