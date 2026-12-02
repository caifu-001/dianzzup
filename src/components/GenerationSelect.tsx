import { GEN_RANGE, generationLabelFull, generationNameLabel, parseGenerationNames } from '../lib/format'

interface Props {
  value: number
  onChange: (gen: number) => void
  /** 族谱字辈排序，如「政|贤|圣|顺」 */
  generationNames?: string
}

/** 辈分下拉：直接显示字辈名称，底层仍存绝对代次 */
export default function GenerationSelect({ value, onChange, generationNames }: Props) {
  const options = GEN_RANGE.includes(value) ? GEN_RANGE : [value, ...GEN_RANGE]
  const names = parseGenerationNames(generationNames)
  const currentName = generationNameLabel(generationNames, value)

  return (
    <div className="field">
      <label className="label">辈分（关联字辈）</label>
      <select className="select" value={value} onChange={(e) => onChange(Number(e.target.value) || 1)}>
        {options.map((g) => {
          const name = generationNameLabel(generationNames, g)
          return (
            <option key={g} value={g}>
              {generationLabelFull(g)}{name ? ` · ${name}` : ''}
            </option>
          )
        })}
      </select>
      {names.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center', marginTop: 6 }}>
          <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>字辈顺序：</span>
          {names.map((name, i) => {
            const g = i + 1
            const active = g === value
            return (
              <span key={`${name}-${g}`} className={`badge badge-gen`}
                style={{
                  fontSize: 10,
                  padding: '2px 7px',
                  background: active ? 'var(--vermilion)' : '#f5ecd6',
                  color: active ? '#fff' : '#8a6a1f',
                }}
                title={`第 ${g} 代 · ${name}`}>
                {name}
              </span>
            )
          })}
        </div>
      ) : (
        <div style={{ fontSize: 11, color: '#9c8c76', marginTop: 4 }}>
          尚未设置字辈排序，可在顶部「字辈」按钮中添加
        </div>
      )}
      {currentName && (
        <div style={{ fontSize: 11, color: 'var(--vermilion)', marginTop: 4 }}>
          当前代字辈：「{currentName}」—— 姓名中建议含此字
        </div>
      )}
    </div>
  )
}
