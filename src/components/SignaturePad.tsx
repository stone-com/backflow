import { useEffect, useRef, useState } from 'react'

/** On-screen signature (spec M6). Reports the drawing as a PNG data URL, or null when cleared. */
export function SignaturePad({ onChange, disabled }: { onChange: (dataUrl: string | null) => void; disabled?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const [empty, setEmpty] = useState(true)
  const inked = useRef(false)

  useEffect(() => {
    const c = canvas.current!
    const ratio = window.devicePixelRatio || 1
    const rect = c.getBoundingClientRect()
    c.width = rect.width * ratio; c.height = rect.height * ratio
    const ctx = c.getContext('2d')!
    ctx.scale(ratio, ratio)
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a'
  }, [])

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const down = (e: React.PointerEvent) => {
    if (disabled) return
    canvas.current!.setPointerCapture(e.pointerId)
    drawing.current = true; last.current = point(e)
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.current || !last.current) return
    const p = point(e), ctx = canvas.current!.getContext('2d')!
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke()
    last.current = p
    if (!inked.current) { inked.current = true; setEmpty(false) }
  }
  const up = () => {
    if (!drawing.current) return
    drawing.current = false; last.current = null
    if (inked.current) onChange(canvas.current!.toDataURL('image/png'))
  }
  const clear = () => {
    const c = canvas.current!
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    inked.current = false; setEmpty(true); onChange(null)
  }

  return (
    <div className="space-y-2">
      <canvas ref={canvas} aria-label="Signature pad" role="img"
        className={`h-44 w-full touch-none rounded-lg border-2 border-dashed ${disabled ? 'border-slate-200 bg-slate-100' : 'border-slate-400 bg-white'}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} />
      <div className="flex items-center justify-between text-sm text-slate-600">
        <span>{empty ? 'Sign with your finger above.' : 'Signed.'}</span>
        <button type="button" className="min-h-11 text-brand-700 underline" onClick={clear} disabled={disabled}>Clear</button>
      </div>
    </div>
  )
}
