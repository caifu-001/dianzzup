import { supabase } from './supabase'
import type { Clan, Member, Relationship, Profile, ClanPermission, FamilyData, Gender } from './types'

// ---------- 认证 ----------

export async function signUp(email: string, password: string, displayName: string) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName } },
  })
  return { data, error }
}

export async function signIn(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password })
}

export async function signOut() {
  return supabase.auth.signOut()
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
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

// ---------- 族谱 ----------

export async function listClans(): Promise<Clan[]> {
  const { data, error } = await supabase.from('clans').select('*').order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Clan[]
}

export async function createClan(input: { name: string; surname: string; description: string; origin: string }, userId: string): Promise<Clan> {
  const { data, error } = await supabase.from('clans').insert({
    name: input.name,
    surname: input.surname,
    description: input.description,
    origin: input.origin,
    created_by: userId,
  }).select().single()
  if (error) throw error
  return data as Clan
}

export async function updateClan(id: string, patch: Partial<Pick<Clan, 'name' | 'surname' | 'description' | 'origin'>>): Promise<void> {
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

export async function updateMember(id: string, patch: Partial<MemberInput>): Promise<void> {
  const { error } = await supabase.from('members').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteMember(id: string): Promise<void> {
  const { error } = await supabase.from('members').delete().eq('id', id)
  if (error) throw error
}

// ---------- 关系 ----------

export async function listRelationships(clanId: string): Promise<Relationship[]> {
  const { data, error } = await supabase.from('relationships').select('*').eq('clan_id', clanId)
  if (error) throw error
  return (data ?? []) as Relationship[]
}

export async function createRelationship(clanId: string, personA: string, personB: string, type: 'spouse' | 'other', startDate: string | null, note: string): Promise<void> {
  const { error } = await supabase.from('relationships').insert({
    clan_id: clanId, person_a: personA, person_b: personB, type, start_date: startDate, note,
  })
  if (error) throw error
}

export async function deleteRelationship(id: string): Promise<void> {
  const { error } = await supabase.from('relationships').delete().eq('id', id)
  if (error) throw error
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

export async function setPermission(clanId: string, userId: string, role: 'owner' | 'editor' | 'viewer'): Promise<void> {
  const { error } = await supabase.from('clan_permissions').upsert({ clan_id: clanId, user_id: userId, role })
  if (error) throw error
}

export async function removePermission(id: string): Promise<void> {
  const { error } = await supabase.from('clan_permissions').delete().eq('id', id)
  if (error) throw error
}

// ---------- 导入导出 ----------

export function exportFamily(clan: Clan, members: Member[], relationships: Relationship[]): void {
  const memberKeyMap = new Map(members.map((m) => [m.id, m.id]))
  const data: FamilyData = {
    clan: { name: clan.name, surname: clan.surname, description: clan.description, origin: clan.origin },
    members: members.map((m) => ({
      key: memberKeyMap.get(m.id)!,
      name: m.name, gender: m.gender, generation: m.generation,
      father_id: m.father_id, mother_id: m.mother_id,
      birth_date: m.birth_date, death_date: m.death_date,
      birthplace: m.birthplace, occupation: m.occupation, bio: m.bio,
      photo_url: m.photo_url, is_deceased: m.is_deceased, display_order: m.display_order,
    })),
    relationships: relationships.map((r) => ({
      a: r.person_a, b: r.person_b, type: r.type, start_date: r.start_date, note: r.note,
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
      name: m.name, gender: (m.gender || 'male') as Gender, generation: m.generation || 1,
      father_id: null, mother_id: null,
      birth_date: m.birth_date || null, death_date: m.death_date || null,
      birthplace: m.birthplace || '', occupation: m.occupation || '', bio: m.bio || '',
      photo_url: m.photo_url || '', is_deceased: Boolean(m.is_deceased),
      display_order: m.display_order || 0,
    })
    idMap.set(m.key, created.id)
  }
  for (const m of data.members) {
    const newId = idMap.get(m.key)
    if (!newId) continue
    const patch: Partial<MemberInput> = {}
    if (m.father_id && idMap.has(m.father_id)) patch.father_id = idMap.get(m.father_id)!
    if (m.mother_id && idMap.has(m.mother_id)) patch.mother_id = idMap.get(m.mother_id)!
    if (Object.keys(patch).length) await updateMember(newId, patch)
  }
  for (const r of data.relationships || []) {
    const a = idMap.get(r.a)
    const b = idMap.get(r.b)
    if (a && b) await createRelationship(clan.id, a, b, r.type, r.start_date || null, r.note || '')
  }
  return clan
}
