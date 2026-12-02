import { useEffect, useState } from 'react'
import { X, Upload, ImagePlus, AlertCircle } from 'lucide-react'
import type { Member, Marriage, Gender, MarriageDraft, ChildDraft } from '../lib/types'
import { uploadPhoto } from '../lib/db'
import type { MemberInput } from '../lib/db'
import MarriageEditor from './MarriageEditor'

interface Props {
  members: Member[]
  marriages: Marriage[]
  initial?: Member | null
  defaultGeneration?: number
  onSave: (input: MemberInput, drafts: MarriageDraft[]) => Promise<void>
  onClose: () => void
}

const empty: MemberInput = {
  name: '', gender: 'male', id_card: '', generation: 1,
  father_id: null, mother_id: null, marriage_id: null,
  birth_date: null, death_date: null, birthplace: '', occupation: '', bio: '',
  photo_url: '', is_deceased: false, display_order: 0,
}

function marriageToDraft(m: Marriage, children: Member[]): MarriageDraft {
  return {
    key: m.id, id: m.id, order_index: m.order_index,
    spouse_name: m.spouse_name, spouse_gender: m.spouse_gender,
    spouse_id_card: m.spouse_id_card, spouse_birth_date: m.spouse_birth_date,
    spouse_death_date: m.spouse_death_date, spouse_birthplace: m.spouse_birthplace,
    spouse_occupation: m.spouse_occupation, spouse_bio: m.spouse_bio,
    spouse_photo_url: m.spouse_photo_url, start_date: m.start_date, end_date: m.end_date,
    note: m.note,
    children: children.map((c): ChildDraft => ({
      key: c.id, id: c.id, name: c.name, gender: c.gender, id_card: c.id_card,
      birth_date: c.birth_date, death_date: c.death_date, birthplace: c.birthplace,
      occupation: c.occupation, bio: c.bio, photo_url: c.photo_url, is_deceased: c.is_deceased,
    })),
  }
}

export default function MemberForm({ members, marriages, initial, defaultGeneration, onSave, onClose }: Props) {
  const [form, setForm] = useState<MemberInput>(() => initial
    ? {
        name: initial.name, gender: initial.gender, id_card: initial.id_card || '',
        generation: initial.generation, father_id: initial.father_id, mother_id: initial.mother_id,
        marriage_id: initial.marriage_id, birth_date: initial.birth_date, death_date: initial.death_date,
        birthplace: initial.birthplace, occupation: initial.occupation, bio: initial.bio,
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

  useEffect(() => {
    if (!initial) return
    setForm({
      name: initial.name, gender: initial.gender, id_card: initial.id_card || '',
      generation: initial.generation, father_id: initial.father_id, mother_id: initial.mother_id,
      marriage_id: initial.marriage_id, birth_date: initial.birth_date, death_date: initial.death_date,
      birthplace: initial.birthplace, occupation: initial.occupation, bio: initial.bio,
      photo_url: initial.photo_url, is_deceased: initial.is_deceased, display_order: initial.display_order,
    })
    const own = marriages.filter((m) => m.person_id === initial.id)
    setDrafts(own.map((m) => marriageToDraft(m, members.filter((c) => c.marriage_id === m.id))))
  }, [initial, marriages, members])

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
      await onSave({
        ...form,
        name: form.name.trim(),
        id_card: form.id_card.trim(),
        birth_date: form.birth_date || null,
        death_date: form.death_date || null,
      }, drafts)
      onClose()
    } catch (err) {
      setError(`保存失败：${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  const fatherOptions = members.filter((m) => m.gender !== 'female' && m.id !== initial?.id)
  const motherOptions = members.filter((m) => m.gender !== 'male' && m.id !== initial?.id)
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
            <div className="field">
              <label className="label">辈分（第几代）</label>
              <input className="input" type="number" min="1" value={form.generation} onChange={(e) => set('generation', Number(e.target.value) || 1)} />
            </div>
            <div className="field">
              <label className="label">出生日期</label>
              <input className="input" type="date" value={form.birth_date || ''} onChange={(e) => set('birth_date', e.target.value || null)} />
            </div>
            <div className="field">
              <label className="label">逝世日期</label>
              <input className="input" type="date" value={form.death_date || ''} onChange={(e) => set('death_date', e.target.value || null)} />
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label className="label">父亲</label>
              <select className="select" value={form.father_id || ''} onChange={(e) => set('father_id', e.target.value || null)}>
                <option value="">— 无 —</option>
                {fatherOptions.map((m) => <option key={m.id} value={m.id}>{m.name}（第{m.generation}代）</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label">母亲</label>
              <select className="select" value={form.mother_id || ''} onChange={(e) => set('mother_id', e.target.value || null)}>
                <option value="">— 无 —</option>
                {motherOptions.map((m) => <option key={m.id} value={m.id}>{m.name}（第{m.generation}代）</option>)}
              </select>
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label className="label">出生地</label>
              <input className="input" value={form.birthplace} onChange={(e) => set('birthplace', e.target.value)} placeholder="如：河北清河" />
            </div>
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
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 18 }}>
            <input type="checkbox" checked={form.is_deceased} onChange={(e) => set('is_deceased', e.target.checked)} />
            已故
          </label>

          {isFemale && (
            <div className="notice" style={{ marginBottom: 14 }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>当前为<b>女性成员</b>：按族谱规则，只记录到其配偶与子女，子女后代不再录入本族谱，世系图中也不会继续展开。</div>
            </div>
          )}

          <MarriageEditor owner={initial ?? null} drafts={drafts} onChange={setDrafts} isFemale={isFemale} />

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
