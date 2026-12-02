import { GEN_RANGE, generationLabelFull } from '../lib/format'

interface Props {
  value: number
  onChange: (gen: number) => void
}

/** 辈分下拉：以参考代映射为「祖上N代 / 同辈 / 子嗣N代」，底层仍存绝对代次 */
export default function GenerationSelect({ value, onChange }: Props) {
  const options = GEN_RANGE.includes(value) ? GEN_RANGE : [value, ...GEN_RANGE]
  return (
    <div className="field">
      <label className="label">辈分</label>
      <select className="select" value={value} onChange={(e) => onChange(Number(e.target.value) || 1)}>
        {options.map((g) => <option key={g} value={g}>{generationLabelFull(g)}</option>)}
      </select>
    </div>
  )
}
