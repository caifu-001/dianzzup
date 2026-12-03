import { X, Pencil, Trash2, Info, Network } from 'lucide-react'
import type { Member, Marriage, Gender } from '../lib/types'
import { generationLabel, formatBirthplace, formatDate, ageInfo, isAliveFromDate } from '../lib/format'

interface Props {
  member: Member
  members: Member[]
  marriages: Marriage[]
  canEdit: boolean
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onViewMember: (m: Member) => void
  /** 以该成员为当代，切换到聚焦世系视图 */
  onFocus: (m: Member) => void
}

const CHINESE_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const orderLabel = (n: number) => CHINESE_NUM[n - 1] || String(n)
const genderLabel = (g: Gender) => g === 'male' ? '男' : g === 'female' ? '女' : '其他'

export default function MemberDetail({ member, members, marriages, canEdit, onClose, onEdit, onDelete, onViewMember, onFocus }: Props) {
  const byId = new Map(members.map((m) => [m.id, m]))
  const father = member.father_id ? byId.get(member.father_id) : null
  const mother = member.mother_id ? byId.get(member.mother_id) : null
  // 正向：本人名下的婚姻；反向：本人在他人名下作为关联配偶出现的婚姻
  const ownMarriages = marriages.filter((m) => m.person_id === member.id)
  const reverseMarriages = marriages.filter((m) => m.spouse_member_id === member.id && m.person_id !== member.id)

  // 未归属到任何婚姻的子女（兼容旧数据）
  const directChildren = members.filter((m) =>
    (m.father_id === member.id || m.mother_id === member.id) && !m.marriage_id)

  const deceased = member.is_deceased || !isAliveFromDate(member.death_date)
  const age = ageInfo(member.birth_date, member.death_date, deceased)
  // 详情区：已故同时展示「在世 X 岁」与「现在 X 岁」，在世仅「现年 X 岁」
  const ageText = [age.main, age.extra].filter(Boolean).join(' · ')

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
              <span className={`badge ${member.gender === 'female' ? 'badge-female' : member.gender === 'male' ? 'badge-male' : 'badge-other'}`}>{genderLabel(member.gender)}</span>
              <span className="badge badge-gen">{generationLabel(member.generation)}（第 {member.generation} 代）</span>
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
            <div>出生：{formatDate(member.birth_date, 'birth') || '未填'}</div>
            <div>逝世：{formatDate(member.death_date, 'death')}</div>
            <div>籍贯：{formatBirthplace(member.birthplace) || '未填'}</div>
            <div>现户口地：{formatBirthplace(member.current_household) || '未填'}</div>
            {ageText && <div style={{ color: 'var(--vermilion)', fontWeight: 600 }}>{ageText}</div>}
          </div>
        </div>

        <div className="detail-grid">
          <Item k="年龄 / 享年" v={ageText} />
          <Item k="性别" v={genderLabel(member.gender)} />
          <Item k="身份证号" v={member.id_card} />
          <Item k="职业" v={member.occupation} />
          <Item k="出生地" v={formatBirthplace(member.birthplace)} />
          <Item k="现户口地" v={formatBirthplace(member.current_household)} />
          <Item k="父亲" v={father
            ? <button className="btn btn-ghost btn-sm" style={{ padding: 0 }} onClick={() => onViewMember(father)}>{father.name}</button>
            : ''} />
          <Item k="母亲" v={mother
            ? <button className="btn btn-ghost btn-sm" style={{ padding: 0 }} onClick={() => onViewMember(mother)}>{mother.name}</button>
            : ''} />
          <Item k="生平简介" v={member.bio} full />
        </div>

        {member.gender === 'female' && (
          <div className="notice" style={{ margin: '4px 0 16px' }}>
            <Info size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>按族谱规则，女性成员只记录到<b>配偶与子女</b>，子女后代不在本族谱中展开。</div>
          </div>
        )}

        <div style={{ marginTop: 20 }}>
          <h3 style={{ fontSize: 15, margin: '0 0 10px', color: 'var(--vermilion)' }}>配偶与子女</h3>
          {ownMarriages.length === 0 && reverseMarriages.length === 0 && directChildren.length === 0 && (
            <div style={{ fontSize: 13, color: '#9c8c76', padding: '8px 0' }}>暂无配偶与子女记录{canEdit ? '，点击「编辑资料」或使用「关系关联」添加' : ''}</div>
          )}

          {reverseMarriages.map((m) => {
            const spouse = byId.get(m.person_id)
            return (
              <div key={`rev-${m.id}`} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, marginBottom: 10, background: '#fffdf7' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="badge badge-gen">配偶</span>
                  {spouse
                    ? <button className="btn btn-ghost btn-sm" style={{ padding: 0 }} onClick={() => onViewMember(spouse)}>{spouse.name}（{genderLabel(spouse.gender)}）</button>
                    : <b style={{ fontSize: 14 }}>{m.spouse_name}</b>}
                  <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>（在其名下关联）</span>
                </div>
              </div>
            )
          })}

          {ownMarriages.map((m, idx) => {
            const children = members.filter((c) => c.marriage_id === m.id)
            const spouseMember = m.spouse_member_id ? byId.get(m.spouse_member_id) : null
            return (
              <div key={m.id} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, marginBottom: 10, background: '#fffdf7' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span className="badge badge-gen">第{orderLabel(idx + 1)}任</span>
                  {spouseMember
                    ? <button className="btn btn-ghost btn-sm" style={{ padding: 0, fontSize: 14, fontWeight: 600 }} onClick={() => onViewMember(spouseMember)}>{spouseMember.name}</button>
                    : <b style={{ fontSize: 14 }}>{m.spouse_name || '（未填写姓名）'}</b>}
                  <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>{genderLabel(m.spouse_gender)}</span>
                  {spouseMember && <span style={{ fontSize: 11, color: 'var(--vermilion)' }}>已关联成员</span>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-soft)', lineHeight: 1.9, marginBottom: 8 }}>
                  {m.spouse_id_card && <div>身份证号：{m.spouse_id_card}</div>}
                  {m.start_date && <div>结婚日期：{m.start_date}</div>}
                  {(m.spouse_birth_date || m.spouse_death_date) && <div>出生：{formatDate(m.spouse_birth_date, 'birth') || '未填'}{m.spouse_death_date ? ` · 逝世：${formatDate(m.spouse_death_date, 'death')}` : ''}</div>}
                  {formatBirthplace(m.spouse_current_household) && <div>现户口地：{formatBirthplace(m.spouse_current_household)}</div>}
                  {m.spouse_occupation && <div>职业：{m.spouse_occupation}</div>}
                  {m.note && <div>备注：{m.note}</div>}
                </div>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 5 }}>子女（{children.length}）</div>
                {children.length === 0
                  ? <div style={{ fontSize: 12, color: '#9c8c76' }}>暂无子女</div>
                  : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {children.map((c) => (
                        <button key={c.id} className="btn btn-sm" onClick={() => onViewMember(c)}>
                          {c.name} <span style={{ fontSize: 10, color: '#9c8c76' }}>{genderLabel(c.gender)}</span>
                        </button>
                      ))}
                    </div>}
              </div>
            )
          })}

          {directChildren.length > 0 && (
            <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, background: '#fffdf7' }}>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>其他子女（{directChildren.length}）</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {directChildren.map((c) => (
                  <button key={c.id} className="btn btn-sm" onClick={() => onViewMember(c)}>{c.name}</button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button className="btn" onClick={() => onFocus(member)} style={{ flex: 1 }}><Network size={14} /> 以他为当代看世系</button>
        </div>

        {canEdit && (
          <div style={{ display: 'flex', gap: 10, marginTop: 18, paddingTop: 18, borderTop: '1px solid var(--line)' }}>
            <button className="btn btn-primary" onClick={onEdit}><Pencil size={14} /> 编辑资料</button>
            <button className="btn btn-danger" onClick={onDelete}><Trash2 size={14} /> 删除成员</button>
          </div>
        )}
      </div>
    </div>
  )
}
