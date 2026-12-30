import { useEffect, useRef } from 'react'

// In-page confirmation (never a browser popup). Cancel is focused first;
// Escape and a tap on the backdrop cancel.
export function ConfirmDialog(props: {
  title: string
  message: string
  confirmLabel: string
  tone?: 'danger' | 'primary'
  onConfirm: () => void
  onCancel: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props])

  return (
    <div className="backdrop" onClick={props.onCancel}>
      <div role="alertdialog" aria-modal="true" aria-label={props.title} className="dialog" onClick={(e) => e.stopPropagation()}>
        <h2>{props.title}</h2>
        <p>{props.message}</p>
        <div className="row">
          <button ref={cancelRef} onClick={props.onCancel}>Cancel</button>
          <button className={props.tone === 'primary' ? 'primary' : 'danger'} onClick={props.onConfirm}>{props.confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
