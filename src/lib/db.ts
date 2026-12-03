import { supabase } from './supabase'
import { isAliveFromDate } from './format'
import type {
  Clan, Member, Marriage, Profile, ClanPermission, FamilyData, Gender,
  MarriageDraft, ChildDraft, LineageMatch, LineageMarker, GlobalRole, AccountStatus,
} from './types'

// ---------- 认证 ----------

export async function signUp(email: string, password: string, displayName: string) {
  return supabase.auth.signUp({
    email, password,
    options: { data: { display_name: displayName } },
  })
}

export async function signIn(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password })
}

export async function signOut() {
  return supabase.auth.signOut()
}

export async function getProfile(userId: string): Promise<Profile | null> {
  // RLS 偶发 403 时降级：不抛出未捕获异常，用最小本地资料兜底
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
  if (error) {
    console.warn('[profile] 读取用户资料失败，使用本地兜底:', error.message)
    return {
      id: userId, display_name: '', avatar_url: null, email: null,
      role: 'viewer', status: 'active', created_at: '',
    } as Profile
  }
  return data as Profile | null
}

// ---------- 权限 ----------

export async function getCanEdit(clanId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('can_edit_clan', { p_clan_id: clanId })
  if (error) return false
  return Boolean(data)
}

export async function getCanManage(clanId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('can_manage_clan', { p_clan_id: clanId })
  if (error) return false
  return Boolean(data)
}

export async function getCanManageAccounts(): Promise<boolean> {
  const { data, error } = await supabase.rpc('can_manage_accounts')
  if (error) return false
  return Boolean(data)
}

// ---------- 族谱 ----------

export async function listClans(): Promise<Clan[]> {
  const { data, error } = await supabase.from('clans').select('*').order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Clan[]
}

export async function createClan(
  input: { name: string; surname: string; description: string; origin: string; generation_names?: string }, userId: string,
): Promise<Clan> {
  const { data, error } = await supabase.from('clans').insert({
    name: input.name, surname: input.surname, description: input.description,
    origin: input.origin, generation_names: input.generation_names || '', created_by: userId,
  }).select().single()
  if (error) throw error
  return data as Clan
}

export async function updateClan(id: string, patch: Partial<Pick<Clan, 'name' | 'surname' | 'description' | 'origin' | 'generation_names'>>): Promise<void> {
  const { error } = await supabase.from('clans').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteClan(id: string): Promise<void> {
  const { error } = await supabase.from('clans').delete().eq('id', id)
  if (error) throw error
}

// ---------- 成员 ----------

export async function listMembers(clanId: string): Promise<Member[]> {
  const { data, error } = await supabase.from('members').select('*')
    .eq('clan_id', clanId).order('display_order', { ascending: true })
  if (error) throw error
  return (data ?? []) as Member[]
}

export type MemberInput = Omit<Member, 'id' | 'clan_id' | 'created_at' | 'updated_at'>

export async function createMember(clanId: string, input: MemberInput): Promise<Member> {
  const { data, error } = await supabase.from('members').insert({ ...input, clan_id: clanId }).select().single()
  if (error) throw error
  return data as Member
}

/**
 * 把婚姻记录中仅以文本录入的配偶升级为正式成员，并回写 spouse_member_id。
 * 这样第五代建族时填写的妻子姓名，就能在后续作为母亲候选被选择。
 */
export async function promoteSpouseToMember(clanId: string, marriageId: string, generation: number): Promise<Member> {
  const { data: marriage, error } = await supabase.from('marriages').select('*').eq('id', marriageId).single()
  if (error) throw error
  if (!marriage) throw new Error('未找到配偶资料')
  if (!marriage.spouse_name?.trim()) throw new Error('配偶姓名为空')

  if (marriage.spouse_member_id) {
    const { data: existing } = await supabase.from('members').select('*').eq('id', marriage.spouse_member_id).single()
    if (existing) return existing as Member
  }

  const created = await createMember(clanId, {
    name: marriage.spouse_name.trim(),
    gender: (marriage.spouse_gender || 'female') as Gender,
    id_card: marriage.spouse_id_card || '',
    generation,
    father_id: null,
    mother_id: null,
    marriage_id: null,
    birth_date: marriage.spouse_birth_date || null,
    death_date: marriage.spouse_death_date || null,
    birthplace: marriage.spouse_birthplace || '',
    current_household: marriage.spouse_current_household || '',
    occupation: marriage.spouse_occupation || '',
    bio: marriage.spouse_bio || '',
    photo_url: marriage.spouse_photo_url || '',
    is_deceased: !isAliveFromDate(marriage.spouse_death_date),
    display_order: 0,
  })
  const { error: linkError } = await supabase.from('marriages')
    .update({ spouse_member_id: created.id })
    .eq('id', marriageId)
  if (linkError) throw linkError
  return created
}

export async function updateMember(id: string, patch: Partial<MemberInput>): Promise<void> {
  const { error } = await supabase.from('members').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteMember(id: string): Promise<void> {
  const { error } = await supabase.from('members').delete().eq('id', id)
  if (error) throw error
}

// ---------- 婚姻 ----------

export async function listMarriages(clanId: string): Promise<Marriage[]> {
  const { data, error } = await supabase.from('marriages').select('*')
    .eq('clan_id', clanId).order('order_index', { ascending: true })
  if (error) throw error
  return (data ?? []) as Marriage[]
}

export type MarriageInput = Omit<Marriage, 'id' | 'clan_id' | 'created_at'>

async function upsertMarriage(clanId: string, input: MarriageInput & { id?: string }): Promise<Marriage> {
  const payload = { ...input, clan_id: clanId }
  if (input.id) {
    const { id: _ignore, ...patch } = payload as MarriageInput & { id?: string; clan_id: string }
    void _ignore
    const { data, error } = await supabase.from('marriages').update(patch).eq('id', input.id).select().single()
    if (error) throw error
    return data as Marriage
  }
  const { id: _ignore2, ...insert } = payload as MarriageInput & { id?: string; clan_id: string }
  void _ignore2
  const { data, error } = await supabase.from('marriages').insert(insert).select().single()
  if (error) throw error
  return data as Marriage
}

async function deleteMarriage(id: string): Promise<void> {
  const { error } = await supabase.from('marriages').delete().eq('id', id)
  if (error) throw error
}

function draftToMarriageInput(personId: string, d: MarriageDraft): MarriageInput {
  return {
    person_id: personId,
    spouse_member_id: d.spouse_member_id ?? null,
    order_index: d.order_index,
    spouse_name: d.spouse_name.trim(),
    spouse_gender: d.spouse_gender,
    spouse_id_card: d.spouse_id_card.trim(),
    spouse_birth_date: d.spouse_birth_date,
    spouse_death_date: d.spouse_death_date,
    spouse_birthplace: d.spouse_birthplace.trim(),
    spouse_current_household: d.spouse_current_household.trim(),
    spouse_occupation: d.spouse_occupation.trim(),
    spouse_bio: d.spouse_bio.trim(),
    spouse_photo_url: d.spouse_photo_url,
    start_date: d.start_date,
    end_date: d.end_date,
    note: d.note.trim(),
  }
}

function childToMemberInput(
  clanId: string, marriageId: string, parent: Member, spouseId: string | null, generation: number, c: ChildDraft, order: number,
): MemberInput {
  const maleParent = parent.gender === 'male'
  void clanId
  return {
    name: c.name.trim(),
    gender: c.gender,
    id_card: c.id_card.trim(),
    generation,
    // 双方父母都关联：主体占一方，配偶占另一方，关系面板中父子/母女均可查看。
    father_id: maleParent ? parent.id : spouseId,
    mother_id: maleParent ? spouseId : parent.id,
    marriage_id: marriageId,
    birth_date: c.birth_date,
    death_date: c.death_date,
    birthplace: c.birthplace.trim(),
    current_household: c.current_household.trim(),
    occupation: c.occupation.trim(),
    bio: c.bio.trim(),
    photo_url: c.photo_url,
    is_deceased: c.is_deceased,
    display_order: order,
  }
}

/**
 * 确保婚姻草稿中的配偶有正式成员档案，并返回可关联的 member id。
 * - 已关联到有效成员：直接复用
 * - 同名同性别同代成员已存在：复用，避免重复建档
 * - 否则自动建成员，让「夫妻」在关系关联面板双向可见
 */
async function ensureSpouseMember(
  clanId: string, owner: Member, draft: MarriageDraft, allMembers: Member[],
): Promise<string | null> {
  if (draft.spouse_member_id && allMembers.some((m) => m.id === draft.spouse_member_id)) {
    return draft.spouse_member_id
  }
  const name = draft.spouse_name.trim()
  if (!name) return null
  const same = allMembers.find((m) =>
    m.id !== owner.id && m.name === name && m.gender === draft.spouse_gender && m.generation === owner.generation)
  if (same) return same.id
  const created = await createMember(clanId, {
    name,
    gender: draft.spouse_gender,
    id_card: draft.spouse_id_card.trim(),
    generation: owner.generation,
    father_id: null, mother_id: null, marriage_id: null,
    birth_date: draft.spouse_birth_date,
    death_date: draft.spouse_death_date,
    birthplace: draft.spouse_birthplace.trim(),
    current_household: draft.spouse_current_household.trim(),
    occupation: draft.spouse_occupation.trim(),
    bio: draft.spouse_bio.trim(),
    photo_url: draft.spouse_photo_url,
    is_deceased: !isAliveFromDate(draft.spouse_death_date),
    display_order: allMembers.length + 1,
  })
  allMembers.push(created)
  return created.id
}

/**
 * 级联保存：成员基本信息 + 多任婚姻 + 每任婚姻的子女
 * - 女性成员的子女仍正常写入，但世系图不会继续展开其后代
 */
export async function saveMemberWithFamily(
  clanId: string,
  basic: MemberInput,
  editingId: string | null,
  marriages: MarriageDraft[],
): Promise<Member> {
  // 1. 成员基本信息
  const member = editingId
    ? await (async () => {
        await updateMember(editingId, basic)
        const { data, error } = await supabase.from('members').select('*').eq('id', editingId).single()
        if (error) throw error
        return data as Member
      })()
    : await createMember(clanId, basic)

  // 2. 现有婚姻与子女（用于清理被删除项）
  const allMembers = await listMembers(clanId)
  const existingMarriages = await listMarriages(clanId).then((ms) => ms.filter((m) => m.person_id === member.id))
  const existingChildren = allMembers.filter((m) => m.marriage_id)

  const keepMarriageIds = new Set<string>()
  const keepChildIds = new Set<string>()
  let orderCounter = 0

  // 3. 逐段婚姻保存：配偶自动建成员并回写 spouse_member_id
  for (const draft of marriages) {
    const spouseMemberId = await ensureSpouseMember(clanId, member, draft, allMembers)
    const saved = await upsertMarriage(clanId, {
      ...draftToMarriageInput(member.id, draft),
      spouse_member_id: spouseMemberId,
      ...(draft.id ? { id: draft.id } : {}),
    })
    keepMarriageIds.add(saved.id)

    for (const child of draft.children) {
      const input = childToMemberInput(clanId, saved.id, member, spouseMemberId, member.generation + 1, child, ++orderCounter)
      if (child.id) {
        await updateMember(child.id, input)
        keepChildIds.add(child.id)
      } else {
        const created = await createMember(clanId, input)
        keepChildIds.add(created.id)
      }
    }
  }

  // 4. 删除被移除的婚姻及其子女
  for (const m of existingMarriages) {
    if (!keepMarriageIds.has(m.id)) {
      for (const c of existingChildren.filter((x) => x.marriage_id === m.id)) {
        await deleteMember(c.id)
      }
      await deleteMarriage(m.id)
    }
  }

  return member
}

// ---------- 已有成员关系关联 ----------

export type RelationKind = 'spouse' | 'father' | 'mother'

export interface RelationInput {
  kind: RelationKind
  /** 主体成员（丈夫 / 父亲 / 母亲） */
  personId: string
  /** 关联成员（妻子 / 子女） */
  relatedId: string
  note?: string
}

/**
 * 建立两个已有成员之间的关系。
 * - spouse：在 personId 名下新增一段婚姻，spouse_member_id 指向 relatedId，
 *   并把配偶信息从成员资料同步到文本字段，兼容现有展示。
 * - father/mother：把 relatedId 的 father_id / mother_id 指向 personId。
 */
export async function linkRelation(clanId: string, input: RelationInput): Promise<void> {
  const { kind, personId, relatedId, note = '' } = input
  if (personId === relatedId) throw new Error('不能将成员与自身关联')

  const { data: person } = await supabase.from('members').select('*').eq('id', personId).single()
  const { data: related } = await supabase.from('members').select('*').eq('id', relatedId).single()
  if (!person || !related) throw new Error('未找到所选成员')
  const r = related as Member

  if (kind === 'spouse') {
    // 避免重复关联：任一方名下已存在指向对方的婚姻
    const { data: dup } = await supabase.from('marriages').select('id')
      .or(`and(person_id.eq.${personId},spouse_member_id.eq.${relatedId}),and(person_id.eq.${relatedId},spouse_member_id.eq.${personId})`)
    if (dup && dup.length > 0) throw new Error('这两位成员已经关联为夫妻')
    const own = await listMarriages(clanId).then((ms) => ms.filter((m) => m.person_id === personId))
    const nextOrder = own.reduce((mx, m) => Math.max(mx, m.order_index), 0) + 1
    const { error } = await supabase.from('marriages').insert({
      clan_id: clanId,
      person_id: personId,
      spouse_member_id: relatedId,
      order_index: nextOrder,
      spouse_name: r.name,
      spouse_gender: r.gender,
      spouse_id_card: r.id_card || '',
      spouse_birth_date: r.birth_date,
      spouse_death_date: r.death_date,
      spouse_birthplace: r.birthplace || '',
      spouse_current_household: r.current_household || '',
      spouse_occupation: r.occupation || '',
      spouse_bio: r.bio || '',
      spouse_photo_url: r.photo_url || '',
      start_date: null,
      end_date: null,
      note,
    })
    if (error) throw error
    return
  }

  // father / mother：设置子女的父/母指向主体成员
  const field: 'father_id' | 'mother_id' = kind === 'father' ? 'father_id' : 'mother_id'
  // 防止循环：主体成员向上追溯的祖先链里不能包含将被设为子女的成员
  const ancestors = await getAncestorIds(personId)
  if (ancestors.includes(relatedId)) {
    throw new Error('不能将长辈关联为自己的晚辈（会形成循环）')
  }
  await updateMember(relatedId, { [field]: personId } as Partial<MemberInput>)
}

/** 解除两个已有成员之间的关系 */
export async function unlinkRelation(input: RelationInput): Promise<void> {
  const { kind, personId, relatedId } = input
  if (kind === 'spouse') {
    // 删除双方在彼此名下的配偶关联婚姻，但保留其中已录入的子女
    const { data: rows } = await supabase.from('marriages').select('id')
      .or(`and(person_id.eq.${personId},spouse_member_id.eq.${relatedId}),and(person_id.eq.${relatedId},spouse_member_id.eq.${personId})`)
    for (const row of rows ?? []) {
      // 子女脱钩婚姻但保留（父/母字段仍在），避免误删资料
      await supabase.from('members').update({ marriage_id: null }).eq('marriage_id', (row as { id: string }).id)
      await supabase.from('marriages').delete().eq('id', (row as { id: string }).id)
    }
    return
  }
  const patch: Partial<MemberInput> = kind === 'father' ? { father_id: null } : { mother_id: null }
  // 仅当确实指向主体成员时才清除，避免误删其他关系
  const { data: child } = await supabase.from('members').select(kind === 'father' ? 'father_id' : 'mother_id')
    .eq('id', relatedId).single()
  const field = kind === 'father' ? 'father_id' : 'mother_id'
  if ((child as Record<string, string | null> | null)?.[field] === personId) {
    await updateMember(relatedId, patch)
  }
}

/** 取某成员向上追溯的祖先链 id 集合（用于循环检测） */
async function getAncestorIds(startId: string): Promise<string[]> {
  const out: string[] = []
  const seen = new Set<string>()
  let cur: string | null = startId
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    out.push(cur)
    const row: { father_id: string | null; mother_id: string | null } | null = await supabase
      .from('members').select('father_id, mother_id').eq('id', cur).maybeSingle().then((res) => res.data as { father_id: string | null; mother_id: string | null } | null)
    if (!row) break
    cur = row.father_id || row.mother_id
  }
  return out
}

// ---------- 血脉匹配与融合 ----------

/** 从成员列表构建血脉比对标记：本人 + 父/祖/曾祖 + 子女 */
export function buildLineageMarker(
  input: MemberInput, allMembers: Member[], marriages: MarriageDraft[],
): LineageMarker {
  const byId = new Map(allMembers.map((m) => [m.id, m]))
  const node = (m?: Member | null) => m
    ? { name: m.name, gender: m.gender, birth: m.birth_date || '' }
    : null
  const father = input.father_id ? byId.get(input.father_id) ?? null : null
  const grandfather = father?.father_id ? byId.get(father.father_id) ?? null : null
  const great = grandfather?.father_id ? byId.get(grandfather.father_id) ?? null : null
  const children = marriages.flatMap((mm) => mm.children)
    .filter((c) => c.name.trim())
    .map((c) => ({ name: c.name.trim(), gender: c.gender, birth: c.birth_date || '' }))
  return {
    generation: input.generation,
    self: { name: input.name.trim(), gender: input.gender, birth: input.birth_date || '' },
    father: node(father),
    grandfather: node(grandfather),
    greatgrandfather: node(great),
    children,
  }
}

/** 调用数据库血脉匹配函数，查找连续 4 代相同的已有成员 */
export async function matchLineage(marker: LineageMarker): Promise<LineageMatch[]> {
  const { data, error } = await supabase.rpc('match_lineage', { p_marker: marker })
  if (error) throw error
  return (data ?? []) as LineageMatch[]
}

/** 获取某用户在本族谱绑定的成员 id */
export async function getBoundMemberId(clanId: string, userId: string): Promise<string | null> {
  const { data } = await supabase.from('clan_permissions')
    .select('member_id').eq('clan_id', clanId).eq('user_id', userId).maybeSingle()
  return (data?.member_id as string | null) ?? null
}

/**
 * 血脉融合：确认后把「待录入成员」归并到已匹配的成员。
 * - 用匹配成员的 id 作为编辑目标，把表单里填写的子女作为该成员的子女保存
 * - 仅补充匹配成员尚为空的字段，不覆盖已有数据
 * - 返回融合后的成员
 */
export async function mergeIntoExisting(
  clanId: string, targetId: string, basic: MemberInput, marriages: MarriageDraft[],
  linkedChildIds: string[] = [],
): Promise<Member> {
  const { data: target, error } = await supabase.from('members').select('*').eq('id', targetId).single()
  if (error || !target) throw error ?? new Error('未找到匹配的血脉成员')
  const t = target as Member
  // 只补充空字段，不覆盖已有资料
  const patch: Partial<MemberInput> = {}
  if (!t.id_card && basic.id_card) patch.id_card = basic.id_card
  if (!t.birth_date && basic.birth_date) patch.birth_date = basic.birth_date
  if (!t.death_date && basic.death_date) patch.death_date = basic.death_date
  if (!t.birthplace && basic.birthplace) patch.birthplace = basic.birthplace
  if (!t.current_household && basic.current_household) patch.current_household = basic.current_household
  if (!t.occupation && basic.occupation) patch.occupation = basic.occupation
  if (!t.bio && basic.bio) patch.bio = basic.bio
  if (!t.photo_url && basic.photo_url) patch.photo_url = basic.photo_url
  if (Object.keys(patch).length) await updateMember(targetId, patch)

  // 追加补全子女（不覆盖目标成员已有婚姻/子女）：
  // 只创建目标成员名下尚不存在的同名子女
  const existingChildren = await listMembers(clanId).then((ms) => ms.filter(
    (m) => m.father_id === targetId || m.mother_id === targetId,
  ))
  const existingNames = new Set(existingChildren.map((c) => `${c.name}|${c.gender}`))
  const newChildren = marriages.flatMap((mm) => mm.children).filter((c) => c.name.trim())
  let order = existingChildren.length
  for (const c of newChildren) {
    if (existingNames.has(`${c.name.trim()}|${c.gender}`)) continue
    await createMember(clanId, {
      name: c.name.trim(), gender: c.gender, id_card: c.id_card.trim(),
      generation: t.generation + 1,
      father_id: t.gender === 'female' ? null : t.id,
      mother_id: t.gender === 'female' ? t.id : null,
      marriage_id: null,
      birth_date: c.birth_date, death_date: c.death_date,
      birthplace: c.birthplace.trim(), current_household: c.current_household.trim(),
      occupation: c.occupation.trim(), bio: c.bio.trim(),
      photo_url: c.photo_url, is_deceased: c.is_deceased, display_order: ++order,
    })
  }
  // 关联勾选的已有成员指向融合后的目标成员
  for (const cid of linkedChildIds) {
    if (cid === targetId) continue
    await updateMember(cid, t.gender === 'female' ? { mother_id: targetId } : { father_id: targetId })
  }
  return { ...t, ...patch } as Member
}

// ---------- 照片 ----------

export async function uploadPhoto(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error } = await supabase.storage.from('photos').upload(path, file, { cacheControl: '3600', upsert: false })
  if (error) throw error
  return supabase.storage.from('photos').getPublicUrl(path).data.publicUrl
}

// ---------- 权限管理 ----------

export async function listPermissions(clanId: string): Promise<ClanPermission[]> {
  const { data, error } = await supabase.from('clan_permissions').select('*').eq('clan_id', clanId)
  if (error) throw error
  return (data ?? []) as ClanPermission[]
}

export async function listProfiles(): Promise<Profile[]> {
  const { data, error } = await supabase.from('profiles').select('*')
  if (error) return []
  return (data ?? []) as Profile[]
}

/** 超级管理员读取全部账号；非超管受 RLS 限制只能看到自己 */
export async function listAccounts(): Promise<Profile[]> {
  const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Profile[]
}

/** 读取全部族谱权限，用于在账号管理中统计每个账号的授权情况 */
export async function listAllPermissions(): Promise<ClanPermission[]> {
  const { data, error } = await supabase.from('clan_permissions').select('*')
  if (error) throw error
  return (data ?? []) as ClanPermission[]
}

/** 超级管理员修改账号昵称/角色/状态；不能修改自己的角色或状态，且至少保留一名启用的超管 */
export async function updateAccount(
  userId: string,
  patch: { display_name?: string; role?: GlobalRole; status?: AccountStatus },
): Promise<void> {
  const { error } = await supabase.rpc('admin_update_account', {
    p_user_id: userId,
    p_display_name: patch.display_name ?? null,
    p_role: patch.role ?? null,
    p_status: patch.status ?? null,
  })
  if (error) throw error
}

/** 超级管理员创建账号：邮箱已确认，创建后可直接使用初始密码登录 */
export async function createAccount(input: {
  email: string
  password: string
  display_name: string
  role: GlobalRole
}): Promise<string> {
  const { data, error } = await supabase.rpc('admin_create_account', {
    p_email: input.email.trim().toLowerCase(),
    p_password: input.password,
    p_display_name: input.display_name.trim(),
    p_role: input.role,
  })
  if (error) throw error
  return String(data)
}

/** 超级管理员重置指定账号的登录密码（新密码立即生效） */
export async function resetAccountPassword(userId: string, password: string): Promise<void> {
  const { error } = await supabase.rpc('admin_reset_password', {
    p_user_id: userId,
    p_password: password,
  })
  if (error) throw error
}

/** 超级管理员删除账号：该账号的授权一并级联清理，其创建的族谱保留 */
export async function deleteAccount(userId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_account', {
    p_user_id: userId,
  })
  if (error) throw error
}

export async function setPermission(
  clanId: string, userId: string, role: 'owner' | 'editor' | 'viewer', memberId: string | null = null,
): Promise<void> {
  const { error } = await supabase.from('clan_permissions').upsert({ clan_id: clanId, user_id: userId, role, member_id: memberId })
  if (error) throw error
}

export async function removePermission(id: string): Promise<void> {
  const { error } = await supabase.from('clan_permissions').delete().eq('id', id)
  if (error) throw error
}

// ---------- 导入导出 ----------

export function exportFamily(clan: Clan, members: Member[], marriages: Marriage[]): void {
  const idToKey = new Map(members.map((m) => [m.id, m.id]))
  const data: FamilyData = {
    clan: { name: clan.name, surname: clan.surname, description: clan.description, origin: clan.origin, generation_names: clan.generation_names || '' },
    members: members.map((m) => ({
      key: idToKey.get(m.id)!,
      name: m.name, gender: m.gender, id_card: m.id_card, generation: m.generation,
      father_id: m.father_id, mother_id: m.mother_id, marriage_id: m.marriage_id,
      birth_date: m.birth_date, death_date: m.death_date,
      birthplace: m.birthplace, current_household: m.current_household,
      occupation: m.occupation, bio: m.bio,
      photo_url: m.photo_url, is_deceased: m.is_deceased, display_order: m.display_order,
    })),
    marriages: marriages.map((m) => ({
      key: m.id, person_key: m.person_id, spouse_member_id: m.spouse_member_id,
      order_index: m.order_index, spouse_name: m.spouse_name, spouse_gender: m.spouse_gender,
      spouse_id_card: m.spouse_id_card, spouse_birth_date: m.spouse_birth_date,
      spouse_death_date: m.spouse_death_date, spouse_birthplace: m.spouse_birthplace,
      spouse_current_household: m.spouse_current_household,
      spouse_occupation: m.spouse_occupation, spouse_bio: m.spouse_bio,
      spouse_photo_url: m.spouse_photo_url, start_date: m.start_date, end_date: m.end_date, note: m.note,
    })),
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${clan.name || '族谱'}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export async function importFamily(file: File, userId: string): Promise<Clan> {
  const text = await file.text()
  const data = JSON.parse(text) as FamilyData
  if (!data.clan?.name || !Array.isArray(data.members)) throw new Error('文件格式不正确')
  const clan = await createClan(data.clan, userId)
  const idMap = new Map<string, string>()

  for (const m of data.members) {
    const created = await createMember(clan.id, {
      name: m.name, gender: (m.gender || 'male') as Gender, id_card: m.id_card || '',
      generation: m.generation || 1, father_id: null, mother_id: null, marriage_id: null,
      birth_date: m.birth_date || null, death_date: m.death_date || null,
      birthplace: m.birthplace || '', current_household: m.current_household || '',
      occupation: m.occupation || '', bio: m.bio || '',
      photo_url: m.photo_url || '', is_deceased: Boolean(m.is_deceased),
      display_order: m.display_order || 0,
    })
    idMap.set(m.key, created.id)
  }

  const marriageIdMap = new Map<string, string>()
  for (const mm of data.marriages || []) {
    const personId = idMap.get(mm.person_key)
    if (!personId) continue
    const spouseMemberId = mm.spouse_member_id && idMap.has(mm.spouse_member_id) ? idMap.get(mm.spouse_member_id)! : null
    const created = await upsertMarriage(clan.id, {
      person_id: personId, spouse_member_id: spouseMemberId, order_index: mm.order_index, spouse_name: mm.spouse_name || '',
      spouse_gender: (mm.spouse_gender || 'female') as Gender, spouse_id_card: mm.spouse_id_card || '',
      spouse_birth_date: mm.spouse_birth_date || null, spouse_death_date: mm.spouse_death_date || null,
      spouse_birthplace: mm.spouse_birthplace || '', spouse_current_household: mm.spouse_current_household || '',
      spouse_occupation: mm.spouse_occupation || '',
      spouse_bio: mm.spouse_bio || '', spouse_photo_url: mm.spouse_photo_url || '',
      start_date: mm.start_date || null, end_date: mm.end_date || null, note: mm.note || '',
    })
    marriageIdMap.set(mm.key, created.id)
  }

  for (const m of data.members) {
    const newId = idMap.get(m.key)
    if (!newId) continue
    const patch: Partial<MemberInput> = {}
    if (m.father_id && idMap.has(m.father_id)) patch.father_id = idMap.get(m.father_id)!
    if (m.mother_id && idMap.has(m.mother_id)) patch.mother_id = idMap.get(m.mother_id)!
    if (m.marriage_id && marriageIdMap.has(m.marriage_id)) patch.marriage_id = marriageIdMap.get(m.marriage_id)!
    if (Object.keys(patch).length) await updateMember(newId, patch)
  }

  return clan
}
