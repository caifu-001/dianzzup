import { useEffect, useRef, useState } from 'react'
import { X, Upload, ImagePlus, AlertCircle } from 'lucide-react'
import type { Member, Marriage, Gender, MarriageDraft, ChildDraft } from '../lib/types'
import { uploadPhoto } from '../lib/db'
import type { MemberInput } from '../lib/db'
import MarriageEditor from './MarriageEditor'
import AreaSelect from './AreaSelect'
import GenerationSelect from './GenerationSelect'
import DateField from './DateField'
import { parseDateValue, encodeDateValue, isAliveFromDate, generationNameLabel } from '../lib/format'

interface Props {
  members: Member[]
  marriages: Marriage[]
  initial?: Member | null
  defaultGeneration?: number
  /** 以该成员为中心录入（账号绑定成员），其子女选项默认只列本支候选 */
  focusMemberId?: string | null
  /** 族谱字辈排序，如「政|贤|圣|顺」；用于辈分下拉与子女代次提示 */
  generationNames?: string
  /** 快速新建上一代成员（父母不在列表中时使用） */
  onQuickCreateMember: (name: string, gender: Gender, generation: number) => Promise<Member>
  /** 把婚姻记录中的文本配偶转为正式成员并返回 */
  onPromoteSpouse: (marriageId: string, generation: number) => Promise<Member>
  onSave: (input: MemberInput, drafts: MarriageDraft[], linkedChildIds: string[]) => Promise<void>
  onClose: () => void
}

const empty: MemberInput = {
  name: '', gender: 'male', id_card: '', generation: 1,
  father_id: null, mother_id: null, marriage_id: null,
  birth_date: null, death_date: null, birthplace: '', current_household: '', occupation: '', bio: '',
  photo_url: '', is_deceased: false, display_order: 0,
}

function marriageToDraft(m: Marriage, children: Member[]): MarriageDraft {
  return {
    key: m.id, id: m.id, spouse_member_id: m.spouse_member_id, order_index: m.order_index,
    spouse_name: m.spouse_name, spouse_gender: m.spouse_gender,
    spouse_id_card: m.spouse_id_card, spouse_birth_date: m.spouse_birth_date,
    spouse_death_date: m.spouse_death_date, spouse_birthplace: m.spouse_birthplace,
    spouse_current_household: m.spouse_current_household,
    spouse_occupation: m.spouse_occupation, spouse_bio: m.spouse_bio,
    spouse_photo_url: m.spouse_photo_url, start_date: m.start_date, end_date: m.end_date,
    note: m.note,
    children: children.map((c): ChildDraft => ({
      key: c.id, id: c.id, name: c.name, gender: c.gender, id_card: c.id_card,
      birth_date: c.birth_date, death_date: c.death_date, birthplace: c.birthplace,
      current_household: c.current_household,
      occupation: c.occupation, bio: c.bio, photo_url: c.photo_url, is_deceased: c.is_deceased,
    })),
  }
}

export default function MemberForm({ members, marriages, initial, defaultGeneration, focusMemberId, generationNames, onQuickCreateMember, onPromoteSpouse, onSave, onClose }: Props) {
  const [form, setForm] = useState<MemberInput>(() => initial
    ? {
        name: initial.name, gender: initial.gender, id_card: initial.id_card || '',
        generation: initial.generation, father_id: initial.father_id, mother_id: initial.mother_id,
        marriage_id: initial.marriage_id, birth_date: initial.birth_date, death_date: initial.death_date,
        birthplace: initial.birthplace, current_household: initial.current_household,
        occupation: initial.occupation, bio: initial.bio,
        photo_url: initial.photo_url, is_deceased: initial.is_deceased, display_order: initial.display_order,
      }
    : { ...empty, generation: defaultGeneration ?? 1, display_order: members.length + 1 })

  const [drafts, setDrafts] = useState<MarriageDraft[]>(() => {
    if (!initial) return []
    const own = marriages.filter((m) => m.person_id === initial.id)
    return own.map((m) => marriageToDraft(m, members.filter((c) => c.marriage_id === m.id)))
  })

  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // 关联已有成员为子女（father_id/mother_id 指向当前成员）
  const [linkedChildren, setLinkedChildren] = useState<string[]>(() => {
    if (!initial) return []
    return members.filter((m) => m.father_id === initial.id || m.mother_id === initial.id).map((m) => m.id)
  })
  // 父母不在当前族谱成员列表时，可直接填写姓名自动新建上一代成员
  const [newFatherName, setNewFatherName] = useState('')
  const [newMotherName, setNewMotherName] = useState('')

  // 仅在切换编辑对象时重置表单；不依赖 members/marriages 数组引用，
  // 否则后台静默刷新会覆盖用户正在填写的内容。
  const initialId = initial?.id ?? ''
  const lastInitialId = useRef(initialId)
  useEffect(() => {
    if (!initial || lastInitialId.current === initialId) return
    lastInitialId.current = initialId
    setForm({
      name: initial.name, gender: initial.gender, id_card: initial.id_card || '',
      generation: initial.generation, father_id: initial.father_id, mother_id: initial.mother_id,
      marriage_id: initial.marriage_id, birth_date: initial.birth_date, death_date: initial.death_date,
      birthplace: initial.birthplace, current_household: initial.current_household,
      occupation: initial.occupation, bio: initial.bio,
      photo_url: initial.photo_url, is_deceased: initial.is_deceased, display_order: initial.display_order,
    })
    const own = marriages.filter((m) => m.person_id === initial.id)
    setDrafts(own.map((m) => marriageToDraft(m, members.filter((c) => c.marriage_id === m.id))))
    setLinkedChildren(members.filter((m) => m.father_id === initial.id || m.mother_id === initial.id).map((m) => m.id))
  }, [initialId])

  function set<K extends keyof MemberInput>(key: K, value: MemberInput[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function handlePhoto(file: File) {
    setUploading(true)
    setError('')
    try {
      const url = await uploadPhoto(file)
      set('photo_url', url)
    } catch (e) {
      setError(`照片上传失败：${(e as Error).message}`)
    } finally {
      setUploading(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) { setError('请填写姓名'); return }
    for (const d of drafts) {
      if (!d.spouse_name.trim()) { setError(`请填写第 ${d.order_index} 任配偶的姓名`); return }
      for (const c of d.children) {
        if (!c.name.trim()) { setError('请填写子女姓名'); return }
      }
    }
    setSaving(true)
    setError('')
    try {
      let fatherId = form.father_id
      let motherId = form.mother_id
      if (fatherId?.startsWith('spouse:')) {
        fatherId = (await onPromoteSpouse(fatherId.slice(7), parentGeneration)).id
      }
      if (motherId?.startsWith('spouse:')) {
        motherId = (await onPromoteSpouse(motherId.slice(7), parentGeneration)).id
      }
      if (!fatherId && newFatherName.trim()) {
        const created = await onQuickCreateMember(newFatherName.trim(), 'male', parentGeneration)
        fatherId = created.id
      }
      if (!motherId && newMotherName.trim()) {
        const created = await onQuickCreateMember(newMotherName.trim(), 'female', parentGeneration)
        motherId = created.id
      }
      await onSave({
        ...form,
        father_id: fatherId,
        mother_id: motherId,
        name: form.name.trim(),
        id_card: form.id_card.trim(),
        birth_date: form.birth_date || null,
        death_date: form.death_date || null,
        is_deceased: !isAliveFromDate(form.death_date),
      }, drafts, linkedChildren)
      onClose()
    } catch (err) {
      setError(`保存失败：${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  // 父母应为上一代成员；已选中的旧数据即使代次不符也保留，避免编辑时丢失关联。
  const parentGeneration = Math.max(1, form.generation - 1)
  const fatherOptions = members.filter((m) =>
    m.gender !== 'female' && m.id !== initial?.id
    && (m.generation === parentGeneration || m.id === form.father_id))
  const motherOptions = members.filter((m) =>
    m.gender !== 'male' && m.id !== initial?.id
    && (m.generation === parentGeneration || m.id === form.mother_id))
  // 建成员时只填了配偶姓名、没有生成成员档案的，也要能作为父母候选。
  const spouseOptions = (gender: Gender) => marriages
    .filter((m) => {
      const holder = members.find((x) => x.id === m.person_id)
      if (!holder || holder.generation !== parentGeneration) return false
      if (!m.spouse_name?.trim() || m.spouse_member_id) return false
      if (members.some((x) => x.name === m.spouse_name.trim())) return false
      return gender === 'female' ? m.spouse_gender !== 'male' : m.spouse_gender !== 'female'
    })
    .map((m) => ({
      value: `spouse:${m.id}`,
      label: `${m.spouse_name.trim()}（第${parentGeneration}代 · 配偶资料，选择后自动建成员）`,
    }))
  const fatherSpouseOptions = spouseOptions('male')
  const motherSpouseOptions = spouseOptions('female')
  const hasFatherSource = fatherOptions.length > 0 || fatherSpouseOptions.length > 0
  const hasMotherSource = motherOptions.length > 0 || motherSpouseOptions.length > 0
  const isFemale = form.gender === 'female'

  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 760 }}>
        <div className="modal-head">
          <h2>{initial ? '编辑成员' : '添加成员'}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={18} /></button>
        </div>
        <form onSubmit={submit}>
          <div className="row">
            <div className="field" style={{ flex: 2 }}>
              <label className="label">姓名 *</label>
              <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="请输入姓名" />
            </div>
            <div className="field" style={{ flex: '0 0 110px' }}>
              <label className="label">性别 *</label>
              <select className="select" value={form.gender} onChange={(e) => set('gender', e.target.value as Gender)}>
                <option value="male">男</option>
                <option value="female">女</option>
                <option value="other">其他</option>
              </select>
            </div>
            <div className="field" style={{ flex: 2 }}>
              <label className="label">身份证号（选填）</label>
              <input className="input" value={form.id_card} onChange={(e) => set('id_card', e.target.value)} placeholder="选填" />
            </div>
          </div>
          <div className="row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <GenerationSelect
                value={form.generation}
                onChange={(g) => set('generation', g)}
                generationNames={generationNames}
              />
            </div>
            <DateField kind="birth" label="出生日期" value={form.birth_date}
              parse={parseDateValue} encode={encodeDateValue}
              onChange={(v) => set('birth_date', v)} />
            <DateField kind="death" label="逝世日期" value={form.death_date}
              parse={parseDateValue} encode={encodeDateValue}
              onChange={(v) => set('death_date', v)} />
          </div>
          <div className="row">
            <div className="field">
              <label className="label">父亲</label>
              <select className="select" value={form.father_id || ''} onChange={(e) => set('father_id', e.target.value || null)}>
                <option value="">— 无 —</option>
                {fatherOptions.map((m) => {
                  const name = generationNameLabel(generationNames, m.generation)
                  return <option key={m.id} value={m.id}>{m.name}（第{m.generation}代{name ? ` · ${name}` : ''}）</option>
                })}
                {fatherSpouseOptions.length > 0 && (
                  <optgroup label="配偶资料（选择后自动建成员）">
                    {fatherSpouseOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </optgroup>
                )}
              </select>
              {!hasFatherSource && (
                <div style={{ fontSize: 11, color: '#9c8c76', marginTop: 4 }}>
                  当前族谱暂无第{parentGeneration}代男性成员；可在下方直接新建
                </div>
              )}
              {fatherOptions.length === 0 && fatherSpouseOptions.length > 0 && (
                <div style={{ fontSize: 11, color: '#8a6a1f', marginTop: 4 }}>
                  可从「配偶资料」中选择，或在下方直接填写姓名新建
                </div>
              )}
              <input className="input" style={{ marginTop: 6, fontSize: 12 }} value={newFatherName}
                onChange={(e) => setNewFatherName(e.target.value)}
                placeholder={hasFatherSource ? '不在列表？填姓名自动新建父亲' : `填写第${parentGeneration}代父亲姓名，自动新建`}
                disabled={Boolean(form.father_id)} />
            </div>
            <div className="field">
              <label className="label">母亲</label>
              <select className="select" value={form.mother_id || ''} onChange={(e) => set('mother_id', e.target.value || null)}>
                <option value="">— 无 —</option>
                {motherOptions.map((m) => {
                  const name = generationNameLabel(generationNames, m.generation)
                  return <option key={m.id} value={m.id}>{m.name}（第{m.generation}代{name ? ` · ${name}` : ''}）</option>
                })}
                {motherSpouseOptions.length > 0 && (
                  <optgroup label="配偶资料（选择后自动建成员）">
                    {motherSpouseOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </optgroup>
                )}
              </select>
              {!hasMotherSource && (
                <div style={{ fontSize: 11, color: '#9c8c76', marginTop: 4 }}>
                  当前族谱暂无第{parentGeneration}代女性成员；可在下方直接新建
                </div>
              )}
              {motherOptions.length === 0 && motherSpouseOptions.length > 0 && (
                <div style={{ fontSize: 11, color: '#8a6a1f', marginTop: 4 }}>
                  已从第五代配偶资料中找到候选，可直接选择
                </div>
              )}
              <input className="input" style={{ marginTop: 6, fontSize: 12 }} value={newMotherName}
                onChange={(e) => setNewMotherName(e.target.value)}
                placeholder={hasMotherSource ? '不在列表？填姓名自动新建母亲' : `填写第${parentGeneration}代母亲姓名，自动新建`}
                disabled={Boolean(form.mother_id)} />
            </div>
          </div>
          <div className="field">
            <label className="label">关联子女（选择已有成员作为子女，可多选）</label>
            <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginBottom: 6 }}>
              勾选后，这些成员的父亲/母亲会指向本人，世系图自动连线；新建子女请在下方「婚姻与子女」中录入。
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 120, overflowY: 'auto', padding: 8, border: '1px solid var(--line)', borderRadius: 6, background: '#fffdf7' }}>
              {members.filter((m) => m.id !== initial?.id && m.id !== focusMemberId).length === 0 && (
                <span style={{ fontSize: 12, color: '#9c8c76' }}>暂无可关联的其他成员</span>
              )}
              {members.filter((m) => m.id !== initial?.id && m.id !== focusMemberId).map((m) => {
                const checked = linkedChildren.includes(m.id)
                return (
                  <label key={m.id} className={`btn btn-sm ${checked ? 'btn-primary' : ''}`} style={{ cursor: 'pointer', fontWeight: checked ? 600 : 400 }}>
                    <input type="checkbox" checked={checked} style={{ display: 'none' }}
                      onChange={(e) => setLinkedChildren((ids) => e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id))} />
                    {m.name} <span style={{ fontSize: 10, opacity: 0.8 }}>
                      第{m.generation}代{generationNameLabel(generationNames, m.generation) ? ` · ${generationNameLabel(generationNames, m.generation)}` : ''}
                    </span>
                  </label>
                )
              })}
            </div>
          </div>
          <div className="row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <AreaSelect label="出生地（省 / 市 / 区县）" value={form.birthplace} onChange={(v) => set('birthplace', v)} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <AreaSelect label="现户口地（省 / 市 / 区县，选填）" value={form.current_household} onChange={(v) => set('current_household', v)} />
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label className="label">职业</label>
              <input className="input" value={form.occupation} onChange={(e) => set('occupation', e.target.value)} placeholder="如：教师" />
            </div>
          </div>
          <div className="field">
            <label className="label">照片</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {form.photo_url
                ? <img src={form.photo_url} alt="预览" style={{ width: 56, height: 56, borderRadius: 6, objectFit: 'cover', border: '1px solid var(--line)' }} />
                : <div style={{ width: 56, height: 56, borderRadius: 6, background: '#f0e6d2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ImagePlus size={22} color="#a08d70" /></div>}
              <label className="btn btn-sm" style={{ position: 'relative', overflow: 'hidden' }}>
                <Upload size={14} /> {uploading ? '上传中…' : '选择照片'}
                <input type="file" accept="image/*" style={{ position: 'absolute', inset: 0, opacity: 0 }}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhoto(f) }} />
              </label>
              {form.photo_url && <button type="button" className="btn btn-sm btn-danger" onClick={() => set('photo_url', '')}>移除</button>}
            </div>
          </div>
          <div className="field">
            <label className="label">生平简介</label>
            <textarea className="textarea" value={form.bio} onChange={(e) => set('bio', e.target.value)} placeholder="记录生平事迹、家族故事…" />
          </div>
          {isFemale && (
            <div className="notice" style={{ marginBottom: 14 }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>当前为<b>女性成员</b>：按族谱规则，只记录到其配偶与子女，子女后代不再录入本族谱，世系图中也不会继续展开。</div>
            </div>
          )}

          <MarriageEditor
            owner={initial ?? null}
            drafts={drafts}
            onChange={setDrafts}
            isFemale={isFemale}
            generation={form.generation}
            generationNames={generationNames}
          />

          {error && <div style={{ color: 'var(--vermilion)', fontSize: 13, margin: '12px 0 0' }}>{error}</div>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={onClose}>取消</button>
            <button type="submit" className="btn btn-primary" disabled={saving || uploading}>{saving ? '保存中…' : '保存'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
