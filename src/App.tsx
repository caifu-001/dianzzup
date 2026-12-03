import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus, Network, List, Search, Download, Upload, Settings2,
  LogOut, LogIn, X, MapPin, CalendarDays, UserRound, Trash2, Link2,
} from 'lucide-react'
import { useAuth } from './context/AuthContext'
import {
  listClans, createClan, deleteClan, listMembers, createMember, deleteMember,
  listMarriages, saveMemberWithFamily, getCanEdit, getCanManage, getCanManageAccounts,
  signIn, signUp, signOut, exportFamily, importFamily,
  buildLineageMarker, matchLineage, mergeIntoExisting, updateMember, updateClan,
  getBoundMemberId, promoteSpouseToMember,
  type MemberInput,
} from './lib/db'
import type { Clan, Member, Marriage, MarriageDraft, LineageMatch } from './lib/types'
import { generationLabel, formatBirthplace, formatDate, parseGenerationNames, generationNameAt } from './lib/format'
import FamilyTree from './components/FamilyTree'
import MemberForm from './components/MemberForm'
import MemberDetail from './components/MemberDetail'
import PermissionPanel from './components/PermissionPanel'
import RelationManager from './components/RelationManager'
import GeoAtlas from './components/GeoAtlas'
import AccountManager from './components/AccountManager'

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
  const { user, profile, loading: authLoading, refreshProfile } = useAuth()
  const [clans, setClans] = useState<Clan[]>([])
  const [clanId, setClanId] = useState<string>('')
  const [members, setMembers] = useState<Member[]>([])
  const [marriages, setMarriages] = useState<Marriage[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [canManage, setCanManage] = useState(false)
  const [canManageAccounts, setCanManageAccounts] = useState(false)
  const [view, setView] = useState<'tree' | 'list' | 'geo'>('tree')
  const [query, setQuery] = useState('')
  const [genFilter, setGenFilter] = useState('')
  const [initialLoading, setInitialLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [dbError, setDbError] = useState('')
  const [selected, setSelected] = useState<Member | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Member | null>(null)
  const [defaultGen, setDefaultGen] = useState<number | undefined>()
  const [clanModal, setClanModal] = useState(false)
  const [permOpen, setPermOpen] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null)
  // 血脉融合待确认
  const [pendingFusion, setPendingFusion] = useState<{
    input: MemberInput; drafts: MarriageDraft[]; linkedChildIds: string[]; matches: LineageMatch[]
  } | null>(null)
  // 当前账号在本族谱绑定的成员（以他为准录入）
  const [boundMemberId, setBoundMemberId] = useState<string | null>(null)
  // 字辈编辑弹窗
  const [genNamesOpen, setGenNamesOpen] = useState(false)
  // 关系关联弹窗
  const [relOpen, setRelOpen] = useState(false)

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
    loadClans().finally(() => setInitialLoading(false))
  }, [authLoading, loadClans])

  useEffect(() => {
    if (!clans.length) return
    const saved = localStorage.getItem('zupu-clan')
    const target = saved && clans.some((c) => c.id === saved) ? saved : clans[0].id
    setClanId((cur) => cur || target)
  }, [clans])

  const loadClanData = useCallback(async () => {
    if (!clanId) return
    // 静默刷新：不再设置整页 loading，避免正在填写的表单被卸载
    setRefreshing(true)
    try {
      const [m, mm, e, mg] = await Promise.all([
        listMembers(clanId), listMarriages(clanId), getCanEdit(clanId), getCanManage(clanId),
      ])
      setMembers(m); setMarriages(mm); setCanEdit(e); setCanManage(mg)
      // 加载当前账号绑定的成员
      if (user?.id) {
        getBoundMemberId(clanId, user.id).then(setBoundMemberId).catch(() => setBoundMemberId(null))
      } else {
        setBoundMemberId(null)
      }
      setDbError('')
    } catch (err) { setDbError((err as Error).message) }
    finally { setRefreshing(false) }
  }, [clanId, user?.id])

  // 只在族谱切换或用户身份真正变化时加载数据。
  // 关键：依赖 user?.id 而非 user 对象本体——Supabase token 刷新会产生新对象但 id 不变，
  // 若依赖 user 会导致切回标签页时重复加载、整页重建、表单丢失。
  // 同时必须跟踪 clanId：否则在两个都已有成员的族谱之间切换时不会重新加载，
  // 页面会继续显示上一个族谱的成员数据。
  const userId = user?.id ?? ''
  const prevUserId = useRef(userId)
  const prevClanId = useRef('')
  useEffect(() => {
    if (!clanId) return
    const clanChanged = prevClanId.current !== clanId
    const userChanged = prevUserId.current !== userId
    if (clanChanged || userChanged || members.length === 0) {
      prevClanId.current = clanId
      prevUserId.current = userId
      loadClanData()
    }
  }, [clanId, userId])

  // 账号管理入口只在超级管理员可见；角色/状态变化后自动重新判定
  useEffect(() => {
    if (!userId) { setCanManageAccounts(false); return }
    getCanManageAccounts().then(setCanManageAccounts).catch(() => setCanManageAccounts(false))
  }, [userId, profile?.role, profile?.status])

  useEffect(() => { if (clanId) localStorage.setItem('zupu-clan', clanId) }, [clanId])

  const filteredMembers = useMemo(() => members.filter((m) => {
    const q = query.trim().toLowerCase()
    const matchQ = !q || m.name.toLowerCase().includes(q) || m.occupation.toLowerCase().includes(q)
      || m.birthplace.toLowerCase().includes(q) || (m.current_household || '').toLowerCase().includes(q)
      || (m.id_card || '').includes(q)
    const matchG = !genFilter || m.generation === Number(genFilter)
    return matchQ && matchG
  }), [members, query, genFilter])

  const generations = useMemo(() => [...new Set(members.map((m) => m.generation))].sort((a, b) => a - b), [members])

  async function performSave(input: MemberInput, drafts: MarriageDraft[], linkedChildIds: string[], editingId: string | null) {
    const saved = await saveMemberWithFamily(clanId, input, editingId, drafts)
    // 关联子女：把勾选的已有成员的父/母指向本人
    for (const cid of linkedChildIds) {
      const child = members.find((m) => m.id === cid)
      if (!child || child.id === saved.id) continue
      const patch = input.gender === 'female' ? { mother_id: saved.id } : { father_id: saved.id }
      await updateMember(cid, patch)
    }
    await loadClanData()
    return saved
  }

  // 把建族时只填了姓名的配偶升级为正式成员，并补充父母候选。
  async function handlePromoteSpouse(marriageId: string, generation: number) {
    const created = await promoteSpouseToMember(clanId, marriageId, generation)
    await loadClanData()
    return created
  }

  // 成员表单中快速新建父母：写入当前族谱并刷新选项，随后由表单自动选中。
  async function handleQuickCreateMember(name: string, gender: Member['gender'], generation: number) {
    const created = await createMember(clanId, {
      name, gender, id_card: '', generation,
      father_id: null, mother_id: null, marriage_id: null,
      birth_date: null, death_date: null, birthplace: '', current_household: '', occupation: '', bio: '',
      photo_url: '', is_deceased: false, display_order: members.length + 1,
    })
    await loadClanData()
    return created
  }

  async function handleSaveMember(input: MemberInput, drafts: MarriageDraft[], linkedChildIds: string[]) {
    if (!editing) {
      const maxGen = members.reduce((mx, m) => Math.max(mx, m.generation), 0)
      input.generation = input.generation || maxGen + 1
    }
    // 血脉检测：仅新建时检测连续 4 代相同的已有成员
    if (!editing && input.name.trim()) {
      try {
        const marker = buildLineageMarker(input, members, drafts)
        const matches = await matchLineage(marker)
        if (matches.length > 0) {
          setPendingFusion({ input, drafts, linkedChildIds, matches })
          return // 等待用户确认是否融合
        }
      } catch (e) {
        console.warn('[lineage] 血脉检测失败，按普通保存继续:', (e as Error).message)
      }
    }
    await performSave(input, drafts, linkedChildIds, editing?.id ?? null)
    showToast(editing ? '成员资料已更新' : '成员已添加')
  }

  async function confirmFusion(merge: boolean) {
    if (!pendingFusion) return
    const { input, drafts, linkedChildIds, matches } = pendingFusion
    setPendingFusion(null)
    if (merge) {
      const target = matches[0]
      await mergeIntoExisting(clanId, target.member_id, input, drafts, linkedChildIds)
      await loadClanData()
      showToast(`已与「${target.member_name}」融合为同一血脉`)
    } else {
      await performSave(input, drafts, linkedChildIds, null)
      showToast('已作为新成员添加')
    }
  }

  async function handleDeleteMember(m: Member) {
    if (!window.confirm(`确定删除成员「${m.name}」吗？其名下婚姻记录也会一并删除，此操作不可撤销。`)) return
    try {
      await deleteMember(m.id)
      setSelected(null)
      if (focusId === m.id) setFocusId(null)
      showToast('成员已删除')
      await loadClanData()
    } catch (e) { showToast((e as Error).message, true) }
  }

  async function handleDeleteClan() {
    if (!clan) return
    if (!window.confirm(`确定删除族谱「${clan.name}」及其全部成员吗？此操作不可撤销。`)) return
    try {
      await deleteClan(clan.id)
      setClanId(''); setClans([]); setSelected(null); setFocusId(null)
      showToast('族谱已删除')
      await loadClans()
    } catch (e) { showToast((e as Error).message, true) }
  }

  if (authLoading || initialLoading) {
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
                {profile?.role === 'manager' && <span style={{ color: 'var(--gold-soft)', fontSize: 11 }}>管理员</span>}
                {profile?.status === 'disabled' && <span style={{ color: '#d98a7c', fontSize: 11 }}>已停用</span>}
              </div>
              {canManageAccounts && <button onClick={() => setAccountOpen(true)}><Settings2 size={14} /> 账号管理</button>}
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
          <select className="clan-select" value={clanId} onChange={(e) => { setClanId(e.target.value); setSelected(null); setFocusId(null) }} disabled={!clans.length}>
            {!clans.length && <option value="">暂无族谱</option>}
            {clans.map((c) => <option key={c.id} value={c.id}>{c.surname ? `${c.surname}氏 · ` : ''}{c.name}</option>)}
          </select>
          <div className="tabs">
            <button className={view === 'tree' ? 'active' : ''} onClick={() => setView('tree')}><Network size={15} /> 世系图</button>
            <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}><List size={15} /> 成员名录</button>
            <button className={view === 'geo' ? 'active' : ''} onClick={() => setView('geo')}><MapPin size={15} /> 地域图谱</button>
          </div>
          <div className="spacer" />
          {refreshing && <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>更新中…</span>}
          {clan && canManage && (
            <button className="btn" onClick={() => setGenNamesOpen(true)} title="编辑字辈排序">字辈</button>
          )}
          {clan && boundMemberId && canEdit && (
            <button className="btn" onClick={() => {
              const me = members.find((m) => m.id === boundMemberId)
              if (me) { setSelected(null); setEditing(me); setFormOpen(true) }
            }}>以我为中心录入</button>
          )}
          {user && <button className="btn" onClick={() => setClanModal(true)}><Plus size={15} /> 新建族谱</button>}
          {clan && canEdit && (
            <>
              <button className="btn" onClick={() => { setEditing(null); setDefaultGen(undefined); setFormOpen(true) }}><Plus size={15} /> 添加成员</button>
              <button className="btn" onClick={() => setRelOpen(true)} title="将已有成员关联为夫妻/父子/父女/母子/母女"><Link2 size={15} /> 关系关联</button>
              <button className="btn" onClick={() => document.getElementById('import-file')?.click()}><Upload size={15} /> 导入</button>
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
          {clan && <button className="btn" onClick={() => exportFamily(clan, members, marriages)}><Download size={15} /> 导出</button>}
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
            {clan.generation_names && (
              <div className="desc" style={{ color: 'var(--vermilion)', letterSpacing: 2 }}>
                字辈：{parseGenerationNames(clan.generation_names).join(' · ')}
              </div>
            )}
            <div className="stat-row">
              <div className="stat"><b>{members.length}</b><span>位成员</span></div>
              <div className="stat"><b>{generations.length}</b><span>代传承</span></div>
              <div className="stat"><b>{marriages.length}</b><span>段婚姻</span></div>
              <div className="stat"><b>{members.filter((m) => m.gender === 'male').length}</b><span>男 / </span><b style={{ color: '#b75656' }}>{members.filter((m) => m.gender === 'female').length}</b><span>女</span></div>
            </div>
          </div>
        )}

        {!clan ? (
          <div className="card" style={{ padding: 60, textAlign: 'center' }}>
            <div style={{ fontSize: 48, marginBottom: 14 }}>📜</div>
            <h2 style={{ margin: '0 0 8px' }}>{user ? '暂无可查看的族谱' : '请先登录'}</h2>
            <p style={{ color: 'var(--ink-soft)', marginBottom: 20 }}>
              {user
                ? '当前账号还没有被授权任何族谱，请联系超级管理员在「账号管理」中分配；也可以自己创建一部族谱。'
                : '根据权限设置，未登录访客无法查看族谱。请登录后查看你有权限的族谱。'}
            </p>
            {user && <button className="btn btn-primary" onClick={() => setClanModal(true)}><Plus size={16} /> 创建族谱</button>}
            {!user && <button className="btn btn-primary" onClick={() => setAuthOpen(true)}><LogIn size={16} /> 登录 / 注册</button>}
          </div>
        ) : view === 'tree' ? (
          <div className="card">
            <FamilyTree
              members={members}
              marriages={marriages}
              generationNames={clan.generation_names}
              onSelect={setSelected}
              selectedId={selected?.id}
              focusId={focusId}
              onFocusChange={setFocusId}
            />
          </div>
        ) : view === 'geo' ? (
          <div className="card">
            <GeoAtlas
              members={members}
              marriages={marriages}
              generationNames={clan.generation_names}
              onSelect={setSelected}
            />
          </div>
        ) : (
          <div className="card">
            <div className="list-tools">
              <div className="search-box">
                <Search size={16} />
                <input className="input" placeholder="搜索姓名、职业、籍贯、身份证号…" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <select className="select" style={{ width: 130 }} value={genFilter} onChange={(e) => setGenFilter(e.target.value)}>
                <option value="">全部辈分</option>
                {generations.map((g) => <option key={g} value={g}>{generationLabel(g)}（第 {g} 代）</option>)}
              </select>
              <span style={{ fontSize: 12, color: 'var(--ink-soft)' }}>共 {filteredMembers.length} 位成员</span>
            </div>
            {filteredMembers.length === 0
              ? <div className="tree-empty" style={{ height: 280 }}><div style={{ fontSize: 36 }}>🔍</div><div>没有找到匹配的成员</div></div>
              : generations.filter((g) => filteredMembers.some((m) => m.generation === g)).map((g) => (
                <div key={g} className="generation-group" style={{ padding: '14px 16px 0' }}>
                  <div className="generation-title"><span className="badge badge-gen">{generationLabel(g)}（第 {g} 代）</span>{generationNameAt(clan.generation_names, g) && <b style={{ color: 'var(--vermilion)', marginLeft: 6 }}>「{generationNameAt(clan.generation_names, g)}」</b>} · {filteredMembers.filter((m) => m.generation === g).length} 人</div>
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
                          {formatDate(m.birth_date, 'birth') && <div><span>出生</span><span>{formatDate(m.birth_date, 'birth')}</span></div>}
                          {m.occupation && <div><span>职业</span><span>{m.occupation}</span></div>}
                          {formatBirthplace(m.birthplace) && <div><span>籍贯</span><span>{formatBirthplace(m.birthplace)}</span></div>}
                          {formatBirthplace(m.current_household) && <div><span>现户口地</span><span>{formatBirthplace(m.current_household)}</span></div>}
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
          member={selected} members={members} marriages={marriages} canEdit={canEdit}
          onClose={() => setSelected(null)}
          onEdit={() => { setEditing(selected); setFormOpen(true) }}
          onDelete={() => handleDeleteMember(selected)}
          onViewMember={(m) => setSelected(m)}
          onFocus={(m) => { setFocusId(m.id); setView('tree'); setSelected(null) }}
        />
      )}

      {formOpen && clan && (
        <MemberForm members={members} marriages={marriages} initial={editing} defaultGeneration={defaultGen}
          focusMemberId={boundMemberId}
          generationNames={clan.generation_names}
          onQuickCreateMember={handleQuickCreateMember}
          onPromoteSpouse={handlePromoteSpouse}
          onSave={handleSaveMember} onClose={() => { setFormOpen(false); setEditing(null); setDefaultGen(undefined) }} />
      )}

      {pendingFusion && (
        <FusionDialog matches={pendingFusion.matches} onDecision={confirmFusion} />
      )}

      {genNamesOpen && clan && (
        <GenNamesModal clan={clan} onClose={() => setGenNamesOpen(false)}
          onSaved={async (v) => { await updateClan(clan.id, { generation_names: v }); await loadClans(); setGenNamesOpen(false); showToast('字辈排序已保存') }} />
      )}

      {clanModal && (
        <ClanModal onClose={() => setClanModal(false)} onCreated={async (c) => {
          setClanModal(false); await loadClans(); setClanId(c.id); showToast('族谱已创建')
        }} />
      )}

      {permOpen && clan && user && (
        <PermissionPanel clanId={clan.id} clanName={clan.name} selfId={user.id} members={members}
          onClose={() => setPermOpen(false)} onToast={showToast} />
      )}

      {relOpen && clan && (
        <RelationManager clanId={clan.id} members={members} marriages={marriages}
          onClose={() => setRelOpen(false)} onChanged={loadClanData} onToast={showToast} />
      )}

      {authOpen && !user && <div className="modal-mask" style={{ zIndex: 80 }}><AuthPage onClose={() => setAuthOpen(false)} /></div>}

      {accountOpen && user && canManageAccounts && (
        <AccountManager clans={clans} selfId={user.id} onClose={() => setAccountOpen(false)}
          onToast={showToast} onUpdated={async () => { await refreshProfile(); await loadClanData() }} />
      )}

      {toast && <div className={`toast ${toast.error ? 'error' : ''}`}>{toast.msg}</div>}
    </div>
  )
}

function ClanModal({ onClose, onCreated }: { onClose: () => void; onCreated: (c: Clan) => void }) {
  const { user } = useAuth()
  const [form, setForm] = useState({ name: '', surname: '', description: '', origin: '', generation_names: '' })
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
            <label className="label">字辈排序（选填）</label>
            <input className="input" value={form.generation_names} onChange={(e) => setForm({ ...form, generation_names: e.target.value })} placeholder="按代用 | 分隔，如：仁|义|礼|智|信" />
            <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginTop: 4 }}>第 1 代对应第 1 个字，之后依次排列；名录与世系图会按代显示对应字辈。</div>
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

/** 血脉融合确认：检测到连续 4 代相同后由用户决定是否融合 */
function FusionDialog({ matches, onDecision }: {
  matches: LineageMatch[]
  onDecision: (merge: boolean) => void
}) {
  return (
    <div className="modal-mask" style={{ zIndex: 90 }}>
      <div className="modal" style={{ maxWidth: 520 }}>
        <div className="modal-head">
          <h2>检测到相同血脉</h2>
        </div>
        <div className="notice">
          <div>
            系统检测到你录入的 <b>连续 4 代信息</b>（姓名 + 性别 + 生辰 + 父辈 + 子女）与族谱中已有成员一致，可能属于同一血脉。请确认如何处理：
          </div>
        </div>
        <div style={{ padding: '4px 0 12px' }}>
          {matches.map((m) => (
            <div key={m.member_id} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 12, marginBottom: 8, background: '#fffdf7' }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{m.member_name} <span style={{ fontSize: 12, color: 'var(--ink-soft)' }}>第 {m.generation} 代</span></div>
              <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 4 }}>
                匹配 {m.matched_gens} 代：{m.detail}。融合后将补全该成员资料并合并子女，不产生重复记录。
              </div>
            </div>
          ))}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={() => onDecision(false)}>不融合，作为新成员添加</button>
          <button className="btn btn-primary" onClick={() => onDecision(true)}>融合为同一血脉</button>
        </div>
      </div>
    </div>
  )
}

/** 字辈排序编辑弹窗 */
function GenNamesModal({ clan, onClose, onSaved }: {
  clan: Clan
  onClose: () => void
  onSaved: (v: string) => Promise<void>
}) {
  const [value, setValue] = useState(clan.generation_names || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const names = parseGenerationNames(value)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try { await onSaved(value) } catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 520 }}>
        <div className="modal-head">
          <h2>编辑字辈排序 · {clan.name}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={18} /></button>
        </div>
        <form onSubmit={submit}>
          <div className="notice">
            <div>按代填写字辈用字，用 <b>|</b> 分隔。第 1 个字对应第 1 代，依次排列；保存后名录按代显示，录入时也有提示。</div>
          </div>
          <div className="field">
            <label className="label">字辈排序</label>
            <input className="input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="如：仁|义|礼|智|信|温|良|恭|俭|让" autoFocus />
          </div>
          {names.length > 0 && (
            <div className="field">
              <label className="label">预览（共 {names.length} 代）</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {names.map((n, i) => (
                  <span key={i} className="badge badge-gen">第{i + 1}代 · {n}</span>
                ))}
              </div>
            </div>
          )}
          {error && <div style={{ color: 'var(--vermilion)', fontSize: 13, marginBottom: 10 }}>{error}</div>}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={onClose}>取消</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? '保存中…' : '保存字辈'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
