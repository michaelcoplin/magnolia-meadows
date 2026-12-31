import { useEffect, useRef, useState } from 'react'
import { deleteDocument, documentLink, listDocuments, uploadDocument, type DocumentItem } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { usePdfDialog } from '../components/usePdfDialog'

const MAX_BYTES = 4_000_000
const NEW_CATEGORY = '__new__'
const ACCEPT = '.pdf,.doc,.docx,.png,.jpg,.jpeg,.gif,.webp'
const EXTENSIONS = ACCEPT.split(',').map((e) => e.slice(1))

const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')
// How a posted file is described and what the Open dialog calls it.
function kindOf(ext: string | undefined): { label: string; noun: string } {
  if (ext === 'docx' || ext === 'doc') return { label: 'Word', noun: 'document' }
  if (ext && ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return { label: 'Image', noun: 'image' }
  return { label: 'PDF', noun: 'PDF' }
}

function sizeText(bytes: number): string {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('The file could not be read.'))
    reader.readAsDataURL(file)
  })
}

export function DocumentsScreen() {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [category, setCategory] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [removing, setRemoving] = useState<DocumentItem | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const pdf = usePdfDialog()

  useEffect(() => {
    let live = true
    listDocuments()
      .then((res) => live && setDocs(res.documents))
      .catch((err) => live && setError(err instanceof Error ? err.message : 'Could not load the documents.'))
    return () => {
      live = false
    }
  }, [])

  const open = (doc: DocumentItem) => pdf.run(doc.name, async () => (await documentLink(doc.key)).url, kindOf(doc.ext).noun)

  const groups = [...new Set((docs ?? []).map((d) => d.group))]
  const chosenCategory = category === NEW_CATEGORY || (!category && groups.length === 0) ? NEW_CATEGORY : category || groups[0]
  const isNew = chosenCategory === NEW_CATEGORY

  function reset() {
    setAdding(false)
    setFile(null)
    setCategory('')
    setNewCategory('')
    setTitle('')
    setFormError('')
  }

  function pick(f: File | null) {
    setFile(f)
    setFormError('')
    if (f && !title) setTitle(f.name.replace(/\.[A-Za-z0-9]{2,4}$/, ''))
  }

  async function upload() {
    const group = isNew ? newCategory.trim() : chosenCategory
    if (!file) return setFormError('Choose a file to upload.')
    if (!EXTENSIONS.includes(extOf(file.name))) return setFormError('Only PDF, Word and image files can be uploaded.')
    if (file.size > MAX_BYTES) return setFormError(`That file is ${sizeText(file.size)}. The limit is ${MAX_BYTES / 1_000_000} MB.`)
    if (!group) return setFormError('Enter a name for the new category.')
    if (!title.trim()) return setFormError('Enter a title for the document.')
    setBusy(true)
    setFormError('')
    try {
      const res = await uploadDocument(group, title.trim(), await readBase64(file))
      setDocs(res.documents)
      reset()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'The upload did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    const doc = removing
    setRemoving(null)
    if (!doc) return
    setError('')
    try {
      setDocs((await deleteDocument(doc.key)).documents)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The document could not be removed.')
    }
  }

  return (
    <section className="screen">
      <h1>Documents</h1>
      <p className="hint">The Association's governing and filing documents. PDFs and images open in a new tab. Word files download.</p>
      {!adding && docs !== null && (
        <button type="button" className="primary" onClick={() => setAdding(true)}>Upload a document</button>
      )}
      {adding && (
        <form
          className="info-card"
          onSubmit={(e) => {
            e.preventDefault()
            void upload()
          }}
        >
          <h2>Upload a document</h2>
          <label>
            File (PDF, Word or image)
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPT}
              onChange={(e) => pick(e.target.files?.[0] ?? null)}
            />
          </label>
          <label>
            Category
            <select value={chosenCategory} onChange={(e) => setCategory(e.target.value)}>
              {groups.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
              <option value={NEW_CATEGORY}>New category…</option>
            </select>
          </label>
          {isNew && (
            <label>
              New category name
              <input value={newCategory} maxLength={60} onChange={(e) => setNewCategory(e.target.value)} />
            </label>
          )}
          <label>
            Title
            <input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <p className="hint">PDF, Word (.docx, .doc) or image (.png, .jpg, .gif, .webp), up to {MAX_BYTES / 1_000_000} MB. Only documents uploaded here can be removed later.</p>
          {formError && <p role="alert" className="error">{formError}</p>}
          <div className="row">
            <button type="button" onClick={reset} disabled={busy}>Cancel</button>
            <button type="submit" className="primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
          </div>
        </form>
      )}
      {docs === null && !error && <p className="hint">Loading…</p>}
      {docs?.length === 0 && <p className="hint">No documents have been posted yet.</p>}
      {groups.map((group) => (
        <div key={group} className="info-card">
          <h2>{group}</h2>
          <ul className="doc-list">
            {docs!
              .filter((d) => d.group === group)
              .map((d) => (
                <li key={d.key} className="doc-item">
                  <button type="button" className="doc" onClick={() => void open(d)}>
                    <span>{d.name}</span>
                    <span className="sub">{kindOf(d.ext).label}, {sizeText(d.size)}</span>
                  </button>
                  {d.removable && (
                    <button type="button" className="danger" aria-label={`Remove ${d.name}`} onClick={() => setRemoving(d)}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </div>
      ))}
      {error && <p role="alert" className="error">{error}</p>}
      {removing && (
        <ConfirmDialog
          title="Remove this document?"
          message={`"${removing.name}" will be removed from ${removing.group}. Members will no longer see it.`}
          confirmLabel="Remove"
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        />
      )}
      {pdf.dialog}
    </section>
  )
}