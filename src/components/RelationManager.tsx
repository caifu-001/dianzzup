import { useMemo, useState } from 'react'
import { X, Link2, Unlink2, Search, HeartHandshake } from 'lucide-react'
import type { Member, Marriage } from '../lib/types'
import { linkRelation, unlinkRelation, type RelationKind, type RelationInput } from '../lib/db'
import { generationLabel } from '../lib/format'

interface Props {
  clanId: string
  members: Member[]
  marriages: Marriage[]
  onClose: () => void
  onChanged: () => Promise<void>
  onToast: (msg: string, error?: boolean) => void
}

type RelView = {
  key: string
  kind: RelationKind
  personId: string
  relatedId: string
  label: string
}

const KIND_LABEL: Record<RelationKind, string> = {
  spouse: '夫妻',
  father: '父子/父女',
  mother: '母子/母女',
}

export default function RelationManager({ clanId, members, marriages, onClose, onChanged, onToast }: Props) {
  const [kind, setKind] = useState<RelationKind>('spouse')
  const [personId, setPersonId] = useState('')
  const [relatedId, setRelatedId] = useState('')
  const [qA, setQA] = useState('')
  const [qB, setQB] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members])
  const nameOf = (id: string) => byId.get(id)?.name || '（已删除成员）'
  const genderOf = (id: string) => {
    const g = byId.get(id)?.gender
    return g === 'female' ? '女' : g === 'male' ? '男' : '其他'
  }

  // 主体成员候选：夫妻时不限性别；父子父女时主体为男；母子母女时主体为女（可放宽）
  const candidatesA = useMemo(() => members.filter((m) => {
    if (kind === 'father' && m.gender === 'female') return false
    if (kind === 'mother' && m.gender === 'male') return false
    return m.name.toLowerCase().includes(qA.trim().toLowerCase())
  }), [members, kind, qA])

  const candidatesB = useMemo(() => members.filter((m) =>
    !qB.trim() || m.name.toLowerCase().includes(qB.trim().toLowerCase())
  ), [members, qB])

  // 已有关联列表
  const relations = useMemo<RelView[]>(() => {
    const out: RelView[] = []
    for (const m of marriages) {
      if (m.spouse_member_id && byId.has(m.person_id) && byId.has(m.spouse_member_id)) {
        out.push({
          key: `s-${m.id}`, kind: 'spouse', personId: m.person_id, relatedId: m.spouse_member_id,
          label: `${nameOf(m.person_id)}（${genderOf(m.person_id)}） ⇄ ${nameOf(m.spouse_member_id)}（${genderOf(m.spouse_member_id)}）`,
        })
      }
    }
    for (const m of members) {
      if (m.father_id && byId.has(m.father_id)) {
        out.push({
          key: `f-${m.id}`, kind: 'father', personId: m.father_id, relatedId: m.id,
          label: `${nameOf(m.father_id)}（父） → ${nameOf(m.id)}（${genderOf(m.id)}）`,
        })
      }
      if (m.mother_id && byId.has(m.mother_id)) {
        out.push({
          key: `mo-${m.id}`, kind: 'mother', personId: m.mother_id, relatedId: m.id,
          label: `${nameOf(m.mother_id)}（母） → ${nameOf(m.id)}（${genderOf(m.id)}）`,
        })
      }
    }
    return out
  }, [members, marriages, byId])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!personId || !relatedId) { setError('请选择两位成员'); return }
    if (personId === relatedId) { setError('不能将成员与自身关联'); return }
    setBusy(true); setError('')
    try {
      await linkRelation(clanId, { kind, personId, relatedId })
      onToast('关联已建立')
      setPersonId(''); setRelatedId(''); setQA(''); setQB('')
      await onChanged()
    } catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }

  async function remove(rel: RelView) {
    if (!window.confirm(`确定解除关联：${rel.label} 吗？`)) return
    setBusy(true)
    try {
      const input: RelationInput = { kind: rel.kind, personId: rel.personId, relatedId: rel.relatedId }
      await unlinkRelation(input)
      onToast('关联已解除')
      await onChanged()
    } catch (err) { onToast((err as Error).message, true) }
    finally { setBusy(false) }
  }

  const MemberPicker = ({ value, onChange, q, setQ, list }: {
    value: string; onChange: (v: string) => void; q: string; setQ: (v: string) => void; list: Member[]
  }) => (
    <div>
      <div className="search-box" style={{ marginBottom: 6 }}>
        <Search size={14} />
        <input className="input" placeholder="搜索姓名…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)} size={6} style={{ width: '100%', height: 'auto' }}>
        <option value="">— 请选择成员 —</option>
        {list.map((m) => <option key={m.id} value={m.id}>{m.name}（{genderOf(m.id)} · {generationLabel(m.generation)}）</option>)}
      </select>
    </div>
  )

  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 720 }}>
        <div className="modal-head">
          <h2><HeartHandshake size={18} style={{ verticalAlign: -3, marginRight: 6 }} />关系关联</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="notice">
          <div>先添加好成员，再在这里选择两位<b>已有成员</b>建立关系。夫妻关联会自动写入配偶资料；父子/父女、母子/母女关联会让世系图自动连线。</div>
        </div>

        <form onSubmit={submit}>
          <div className="field">
            <label className="label">关系类型</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(['spouse', 'father', 'mother'] as RelationKind[]).map((k) => (
                <button type="button" key={k} className={`btn btn-sm ${kind === k ? 'btn-primary' : ''}`} onClick={() => { setKind(k); setPersonId(''); setRelatedId('') }}>
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </div>

          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="field" style={{ flex: 1 }}>
              <label className="label">{kind === 'spouse' ? '成员 A' : kind === 'father' ? '父亲' : '母亲'}</label>
              <MemberPicker value={personId} onChange={setPersonId} q={qA} setQ={setQA} list={candidatesA} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', paddingTop: 28 }}>
              <Link2 size={20} color="var(--vermilion)" />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label className="label">{kind === 'spouse' ? '成员 B（配偶）' : '子女'}</label>
              <MemberPicker value={relatedId} onChange={setRelatedId} q={qB} setQ={setQB} list={candidatesB} />
            </div>
          </div>

          {error && <div style={{ color: 'var(--vermilion)', fontSize: 13, margin: '8px 0' }}>{error}</div>}

          <div className="modal-foot" style={{ marginTop: 6 }}>
            <button type="button" className="btn" onClick={onClose}>关闭</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !personId || !relatedId}>{busy ? '处理中…' : '建立关联'}</button>
          </div>
        </form>

        <div style={{ marginTop: 22, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
          <h3 style={{ fontSize: 15, margin: '0 0 10px', color: 'var(--vermilion)' }}>已有关联（{relations.length}）</h3>
          {relations.length === 0 && <div style={{ fontSize: 13, color: '#9c8c76' }}>暂无已有关联</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
            {relations.map((rel) => (
              <div key={rel.key} style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--line)', borderRadius: 6, padding: '8px 10px', background: '#fffdf7' }}>
                <span className="badge badge-gen">{KIND_LABEL[rel.kind]}</span>
                <span style={{ fontSize: 13, flex: 1 }}>{rel.label}</span>
                <button className="btn btn-ghost btn-sm btn-danger" style={{ padding: '2px 6px' }} disabled={busy} onClick={() => remove(rel)} title="解除关联">
                  <Unlink2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
