import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { PHOTO_KINDS, photoUrls, uploadPhoto, type PhotoTarget } from '../lib/photos'
import type { Photo } from '../lib/types'
import { ErrorNote } from './ui'

/** Photos for an assembly or a test, with camera/library upload (spec M12). */
export function Photos({ target, title = 'Photos', readOnly }: { target: PhotoTarget; title?: string; readOnly?: boolean }) {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<Photo['kind']>(target.testId ? 'repair' : 'location')
  const key = ['photos', target.assemblyId ?? null, target.testId ?? null]
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      let req = supabase.from('photos').select('*').is('deleted_at', null).order('created_at', { ascending: false })
      req = target.testId ? req.eq('test_id', target.testId) : req.eq('assembly_id', target.assemblyId!)
      const { data, error } = await req
      if (error) throw error
      const photos = data as Photo[]
      return { photos, urls: await photoUrls(photos.map((p) => p.storage_path)) }
    },
  })
  const add = useMutation({
    mutationFn: async (files: FileList) => { for (const f of Array.from(files)) await uploadPhoto(f, target, kind) },
    onSettled: () => { if (input.current) input.current.value = ''; qc.invalidateQueries({ queryKey: key }) },
  })
  const photos = q.data?.photos ?? []
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-auto" aria-label="Photo type" value={kind} onChange={(e) => setKind(e.target.value as Photo['kind'])}>
              {PHOTO_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
            <button type="button" className="btn-secondary" disabled={add.isPending} onClick={() => input.current?.click()}>
              {add.isPending ? 'Uploading…' : 'Add photo'}
            </button>
            {/* accept=image/* offers the camera or the library on phones */}
            <input ref={input} type="file" accept="image/*" multiple className="hidden"
              onChange={(e) => e.target.files?.length && add.mutate(e.target.files)} />
          </div>
        )}
      </div>
      <ErrorNote error={q.error ?? add.error} />
      {photos.length === 0 ? <p className="text-sm text-slate-600">No photos yet.</p> : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((p) => (
            <li key={p.id} className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
              <a href={q.data?.urls[p.storage_path]} target="_blank" rel="noreferrer">
                <img src={q.data?.urls[p.storage_path]} alt={p.caption ?? PHOTO_KINDS.find((k) => k.value === p.kind)?.label}
                  className="aspect-square w-full object-cover" loading="lazy" />
              </a>
              <div className="px-2 py-1 text-xs capitalize text-slate-600">{p.kind}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
