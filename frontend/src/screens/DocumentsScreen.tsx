import { useEffect, useState } from 'react'
import { documentLink, listDocuments, type DocumentItem } from '../api'
import { openLink } from '../lib/openLink'

function sizeText(bytes: number): string {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`
}

export function DocumentsScreen() {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    listDocuments()
      .then((res) => live && setDocs(res.documents))
      .catch((err) => live && setError(err instanceof Error ? err.message : 'Could not load the documents.'))
    return () => {
      live = false
    }
  }, [])

  async function open(doc: DocumentItem) {
    setError('')
    try {
      await openLink(async () => (await documentLink(doc.key)).url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open that document.')
    }
  }

  const groups = [...new Set((docs ?? []).map((d) => d.group))]

  return (
    <section className="screen">
      <h1>Documents</h1>
      <p className="hint">The Association's governing and filing documents. Each opens as a PDF in a new tab.</p>
      {docs === null && !error && <p className="hint">Loading…</p>}
      {docs?.length === 0 && <p className="hint">No documents have been posted yet.</p>}
      {groups.map((group) => (
        <div key={group} className="info-card">
          <h2>{group}</h2>
          <ul className="doc-list">
            {docs!
              .filter((d) => d.group === group)
              .map((d) => (
                <li key={d.key}>
                  <button type="button" className="doc" onClick={() => void open(d)}>
                    <span>{d.name}</span>
                    <span className="sub">PDF, {sizeText(d.size)}</span>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  )
}
