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
  generation: number
  father_id: string | null
  mother_id: string | null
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

export interface FamilyData {
  clan: Omit<Clan, 'id' | 'created_at' | 'updated_at' | 'created_by'>
  members: Array<Omit<Member, 'id' | 'clan_id' | 'created_at' | 'updated_at'> & { key: string }>
  relationships: Array<{ a: string; b: string; type: 'spouse' | 'other'; start_date?: string | null; note?: string }>
}
