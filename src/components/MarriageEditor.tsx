import { useState } from 'react'
import { Plus, Trash2, ChevronDown, ChevronUp, UserPlus } from 'lucide-react'
import type { MarriageDraft, ChildDraft, Gender, Member } from '../lib/types'
import { uploadPhoto } from '../lib/db'
import AreaSelect from './AreaSelect'
import DateField from './DateField'
import { parseDateValue, encodeDateValue, generationNameLabel } from '../lib/format'

interface Props {
  owner: Member | null
  drafts: MarriageDraft[]
  onChange: (drafts: MarriageDraft[]) => void
  isFemale: boolean
  /** 当前成员代次；新增子女会自动归入下一代的对应字辈 */
  generation?: number
  generationNames?: string
}

const CHINESE_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

function orderLabel(n: number) {
  return CHINESE_NUM[n - 1] || String(n)
}

function emptyChild(): ChildDraft {
  return {
    key: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '', gender: 'male', id_card: '', birth_date: null, death_date: null,
    birthplace: '', current_household: '', occupation: '', bio: '', photo_url: '', is_deceased: false,
  }
}

export function emptyMarriage(order: number): MarriageDraft {
  return {
    key: `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    order_index: order,
    spouse_name: '', spouse_gender: order === 1 ? 'female' : 'female', spouse_id_card: '',
    spouse_birth_date: null, spouse_death_date: null, spouse_birthplace: '', spouse_current_household: '',
    spouse_occupation: '', spouse_bio: '', spouse_photo_url: '',
    start_date: null, end_date: null, note: '', children: [],
  }
}

export default function MarriageEditor({ owner, drafts, onChange, isFemale, generation, generationNames }: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [uploading, setUploading] = useState<Record<string, boolean>>({})
  const childGeneration = (generation ?? owner?.generation ?? 1) + 1
  const childGenName = generationNameLabel(generationNames, childGeneration)

  function patchMarriage(key: string, patch: Partial<MarriageDraft>) {
    onChange(drafts.map((d) => d.key === key ? { ...d, ...patch } : d))
  }

  function patchChild(mKey: string, cKey: string, patch: Partial<ChildDraft>) {
    onChange(drafts.map((d) => d.key === mKey
      ? { ...d, children: d.children.map((c) => c.key === cKey ? { ...c, ...patch } : c) }
      : d))
  }

  function addMarriage() {
    const next = emptyMarriage(drafts.length + 1)
    onChange([...drafts, next])
    setExpanded((e) => ({ ...e, [next.key]: true }))
  }

  function removeMarriage(key: string) {
    onChange(drafts.filter((d) => d.key !== key).map((d, i) => ({ ...d, order_index: i + 1 })))
  }

  function addChild(mKey: string) {
    const d = drafts.find((x) => x.key === mKey)
    if (!d) return
    patchMarriage(mKey, { children: [...d.children, emptyChild()] })
  }

  function removeChild(mKey: string, cKey: string) {
    const d = drafts.find((x) => x.key === mKey)
    if (!d) return
    patchMarriage(mKey, { children: d.children.filter((c) => c.key !== cKey) })
  }

  async function upload(key: string, file: File, mKey: string, cKey?: string) {
    setUploading((u) => ({ ...u, [key]: true }))
    try {
      const url = await uploadPhoto(file)
      if (cKey) patchChild(mKey, cKey, { photo_url: url })
      else patchMarriage(mKey, { spouse_photo_url: url })
    } finally {
      setUploading((u) => ({ ...u, [key]: false }))
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div>
          <h3 style={{ fontSize: 15, margin: 0, color: 'var(--vermilion)' }}>婚姻与子女</h3>
          <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginTop: 3 }}>
            {isFemale
              ? '按族谱规则，女性成员记录到配偶与子女为止，子女后代不再录入本族谱'
              : '可依次添加多任配偶，并分别记录每任配偶所生子女'}
          </div>
        </div>
        <button type="button" className="btn btn-sm" onClick={addMarriage}><Plus size={13} /> 添加配偶</button>
      </div>

      {drafts.length === 0 && (
        <div style={{ fontSize: 13, color: '#9c8c76', padding: '10px 0' }}>暂无配偶记录，点击「添加配偶」开始录入</div>
      )}

      {drafts.map((m, idx) => {
        const open = expanded[m.key] ?? true
        return (
          <div key={m.key} style={{ border: '1px solid var(--line)', borderRadius: 8, marginBottom: 12, background: '#fffdf7' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', background: '#faf5e9', borderBottom: '1px solid var(--line)' }}>
              <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 2 }}
                onClick={() => setExpanded((e) => ({ ...e, [m.key]: !open }))}>
                {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              <span className="badge badge-gen">第{orderLabel(idx + 1)}任</span>
              <b style={{ fontSize: 14, flex: 1 }}>{m.spouse_name || '未填写配偶姓名'}</b>
              <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>{m.children.length} 位子女</span>
              <button type="button" className="btn btn-ghost btn-sm btn-danger" style={{ padding: '2px 6px' }}
                onClick={() => removeMarriage(m.key)}><Trash2 size={13} /></button>
            </div>

            {open && (
              <div style={{ padding: 12 }}>
                <div className="row">
                  <div className="field" style={{ flex: 2 }}>
                    <label className="label">配偶姓名</label>
                    <input className="input" value={m.spouse_name} onChange={(e) => patchMarriage(m.key, { spouse_name: e.target.value })} placeholder="配偶姓名" />
                  </div>
                  <div className="field" style={{ flex: '0 0 110px' }}>
                    <label className="label">性别</label>
                    <select className="select" value={m.spouse_gender}
                      onChange={(e) => patchMarriage(m.key, { spouse_gender: e.target.value as Gender })}>
                      <option value="female">女</option>
                      <option value="male">男</option>
                      <option value="other">其他</option>
                    </select>
                  </div>
                  <div className="field" style={{ flex: 2 }}>
                    <label className="label">身份证号（选填）</label>
                    <input className="input" value={m.spouse_id_card} onChange={(e) => patchMarriage(m.key, { spouse_id_card: e.target.value })} placeholder="选填" />
                  </div>
                </div>
                <div className="row">
                  <div className="field">
                    <label className="label">结婚日期</label>
                    <input className="input" type="date" value={m.start_date || ''} onChange={(e) => patchMarriage(m.key, { start_date: e.target.value || null })} />
                  </div>
                  <DateField kind="birth" label="配偶出生日期" value={m.spouse_birth_date}
                    parse={parseDateValue} encode={encodeDateValue}
                    onChange={(v) => patchMarriage(m.key, { spouse_birth_date: v })} />
                  <DateField kind="death" label="配偶逝世日期" value={m.spouse_death_date}
                    parse={parseDateValue} encode={encodeDateValue}
                    onChange={(v) => patchMarriage(m.key, { spouse_death_date: v })} />
                </div>
                <div className="row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <AreaSelect label="配偶籍贯（省 / 市 / 区县）" value={m.spouse_birthplace} onChange={(v) => patchMarriage(m.key, { spouse_birthplace: v })} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <AreaSelect label="配偶现户口地（省 / 市 / 区县，选填）" value={m.spouse_current_household} onChange={(v) => patchMarriage(m.key, { spouse_current_household: v })} />
                  </div>
                </div>
                <div className="row">
                  <div className="field">
                    <label className="label">配偶职业</label>
                    <input className="input" value={m.spouse_occupation} onChange={(e) => patchMarriage(m.key, { spouse_occupation: e.target.value })} placeholder="选填" />
                  </div>
                </div>
                <div className="row" style={{ alignItems: 'center' }}>
                  <div className="field" style={{ flex: 2 }}>
                    <label className="label">备注</label>
                    <input className="input" value={m.note} onChange={(e) => patchMarriage(m.key, { note: e.target.value })} placeholder="选填" />
                  </div>
                  <div className="field" style={{ flex: 1 }}>
                    <label className="label">配偶照片</label>
                    <label className="btn btn-sm" style={{ position: 'relative', overflow: 'hidden' }}>
                      {uploading[`s-${m.key}`] ? '上传中…' : m.spouse_photo_url ? '更换照片' : '选择照片'}
                      <input type="file" accept="image/*" style={{ position: 'absolute', inset: 0, opacity: 0 }}
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(`s-${m.key}`, f, m.key) }} />
                    </label>
                  </div>
                </div>

                {/* 子女列表 */}
                <div style={{ marginTop: 8, paddingTop: 10, borderTop: '1px dashed var(--line)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
                      第{orderLabel(idx + 1)}任的子女
                      <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--vermilion)', marginLeft: 8 }}>
                        归入第{childGeneration}代{childGenName ? ` · ${childGenName}` : ''}
                      </span>
                    </span>
                    <button type="button" className="btn btn-sm" onClick={() => addChild(m.key)}><UserPlus size={13} /> 添加子女</button>
                  </div>
                  {m.children.length === 0 && (
                    <div style={{ fontSize: 12, color: '#9c8c76', padding: '6px 0' }}>该任配偶暂无子女记录</div>
                  )}
                  {m.children.map((c, ci) => (
                    <div key={c.key} style={{ border: '1px solid #ebe0c9', borderRadius: 6, padding: 10, marginBottom: 8, background: '#fffefb' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <b style={{ fontSize: 13 }}>子女 {ci + 1}</b>
                        <button type="button" className="btn btn-ghost btn-sm btn-danger" style={{ padding: '2px 6px' }}
                          onClick={() => removeChild(m.key, c.key)}><Trash2 size={13} /></button>
                      </div>
                      <div className="row">
                        <div className="field" style={{ flex: 2 }}>
                          <label className="label">姓名 *</label>
                          <input className="input" value={c.name} onChange={(e) => patchChild(m.key, c.key, { name: e.target.value })} placeholder="子女姓名" />
                        </div>
                        <div className="field" style={{ flex: '0 0 100px' }}>
                          <label className="label">性别 *</label>
                          <select className="select" value={c.gender} onChange={(e) => patchChild(m.key, c.key, { gender: e.target.value as Gender })}>
                            <option value="male">男</option>
                            <option value="female">女</option>
                            <option value="other">其他</option>
                          </select>
                        </div>
                        <div className="field" style={{ flex: 2 }}>
                          <label className="label">身份证号（选填）</label>
                          <input className="input" value={c.id_card} onChange={(e) => patchChild(m.key, c.key, { id_card: e.target.value })} placeholder="选填" />
                        </div>
                      </div>
                      <div className="row">
                        <DateField kind="birth" label="出生日期" value={c.birth_date}
                          parse={parseDateValue} encode={encodeDateValue}
                          onChange={(v) => patchChild(m.key, c.key, { birth_date: v })} />
                        <DateField kind="death" label="逝世日期" value={c.death_date}
                          parse={parseDateValue} encode={encodeDateValue}
                          onChange={(v) => patchChild(m.key, c.key, { death_date: v, is_deceased: v !== null && v !== 'A' })} />
                        <div className="field">
                          <label className="label">职业</label>
                          <input className="input" value={c.occupation} onChange={(e) => patchChild(m.key, c.key, { occupation: e.target.value })} placeholder="选填" />
                        </div>
                      </div>
                      <div className="row">
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <AreaSelect label="出生地（省 / 市 / 区县）" value={c.birthplace} onChange={(v) => patchChild(m.key, c.key, { birthplace: v })} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <AreaSelect label="现户口地（省 / 市 / 区县，选填）" value={c.current_household} onChange={(v) => patchChild(m.key, c.key, { current_household: v })} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}

      {owner && drafts.length > 1 && (
        <div style={{ fontSize: 11, color: 'var(--ink-soft)' }}>
          提示：{owner.name} 共 {drafts.length} 任配偶，子女已按所属婚姻分别归档。
        </div>
      )}
    </div>
  )
}
