import { useEffect, useState } from 'react'
import { X, UserPlus, ShieldAlert, Link2 } from 'lucide-react'
import type { ClanPermission, Profile, ClanRole, Member } from '../lib/types'
import { listPermissions, listProfiles, setPermission, removePermission } from '../lib/db'

interface Props {
  clanId: string
  clanName: string
  selfId: string
  members: Member[]
  onClose: () => void
  onToast: (msg: string, error?: boolean) => void
}

export default function PermissionPanel({ clanId, clanName, selfId, members, onClose, onToast }: Props) {
  const [perms, setPerms] = useState<ClanPermission[]>([])
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<ClanRole>('editor')
  const [memberId, setMemberId] = useState('')
  const [loading, setLoading] = useState(true)

  async function load() {
    setLoading(true)
    try {
      const [p, ps] = await Promise.all([listPermissions(clanId), listProfiles()])
      setPerms(p)
      setProfiles(ps)
    } finally { setLoading(false) }
  }

  useEffect(() => { load() }, [clanId])

  const profileById = new Map(profiles.map((p) => [p.id, p]))
  const memberById = new Map(members.map((m) => [m.id, m]))
  const notAdded = profiles.filter((p) => !perms.some((x) => x.user_id === p.id))
  const kw = email.trim().toLowerCase()
  const matched = kw
    ? profiles.filter((p) =>
        (p.display_name || '').toLowerCase().includes(kw)
        || (p.email || '').toLowerCase().includes(kw)).slice(0, 5)
    : []

  async function add(userId: string, selectedRole: ClanRole, selectedMemberId: string | null) {
    try {
      await setPermission(clanId, userId, selectedRole, selectedMemberId)
      setEmail('')
      onToast(selectedMemberId ? '权限与对应成员已保存' : '权限已更新')
      await load()
    } catch (e) { onToast((e as Error).message, true) }
  }

  async function del(id: string) {
    try {
      await removePermission(id)
      onToast('已移除权限')
      await load()
    } catch (e) { onToast((e as Error).message, true) }
  }

  const memberOptions = (
    <>
      <option value="">不绑定成员</option>
      {members.map((m) => (
        <option key={m.id} value={m.id}>{m.name}（第{m.generation}代 · {m.gender === 'male' ? '男' : m.gender === 'female' ? '女' : '其他'}）</option>
      ))}
    </>
  )

  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 620 }}>
        <div className="modal-head">
          <h2>权限管理 · {clanName}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="notice">
          <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>只有 <b>所有者（owner）</b>、<b>管理员</b>或<b>超级管理员</b>可以管理权限。编辑者（editor）可增删改成员，浏览者（viewer）仅可查看。管理员可管理全部族谱，超级管理员还可管理账号。<b>绑定成员后，该账号登录即以该成员为中心录入上下代信息。</b></div>
        </div>

        <div style={{ background: '#faf6ec', border: '1px solid var(--line)', borderRadius: 8, padding: 14, marginBottom: 20 }}>
          <label className="label">添加成员权限并绑定对应成员</label>
          <div className="row" style={{ marginBottom: 8 }}>
            <input className="input" placeholder="输入用户昵称搜索…" value={email} onChange={(e) => setEmail(e.target.value)} />
            <select className="select" style={{ flex: '0 0 110px' }} value={role} onChange={(e) => setRole(e.target.value as ClanRole)}>
              <option value="editor">编辑者</option>
              <option value="viewer">浏览者</option>
              <option value="owner">所有者</option>
            </select>
          </div>
          <div className="row" style={{ alignItems: 'center', marginBottom: 8 }}>
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ink-soft)', fontSize: 12 }}>
              <Link2 size={14} /> 对应成员
            </div>
            <select className="select" style={{ flex: 2 }} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              {memberOptions}
            </select>
            {matched.length === 0 && notAdded.length > 0 && (
              <button className="btn btn-primary" style={{ flex: 'none' }} onClick={() => add(notAdded[0].id, role, memberId || null)}><UserPlus size={14} /> 添加</button>
            )}
          </div>
          {matched.length > 0 && (
            <div style={{ marginTop: 6 }}>
              {matched.map((p) => (
                <button key={p.id} className="btn btn-sm" style={{ marginRight: 6, marginBottom: 4 }} onClick={() => add(p.id, role, memberId || null)}>
                  {p.display_name || p.email || p.id.slice(0, 8)}
                </button>
              ))}
            </div>
          )}
          {!email && notAdded.length > 0 && (
            <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginTop: 6 }}>
              「添加」将赋予首位未授权用户：{notAdded[0].display_name || notAdded[0].email || notAdded[0].id.slice(0, 8)}
            </div>
          )}
        </div>

        <h3 style={{ fontSize: 15, margin: '0 0 8px', color: 'var(--vermilion)' }}>已授权用户（{perms.length}）</h3>
        {loading ? <div className="spinner" /> : perms.length === 0
          ? <div style={{ fontSize: 13, color: '#9c8c76', padding: 12 }}>暂无授权用户</div>
          : perms.map((p) => {
              const prof = profileById.get(p.user_id)
              return (
                <div key={p.id} className="perm-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <div className="name" style={{ minWidth: 120 }}>
                    {prof?.display_name || prof?.email || p.user_id.slice(0, 12)}
                    {p.user_id === selfId && <span style={{ fontSize: 11, color: '#9c8c76', marginLeft: 6 }}>（我）</span>}
                  </div>
                  <select className="select" value={p.role} onChange={(e) => add(p.user_id, e.target.value as ClanRole, p.member_id)}>
                    <option value="owner">所有者</option>
                    <option value="editor">编辑者</option>
                    <option value="viewer">浏览者</option>
                  </select>
                  <select className="select" value={p.member_id || ''} title="对应成员"
                    onChange={(e) => add(p.user_id, p.role, e.target.value || null)}>
                    {memberOptions}
                  </select>
                  <button className="btn btn-sm btn-danger" onClick={() => del(p.id)}>移除</button>
                  {p.member_id && memberById.has(p.member_id) && (
                    <div style={{ width: '100%', fontSize: 11, color: 'var(--ink-soft)' }}>
                      已绑定：{memberById.get(p.member_id)?.name}
                    </div>
                  )}
                </div>
              )
            })}
      </div>
    </div>
  )
}
