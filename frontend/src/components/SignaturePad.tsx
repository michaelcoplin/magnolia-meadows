import { useCallback, useEffect, useRef, useState } from 'react'
import { emptySignature, longDateTime, type Signature, type Stroke } from '../lib/minutes'

const WIDTH = 560
const HEIGHT = 100
// The server accepts at most 60 strokes and 3000 points per signature.
const MAX_STROKES = 55
const MAX_POINTS = 2800
const NO_STROKES: Stroke[] = []

function paint(canvas: HTMLCanvasElement | null, strokes: Stroke[]) {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#14215e'
  ctx.fillStyle = '#14215e'
  ctx.lineWidth = 2.4
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const stroke of strokes) {
    if (stroke.length === 1) {
      ctx.beginPath()
      ctx.arc(stroke[0][0] * canvas.width, stroke[0][1] * canvas.height, 1.2, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    ctx.beginPath()
    stroke.forEach(([x, y], i) => (i ? ctx.lineTo(x * canvas.width, y * canvas.height) : ctx.moveTo(x * canvas.width, y * canvas.height)))
    ctx.stroke()
  }
}

// Sign by typing a name or by drawing with a finger, stylus or mouse.
export function SignaturePad({
  name,
  role,
  value,
  today,
  onChange,
}: {
  name: string
  role: string
  value: Signature
  today: string
  onChange: (next: Signature) => void
}) {
  const [mode, setMode] = useState<'typed' | 'drawn'>(value.kind === 'drawn' ? 'drawn' : 'typed')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const current = useRef<Stroke | null>(null)
  const strokes = value.kind === 'drawn' ? value.strokes : NO_STROKES

  const redraw = useCallback(() => paint(canvasRef.current, strokes), [strokes])
  useEffect(() => {
    if (mode === 'drawn') redraw()
  }, [mode, redraw])

  const point = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / (rect.width || 1)))
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / (rect.height || 1)))
    return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000]
  }
  const total = strokes.reduce((n, s) => n + s.length, 0)

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (strokes.length >= MAX_STROKES || total >= MAX_POINTS) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    current.current = [point(e)]
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const stroke = current.current
    if (!stroke || total + stroke.length >= MAX_POINTS) return
    const next = point(e)
    const last = stroke[stroke.length - 1]
    if (Math.hypot((next[0] - last[0]) * 5.6, next[1] - last[1]) < 0.012) return
    stroke.push(next)
    paint(canvasRef.current, [...strokes, stroke])
  }
  function up() {
    const stroke = current.current
    current.current = null
    if (!stroke) return
    onChange({ ...value, kind: 'drawn', typed: '', strokes: [...strokes, stroke], date: value.date || today })
  }

  const signed = value.kind !== ''
  const label = `${name}, ${role}`

  return (
    <div className="sig-card" role="group" aria-label={`Signature of ${label}`}>
      <div className="sig-head">
        <strong>{label}</strong>
        <div className="segmented">
          <button type="button" className={mode === 'typed' ? 'seg on' : 'seg'} onClick={() => setMode('typed')}>Type</button>
          <button type="button" className={mode === 'drawn' ? 'seg on' : 'seg'} onClick={() => setMode('drawn')}>Draw</button>
        </div>
      </div>
      {mode === 'typed' ? (
        <label>
          Type your name to sign
          <input
            value={value.kind === 'typed' ? value.typed : ''}
            maxLength={100}
            autoComplete="off"
            onChange={(e) => {
              const typed = e.target.value
              onChange(typed.trim() ? { ...value, kind: 'typed', typed, strokes: [], date: value.date || today } : emptySignature())
            }}
          />
        </label>
      ) : (
        <>
          <canvas
            ref={canvasRef}
            className="sig-canvas"
            width={WIDTH}
            height={HEIGHT}
            aria-label={`Draw the signature of ${label}`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          />
          <p className="hint">Sign above with your finger or mouse.</p>
        </>
      )}
      {mode === 'typed' && value.kind === 'typed' && <div className="sig-preview">{value.typed}</div>}
      {signed && (
        <>
          <label>
            Date signed
            <input type="date" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />
          </label>
          {value.signed_by && (
            <p className="hint">Signed in the app by {value.signed_by} on {longDateTime(value.signed_at)}.</p>
          )}
          <button type="button" className="link" onClick={() => onChange(emptySignature())}>Clear signature</button>
        </>
      )}
    </div>
  )
}
