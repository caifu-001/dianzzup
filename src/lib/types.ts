export type Gender = 'male' | 'female' | 'other'
/** 平台角色：admin=超级管理员，manager=管理员，editor=编辑者，viewer=浏览者 */
export type GlobalRole = 'admin' | 'manager' | 'editor' | 'viewer'
export type AccountStatus = 'active' | 'disabled'
export type ClanRole = 'owner' | 'editor' | 'viewer'

export interface Profile {
  id: string
  display_name: string | null
  avatar_url: string | null
  email: string | null
  role: GlobalRole
  status: AccountStatus
  created_at: string
}

export interface Clan {
  id: string
  name: string
  surname: string
  description: string
  origin: string
  /** 字辈排序，按代用 | 分隔，如「仁|义|礼|智|信」；第 N 代对应第 N 项 */
  generation_names: string
  created_by: string | null
  created_at: string
  updated_at: string
}

/** 血脉匹配结果 */
export interface LineageMatch {
  member_id: string
  member_name: string
  generation: number
  matched_gens: number
  detail: string
}

/** 血脉比对标记（连续 4 代：本人 + 父辈 + 祖辈/曾祖 + 子女） */
export interface LineageMarker {
  generation: number
  self: { name: string; gender: Gender; birth: string }
  father?: { name: string; gender: Gender; birth: string } | null
  grandfather?: { name: string; gender: Gender; birth: string } | null
  greatgrandfather?: { name: string; gender: Gender; birth: string } | null
  children?: Array<{ name: string; gender: Gender; birth: string }>
}

export interface Member {
  id: string
  clan_id: string
  name: string
  gender: Gender
  id_card: string
  generation: number
  father_id: string | null
  mother_id: string | null
  marriage_id: string | null
  birth_date: string | null
  death_date: string | null
  birthplace: string
  current_household: string
  occupation: string
  bio: string
  photo_url: string
  is_deceased: boolean
  display_order: number
  created_at: string
  updated_at: string
}

/** 婚姻记录：一位成员的第 N 任配偶及该婚姻的子女归属 */
export interface Marriage {
  id: string
  clan_id: string
  person_id: string
  /** 配偶指向系统内已有成员（关联建立时写入）；为 null 表示文本录入的配偶 */
  spouse_member_id: string | null
  order_index: number
  spouse_name: string
  spouse_gender: Gender
  spouse_id_card: string
  spouse_birth_date: string | null
  spouse_death_date: string | null
  spouse_birthplace: string
  spouse_current_household: string
  spouse_occupation: string
  spouse_bio: string
  spouse_photo_url: string
  start_date: string | null
  end_date: string | null
  note: string
  created_at: string
}

/** 兼容旧数据 */
export interface Relationship {
  id: string
  clan_id: string
  person_a: string
  person_b: string
  type: 'spouse' | 'other'
  start_date: string | null
  note: string
  created_at: string
}

export interface ClanPermission {
  id: string
  clan_id: string
  user_id: string
  role: ClanRole
  /** 该账号在本族谱中对应的成员节点（以他为准录入上下 N 代） */
  member_id: string | null
  created_at: string
  profile?: Profile
}

/** 表单草稿：子女 */
export interface ChildDraft {
  key: string
  id?: string
  name: string
  gender: Gender
  id_card: string
  birth_date: string | null
  death_date: string | null
  birthplace: string
  current_household: string
  occupation: string
  bio: string
  photo_url: string
  is_deceased: boolean
}

/** 表单草稿：一段婚姻（含配偶与其子女） */
export interface MarriageDraft {
  key: string
  id?: string
  spouse_member_id?: string | null
  order_index: number
  spouse_name: string
  spouse_gender: Gender
  spouse_id_card: string
  spouse_birth_date: string | null
  spouse_death_date: string | null
  spouse_birthplace: string
  spouse_current_household: string
  spouse_occupation: string
  spouse_bio: string
  spouse_photo_url: string
  start_date: string | null
  end_date: string | null
  note: string
  children: ChildDraft[]
}

export interface FamilyData {
  clan: Omit<Clan, 'id' | 'created_at' | 'updated_at' | 'created_by'> & { generation_names?: string }
  members: Array<Omit<Member, 'id' | 'clan_id' | 'created_at' | 'updated_at'> & { key: string }>
  marriages: Array<Omit<Marriage, 'id' | 'clan_id' | 'person_id' | 'created_at'> & { key: string; person_key: string }>
}
