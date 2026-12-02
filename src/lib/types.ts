export type Gender = 'male' | 'female' | 'other'
export type GlobalRole = 'admin' | 'editor' | 'viewer'
export type ClanRole = 'owner' | 'editor' | 'viewer'

export interface Profile {
  id: string
  display_name: string | null
  avatar_url: string | null
  role: GlobalRole
  created_at: string
}

export interface Clan {
  id: string
  name: string
  surname: string
  description: string
  origin: string
  created_by: string | null
  created_at: string
  updated_at: string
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
  order_index: number
  spouse_name: string
  spouse_gender: Gender
  spouse_id_card: string
  spouse_birth_date: string | null
  spouse_death_date: string | null
  spouse_birthplace: string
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
  occupation: string
  bio: string
  photo_url: string
  is_deceased: boolean
}

/** 表单草稿：一段婚姻（含配偶与其子女） */
export interface MarriageDraft {
  key: string
  id?: string
  order_index: number
  spouse_name: string
  spouse_gender: Gender
  spouse_id_card: string
  spouse_birth_date: string | null
  spouse_death_date: string | null
  spouse_birthplace: string
  spouse_occupation: string
  spouse_bio: string
  spouse_photo_url: string
  start_date: string | null
  end_date: string | null
  note: string
  children: ChildDraft[]
}

export interface FamilyData {
  clan: Omit<Clan, 'id' | 'created_at' | 'updated_at' | 'created_by'>
  members: Array<Omit<Member, 'id' | 'clan_id' | 'created_at' | 'updated_at'> & { key: string }>
  marriages: Array<Omit<Marriage, 'id' | 'clan_id' | 'person_id' | 'created_at'> & { key: string; person_key: string }>
}
