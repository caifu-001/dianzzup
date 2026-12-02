import { useEffect, useMemo, useState } from 'react'
import { X, ShieldCheck, Search, RefreshCw, UserCog, UserPlus } from 'lucide-react'
import type { AccountStatus, Clan, ClanPermission, GlobalRole, Profile } from '../lib/types'
import { listAccounts, listAllPermissions, updateAccount, createAccount } from '../lib/db'

interface Props {
  clans: Clan[]
  selfId: string
  onClose: () => void
  onToast: (msg: string, error?: boolean) => void
  onUpdated: () => Promise<void> | void
}

const ROLE_LABEL: Record<GlobalRole, string> = {
  admin: '超级管理员',
  manager: '管理员',
  editor: '编辑者',
  viewer: '浏览者',
}

const ROLE_COLOR: Record<GlobalRole, string> = {
  admin: '#a33a2e',
  manager: '#9a6b12',
  editor: '#3f6b8a',
  viewer: '#7a6f60',
}

type Draft = { display_name: string; role: GlobalRole; status: AccountStatus }

export default function AccountManager({ clans, selfId, onClose, onToast, onUpdated }: Props) {
  const [accounts, setAccounts] = useState<Profile[]>([])
  const [perms, setPerms] = useState<ClanPermission[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [newAccount, setNewAccount] = useState({
    email: '', display_name: '', role: 'viewer' as GlobalRole, password: '', confirm: '',
  })

  async function load() {
    setLoading(true)
    try {
      const [a, p] = await Promise.all([listAccounts(), listAllPermissions()])
      setAccounts(a)
      setPerms(p)
      const next: Record<string, Draft> = {}
      for (const item of a) {
        next[item.id] = {
          display_name: item.display_name || '',
          role: item.role,
          status: item.status || 'active',
        }
      }
      setDrafts(next)
    } catch (e) {
      onToast(`读取账号失败：${(e as Error).message}`, true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const permsByUser = useMemo(() => {
    const map = new Map<string, ClanPermission[]>()
    for (const p of perms) {
      const list = map.get(p.user_id) || []
      list.push(p)
      map.set(p.user_id, list)
    }
    return map
  }, [perms])

  const clanNameById = useMemo(() => new Map(clans.map((c) => [c.id, c.name])), [clans])

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase()
    if (!kw) return accounts
    return accounts.filter((a) =>
      (a.email || '').toLowerCase().includes(kw)
      || (a.display_name || '').toLowerCase().includes(kw)
      || ROLE_LABEL[a.role].includes(kw),
    )
  }, [accounts, search])

  const activeAdminCount = accounts.filter((a) => a.role === 'admin' && a.status === 'active').length

  function patchDraft(id: string, patch: Partial<Draft>) {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }

  async function save(item: Profile) {
    const draft = drafts[item.id]
    if (!draft) return
    const patch: { display_name?: string; role?: GlobalRole; status?: AccountStatus } = {}
    const name = draft.display_name.trim()
    if (name !== (item.display_name || '')) patch.display_name = name
    if (draft.role !== item.role) patch.role = draft.role
    if (draft.status !== item.status) patch.status = draft.status
    if (Object.keys(patch).length === 0) {
      onToast('没有需要保存的变更')
      return
    }
    setSavingId(item.id)
    try {
      await updateAccount(item.id, patch)
      onToast('账号信息已保存')
      await load()
      await onUpdated()
    } catch (e) {
      onToast((e as Error).message, true)
    } finally {
      setSavingId(null)
    }
  }

  function randomPassword() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%'
    const values = new Uint32Array(12)
    crypto.getRandomValues(values)
    return Array.from(values, (n) => chars[n % chars.length]).join('')
  }

  async function submitCreate() {
    const email = newAccount.email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      onToast('请填写正确的邮箱地址', true)
      return
    }
    if (newAccount.password.length < 6) {
      onToast('初始密码至少 6 位', true)
      return
    }
    if (newAccount.password !== newAccount.confirm) {
      onToast('两次输入的密码不一致', true)
      return
    }
    setSubmitting(true)
    try {
      await createAccount({
        email,
        password: newAccount.password,
        display_name: newAccount.display_name.trim() || email.split('@')[0],
        role: newAccount.role,
      })
      onToast('账号已创建，可使用初始密码登录')
      setCreating(false)
      setNewAccount({ email: '', display_name: '', role: 'viewer', password: '', confirm: '' })
      await load()
      await onUpdated()
    } catch (e) {
      onToast((e as Error).message, true)
    } finally {
      setSubmitting(false)
    }
  }

  function permissionSummary(userId: string) {
    const list = permsByUser.get(userId) || []
    if (list.length === 0) return '未分配族谱权限'
    const parts = list.slice(0, 3).map((p) => clanNameById.get(p.clan_id) || '未命名族谱')
    return `${list.length} 个族谱：${parts.join('、')}${list.length > 3 ? '…' : ''}`
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 900, maxHeight: '88vh', overflow: 'auto' }}>
        <div className="modal-head">
          <h2><UserCog size={18} style={{ verticalAlign: -3, marginRight: 6 }} />账号管理</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="notice">
          <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <b>767142066@qq.com</b> 为超级管理员，可管理全部账号与族谱。可直接创建账号（邮箱已确认，立即可登录），也可让用户在登录页自行注册；新账号默认<b>浏览者</b>，由超级管理员在此设置角色并启用/停用。停用账号立即失去创建和编辑权限。
            至少保留一名启用状态的超级管理员，且不能修改自己的角色或状态。
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <div style={{ flex: 1, minWidth: 220, display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--line)', borderRadius: 8, padding: '7px 10px', background: '#fffdf8' }}>
            <Search size={15} color="#9c8c76" />
            <input className="input" style={{ border: 0, background: 'transparent', padding: 0, boxShadow: 'none' }}
              placeholder="搜索邮箱、昵称或角色…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button className="btn" onClick={() => void load()}><RefreshCw size={14} /> 刷新</button>
          <button className="btn btn-primary" onClick={() => setCreating((v) => !v)}><UserPlus size={14} /> {creating ? '收起表单' : '创建账号'}</button>
        </div>

        {creating && (
          <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 14, background: '#fbf7ee', marginBottom: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--vermilion)', marginBottom: 10 }}>新建账号</div>
            <div className="row" style={{ marginBottom: 8 }}>
              <div className="field" style={{ flex: 2, minWidth: 180 }}>
                <label className="label" style={{ fontSize: 11 }}>邮箱 *</label>
                <input className="input" type="email" placeholder="name@example.com"
                  value={newAccount.email} onChange={(e) => setNewAccount({ ...newAccount, email: e.target.value })} />
              </div>
              <div className="field" style={{ flex: 1, minWidth: 130 }}>
                <label className="label" style={{ fontSize: 11 }}>昵称</label>
                <input className="input" placeholder="留空则取邮箱前缀"
                  value={newAccount.display_name} onChange={(e) => setNewAccount({ ...newAccount, display_name: e.target.value })} />
              </div>
              <div className="field" style={{ flex: '0 0 130px' }}>
                <label className="label" style={{ fontSize: 11 }}>平台角色</label>
                <select className="select" value={newAccount.role}
                  onChange={(e) => setNewAccount({ ...newAccount, role: e.target.value as GlobalRole })}>
                  <option value="viewer">浏览者</option>
                  <option value="editor">编辑者</option>
                  <option value="manager">管理员</option>
                  <option value="admin">超级管理员</option>
                </select>
              </div>
            </div>
            <div className="row" style={{ marginBottom: 8 }}>
              <div className="field" style={{ flex: 1, minWidth: 160 }}>
                <label className="label" style={{ fontSize: 11 }}>初始密码 *（至少 6 位）</label>
                <input className="input" type="text" value={newAccount.password}
                  onChange={(e) => setNewAccount({ ...newAccount, password: e.target.value })} />
              </div>
              <div className="field" style={{ flex: 1, minWidth: 160 }}>
                <label className="label" style={{ fontSize: 11 }}>确认密码 *</label>
                <input className="input" type="text" value={newAccount.confirm}
                  onChange={(e) => setNewAccount({ ...newAccount, confirm: e.target.value })} />
              </div>
              <button className="btn" style={{ alignSelf: 'flex-end' }} onClick={() => {
                const pwd = randomPassword()
                setNewAccount((prev) => ({ ...prev, password: pwd, confirm: pwd }))
              }}><RefreshCw size={14} /> 随机生成</button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setCreating(false)}>取消</button>
              <button className="btn btn-primary" disabled={submitting} onClick={() => void submitCreate()}>
                {submitting ? '创建中…' : '创建账号'}
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14, fontSize: 12, color: 'var(--ink-soft)' }}>
          <span>账号总数：<b style={{ color: 'var(--ink)' }}>{accounts.length}</b></span>
          <span>启用：<b style={{ color: '#4b7a52' }}>{accounts.filter((a) => a.status === 'active').length}</b></span>
          <span>停用：<b style={{ color: '#a33a2e' }}>{accounts.filter((a) => a.status === 'disabled').length}</b></span>
          <span>超级管理员：<b style={{ color: 'var(--vermilion)' }}>{activeAdminCount}</b></span>
        </div>

        {loading ? <div className="spinner" /> : filtered.length === 0 ? (
          <div style={{ padding: 30, textAlign: 'center', color: 'var(--ink-soft)', fontSize: 13 }}>没有匹配的账号</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {filtered.map((item) => {
              const draft = drafts[item.id]
              if (!draft) return null
              const isSelf = item.id === selfId
              const isLastAdmin = item.role === 'admin' && item.status === 'active' && activeAdminCount <= 1
              return (
                <div key={item.id} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 12, background: '#fffdf8' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>
                        {item.email || '未记录邮箱'}
                        {isSelf && <span style={{ fontSize: 11, color: '#9c8c76', marginLeft: 6 }}>（当前账号）</span>}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginTop: 3 }}>
                        注册于 {item.created_at ? new Date(item.created_at).toLocaleDateString('zh-CN') : '—'} · {permissionSummary(item.id)}
                      </div>
                    </div>
                    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, color: '#fff', background: ROLE_COLOR[item.role] }}>
                      {ROLE_LABEL[item.role]}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <label className="label" style={{ fontSize: 11 }}>昵称</label>
                      <input className="input" value={draft.display_name} onChange={(e) => patchDraft(item.id, { display_name: e.target.value })} />
                    </div>
                    <div style={{ flex: '0 0 130px' }}>
                      <label className="label" style={{ fontSize: 11 }}>平台角色</label>
                      <select className="select" value={draft.role} disabled={isSelf}
                        onChange={(e) => patchDraft(item.id, { role: e.target.value as GlobalRole })}>
                        <option value="admin" disabled={isLastAdmin && !isSelf}>超级管理员</option>
                        <option value="manager">管理员</option>
                        <option value="editor">编辑者</option>
                        <option value="viewer">浏览者</option>
                      </select>
                    </div>
                    <div style={{ flex: '0 0 110px' }}>
                      <label className="label" style={{ fontSize: 11 }}>账号状态</label>
                      <select className="select" value={draft.status} disabled={isSelf}
                        onChange={(e) => patchDraft(item.id, { status: e.target.value as AccountStatus })}>
                        <option value="active" disabled={isLastAdmin && !isSelf}>启用</option>
                        <option value="disabled" disabled={isLastAdmin && !isSelf}>停用</option>
                      </select>
                    </div>
                    <button className="btn btn-primary" disabled={savingId === item.id} onClick={() => void save(item)}>
                      {savingId === item.id ? '保存中…' : '保存'}
                    </button>
                  </div>
                  {isSelf && <div style={{ fontSize: 11, color: '#9c8c76', marginTop: 6 }}>当前账号不可修改角色或状态，避免误操作导致无人可管理。</div>}
                </div>
              )
            })}
          </div>
        )}

        <div className="modal-foot">
          <button className="btn btn-primary" onClick={onClose}>完成</button>
        </div>
      </div>
    </div>
  )
}
