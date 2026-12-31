import { getIdToken, signOut } from './lib/auth'
import type { Layout, Meeting, MeetingSummary, Member, TemplateSection } from './lib/minutes'

const base = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/$/, '')

export class SessionExpiredError extends Error {}

async function call<T>(path: string, method: 'GET' | 'POST', body?: unknown): Promise<T> {
  const token = await getIdToken()
  if (!token) throw new SessionExpiredError()
  let res: Response
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.')
  }
  if (res.status === 401 || res.status === 403) {
    signOut()
    throw new SessionExpiredError()
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.')
  return data as T
}

export type AppUser = { email: string; name: string; property: string; role: string; status: string; enabled: boolean; created: string }
export type DocumentItem = { key: string; group: string; name: string; size: number; modified: string; ext?: string; removable?: boolean }

const hoa = <T>(body: Record<string, unknown>) => call<T>('/api/hoa', 'POST', body)

export const loadAll = () => call<{ meetings: MeetingSummary[]; members: Member[]; me: string }>('/api/hoa', 'GET')
export const newMeeting = () => hoa<{ meeting: Meeting }>({ action: 'new_meeting' })
export const getMeeting = (id: string) => hoa<{ meeting: Meeting }>({ action: 'get_meeting', id })
export const saveMeeting = (meeting: Meeting) =>
  hoa<{ meeting: Meeting; filing_failed?: boolean }>({ action: 'save_meeting', id: meeting.id, meeting })
export const deleteMeeting = (id: string) => hoa<{ deleted: boolean }>({ action: 'delete_meeting', id })
export const previewPdf = (id: string) => hoa<{ url: string }>({ action: 'preview_pdf', id })
export const emailMinutes = (id: string, recipients: string[], note: string) =>
  hoa<{ sent_to: string[]; count: number; meeting: Meeting }>({ action: 'email_minutes', id, recipients, note })
export const listDocuments = () => hoa<{ documents: DocumentItem[] }>({ action: 'documents' })
export const documentLink = (key: string) => hoa<{ url: string }>({ action: 'document_link', key })
export const uploadDocument = (group: string, title: string, data: string) =>
  hoa<{ document: { key: string }; documents: DocumentItem[] }>({ action: 'upload_document', group, title, data })
export type TemplatesReply = { templates: Layout[]; default_template: Layout; saved?: Layout }
export const listTemplates = () => hoa<TemplatesReply>({ action: 'list_templates' })
export const saveTemplate = (name: string, sections: TemplateSection[], id?: string) =>
  hoa<TemplatesReply>({ action: 'save_template', id, name, sections })
export const deleteTemplate = (id: string) => hoa<TemplatesReply>({ action: 'delete_template', id })
export const deleteDocument = (key: string) => hoa<{ documents: DocumentItem[] }>({ action: 'delete_document', key })

export type UserAction =
  | { action: 'create'; email: string; name: string; property: string; role: string }
  | { action: 'update'; email: string; new_email: string; name: string; property: string; role: string }
  | { action: 'delete'; email: string }
  | { action: 'reset_password'; email: string }
export const listUsers = () => call<{ users: AppUser[]; me: string }>('/api/users', 'GET')
export const userAction = (body: UserAction) => call<{ users: AppUser[]; me: string }>('/api/users', 'POST', body)
