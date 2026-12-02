import type { DateType, DateValue } from '../lib/format'

interface Props {
  value: string | null
  onChange: (encoded: string | null) => void
  /** birth = 出生日期；death = 逝世日期（多一个「在世」选项） */
  kind: 'birth' | 'death'
  label: string
  encode: (v: DateValue) => string | null
  parse: (v: string | null | undefined) => DateValue
}

/** 日期选择器：类型可选（阳历准确日期 / 农历 / 不详，逝世另含在世）+ 具体日期 */
export default function DateField({ value, onChange, kind, label, encode, parse }: Props) {
  const current = parse(value)

  function setType(type: DateType) {
    if (type === 'empty') { onChange(null); return }
    onChange(encode({ type, date: type === 'solar' || type === 'lunar' ? current.date : '' }))
  }
  function setDate(date: string) {
    onChange(encode({ type: current.type === 'lunar' ? 'lunar' : 'solar', date }))
  }

  const needsDate = current.type === 'solar' || current.type === 'lunar'

  return (
    <div className="field">
      <label className="label">{label}</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <select className="select" value={current.type} onChange={(e) => setType(e.target.value as DateType)} style={{ flex: '0 0 100px' }}>
          {kind === 'death' && <option value="alive">在世</option>}
          <option value="solar">阳历</option>
          <option value="lunar">农历</option>
          <option value="unknown">不详</option>
          {(current.type === 'empty') && <option value="empty">未填</option>}
        </select>
        {needsDate && (
          <input className="input" type="date" value={current.date} onChange={(e) => setDate(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        )}
      </div>
    </div>
  )
}
