export function Pick({ label, value, onChange, options, all = 'All' }: {
  label: string
  value: string
  onChange: (v: string) => void
  options: string[][]
  all?: string
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="field-control" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  )
}
