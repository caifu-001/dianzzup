import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Plus, Network, List, Search, Download, Upload, Settings2,
  LogOut, LogIn, X, MapPin, CalendarDays, UserRound, Trash2,
} from 'lucide-react'
import { useAuth } from './context/AuthContext'
import {
  listClans, createClan, deleteClan, listMembers, createMember, updateMember,
  deleteMember, listRelationships, createRelationship, deleteRelationship,
  getCanEdit, getCanManage, signIn, signUp, signOut, exportFamily, importFamily,
  type MemberInput,
} from './lib/db'
import type { Clan, Member, Relationship } from './lib/types'
import FamilyTree from './components/FamilyTree'
import MemberForm from './components/MemberForm'
import MemberDetail from './components/MemberDetail'
import PermissionPanel from './components/PermissionPanel'

function AuthPage({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg('')
    try {
      if (mode === 'login') {
        const { error } = await signIn(email, password)
        if (error) throw error
      } else {
        const { error } = await signUp(email, password, name || email.split('@')[0])
        if (error) throw error
        setMsg('注册成功！如邮箱未验证，请先到邮箱完成验证后登录。')
      }
    } catch (err) { setMsg((err as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className="auth-page">
      <div className="auth-box">
        <div className="auth-brand">
          <div className="auth-seal">谱</div>
          <h1>电子族谱</h1>
          <p>记录血脉传承 · 留住家族记忆</p>
        </div>
        <div className="auth-tabs">
          <button className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setMsg('') }}>登录</button>
          <button className={mode === 'signup' ? 'active' : ''} onClick={() => { setMode('signup'); setMsg('') }}>注册</button>
        </div>
        <form onSubmit={submit}>
          {mode === 'signup' && (
            <div className="field">
              <label className="label">昵称</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="你的称呼" />
            </div>
          )}
          <div className="field">
            <label className="label">邮箱</label>
            <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
          </div>
          <div className="field">
            <label className="label">密码</label>
            <input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="至少 6 位" />
          </div>
          {msg && <div style={{ fontSize: 12, color: 'var(--vermilion)', marginBottom: 10, lineHeight: 1.6 }}>{msg}</div>}
          <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
            {busy ? '请稍候…' : mode === 'login' ? <><LogIn size={16} /> 登录</> : <><Plus size={16} /> 创建账号</>}
          </button>
        </form>
        <div className="auth-hint">
          未登录也可浏览公开族谱 · 登录后可以创建和编辑<br />（本系统数据由你自己的 Supabase 项目托管）
        </div>
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>暂不登录，先浏览族谱</button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const { user, profile, loading: authLoading } = useAuth()
  const [clans, setClans] = useState<Clan[]>([])
  const [clanId, setClanId] = useState<string>('')
  const [members, setMembers] = useState<Member[]>([])
  const [relationships, setRelationships] = useState<Relationship[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [canManage, setCanManage] = useState(false)
  const [view, setView] = useState<'tree' | 'list'>('tree')
  const [query, setQuery] = useState('')
  const [genFilter, setGenFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [dbError, setDbError] = useState('')
  const [selected, setSelected] = useState<Member | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Member | null>(null)
  const [defaultGen, setDefaultGen] = useState<number | undefined>()
  const [clanModal, setClanModal] = useState(false)
  const [permOpen, setPermOpen] = useState(false)
  const [spouseFor, setSpouseFor] = useState<Member | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null)

  const showToast = useCallback((msg: string, error = false) => {
    setToast({ msg, error })
    setTimeout(() => setToast(null), 3200)
  }, [])

  const clan = useMemo(() => clans.find((c) => c.id === clanId) ?? null, [clans, clanId])

  const loadClans = useCallback(async () => {
    try {
      const data = await listClans()
      setClans(data)
      setDbError('')
      return data
    } catch (e) {
      const msg = (e as Error).message
      setDbError(msg.includes('schema cache') || msg.includes('404') ? '数据库尚未初始化（数据表不存在）' : msg)
      return []
    }
  }, [])

  useEffect(() => {
    if (authLoading) return
    loadClans().finally(() => setLoading(false))
  }, [authLoading, loadClans])

  useEffect(() => {
    if (!clans.length) return
    const saved = localStorage.getItem('zupu-clan')
    const target = saved && clans.some((c) => c.id === saved) ? saved : clans[0].id
    setClanId((cur) => cur || target)
  }, [clans])

  const loadClanData = useCallback(async () => {
    if (!clanId) return
    setLoading(true)
    try {
      const [m, r, e, mg] = await Promise.all([
        listMembers(clanId), listRelationships(clanId), getCanEdit(clanId), getCanManage(clanId),
      ])
      setMembers(m); setRelationships(r); setCanEdit(e); setCanManage(mg)
      setDbError('')
    } catch (err) { setDbError((err as Error).message) }
    finally { setLoading(false) }
  }, [clanId])

  useEffect(() => { loadClanData() }, [loadClanData, user])

  useEffect(() => { if (clanId) localStorage.setItem('zupu-clan', clanId) }, [clanId])

  const filteredMembers = useMemo(() => members.filter((m) => {
    const q = query.trim().toLowerCase()
    const matchQ = !q || m.name.toLowerCase().includes(q) || m.occupation.toLowerCase().includes(q) || m.birthplace.toLowerCase().includes(q)
    const matchG = !genFilter || m.generation === Number(genFilter)
    return matchQ && matchG
  }), [members, query, genFilter])

  const generations = useMemo(() => [...new Set(members.map((m) => m.generation))].sort((a, b) => a - b), [members])

  async function handleSaveMember(input: MemberInput) {
    if (editing) {
      await updateMember(editing.id, input)
    } else {
      const maxGen = members.reduce((mx, m) => Math.max(mx, m.generation), 0)
      await createMember(clanId, { ...input, generation: input.generation || maxGen + 1 })
    }
    showToast(editing ? '成员资料已更新' : '成员已添加')
    await loadClanData()
  }

  async function handleDeleteMember(m: Member) {
    if (!window.confirm(`确定删除成员「${m.name}」吗？此操作不可撤销。`)) return
    try {
      await deleteMember(m.id)
      setSelected(null)
      showToast('成员已删除')
      await loadClanData()
    } catch (e) { showToast((e as Error).message, true) }
  }

  async function handleAddSpouse(spouseId: string) {
    if (!spouseFor || !spouseId) return
    try {
      await createRelationship(clanId, spouseFor.id, spouseId, 'spouse', null, '')
      setSpouseFor(null)
      showToast('配偶关系已添加')
      await loadClanData()
    } catch (e) { showToast((e as Error).message, true) }
  }

  async function handleRemoveSpouse(id: string) {
    try {
      await deleteRelationship(id)
      showToast('配偶关系已解除')
      await loadClanData()
    } catch (e) { showToast((e as Error).message, true) }
  }

  async function handleDeleteClan() {
    if (!clan) return
    if (!window.confirm(`确定删除族谱「${clan.name}」及其全部成员吗？此操作不可撤销。`)) return
    try {
      await deleteClan(clan.id)
      setClanId(''); setClans([]); setSelected(null)
      showToast('族谱已删除')
      await loadClans()
    } catch (e) { showToast((e as Error).message, true) }
  }

  if (authLoading || loading) {
    return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 14 }}>
      <div className="spinner" /><div style={{ color: 'var(--ink-soft)', fontSize: 13 }}>正在加载族谱…</div>
    </div>
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand"><span className="topbar-seal">谱</span> 电子族谱</div>
        <div className="topbar-right">
          {user ? (
            <>
              <div className="user-chip"><UserRound size={14} /> {profile?.display_name || user.email?.split('@')[0]}
                {profile?.role === 'admin' && <span style={{ color: 'var(--gold-soft)', fontSize: 11 }}>超管</span>}
              </div>
              <button onClick={async () => { await signOut(); showToast('已退出登录') }}><LogOut size={14} /> 退出</button>
            </>
          ) : (
            <button onClick={() => setAuthOpen(true)}><LogIn size={14} /> 登录 / 注册</button>
          )}
        </div>
      </header>

      <main className="main-wrap">
        {dbError && (
          <div className="notice">
            <div>
              <b>数据库连接提示</b>：{dbError}<br />
              如果尚未初始化数据库，请在 Supabase 项目 → SQL Editor 中执行项目内的 <code>supabase/schema.sql</code> 文件，然后刷新页面。
            </div>
          </div>
        )}

        <div className="clan-bar">
          <select className="clan-select" value={clanId} onChange={(e) => { setClanId(e.target.value); setSelected(null) }} disabled={!clans.length}>
            {!clans.length && <option value="">暂无族谱</option>}
            {clans.map((c) => <option key={c.id} value={c.id}>{c.surname ? `${c.surname}氏 · ` : ''}{c.name}</option>)}
          </select>
          <div className="tabs">
            <button className={view === 'tree' ? 'active' : ''} onClick={() => setView('tree')}><Network size={15} /> 世系图</button>
            <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}><List size={15} /> 成员名录</button>
          </div>
          <div className="spacer" />
          {user && <button className="btn" onClick={() => setClanModal(true)}><Plus size={15} /> 新建族谱</button>}
          {clan && canEdit && (
            <>
              <button className="btn" onClick={() => { setEditing(null); setDefaultGen(undefined); setFormOpen(true) }}><Plus size={15} /> 添加成员</button>
              <button className="btn" onClick={() => {
                const blob = new Blob([JSON.stringify({ note: '使用「导入族谱」功能选择此文件' })], { type: 'application/json' })
                void blob
                document.getElementById('import-file')?.click()
              }}><Upload size={15} /> 导入</button>
              <input id="import-file" type="file" accept="application/json" style={{ display: 'none' }} onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                try {
                  const c = await importFamily(f, user!.id)
                  await loadClans(); setClanId(c.id)
                  showToast('族谱导入成功')
                } catch (err) { showToast(`导入失败：${(err as Error).message}`, true) }
                e.target.value = ''
              }} />
            </>
          )}
          {clan && <button className="btn" onClick={() => exportFamily(clan, members, relationships)}><Download size={15} /> 导出</button>}
          {clan && canManage && <button className="btn" onClick={() => setPermOpen(true)}><Settings2 size={15} /> 权限</button>}
          {clan && canManage && <button className="btn btn-danger" onClick={handleDeleteClan}><Trash2 size={15} /> 删除族谱</button>}
        </div>

        {clan && (
          <div className="clan-hero">
            <h2>{clan.name}</h2>
            <div className="meta">
              {clan.origin && <span style={{ marginRight: 16 }}><MapPin size={12} style={{ verticalAlign: -1 }} /> 郡望：{clan.origin}</span>}
              <span><CalendarDays size={12} style={{ verticalAlign: -1 }} /> 创建于 {new Date(clan.created_at).toLocaleDateString('zh-CN')}</span>
            </div>
            {clan.description && <div className="desc">{clan.description}</div>}
            <div className="stat-row">
              <div className="stat"><b>{members.length}</b><span>位成员</span></div>
              <div className="stat"><b>{generations.length}</b><span>代传承</span></div>
              <div className="stat"><b>{relationships.filter((r) => r.type === 'spouse').length}</b><span>段婚姻</span></div>
              <div className="stat"><b>{members.filter((m) => m.gender === 'male').length}</b><span>男 / </span><b style={{ color: '#b75656' }}>{members.filter((m) => m.gender === 'female').length}</b><span>女</span></div>
            </div>
          </div>
        )}

        {!clan ? (
          <div className="card" style={{ padding: 60, textAlign: 'center' }}>
            <div style={{ fontSize: 48, marginBottom: 14 }}>📜</div>
            <h2 style={{ margin: '0 0 8px' }}>尚未创建族谱</h2>
            <p style={{ color: 'var(--ink-soft)', marginBottom: 20 }}>
              {user ? '创建你的第一部族谱，开始记录家族血脉' : '登录后即可创建族谱，当前可先浏览示例数据'}
            </p>
            {user && <button className="btn btn-primary" onClick={() => setClanModal(true)}><Plus size={16} /> 创建族谱</button>}
          </div>
        ) : view === 'tree' ? (
          <div className="card">
            <FamilyTree members={members} relationships={relationships} onSelect={setSelected} selectedId={selected?.id} />
          </div>
        ) : (
          <div className="card">
            <div className="list-tools">
              <div className="search-box">
                <Search size={16} />
                <input className="input" placeholder="搜索姓名、职业、籍贯…" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <select className="select" style={{ width: 130 }} value={genFilter} onChange={(e) => setGenFilter(e.target.value)}>
                <option value="">全部辈分</option>
                {generations.map((g) => <option key={g} value={g}>第 {g} 代</option>)}
              </select>
              <span style={{ fontSize: 12, color: 'var(--ink-soft)' }}>共 {filteredMembers.length} 位成员</span>
            </div>
            {filteredMembers.length === 0
              ? <div className="tree-empty" style={{ height: 280 }}><div style={{ fontSize: 36 }}>🔍</div><div>没有找到匹配的成员</div></div>
              : generations.filter((g) => filteredMembers.some((m) => m.generation === g)).map((g) => (
                <div key={g} className="generation-group" style={{ padding: '14px 16px 0' }}>
                  <div className="generation-title"><span className="badge badge-gen">第 {g} 代</span> · {filteredMembers.filter((m) => m.generation === g).length} 人</div>
                  <div className="member-grid" style={{ padding: 0 }}>
                    {filteredMembers.filter((m) => m.generation === g).map((m) => (
                      <div key={m.id} className="card member-card" onClick={() => setSelected(m)}>
                        <div className="member-head">
                          {m.photo_url
                            ? <img className="avatar" src={m.photo_url} alt={m.name} />
                            : <div className="avatar">{m.name.slice(-2)}</div>}
                          <div>
                            <h3>{m.name}</h3>
                            <span className={`badge ${m.gender === 'female' ? 'badge-female' : m.gender === 'male' ? 'badge-male' : 'badge-other'}`}>
                              {m.gender === 'male' ? '男' : m.gender === 'female' ? '女' : '其他'}
                            </span>
                            {m.is_deceased && <span className="badge badge-deceased" style={{ marginLeft: 4 }}>已故</span>}
                          </div>
                        </div>
                        <div className="member-info">
                          {m.birth_date && <div><span>出生</span><span>{m.birth_date}</span></div>}
                          {m.occupation && <div><span>职业</span><span>{m.occupation}</span></div>}
                          {m.birthplace && <div><span>籍贯</span><span>{m.birthplace}</span></div>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        )}

        <div style={{ textAlign: 'center', marginTop: 34, fontSize: 11, color: '#a3947d' }}>
          电子族谱 · 由 Supabase 提供云端数据存储 · 数据仅存于你自己的项目
        </div>
      </main>

      {selected && clan && (
        <MemberDetail
          member={selected} members={members} relationships={relationships} canEdit={canEdit}
          onClose={() => setSelected(null)}
          onEdit={() => { setEditing(selected); setFormOpen(true) }}
          onDelete={() => handleDeleteMember(selected)}
          onViewMember={(m) => setSelected(m)}
          onAddSpouse={() => setSpouseFor(selected)}
          onRemoveSpouse={handleRemoveSpouse}
        />
      )}

      {formOpen && clan && (
        <MemberForm members={members} initial={editing} defaultGeneration={defaultGen}
          onSave={handleSaveMember} onClose={() => { setFormOpen(false); setEditing(null); setDefaultGen(undefined) }} />
      )}

      {spouseFor && (
        <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) setSpouseFor(null) }}>
          <div className="modal" style={{ maxWidth: 420 }}>
            <div className="modal-head">
              <h2>为 {spouseFor.name} 添加配偶</h2>
              <button className="btn btn-ghost btn-sm" onClick={() => setSpouseFor(null)}><X size={18} /></button>
            </div>
            {members.filter((m) => m.id !== spouseFor.id).length === 0
              ? <div style={{ fontSize: 13, color: 'var(--ink-soft)' }}>暂无其他成员可选</div>
              : members.filter((m) => m.id !== spouseFor.id).map((m) => (
                <button key={m.id} className="btn" style={{ display: 'flex', width: '100%', marginBottom: 6, justifyContent: 'space-between' }}
                  onClick={() => handleAddSpouse(m.id)}>
                  <span>{m.name}</span><span style={{ fontSize: 11, color: '#9c8c76' }}>第{m.generation}代 · {m.gender === 'male' ? '男' : '女'}</span>
                </button>
              ))}
          </div>
        </div>
      )}

      {clanModal && (
        <ClanModal onClose={() => setClanModal(false)} onCreated={async (c) => {
          setClanModal(false); await loadClans(); setClanId(c.id); showToast('族谱已创建')
        }} />
      )}

      {permOpen && clan && user && (
        <PermissionPanel clanId={clan.id} clanName={clan.name} selfId={user.id} onClose={() => setPermOpen(false)} onToast={showToast} />
      )}

      {authOpen && !user && <div className="modal-mask" style={{ zIndex: 80 }}><AuthPage onClose={() => setAuthOpen(false)} /></div>}

      {toast && <div className={`toast ${toast.error ? 'error' : ''}`}>{toast.msg}</div>}
    </div>
  )
}

function ClanModal({ onClose, onCreated }: { onClose: () => void; onCreated: (c: Clan) => void }) {
  const { user } = useAuth()
  const [form, setForm] = useState({ name: '', surname: '', description: '', origin: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) { setError('请填写族谱名称'); return }
    setBusy(true); setError('')
    try {
      const c = await createClan(form, user!.id)
      onCreated(c)
    } catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 500 }}>
        <div className="modal-head">
          <h2>创建新族谱</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={18} /></button>
        </div>
        <form onSubmit={submit}>
          <div className="row">
            <div className="field">
              <label className="label">族谱名称 *</label>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：李氏族谱" />
            </div>
            <div className="field" style={{ flex: '0 0 120px' }}>
              <label className="label">姓氏</label>
              <input className="input" value={form.surname} onChange={(e) => setForm({ ...form, surname: e.target.value })} placeholder="如：李" />
            </div>
          </div>
          <div className="field">
            <label className="label">郡望 / 发源地</label>
            <input className="input" value={form.origin} onChange={(e) => setForm({ ...form, origin: e.target.value })} placeholder="如：陇西郡" />
          </div>
          <div className="field">
            <label className="label">族谱简介</label>
            <textarea className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="简要介绍家族渊源…" />
          </div>
          {error && <div style={{ color: 'var(--vermilion)', fontSize: 13, marginBottom: 10 }}>{error}</div>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={onClose}>取消</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? '创建中…' : '创建族谱'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
