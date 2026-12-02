import { X, Pencil, Trash2, Link2, Unlink } from 'lucide-react'
import type { Member, Relationship } from '../lib/types'

interface Props {
  member: Member
  members: Member[]
  relationships: Relationship[]
  canEdit: boolean
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onViewMember: (m: Member) => void
  onAddSpouse: () => void
  onRemoveSpouse: (relId: string) => void
}

export default function MemberDetail({ member, members, relationships, canEdit, onClose, onEdit, onDelete, onViewMember, onAddSpouse, onRemoveSpouse }: Props) {
  const byId = new Map(members.map((m) => [m.id, m]))
  const father = member.father_id ? byId.get(member.father_id) : null
  const mother = member.mother_id ? byId.get(member.mother_id) : null
  const children = members.filter((m) => m.father_id === member.id || m.mother_id === member.id)
  const spouses = relationships
    .filter((r) => r.type === 'spouse' && (r.person_a === member.id || r.person_b === member.id))
    .map((r) => ({ rel: r, person: byId.get(r.person_a === member.id ? r.person_b : r.person_a) }))
    .filter((x) => x.person)
  const genderLabel = member.gender === 'male' ? '男' : member.gender === 'female' ? '女' : '其他'

  const Item = ({ k, v, full }: { k: string; v: React.ReactNode; full?: boolean }) => (
    <div className={`detail-item ${full ? 'full' : ''}`}>
      <div className="k">{k}</div>
      <div className="v">{v || '—'}</div>
    </div>
  )

  return (
    <div className="drawer-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="drawer">
        <div className="drawer-head">
          <div>
            <h2>{member.name}</h2>
            <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <span className={`badge ${member.gender === 'female' ? 'badge-female' : member.gender === 'male' ? 'badge-male' : 'badge-other'}`}>{genderLabel}</span>
              <span className="badge badge-gen">第 {member.generation} 代</span>
              {member.is_deceased && <span className="badge badge-deceased">已故</span>}
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={20} /></button>
        </div>

        <div style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
          {member.photo_url
            ? <img className="detail-photo" src={member.photo_url} alt={member.name} />
            : <div className="detail-photo" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 38, color: 'var(--vermilion)', fontWeight: 700 }}>
                {member.name.slice(-2)}
              </div>}
          <div style={{ fontSize: 13, color: 'var(--ink-soft)', lineHeight: 2 }}>
            <div>出生：{member.birth_date || '未知'}</div>
            <div>逝世：{member.death_date || (member.is_deceased ? '已故' : '在世')}</div>
            <div>籍贯：{member.birthplace || '未知'}</div>
          </div>
        </div>

        <div className="detail-grid">
          <Item k="职业" v={member.occupation} />
          <Item k="出生地" v={member.birthplace} />
          <Item k="父亲" v={father
            ? <button className="btn btn-ghost btn-sm" style={{ padding: 0 }} onClick={() => onViewMember(father)}>{father.name}</button>
            : ''} />
          <Item k="母亲" v={mother
            ? <button className="btn btn-ghost btn-sm" style={{ padding: 0 }} onClick={() => onViewMember(mother)}>{mother.name}</button>
            : ''} />
          <Item k="生平简介" v={member.bio} full />
        </div>

        <div style={{ marginTop: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ fontSize: 15, margin: 0, color: 'var(--vermilion)' }}>配偶</h3>
            {canEdit && <button className="btn btn-sm" onClick={onAddSpouse}><Link2 size={13} /> 添加配偶</button>}
          </div>
          {spouses.length === 0
            ? <div style={{ fontSize: 13, color: '#9c8c76', padding: '8px 0' }}>暂无配偶记录</div>
            : spouses.map(({ rel, person }) => (
              <div key={rel.id} className="perm-row">
                <button className="btn btn-ghost btn-sm" style={{ padding: 0, flex: 1, textAlign: 'left' }} onClick={() => person && onViewMember(person)}>
                  {person?.name}
                </button>
                <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>{rel.start_date || ''}</span>
                {canEdit && <button className="btn btn-ghost btn-sm" title="解除关系" onClick={() => onRemoveSpouse(rel.id)}><Unlink size={14} /></button>}
              </div>
            ))}
        </div>

        <div style={{ marginTop: 20 }}>
          <h3 style={{ fontSize: 15, margin: '0 0 10px', color: 'var(--vermilion)' }}>子女（{children.length}）</h3>
          {children.length === 0
            ? <div style={{ fontSize: 13, color: '#9c8c76' }}>暂无子女记录</div>
            : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {children.map((c) => (
                  <button key={c.id} className="btn btn-sm" onClick={() => onViewMember(c)}>{c.name}</button>
                ))}
              </div>}
        </div>

        {canEdit && (
          <div style={{ display: 'flex', gap: 10, marginTop: 28, paddingTop: 18, borderTop: '1px solid var(--line)' }}>
            <button className="btn btn-primary" onClick={onEdit}><Pencil size={14} /> 编辑资料</button>
            <button className="btn btn-danger" onClick={onDelete}><Trash2 size={14} /> 删除成员</button>
          </div>
        )}
      </div>
    </div>
  )
}
