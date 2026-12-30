import { useCallback, useState } from 'react'
import { PdfDialog, type PdfState } from './PdfDialog'

// const { run, dialog } = usePdfDialog()
// run('Minutes PDF', async () => urlOfThePdf)   ...and render {dialog} once.
export function usePdfDialog() {
  const [state, setState] = useState<PdfState | null>(null)

  const run = useCallback(async (title: string, getUrl: () => Promise<string>) => {
    setState({ title, phase: 'working' })
    try {
      setState({ title, phase: 'ready', url: await getUrl() })
    } catch (err) {
      setState({ title, phase: 'error', error: err instanceof Error ? err.message : 'Could not make the PDF. Try again.' })
    }
  }, [])

  const close = useCallback(() => setState(null), [])
  const dialog = state ? <PdfDialog state={state} onClose={close} /> : null
  return { run, dialog }
}
