import { useCallback, useEffect, useState } from 'react'
import { loadAll, SessionExpiredError } from './api'
import { HouseLogo, IconAccount, IconDocuments, IconMembers, IconMinutes, IconSignOut } from './components/Icons'
import { Login } from './components/Login'
import { isSignedIn, signOut } from './lib/auth'
import type { MeetingSummary, Member } from './lib/minutes'
import { AccountScreen } from './screens/AccountScreen'
import { DocumentsScreen } from './screens/DocumentsScreen'
import { HomeScreen } from './screens/HomeScreen'
import { MembersScreen } from './screens/MembersScreen'
import { MinutesScreen } from './screens/MinutesScreen'

type Tab = 'home' | 'minutes' | 'documents' | 'members' | 'account'

const TABS: { key: Exclude<Tab, 'home'>; label: string; Icon: typeof IconMinutes }[] = [
  { key: 'minutes', label: 'Minutes', Icon: IconMinutes },
  { key: 'documents', label: 'Documents', Icon: IconDocuments },
  { key: 'members', label: 'Members', Icon: IconMembers },
  { key: 'account', label: 'Account', Icon: IconAccount },
]

export function App() {
  const [signedIn, setSignedIn] = useState(isSignedIn())
  const [tab, setTab] = useState<Tab>('home')
  const [meetings, setMeetings] = useState<MeetingSummary[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [me, setMe] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const data = await loadAll()
      setLoadError('')
      setMeetings(data.meetings)
      setMembers(data.members)
      setMe(data.me)
      setLoaded(true)
    } catch (err) {
      if (err instanceof SessionExpiredError) setSignedIn(false)
      else setLoadError(err instanceof Error ? err.message : 'Could not load the site.')
    }
  }, [])

  useEffect(() => {
    if (signedIn) void Promise.resolve().then(refresh)
  }, [signedIn, refresh])

  function leave() {
    signOut()
    setSignedIn(false)
    setLoaded(false)
    setMeetings([])
    setTab('home')
  }

  if (!signedIn) return <Login onDone={() => setSignedIn(true)} />

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand-mark small"><HouseLogo /></span>
          <h1 className="title">
            <button type="button" className="title-link" aria-label="Magnolia Meadows HOA, go to the home page" aria-current={tab === 'home' ? 'page' : undefined} onClick={() => setTab('home')}>
              Magnolia Meadows HOA
            </button>
          </h1>
          <nav className="tabs" aria-label="Main">
            {TABS.map(({ key, label, Icon }) => (
              <button key={key} className={tab === key ? 'tab on' : 'tab'} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}>
                <Icon />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <button type="button" className="signout" onClick={leave} aria-label="Sign out">
            <IconSignOut /> <span>Sign out</span>
          </button>
        </div>
      </header>
      <div className="content">
        {loadError && (
          <p role="alert" className="error banner">
            {loadError} <button className="link" onClick={() => void refresh()}>Retry</button>
          </p>
        )}
        {!loaded && !loadError && <p className="hint">Loading…</p>}
        {loaded && tab === 'home' && <HomeScreen me={me} members={members} meetings={meetings} onGo={setTab} />}
        {/* Minutes stays mounted so a half-filled form survives a look at another tab. */}
        {loaded && (
          <div hidden={tab !== 'minutes'}>
            <MinutesScreen meetings={meetings} members={members} onChanged={() => void refresh()} />
          </div>
        )}
        {loaded && tab === 'documents' && <DocumentsScreen />}
        {loaded && tab === 'members' && <MembersScreen me={me} onChanged={() => void refresh()} />}
        {loaded && tab === 'account' && <AccountScreen me={me} onSignOut={leave} />}
      </div>
    </div>
  )
}
