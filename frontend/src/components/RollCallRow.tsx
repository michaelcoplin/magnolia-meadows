import {
  fullAddress,
  joinNames,
  memberLabel,
  propertyOf,
  PROPERTIES,
  splitNames,
  type Lot,
  type Member,
} from '../lib/minutes'

// One property in the roll call: pick the address, then tick which of its members were present.
export function RollCallRow({
  lot,
  members,
  takenProperties,
  canRemove,
  onChange,
  onRemove,
}: {
  lot: Lot
  members: Member[]
  takenProperties: string[]
  canRemove: boolean
  onChange: (patch: Partial<Lot>) => void
  onRemove: () => void
}) {
  const property = propertyOf(lot.address)
  const options = PROPERTIES.filter((p) => p === property || !takenProperties.includes(p)).map((p) => ({
    value: fullAddress(p),
    label: `${p} Austin Dr`,
  }))
  // An address typed by hand in older minutes stays selectable so nothing is lost.
  if (lot.address && !property) options.push({ value: lot.address, label: lot.address })

  const names = members.filter((m) => m.property === property).map(memberLabel)
  const present = splitNames(lot.members)
  const others = present.filter((n) => !names.includes(n))
  const everyone = [...names, ...others]
  const allPresent = names.length > 0 && names.every((n) => present.includes(n))

  const toggle = (name: string) =>
    onChange({ members: joinNames(everyone.filter((n) => (n === name ? !present.includes(n) : present.includes(n)))) })

  return (
    <div className="sub-card">
      <label>
        Property address
        <select
          value={lot.address}
          onChange={(e) => onChange({ address: e.target.value, members: '' })}
        >
          {!lot.address && <option value="">Choose a property</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>

      <fieldset className="who">
        <legend>Members present</legend>
        {everyone.length === 0 && (
          <p className="hint">
            {property ? `No members are assigned to ${property} Austin Dr yet. Set a member's property on the Members page.` : 'Choose a property first.'}
          </p>
        )}
        {everyone.map((name) => (
          <label key={name} className="check">
            <input type="checkbox" checked={present.includes(name)} onChange={() => toggle(name)} />
            {name}
            {others.includes(name) && <span className="sub">not a current member of this property</span>}
          </label>
        ))}
        {names.length > 1 && (
          <button
            type="button"
            className="link"
            onClick={() => onChange({ members: joinNames(allPresent ? others : [...names, ...others]) })}
          >
            {allPresent ? 'Clear' : 'Select all'}
          </button>
        )}
      </fieldset>

      <div className="grid2">
        <label>
          Votes
          <input type="number" min={0} max={10} value={lot.votes} onChange={(e) => onChange({ votes: Number(e.target.value) })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={lot.paid} onChange={(e) => onChange({ paid: e.target.checked })} />
          Assessment paid
        </label>
      </div>
      {canRemove && (
        <button type="button" className="danger" onClick={onRemove}>Remove this property</button>
      )}
    </div>
  )
}
