-- ============================================================
-- 电子族谱 · Supabase 数据库初始化脚本
-- 用法：Supabase Dashboard → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- 1. 表结构 ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  role text not null default 'editor' check (role in ('admin', 'editor', 'viewer')),
  created_at timestamptz not null default now()
);

create table if not exists public.clans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  surname text not null default '',
  description text not null default '',
  origin text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  clan_id uuid not null references public.clans(id) on delete cascade,
  name text not null,
  gender text not null default 'male' check (gender in ('male', 'female', 'other')),
  generation int not null default 1,
  father_id uuid references public.members(id) on delete set null,
  mother_id uuid references public.members(id) on delete set null,
  birth_date date,
  death_date date,
  birthplace text not null default '',
  occupation text not null default '',
  bio text not null default '',
  photo_url text not null default '',
  is_deceased boolean not null default false,
  display_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_members_clan on public.members(clan_id);
create index if not exists idx_members_father on public.members(father_id);
create index if not exists idx_members_mother on public.members(mother_id);

create table if not exists public.relationships (
  id uuid primary key default gen_random_uuid(),
  clan_id uuid not null references public.clans(id) on delete cascade,
  person_a uuid not null references public.members(id) on delete cascade,
  person_b uuid not null references public.members(id) on delete cascade,
  type text not null default 'spouse' check (type in ('spouse', 'other')),
  start_date date,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint uq_relation unique (clan_id, person_a, person_b, type)
);
create index if not exists idx_relations_clan on public.relationships(clan_id);

create table if not exists public.clan_permissions (
  id uuid primary key default gen_random_uuid(),
  clan_id uuid not null references public.clans(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  constraint uq_clan_user unique (clan_id, user_id)
);

-- ---------- 2. 权限辅助函数（security definer 避免 RLS 递归） ----------

create or replace function public.is_superadmin()
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.has_clan_role(p_clan_id uuid, p_roles text[])
returns boolean language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.clan_permissions
    where clan_id = p_clan_id and user_id = auth.uid() and role = any(p_roles)
  );
$$;

create or replace function public.can_edit_clan(p_clan_id uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select public.is_superadmin()
      or public.has_clan_role(p_clan_id, array['owner', 'editor']);
$$;

create or replace function public.can_manage_clan(p_clan_id uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select public.is_superadmin()
      or public.has_clan_role(p_clan_id, array['owner']);
$$;

-- ---------- 3. 触发器 ----------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_new_clan()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.created_by is not null then
    insert into public.clan_permissions (clan_id, user_id, role)
    values (new.id, new.created_by, 'owner')
    on conflict (clan_id, user_id) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists on_clan_created on public.clans;
create trigger on_clan_created after insert on public.clans
  for each row execute function public.handle_new_clan();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists trg_clans_updated on public.clans;
create trigger trg_clans_updated before update on public.clans
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_members_updated on public.members;
create trigger trg_members_updated before update on public.members
  for each row execute function public.touch_updated_at();

-- ---------- 4. RLS 策略 ----------

alter table public.profiles enable row level security;
alter table public.clans enable row level security;
alter table public.members enable row level security;
alter table public.relationships enable row level security;
alter table public.clan_permissions enable row level security;

-- profiles
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select
  using (id = auth.uid() or public.is_superadmin());
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert
  with check (id = auth.uid());
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update
  using (id = auth.uid() or public.is_superadmin());
drop policy if exists "profiles_admin_delete" on public.profiles;
create policy "profiles_admin_delete" on public.profiles for delete
  using (public.is_superadmin());

-- clans：所有人可读（族谱展示），登录用户可创建，创建者/管理员可改删
drop policy if exists "clans_select_all" on public.clans;
create policy "clans_select_all" on public.clans for select using (true);
drop policy if exists "clans_insert_auth" on public.clans;
create policy "clans_insert_auth" on public.clans for insert to authenticated
  with check (created_by = auth.uid() or public.is_superadmin());
drop policy if exists "clans_update" on public.clans;
create policy "clans_update" on public.clans for update to authenticated
  using (public.can_manage_clan(id));
drop policy if exists "clans_delete" on public.clans;
create policy "clans_delete" on public.clans for delete to authenticated
  using (public.can_manage_clan(id));

-- members：所有人可读，有编辑权限者可写
drop policy if exists "members_select_all" on public.members;
create policy "members_select_all" on public.members for select using (true);
drop policy if exists "members_insert" on public.members;
create policy "members_insert" on public.members for insert to authenticated
  with check (public.can_edit_clan(clan_id));
drop policy if exists "members_update" on public.members;
create policy "members_update" on public.members for update to authenticated
  using (public.can_edit_clan(clan_id));
drop policy if exists "members_delete" on public.members;
create policy "members_delete" on public.members for delete to authenticated
  using (public.can_edit_clan(clan_id));

-- relationships
drop policy if exists "relations_select_all" on public.relationships;
create policy "relations_select_all" on public.relationships for select using (true);
drop policy if exists "relations_insert" on public.relationships;
create policy "relations_insert" on public.relationships for insert to authenticated
  with check (public.can_edit_clan(clan_id));
drop policy if exists "relations_update" on public.relationships;
create policy "relations_update" on public.relationships for update to authenticated
  using (public.can_edit_clan(clan_id));
drop policy if exists "relations_delete" on public.relationships;
create policy "relations_delete" on public.relationships for delete to authenticated
  using (public.can_edit_clan(clan_id));

-- clan_permissions：本人可读，owner/超管可管理
drop policy if exists "perm_select" on public.clan_permissions;
create policy "perm_select" on public.clan_permissions for select to authenticated
  using (user_id = auth.uid() or public.can_manage_clan(clan_id));
drop policy if exists "perm_insert" on public.clan_permissions;
create policy "perm_insert" on public.clan_permissions for insert to authenticated
  with check (public.can_manage_clan(clan_id));
drop policy if exists "perm_update" on public.clan_permissions;
create policy "perm_update" on public.clan_permissions for update to authenticated
  using (public.can_manage_clan(clan_id));
drop policy if exists "perm_delete" on public.clan_permissions;
create policy "perm_delete" on public.clan_permissions for delete to authenticated
  using (public.can_manage_clan(clan_id));

-- ---------- 5. Storage：成员照片 ----------

insert into storage.buckets (id, name, public) values ('photos', 'photos', true)
  on conflict (id) do update set public = true;

drop policy if exists "photos_read" on storage.objects;
create policy "photos_read" on storage.objects for select using (bucket_id = 'photos');
drop policy if exists "photos_insert" on storage.objects;
create policy "photos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos');
drop policy if exists "photos_update" on storage.objects;
create policy "photos_update" on storage.objects for update to authenticated
  using (bucket_id = 'photos');
drop policy if exists "photos_delete" on storage.objects;
create policy "photos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos');

-- ---------- 6. 示例数据（仅当数据库为空时插入，可安全重复执行） ----------

do $$
declare
  v_clan uuid;
  a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; g uuid;
begin
  if not exists (select 1 from public.clans limit 1) then
    insert into public.clans (name, surname, description, origin)
    values ('张氏族谱（示例）', '张', '这是一个示例族谱，展示电子族谱的完整功能。登录后可自由编辑或创建新族谱。', '清河郡')
    returning id into v_clan;

    insert into public.members (clan_id, name, gender, generation, birth_date, death_date, birthplace, occupation, bio, is_deceased, display_order) values
      (v_clan, '张守业', 'male', 1, '1920-03-15', '1998-11-20', '河北清河', '农民', '家族第一代，勤勉持家。', true, 1) returning id into a;
    insert into public.members (clan_id, name, gender, generation, birth_date, birthplace, occupation, bio, display_order) values
      (v_clan, '李秀兰', 'female', 1, '1923-07-08', '河北清河', '家庭主妇', '张守业之妻，贤良淑德。', 2) returning id into b;
    insert into public.members (clan_id, name, gender, generation, birth_date, birthplace, occupation, bio, father_id, mother_id, display_order) values
      (v_clan, '张建国', 'male', 2, '1950-05-12', '河北清河', '工程师', '第二代长子。', a, b, 3) returning id into c;
    insert into public.members (clan_id, name, gender, generation, birth_date, birthplace, occupation, bio, father_id, mother_id, display_order) values
      (v_clan, '张建平', 'male', 2, '1955-09-01', '河北清河', '教师', '第二代次子。', a, b, 4) returning id into d;
    insert into public.members (clan_id, name, gender, generation, birth_date, birthplace, occupation, bio, display_order) values
      (v_clan, '王淑芬', 'female', 2, '1952-12-20', '北京', '医生', '张建国之妻。', 5) returning id into e;
    insert into public.members (clan_id, name, gender, generation, birth_date, birthplace, occupation, father_id, mother_id, display_order) values
      (v_clan, '张伟', 'male', 3, '1978-04-18', '北京', '软件工程师', c, e, 6) returning id into f;
    insert into public.members (clan_id, name, gender, generation, birth_date, birthplace, occupation, father_id, display_order) values
      (v_clan, '张敏', 'female', 3, '1982-08-25', '河北清河', '会计师', d, 7) returning id into g;

    insert into public.relationships (clan_id, person_a, person_b, type, start_date) values
      (v_clan, a, b, 'spouse', '1945-06-01'),
      (v_clan, c, e, 'spouse', '1975-10-01');
  end if;
end $$;
