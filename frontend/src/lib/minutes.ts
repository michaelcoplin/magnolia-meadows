// Shapes of the meeting minutes data. They mirror backend/function/minutes.py (snake_case).

export type Lot = { address: string; members: string; votes: number; paid: boolean }
export type BoardRow = { office: string; name: string }
export type SignatureKind = '' | 'typed' | 'drawn'
// Stroke points are normalized to 0..1 across the signature box (x across, y down).
export type Stroke = [number, number][]
export type Signature = {
  kind: SignatureKind
  typed: string
  strokes: Stroke[]
  date: string
  signed_by: string
  signed_at: string
}
export type SignerKey = 'secretary' | 'president'
export type EmailRecord = { at: string; by: string; to: string[] }

// A section of the minutes. The built-in types are written automatically from the meeting data, so
// only their title and place in the order can change; "text" sections hold sub sections with typed wording.
export type SectionType = 'call_to_order' | 'roll_call' | 'assessments' | 'board' | 'adjournment' | 'text'
export type TemplateItem = { id: string; heading: string; text: string }
export type TemplateSection = { id: string; type: SectionType; title: string; items: TemplateItem[] }
// The layout of a set of minutes. id is "default" for the built-in one, otherwise a saved template's id.
export type Layout = { id: string; name: string; sections: TemplateSection[] }

export type Meeting = {
  id?: string
  meeting_date: string
  meeting_time: string
  location: string
  lots: Lot[]
  amount_current: string
  amount_next: string
  template: Layout
  // Typed wording of the text sub sections, by sub section id.
  texts: Record<string, string>
  board_unchanged: boolean
  board: BoardRow[]
  adjourn_time: string
  signatures: Record<SignerKey, Signature>
  emails?: EmailRecord[]
  // Set by the server once the fully signed PDF has been filed in Documents.
  filed_key?: string
  filed_at?: string
}

export type MeetingSummary = {
  id: string
  meeting_date: string
  year: number
  location: string
  quorum: string
  signed: boolean
  signed_count: number
  last_emailed: string
  updated_at: string
}

export type Member = { email: string; name: string; property?: string; role?: string }

export const PROPERTIES = ['817', '821', '825'] as const
// An ordinary member, or one of the three board offices (one holder each).
export const ROLES = ['HOA Member', 'President', 'Treasurer', 'Secretary'] as const

export const SIGNERS: { key: SignerKey; role: string; fallback: string }[] = [
  { key: 'secretary', role: 'Secretary', fallback: 'Michael Coplin' },
  { key: 'president', role: 'President', fallback: 'Charles Varon' },
]

// The person named for an office on the board list (or the usual officer when no one holds it).
export function signerName(meeting: Meeting, role: string, fallback: string): string {
  return meeting.board.find((b) => b.office.trim().toLowerCase() === role.toLowerCase())?.name || fallback
}

export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

export function longDateTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function quorumText(lots: Lot[]): string {
  const present = lots.filter((l) => l.members.trim()).length
  const pct = lots.length ? Math.round((100 * present) / lots.length) : 0
  return `${present} of ${lots.length} lots present (${pct}%)`
}

export function emptySignature(): Signature {
  return { kind: '', typed: '', strokes: [], date: '', signed_by: '', signed_at: '' }
}

// The Association's three properties, as written in the minutes ("817 Austin Dr., Smyrna, GA 30082").
export const fullAddress = (property: string) => `${property} Austin Dr., Smyrna, GA 30082`

// "817 Austin Dr., Smyrna, GA 30082" -> "817" (empty when the address is not one of ours).
export function propertyOf(address: string): string {
  const m = /^(\d+)\b/.exec(address.trim())
  return m && (PROPERTIES as readonly string[]).includes(m[1]) ? m[1] : ''
}

// Members present are stored as one comma separated string, as printed in the minutes.
export const splitNames = (names: string): string[] => names.split(',').map((n) => n.trim()).filter(Boolean)
export const joinNames = (names: string[]): string => names.join(', ')

// The three board offices, in the order they are printed in the minutes.
export const BOARD_OFFICES = ['President', 'Secretary', 'Treasurer'] as const

export const memberLabel = (m: Member): string => m.name || m.email
