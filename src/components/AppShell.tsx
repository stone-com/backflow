import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/auth'

interface NavItem { to: string; label: string; ownerOnly?: boolean; end?: boolean; needsRecords?: boolean }

const NAV: NavItem[] = [
  { to: '/', label: 'Home', end: true },
  { to: '/today', label: 'Today' },
  { to: '/jobs', label: 'Jobs' },
  { to: '/review', label: 'Review', ownerOnly: true },
  { to: '/submissions', label: 'Submissions', ownerOnly: true },
  { to: '/due', label: 'Due dates', ownerOnly: true },
  { to: '/customers', label: 'Customers', needsRecords: true },
  { to: '/me', label: 'My credentials' },
  { to: '/settings/company', label: 'Company', ownerOnly: true },
  { to: '/settings/team', label: 'Team', ownerOnly: true },
  { to: '/settings/purveyors', label: 'Purveyors', ownerOnly: true },
  { to: '/settings/rules', label: 'Rules', ownerOnly: true },
  { to: '/settings/audit', label: 'Audit log', ownerOnly: true },
  { to: '/settings/export', label: 'Export', ownerOnly: true },
]

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-lg px-3 text-base font-medium ${isActive ? 'bg-brand-700 text-white' : 'text-slate-700 hover:bg-slate-100'}`

export function AppShell() {
  const { profile, organization, isOwner, signOut } = useAuth()
  const canSeeRecords = isOwner || Boolean(profile?.permissions?.can_view_all_customers)
  const items = NAV.filter((n) => (!n.ownerOnly || isOwner) && (!n.needsRecords || canSeeRecords))

  return (
    <div className="min-h-full md:flex">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white p-4 md:flex">
        <div className="mb-6">
          <div className="text-lg font-bold text-brand-700">Lacey Backflow</div>
          <div className="truncate text-xs text-slate-500">{organization?.name}</div>
        </div>
        <nav className="flex flex-1 flex-col gap-1" aria-label="Main">
          {items.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={linkClass}>{n.label}</NavLink>)}
        </nav>
        <div className="border-t border-slate-200 pt-3 text-sm">
          <div className="font-medium">{profile?.name}</div>
          <div className="text-slate-500 capitalize">{profile?.role}</div>
          <button className="mt-2 text-brand-700 underline" onClick={signOut}>Sign out</button>
        </div>
      </aside>

      {/* Phone header + scrollable menu */}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white md:hidden">
        <div className="flex items-center justify-between px-4 py-2">
          <span className="font-bold text-brand-700">Lacey Backflow</span>
          <button className="text-sm text-brand-700 underline min-h-11" onClick={signOut}>Sign out</button>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2" aria-label="Main">
          {items.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={(s) => `${linkClass(s)} whitespace-nowrap`}>{n.label}</NavLink>)}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  )
}
