import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { CUSTOMER_TYPE_LABELS } from '../../lib/format'
import type { Customer, SearchHit } from '../../lib/types'
import { ErrorNote, Loading, PageHeader } from '../../components/ui'

const PAGE = 50

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

function hitLink(h: SearchHit): string {
  return h.kind === 'customer' ? `/customers/${h.id}` : h.kind === 'site' ? `/sites/${h.id}` : `/assemblies/${h.id}`
}

const KIND_LABEL: Record<SearchHit['kind'], string> = { customer: 'Customer', site: 'Site', assembly: 'Assembly' }

export function CustomersPage() {
  const { isOwner } = useAuth()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const q = useDebounced(query.trim(), 250)

  const search = useQuery({
    queryKey: ['search', q],
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('search_records', { p_query: q, p_limit: 20 })
      if (error) throw error
      return data as SearchHit[]
    },
  })

  const list = useQuery({
    queryKey: ['customers', page],
    enabled: q.length < 2,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error, count } = await supabase.from('customers')
        .select('id, name, type, phone, email, auto_renew_annual_service, billing_city', { count: 'exact' })
        .is('deleted_at', null).order('name').range(page * PAGE, page * PAGE + PAGE - 1)
      if (error) throw error
      return { rows: data as Pick<Customer, 'id' | 'name' | 'type' | 'phone' | 'email' | 'auto_renew_annual_service' | 'billing_city'>[], count: count ?? 0 }
    },
  })

  return (
    <div className="space-y-4">
      <PageHeader title="Customers" subtitle={list.data ? `${list.data.count.toLocaleString()} customers` : undefined}
        actions={isOwner && <>
          <Link to="/import" className="btn-secondary">Import</Link>
          <Link to="/customers/new" className="btn-primary">New customer</Link>
        </>} />

      <input className="input text-lg" type="search" autoFocus placeholder="Search name, address, serial #, meter #, phone, email…"
        value={query} onChange={(e) => { setQuery(e.target.value); setPage(0) }} aria-label="Search records" />

      {q.length >= 2 ? (
        <section aria-live="polite">
          {search.isLoading ? <Loading label="Searching…" /> : <ErrorNote error={search.error} />}
          {search.data?.length === 0 && <p className="p-4 text-slate-600">Nothing matches "{q}".</p>}
          <ul className="card divide-y divide-slate-100 p-0">
            {search.data?.map((h) => (
              <li key={`${h.kind}-${h.id}`}>
                <Link to={hitLink(h)} className="flex min-h-11 items-start gap-3 p-3 hover:bg-slate-50">
                  <span className="badge mt-0.5 w-20 justify-center bg-slate-100 text-slate-700">{KIND_LABEL[h.kind]}</span>
                  <span>
                    <span className="block font-medium">{h.title}</span>
                    {h.subtitle && <span className="block text-sm text-slate-600">{h.subtitle}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section>
          {list.isLoading ? <Loading /> : <ErrorNote error={list.error} />}
          {list.data?.count === 0 && (
            <div className="card text-slate-600">
              No customers yet. {isOwner && <>Add one, or <Link to="/import" className="text-brand-700 underline">import a spreadsheet</Link>.</>}
            </div>
          )}
          <ul className="card divide-y divide-slate-100 p-0">
            {list.data?.rows.map((c) => (
              <li key={c.id}>
                <Link to={`/customers/${c.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 p-3 hover:bg-slate-50">
                  <span>
                    <span className="block font-medium">{c.name}</span>
                    <span className="block text-sm text-slate-600">
                      {[CUSTOMER_TYPE_LABELS[c.type], c.billing_city, c.phone, c.email].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {c.auto_renew_annual_service && <span className="badge bg-brand-100 text-brand-800">Auto</span>}
                </Link>
              </li>
            ))}
          </ul>
          {(list.data?.count ?? 0) > PAGE && (
            <div className="mt-3 flex items-center gap-2">
              <button className="btn-secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <span className="text-sm text-slate-600">Page {page + 1} of {Math.ceil((list.data?.count ?? 0) / PAGE)}</span>
              <button className="btn-secondary" disabled={(page + 1) * PAGE >= (list.data?.count ?? 0)} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
