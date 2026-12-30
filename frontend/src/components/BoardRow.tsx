import { BOARD_OFFICES, memberLabel, type BoardRow as Row, type Member } from '../lib/minutes'

// One line of the board list: the office is one of the three board positions and the name is
// picked from the members. Choosing an office fills in the member who holds it, when there is one.
export function BoardRow({
  row,
  members,
  takenOffices,
  canRemove,
  onChange,
  onRemove,
}: {
  row: Row
  members: Member[]
  takenOffices: string[]
  canRemove: boolean
  onChange: (patch: Partial<Row>) => void
  onRemove: () => void
}) {
  const offices: string[] = BOARD_OFFICES.filter((o) => o === row.office || !takenOffices.includes(o))
  if (row.office && !offices.includes(row.office)) offices.push(row.office) // older free-form value
  const names = members.map(memberLabel)
  if (row.name && !names.includes(row.name)) names.push(row.name) // someone no longer a member

  function chooseOffice(office: string) {
    const holder = members.find((m) => m.role === office)
    onChange({ office, ...(row.name ? {} : holder ? { name: memberLabel(holder) } : {}) })
  }

  return (
    <div className="sub-card">
      <div className="grid2">
        <label>
          Office
          <select value={row.office} onChange={(e) => chooseOffice(e.target.value)}>
            {!row.office && <option value="">Choose an office</option>}
            {offices.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </label>
        <label>
          Board member
          <select value={row.name} onChange={(e) => onChange({ name: e.target.value })}>
            {!row.name && <option value="">Choose a member</option>}
            {names.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {canRemove && <button type="button" className="danger" onClick={onRemove}>Remove this row</button>}
    </div>
  )
}
