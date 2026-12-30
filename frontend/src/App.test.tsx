import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptySignature, type Meeting } from './lib/minutes'

const api = vi.hoisted(() => ({
  loadAll: vi.fn(),
  newMeeting: vi.fn(),
  getMeeting: vi.fn(),
  saveMeeting: vi.fn(),
  deleteMeeting: vi.fn(),
  previewPdf: vi.fn(),
  emailMinutes: vi.fn(),
  listDocuments: vi.fn(),
  documentLink: vi.fn(),
  listUsers: vi.fn(),
  userAction: vi.fn(),
}))
vi.mock('./api', () => ({ ...api, SessionExpiredError: class SessionExpiredError extends Error {} }))
const auth = vi.hoisted(() => ({ changePassword: vi.fn() }))
vi.mock('./lib/auth', async (original) => ({ ...(await original<typeof import('./lib/auth')>()), changePassword: auth.changePassword }))

import { App } from './App'

const meeting: Meeting = {
  id: 'm1',
  meeting_date: '2026-12-05',
  meeting_time: '14:00',
  location: '825 Austin Dr., Smyrna, GA 30082',
  lots: [
    { address: '817 Austin Dr., Smyrna, GA 30082', members: 'Sue Varon, Martin Varon', votes: 1, paid: true },
    { address: '821 Austin Dr., Smyrna, GA 30082', members: 'Charles Varon', votes: 1, paid: true },
  ],
  amount_current: '500.00',
  amount_next: '500.00',
  landscaping_text: 'Keep the landscaper.',
  insurance_text: 'Keep the insurance.',
  board_unchanged: true,
  board: [
    { office: 'President', name: 'Charles Varon' },
    { office: 'Secretary', name: 'Michael Coplin' },
  ],
  covenants_text: 'Unchanged.',
  other_business: '',
  adjourn_time: '',
  signatures: { secretary: emptySignature(), president: emptySignature() },
  emails: [],
}
const summary = {
  id: 'm1', meeting_date: '2026-12-05', year: 2026, location: meeting.location, quorum: '2 of 2',
  signed: false, signed_count: 0, last_emailed: '', updated_at: '',
}
const members = [
  { email: 'michael@example.com', name: 'Michael Coplin', property: '825', role: 'Secretary' },
  { email: 'sue@example.com', name: 'Sue Varon', property: '817', role: 'HOA Member' },
  { email: 'martin@example.com', name: 'Martin Varon', property: '817', role: 'Treasurer' },
  { email: 'charles@example.com', name: 'Charles Varon', property: '821', role: 'President' },
]
const users = [
  { email: 'michael@example.com', name: 'Michael Coplin', property: '825', role: 'Secretary', status: 'CONFIRMED', enabled: true, created: '' },
  { email: 'sue@example.com', name: 'Sue Varon', property: '817', role: 'HOA Member', status: 'FORCE_CHANGE_PASSWORD', enabled: true, created: '' },
]

function signIn() {
  localStorage.setItem('hoa.tokens', JSON.stringify({ id_token: 'x', access_token: 'a', refresh_token: 'y', expires_at: Date.now() + 3_600_000 }))
}
async function start() {
  signIn()
  render(<App />)
  await screen.findByRole('heading', { name: /^Welcome/ })
  await tab('Minutes')
  await screen.findByRole('heading', { name: 'Meeting minutes' })
}
const tab = (name: string) => userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name }))

beforeEach(() => {
  localStorage.clear()
  Object.values(api).forEach((m) => m.mockReset())
  auth.changePassword.mockReset()
  api.loadAll.mockResolvedValue({ meetings: [summary], members, me: 'michael@example.com' })
  api.getMeeting.mockResolvedValue({ meeting })
  api.newMeeting.mockResolvedValue({ meeting: { ...meeting, id: undefined } })
  api.listUsers.mockResolvedValue({ users, me: 'michael@example.com' })
  api.listDocuments.mockResolvedValue({
    documents: [
      { key: 'documents/Governing Documents/Covenants.pdf', group: 'Governing Documents', name: 'Covenants', size: 1_200_000, modified: '' },
      { key: 'documents/Registration/Receipt.pdf', group: 'Registration', name: 'Receipt', size: 30_000, modified: '' },
    ],
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('home page', () => {
  it('opens on a welcome page that greets the member and explains the site', async () => {
    signIn()
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Welcome, Michael' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'How to do the meeting minutes' })).toBeInTheDocument()
    expect(screen.getByText(/Not emailed yet/)).toBeInTheDocument()
    expect(screen.getAllByText('2026 Annual Meeting').length).toBeGreaterThan(0)
  })

  it('sends you to a section from its button, and back home from the title', async () => {
    signIn()
    render(<App />)
    await screen.findByRole('heading', { name: 'Welcome, Michael' })
    await userEvent.click(screen.getByRole('button', { name: /^Documents\s*Open the covenants/ }))
    expect(await screen.findByRole('heading', { name: 'Documents' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /go to the home page/ }))
    expect(await screen.findByRole('heading', { name: 'Welcome, Michael' })).toBeInTheDocument()
  })

  it('goes home from the title even from the Members page', async () => {
    signIn()
    render(<App />)
    await screen.findByRole('heading', { name: 'Welcome, Michael' })
    await tab('Members')
    await screen.findByRole('heading', { name: 'Members' })
    await userEvent.click(screen.getByRole('button', { name: /go to the home page/ }))
    expect(await screen.findByRole('heading', { name: 'Welcome, Michael' })).toBeInTheDocument()
  })
})

describe('App', () => {
  it('shows the sign-in form when signed out', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Magnolia Meadows HOA' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(api.loadAll).not.toHaveBeenCalled()
  })

  it('lists saved minutes with their signing status', async () => {
    await start()
    expect(screen.getByText('2026 Annual Meeting')).toBeInTheDocument()
    expect(screen.getByText('Signed by 0 of 2')).toBeInTheDocument()
  })
})

describe('minutes editor', () => {
  it('loads a meeting, saves edits and reports that it saved', async () => {
    api.saveMeeting.mockImplementation(async (m: Meeting) => ({ meeting: m }))
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    const location = await screen.findByLabelText('Location')
    expect(screen.getByText(/2 of 2 lots present \(100%\)/)).toBeInTheDocument()
    await userEvent.clear(location)
    await userEvent.type(location, 'Clubhouse')
    expect(screen.getByText('You have unsaved changes.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.')
    expect(api.saveMeeting.mock.calls[0][0].location).toBe('Clubhouse')
    expect(screen.queryByText('You have unsaved changes.')).not.toBeInTheDocument()
  })

  it('updates the quorum text when a property has nobody present', async () => {
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    const second = (await screen.findAllByRole('group', { name: 'Members present' }))[1]
    await userEvent.click(within(second).getByRole('checkbox', { name: 'Charles Varon' }))
    expect(screen.getByText(/1 of 2 lots present \(50%\)/)).toBeInTheDocument()
  })

  it('picks the property from a list and ticks members of that property only', async () => {
    api.saveMeeting.mockImplementation(async (m: Meeting) => ({ meeting: m }))
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    const [first] = await screen.findAllByRole('group', { name: 'Members present' })
    // the first row is 817 with Sue and Martin ticked
    expect(within(first).getByRole('checkbox', { name: 'Sue Varon' })).toBeChecked()
    expect(within(first).getByRole('checkbox', { name: 'Martin Varon' })).toBeChecked()
    expect(within(first).queryByRole('checkbox', { name: 'Charles Varon' })).not.toBeInTheDocument()
    await userEvent.click(within(first).getByRole('button', { name: 'Clear' }))
    expect(within(first).getByRole('checkbox', { name: 'Sue Varon' })).not.toBeChecked()
    await userEvent.click(within(first).getByRole('button', { name: 'Select all' }))
    await userEvent.click(within(first).getByRole('checkbox', { name: 'Martin Varon' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.saveMeeting).toHaveBeenCalled())
    expect(api.saveMeeting.mock.calls[0][0].lots[0].members).toBe('Sue Varon')
  })

  it('offers only the three properties and does not allow the same one twice', async () => {
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    const selects = await screen.findAllByLabelText('Property address')
    expect(within(selects[0]).getAllByRole('option').map((o) => o.textContent)).toEqual(['817 Austin Dr', '825 Austin Dr'])
    await userEvent.selectOptions(selects[1], '825 Austin Dr., Smyrna, GA 30082')
    // changing the property clears who was present (they belonged to the old property)
    const groups = screen.getAllByRole('group', { name: 'Members present' })
    expect(within(groups[1]).queryByRole('checkbox', { name: 'Charles Varon' })).not.toBeInTheDocument()
    expect(within(groups[1]).getByRole('checkbox', { name: 'Michael Coplin' })).not.toBeChecked()
    // 817 and 825 are used, so only 821 remains to add
    await userEvent.click(screen.getByRole('button', { name: 'Add a property' }))
    const added = screen.getAllByLabelText('Property address')[2]
    expect(added).toHaveValue('821 Austin Dr., Smyrna, GA 30082')
    expect(screen.getByRole('button', { name: 'Add a property' })).toBeDisabled()
  })

  it('keeps an older hand-typed address and name instead of dropping them', async () => {
    api.getMeeting.mockResolvedValue({
      meeting: { ...meeting, lots: [{ address: '1 Old Rd', members: 'Someone Gone', votes: 1, paid: true }] },
    })
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    expect(await screen.findByLabelText('Property address')).toHaveValue('1 Old Rd')
    expect(screen.getByRole('checkbox', { name: /Someone Gone/ })).toBeChecked()
  })

  it('picks board offices from the three positions and names from the members', async () => {
    api.saveMeeting.mockImplementation(async (m: Meeting) => ({ meeting: m }))
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    const offices = await screen.findAllByLabelText('Office')
    expect(within(offices[0]).getAllByRole('option').map((o) => o.textContent)).toEqual(['President', 'Treasurer'])
    expect(within(offices[1]).getAllByRole('option').map((o) => o.textContent)).toEqual(['Secretary', 'Treasurer'])
    const names = screen.getAllByLabelText('Board member')
    expect(within(names[0]).getAllByRole('option').map((o) => o.textContent)).toEqual(['Michael Coplin', 'Sue Varon', 'Martin Varon', 'Charles Varon'])
    // the third office is added as the one still free, with the member who holds it filled in
    await userEvent.click(screen.getByRole('button', { name: 'Add an office' }))
    expect(screen.getAllByLabelText('Office')[2]).toHaveValue('Treasurer')
    expect(screen.getAllByLabelText('Board member')[2]).toHaveValue('Martin Varon')
    expect(screen.getByRole('button', { name: 'Add an office' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.saveMeeting).toHaveBeenCalled())
    expect(api.saveMeeting.mock.calls[0][0].board).toEqual([
      { office: 'President', name: 'Charles Varon' },
      { office: 'Secretary', name: 'Michael Coplin' },
      { office: 'Treasurer', name: 'Martin Varon' },
    ])
  })

  it('fills in the current holder when an office is chosen', async () => {
    api.getMeeting.mockResolvedValue({ meeting: { ...meeting, board: [{ office: '', name: '' }] } })
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    await userEvent.selectOptions(await screen.findByLabelText('Office'), 'Treasurer')
    expect(screen.getByLabelText('Board member')).toHaveValue('Martin Varon')
  })
  it('shows a server problem instead of failing silently', async () => {    api.saveMeeting.mockRejectedValue(new Error("'meeting date' must be a date"))
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("'meeting date' must be a date")
  })

  it('asks before leaving with unsaved changes', async () => {
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    await userEvent.type(await screen.findByLabelText('Location'), '!')
    await userEvent.click(document.querySelector('button.back')!)
    const dialog = screen.getByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByLabelText('Location')).toBeInTheDocument()
    await userEvent.click(document.querySelector('button.back')!)
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('heading', { name: 'Meeting minutes' })).toBeInTheDocument()
  })

  it('signs by typing a name, with the date filled in', async () => {
    api.saveMeeting.mockImplementation(async (m: Meeting) => ({ meeting: m }))
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    const group = await screen.findByRole('group', { name: 'Signature of Michael Coplin, Secretary' })
    await userEvent.type(within(group).getByLabelText('Type your name to sign'), 'Michael Coplin')
    expect(within(group).getByLabelText('Date signed')).not.toHaveValue('')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.saveMeeting).toHaveBeenCalled())
    const sig = api.saveMeeting.mock.calls[0][0].signatures.secretary
    expect(sig).toMatchObject({ kind: 'typed', typed: 'Michael Coplin' })
    expect(sig.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    await userEvent.click(within(group).getByRole('button', { name: 'Clear signature' }))
    expect(within(group).getByLabelText('Type your name to sign')).toHaveValue('')
  })

  it('emails the minutes to the chosen members and warns about a draft', async () => {
    api.emailMinutes.mockResolvedValue({ sent_to: ['sue@example.com'], count: 1, meeting })
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    await userEvent.click(await screen.findByRole('button', { name: 'Email the minutes' }))
    const dialog = screen.getByRole('dialog', { name: 'Email the minutes' })
    expect(within(dialog).getByText(/DRAFT/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByLabelText(/Michael Coplin/))
    await userEvent.click(within(dialog).getByLabelText(/Martin Varon/))
    await userEvent.click(within(dialog).getByLabelText(/Charles Varon/))
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'Please review')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to 1' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Emailed to 1 person.')
    expect(api.emailMinutes).toHaveBeenCalledWith('m1', ['sue@example.com'], 'Please review')
  })

  it('tells the person the PDF is being generated, then offers it to open', async () => {
    let finish: (v: { url: string }) => void = () => undefined
    api.previewPdf.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    await userEvent.click(await screen.findByRole('button', { name: 'Make PDF' }))
    const dialog = await screen.findByRole('dialog', { name: 'Making your PDF' })
    expect(within(dialog).getByText(/Generating the PDF/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
    finish({ url: 'https://signed.example/minutes/m1.pdf' })
    const link = await within(dialog).findByRole('link', { name: 'Open the PDF' })
    expect(link).toHaveAttribute('href', 'https://signed.example/minutes/m1.pdf')
    expect(link).toHaveAttribute('target', '_blank')
    expect(api.saveMeeting).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Making your PDF' })).not.toBeInTheDocument()
  })

  it('saves unsaved changes before making the PDF, and explains a failure in the dialog', async () => {
    api.saveMeeting.mockImplementation(async (m: Meeting) => ({ meeting: m }))
    api.previewPdf.mockRejectedValue(new Error('Something went wrong'))
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    await userEvent.type(await screen.findByLabelText('Location'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Make PDF' }))
    expect(api.saveMeeting).toHaveBeenCalledTimes(1)
    const dialog = screen.getByRole('dialog', { name: 'Making your PDF' })
    expect(await within(dialog).findByText('Something went wrong')).toBeInTheDocument()
  })
  it('starts new minutes from the server defaults', async () => {
    await start()
    await userEvent.click(screen.getByRole('button', { name: 'Start new minutes' }))
    expect(await screen.findByLabelText('Location')).toHaveValue(meeting.location)
    expect(api.newMeeting).toHaveBeenCalled()
  })
})

describe('documents', () => {
  it('groups the documents and opens one through a signed link', async () => {
    api.documentLink.mockResolvedValue({ url: 'https://signed.example/doc.pdf' })
    await start()
    await tab('Documents')
    expect(await screen.findByRole('heading', { name: 'Governing Documents' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Registration' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Covenants/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Covenants' })
    const link = await within(dialog).findByRole('link', { name: 'Open the PDF' })
    expect(link).toHaveAttribute('href', 'https://signed.example/doc.pdf')
    expect(api.documentLink).toHaveBeenCalledWith('documents/Governing Documents/Covenants.pdf')
  })
})
describe('members', () => {
  it('lists members and adds one', async () => {
    api.userAction.mockResolvedValue({
      users: [...users, { email: 'new@example.com', name: 'New Person', property: '821', role: 'Treasurer', status: 'FORCE_CHANGE_PASSWORD', enabled: true, created: '' }],
      me: 'michael@example.com',
    })
    await start()
    await tab('Members')
    expect(await screen.findByText('sue@example.com')).toBeInTheDocument()
    const g817 = screen.getByRole('heading', { name: '817 Austin Dr' }).parentElement as HTMLElement
    const g825 = screen.getByRole('heading', { name: '825 Austin Dr' }).parentElement as HTMLElement
    expect(within(g817).getByText('Sue Varon')).toBeInTheDocument()
    expect(within(g817).queryByText('Michael Coplin')).not.toBeInTheDocument()
    expect(within(g825).getByText('Michael Coplin')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '821 Austin Dr' })).not.toBeInTheDocument()
    expect(screen.getByText('Secretary', { selector: 'span.sub' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Michael Coplin' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Name'), 'New Person')
    await userEvent.type(screen.getByLabelText('Email address'), 'new@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Add and send invitation' }))
    expect(api.userAction).not.toHaveBeenCalled() // a property has to be chosen first
    await userEvent.selectOptions(screen.getByLabelText('Property'), '821')
    await userEvent.click(screen.getByRole('button', { name: 'Add and send invitation' }))
    expect(api.userAction).not.toHaveBeenCalled() // a role has to be chosen too
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'Treasurer')
    await userEvent.click(screen.getByRole('button', { name: 'Add and send invitation' }))
    expect(api.userAction).toHaveBeenCalledWith({ action: 'create', email: 'new@example.com', name: 'New Person', property: '821', role: 'Treasurer' })
    expect(await screen.findByText('new@example.com')).toBeInTheDocument()
  })

  it('edits a name and email', async () => {
    api.userAction.mockResolvedValue({ users, me: 'michael@example.com' })
    await start()
    await tab('Members')
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Sue Varon' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit member' })
    const name = within(dialog).getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Susan Varon')
    const email = within(dialog).getByLabelText('Email address')
    await userEvent.clear(email)
    await userEvent.type(email, 'susan@example.com')
    expect(within(dialog).getByLabelText('Property')).toHaveValue('817')
    await userEvent.selectOptions(within(dialog).getByLabelText('Property'), '825')
    expect(within(dialog).getByLabelText('Role')).toHaveValue('HOA Member')
    await userEvent.selectOptions(within(dialog).getByLabelText('Role'), 'President')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(api.userAction).toHaveBeenCalledWith({ action: 'update', email: 'sue@example.com', new_email: 'susan@example.com', name: 'Susan Varon', property: '825', role: 'President' })
  })

  it('confirms before resetting a password or removing a member', async () => {
    api.userAction.mockResolvedValue({ users, me: 'michael@example.com' })
    await start()
    await tab('Members')
    await userEvent.click(await screen.findByRole('button', { name: 'Reset password for Sue Varon' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reset and email' }))
    expect(api.userAction).toHaveBeenCalledWith({ action: 'reset_password', email: 'sue@example.com' })
    await userEvent.click(screen.getByRole('button', { name: 'Remove Sue Varon' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(api.userAction).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Remove Sue Varon' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }))
    expect(api.userAction).toHaveBeenLastCalledWith({ action: 'delete', email: 'sue@example.com' })
  })
})

describe('account', () => {
  it('rejects mismatched passwords and signs out', async () => {
    await start()
    await tab('Account')
    await userEvent.type(screen.getByLabelText('Current password'), 'old-password')
    await userEvent.type(screen.getByLabelText('New password'), 'First-new-pass-1!')
    fireEvent.change(screen.getByLabelText('New password again'), { target: { value: 'different' } })
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('do not match')
    expect(auth.changePassword).not.toHaveBeenCalled()
    await userEvent.click(screen.getAllByRole('button', { name: 'Sign out' })[0])
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})
