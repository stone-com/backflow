import { supabase } from './supabase'
import type { Photo } from './types'

/** Shrink a camera photo before upload (spec M12): longest side 1600 px, JPEG quality 0.8. */
export async function compressImage(file: File, maxSide = 1600, quality = 0.8): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read this image.'))), 'image/jpeg', quality))
}

export interface PhotoTarget { organizationId: string; siteId: string; assemblyId?: string | null; testId?: string | null }

export async function uploadPhoto(file: File, target: PhotoTarget, kind: Photo['kind'], caption?: string): Promise<void> {
  const blob = await compressImage(file)
  const id = crypto.randomUUID()
  const path = `${target.organizationId}/${target.siteId}/${id}.jpg`
  const up = await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' })
  if (up.error) throw up.error
  const { error } = await supabase.from('photos').insert({
    id, organization_id: target.organizationId, site_id: target.siteId, assembly_id: target.assemblyId ?? null,
    test_id: target.testId ?? null, kind, caption: caption || null, storage_path: path,
    taken_at: file.lastModified ? new Date(file.lastModified).toISOString() : null,
  })
  if (error) throw error
}

/** Short-lived links for showing private photos. */
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {}
  const { data, error } = await supabase.storage.from('photos').createSignedUrls(paths, 3600)
  if (error) throw error
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path!, d.signedUrl as string]))
}

export const PHOTO_KINDS: { value: Photo['kind']; label: string }[] = [
  { value: 'location', label: 'Location' },
  { value: 'nameplate', label: 'Nameplate' },
  { value: 'repair', label: 'Repair' },
  { value: 'other', label: 'Other' },
]
