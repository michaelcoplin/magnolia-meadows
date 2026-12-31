import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptySignature, type Layout, type Meeting } from './lib/minutes'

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
  uploadDocument: vi.fn(),
  deleteDocument: vi.fn(),
  listTemplates: vi.fn(),
  saveTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
  listUsers: vi.fn(),
  userAction: vi.fn(),
}))
vi.mock('./api', () => ({ ...api, SessionExpiredError: class SessionExpiredError extends Error {} }))
const auth = vi.hoisted(() => ({ changePassword: vi.fn() }))
vi.mock('./lib/auth', async (original) => ({ ...(await original<typeof import('./lib/auth')>()), changePassword: auth.changePassword }))

import { App } from './App'

const defaultLayout: Layout = {
  id: 'default',
  name: 'Default',
  sections: [
    { id: 'call_to_order', type: 'call_to_order', title: 'Call to order', items: [] },
    { id: 'roll_call', type: 'roll_call', title: 'Roll call & quorum', items: [] },
    { id: 'assessments', type: 'assessments', title: 'Financial report & annual assessments', items: [] },
    {
      id: 'maintenance', type: 'text', title: 'Maintenance & insurance',
      items: [
        { id: 'landscaping', heading: 'Landscaping & Detention Pond', text: '' },
        { id: 'insurance', heading: 'Liability Insurance', text: '' },
      ],
    },
    { id: 'board', type: 'board', title: 'Board of directors', items: [] },
    { id: 'covenants', type: 'text', title: 'Covenants and restrictions', items: [{ id: 'covenants', heading: '', text: '' }] },
    { id: 'adjournment', type: 'adjournment', title: 'Adjournment', items: [] },
  ],
}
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
  template: defaultLayout,
  texts: { landscaping: 'Keep the landscaper.', insurance: 'Keep the insurance.', covenants: 'Unchanged.' },
  board_unchanged: true,
  board: [
    { office: 'President', name: 'Charles Varon' },
    { office: 'Secretary', name: 'Michael Coplin' },
  ],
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
async function openMeeting() {
  await userEvent.click(screen.getByText('2026 Annual Meeting'))
  await userEvent.click(await screen.findByRole('button', { name: 'Expand all' }))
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
  api.listTemplates.mockResolvedValue({ templates: [], default_template: defaultLayout })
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
    expect(screen.queryByRole('heading', { name: 'How to do the meeting minutes' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Open help' }))
    const help = screen.getByRole('dialog', { name: 'Help' })
    expect(within(help).getByRole('heading', { name: 'How to do the meeting minutes' })).toBeInTheDocument()
    expect(within(help).getByRole('heading', { name: 'Good to know' })).toBeInTheDocument()
    await userEvent.click(within(help).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Help' })).not.toBeInTheDocument()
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
    await openMeeting()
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
    await openMeeting()
    const second = (await screen.findAllByRole('group', { name: 'Members present' }))[1]
    await userEvent.click(within(second).getByRole('checkbox', { name: 'Charles Varon' }))
    expect(screen.getByText(/1 of 2 lots present \(50%\)/)).toBeInTheDocument()
  })

  it('picks the property from a list and ticks members of that property only', async () => {
    api.saveMeeting.mockImplementation(async (m: Meeting) => ({ meeting: m }))
    await start()
    await openMeeting()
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
    await openMeeting()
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
    await openMeeting()
    expect(await screen.findByLabelText('Property address')).toHaveValue('1 Old Rd')
    expect(screen.getByRole('checkbox', { name: /Someone Gone/ })).toBeChecked()
  })

  it('picks board offices from the three positions and names from the members', async () => {
    api.saveMeeting.mockImplementation(async (m: Meeting) => ({ meeting: m }))
    await start()
    await openMeeting()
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
    await openMeeting()
    await userEvent.selectOptions(await screen.findByLabelText('Office'), 'Treasurer')
    expect(screen.getByLabelText('Board member')).toHaveValue('Martin Varon')
  })
  it('shows a server problem instead of failing silently', async () => {    api.saveMeeting.mockRejectedValue(new Error("'meeting date' must be a date"))
    await start()
    await openMeeting()
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("'meeting date' must be a date")
  })

  it('asks before leaving with unsaved changes', async () => {
    await start()
    await openMeeting()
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
    await openMeeting()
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
    await openMeeting()
    await userEvent.type(await screen.findByLabelText('Location'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Make PDF' }))
    expect(api.saveMeeting).toHaveBeenCalledTimes(1)
    const dialog = screen.getByRole('dialog', { name: 'Making your PDF' })
    expect(await within(dialog).findByText('Something went wrong')).toBeInTheDocument()
  })
  it('starts new minutes from the server defaults', async () => {
    await start()
    await userEvent.click(screen.getByRole('button', { name: 'Start new minutes' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Expand all' }))
    expect(await screen.findByLabelText('Location')).toHaveValue(meeting.location)
    expect(api.newMeeting).toHaveBeenCalled()
  })
})

describe('minutes sections and templates', () => {
  const open = async () => {
    await start()
    await userEvent.click(screen.getByText('2026 Annual Meeting'))
    await screen.findByRole('button', { name: 'Expand all' })
  }
  const section = (name: string) => screen.getByRole('button', { name })

  it('loads every section collapsed and opens one when it is clicked', async () => {
    await open()
    for (const name of ['Meeting', 'Roll call & quorum', 'Maintenance & insurance', 'Board of directors', 'Signatures']) {
      expect(section(name)).toHaveAttribute('aria-expanded', 'false')
    }
    expect(screen.queryByLabelText('Location')).not.toBeInTheDocument()
    await userEvent.click(section('Meeting'))
    expect(section('Meeting')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Location')).toBeInTheDocument()
    expect(screen.queryByLabelText('Property address')).not.toBeInTheDocument()
    await userEvent.click(section('Meeting'))
    expect(screen.queryByLabelText('Location')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getByLabelText('Location')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(screen.queryByLabelText('Location')).not.toBeInTheDocument()
  })

  it('renames a section, removes a sub section and saves the result as a new template', async () => {
    api.saveTemplate.mockImplementation(async (name: string, sections: Layout['sections']) => {
      const saved = { id: 't1', name, sections }
      return { templates: [saved], default_template: defaultLayout, saved }
    })
    api.saveMeeting.mockImplementation(async (m: Meeting) => ({ meeting: m }))
    await open()
    await userEvent.click(section('Template: Default'))
    await userEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    const title = screen.getByDisplayValue('Maintenance & insurance')
    await userEvent.clear(title)
    await userEvent.type(title, 'Maintenance')
    await userEvent.click(screen.getByRole('button', { name: 'Remove sub section Liability Insurance' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }))
    expect(section('Maintenance')).toBeInTheDocument()
    expect(screen.queryByLabelText('Liability Insurance')).not.toBeInTheDocument()
    expect(screen.getByText(/Changed from the built-in Default template/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save as new template' }))
    await userEvent.type(screen.getByLabelText('Template name'), 'Short')
    await userEvent.click(screen.getByRole('button', { name: 'Save template' }))
    expect(await screen.findByRole('button', { name: 'Template: Short' })).toBeInTheDocument()
    const [name, sections] = api.saveTemplate.mock.calls[0]
    expect(name).toBe('Short')
    const maintenance = sections.find((s: { id: string }) => s.id === 'maintenance')
    expect(maintenance.title).toBe('Maintenance')
    expect(maintenance.items).toEqual([{ id: 'landscaping', heading: 'Landscaping & Detention Pond', text: 'Keep the landscaper.' }])

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.saveMeeting).toHaveBeenCalled())
    expect(api.saveMeeting.mock.calls[0][0].template).toMatchObject({ id: 't1', name: 'Short' })
  })

  it('adds a new section and sub section with their own wording', async () => {
    await open()
    await userEvent.click(section('Template: Default'))
    await userEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add a section' }))
    const titles = screen.getAllByLabelText('Section title') as HTMLInputElement[]
    const added = titles.find((i) => i.value === 'New section')!
    await userEvent.clear(added)
    await userEvent.type(added, 'Safety')
    expect(section('Safety')).toBeInTheDocument()
    // new sections sit before Adjournment
    const names = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(names.indexOf('Safety›')).toBe(names.indexOf('Adjournment›') - 1)
    await userEvent.type(screen.getAllByLabelText('Safety').at(-1)!, 'Fence checked.')
    expect(screen.getAllByLabelText('Safety').at(-1)).toHaveValue('Fence checked.')
  })

  it('loads a saved template, keeps typed wording, and reverts to the default', async () => {
    const short: Layout = { id: 't1', name: 'Short', sections: defaultLayout.sections.filter((s) => s.id !== 'covenants') }
    api.listTemplates.mockResolvedValue({ templates: [short], default_template: defaultLayout })
    await open()
    await userEvent.click(section('Template: Default'))
    expect(await screen.findByRole('button', { name: 'Load Short' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revert to Default' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Load Short' }))
    expect(section('Template: Short')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Covenants and restrictions' })).not.toBeInTheDocument()
    expect(screen.getByText('You have unsaved changes.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Revert to Default' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Use Default' }))
    expect(section('Template: Default')).toBeInTheDocument()
    expect(section('Covenants and restrictions')).toBeInTheDocument()
    await userEvent.click(section('Covenants and restrictions'))
    expect(screen.getByLabelText('Covenants and restrictions')).toHaveValue('Unchanged.')
  })

  it('renames and deletes a saved template, never the built-in Default', async () => {
    const short: Layout = { id: 't1', name: 'Short', sections: defaultLayout.sections }
    api.listTemplates.mockResolvedValue({ templates: [short], default_template: defaultLayout })
    api.saveTemplate.mockResolvedValue({ templates: [{ ...short, name: 'Brief' }], default_template: defaultLayout, saved: { ...short, name: 'Brief' } })
    api.deleteTemplate.mockResolvedValue({ templates: [], default_template: defaultLayout })
    await open()
    await userEvent.click(section('Template: Default'))
    expect(screen.queryByRole('button', { name: 'Rename Default' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Default' })).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Short' }))
    const input = screen.getByLabelText('New template name')
    await userEvent.clear(input)
    await userEvent.type(input, 'Brief')
    await userEvent.click(within(input.closest('form')!).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('button', { name: 'Load Brief' })).toBeInTheDocument()
    expect(api.saveTemplate).toHaveBeenCalledWith('Brief', short.sections, 't1')
    await userEvent.click(screen.getByRole('button', { name: 'Delete Brief' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Load Brief' })).not.toBeInTheDocument())
    expect(api.deleteTemplate).toHaveBeenCalledWith('t1')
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

  it('uploads into an existing or new category and only removes uploaded documents', async () => {
    const added = { key: 'documents/Insurance/Policy.pdf', group: 'Insurance', name: 'Policy', size: 2000, modified: '', removable: true }
    api.uploadDocument.mockResolvedValue({ document: added, documents: [...(await api.listDocuments()).documents, added] })
    api.deleteDocument.mockResolvedValue({ documents: (await api.listDocuments()).documents })
    await start()
    await tab('Documents')
    await screen.findByRole('heading', { name: 'Governing Documents' })
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Upload a document' }))
    const category = screen.getByLabelText('Category')
    expect(within(category).getAllByRole('option').map((o) => o.textContent)).toEqual(['Governing Documents', 'Registration', 'New category…'])
    await userEvent.upload(screen.getByLabelText('File (PDF, Word or image)'), new File(['%PDF-1.4'], 'Policy.pdf', { type: 'application/pdf' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Policy')
    await userEvent.selectOptions(category, '__new__')
    await userEvent.type(screen.getByLabelText('New category name'), 'Insurance')
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(api.uploadDocument).toHaveBeenCalledWith('Insurance', 'Policy', expect.any(String))
    expect(await screen.findByRole('heading', { name: 'Insurance' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Remove Policy' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }))
    expect(api.deleteDocument).toHaveBeenCalledWith('documents/Insurance/Policy.pdf')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Insurance' })).not.toBeInTheDocument())
  })

  it('uploads Word and image files and labels and opens them by type', async () => {
    const docx = { key: 'documents/Forms/Application.docx', group: 'Forms', name: 'Application', ext: 'docx', size: 2000, modified: '', removable: true }
    const img = { key: 'documents/Forms/Gate.png', group: 'Forms', name: 'Gate', ext: 'png', size: 3000, modified: '', removable: true }
    api.uploadDocument.mockResolvedValueOnce({ document: docx, documents: [docx] }).mockResolvedValueOnce({ document: img, documents: [docx, img] })
    api.documentLink.mockResolvedValue({ url: 'https://signed.example/Gate.png' })
    await start()
    await tab('Documents')
    for (const [file, title] of [['Application.docx', 'Application'], ['Gate.png', 'Gate']]) {
      await userEvent.click(await screen.findByRole('button', { name: 'Upload a document' }))
      await userEvent.upload(screen.getByLabelText('File (PDF, Word or image)'), new File(['x'], file))
      expect(screen.getByLabelText('Title')).toHaveValue(title)
      if (file.endsWith('docx')) {
        await userEvent.selectOptions(screen.getByLabelText('Category'), '__new__')
        await userEvent.type(screen.getByLabelText('New category name'), 'Forms')
      } else {
        await userEvent.selectOptions(screen.getByLabelText('Category'), 'Forms')
      }
      await userEvent.click(screen.getByRole('button', { name: 'Upload' }))
      await screen.findByRole('button', { name: new RegExp('^' + title) })
    }
    expect(api.uploadDocument).toHaveBeenNthCalledWith(1, 'Forms', 'Application', expect.any(String))
    expect(api.uploadDocument).toHaveBeenNthCalledWith(2, 'Forms', 'Gate', expect.any(String))
    expect(screen.getByText('Word, 2 KB')).toBeInTheDocument()
    expect(screen.getByText('Image, 3 KB')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Gate/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Gate' })
    expect(await within(dialog).findByRole('link', { name: 'Open the image' })).toHaveAttribute('href', 'https://signed.example/Gate.png')
  })

  it('rejects files that are not PDF, Word or image files', async () => {
    await start()
    await tab('Documents')
    await userEvent.click(await screen.findByRole('button', { name: 'Upload a document' }))
    await userEvent.upload(screen.getByLabelText('File (PDF, Word or image)'), new File(['x'], 'notes.txt', { type: 'text/plain' }), { applyAccept: false })
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(await screen.findByText('Only PDF, Word and image files can be uploaded.')).toBeInTheDocument()
    expect(api.uploadDocument).not.toHaveBeenCalled()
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
