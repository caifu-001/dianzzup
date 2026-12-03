-- ============================================================
-- 电子族谱 · Supabase 数据库初始化脚本
-- 用法：Supabase Dashboard → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
--
-- 族谱规则：
--   1) 性别必填；身份证号选填
--   2) 一位成员可有多任配偶（第一任、第二任…），每任配偶分别记录各自子女
--   3) 女性成员只记录到「自己的配偶 + 子女」为止，子女后代不再录入本族谱
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- 1. 表结构 ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  email text,
  role text not null default 'viewer' check (role in ('admin', 'manager', 'editor', 'viewer')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_email_key
  on public.profiles (lower(email))
  where email is not null;

create table if not exists public.clans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  surname text not null default '',
  description text not null default '',
  origin text not null default '',
  generation_names text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 成员表：id_card 选填；marriage_id 指向「该成员出生于哪一段婚姻」
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  clan_id uuid not null references public.clans(id) on delete cascade,
  name text not null,
  gender text not null check (gender in ('male', 'female', 'other')),
  id_card text not null default '',
  generation int not null default 1,
  father_id uuid references public.members(id) on delete set null,
  mother_id uuid references public.members(id) on delete set null,
  marriage_id uuid, -- 在 marriages 表建成后追加外键
  birth_date date,
  death_date date,
  birthplace text not null default '',
  current_household text not null default '',
  occupation text not null default '',
  bio text not null default '',
  photo_url text not null default '',
  is_deceased boolean not null default false,
  display_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- 兼容旧库：若列不存在则补充
alter table public.members add column if not exists id_card text not null default '';
alter table public.members add column if not exists marriage_id uuid;
alter table public.members add column if not exists current_household text not null default '';
alter table public.marriages add column if not exists spouse_current_household text not null default '';

create index if not exists idx_members_clan on public.members(clan_id);
create index if not exists idx_members_father on public.members(father_id);
create index if not exists idx_members_mother on public.members(mother_id);
create index if not exists idx_members_marriage on public.members(marriage_id);

-- 婚姻表：第 N 任配偶 + 该婚姻的子女通过 members.marriage_id 归属
create table if not exists public.marriages (
  id uuid primary key default gen_random_uuid(),
  clan_id uuid not null references public.clans(id) on delete cascade,
  person_id uuid not null references public.members(id) on delete cascade,
  spouse_member_id uuid references public.members(id) on delete set null,
  order_index int not null default 1,
  spouse_name text not null default '',
  spouse_gender text not null default 'female' check (spouse_gender in ('male', 'female', 'other')),
  spouse_id_card text not null default '',
  spouse_birth_date date,
  spouse_death_date date,
  spouse_birthplace text not null default '',
  spouse_current_household text not null default '',
  spouse_occupation text not null default '',
  spouse_bio text not null default '',
  spouse_photo_url text not null default '',
  start_date date,
  end_date date,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint uq_marriage_order unique (person_id, order_index)
);
create index if not exists idx_marriages_clan on public.marriages(clan_id);
create index if not exists idx_marriages_person on public.marriages(person_id);

-- 追加外键（幂等）
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_members_marriage'
  ) then
    alter table public.members
      add constraint fk_members_marriage
      foreign key (marriage_id) references public.marriages(id) on delete set null;
  end if;
end $$;

-- 旧关系表保留（兼容历史导出数据），新逻辑不再使用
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

create table if not exists public.clan_permissions (
  id uuid primary key default gen_random_uuid(),
  clan_id uuid not null references public.clans(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  member_id uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint uq_clan_user unique (clan_id, user_id)
);

-- ---------- 2. 权限辅助函数（plpgsql security definer，防内联递归） ----------

create or replace function public.is_active_user()
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return exists (select 1 from public.profiles where id = auth.uid() and status = 'active');
end;
$$;

create or replace function public.is_superadmin()
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return exists (
    select 1 from public.profiles
     where id = auth.uid() and role = 'admin' and status = 'active'
  );
end;
$$;

create or replace function public.is_platform_admin()
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return exists (
    select 1 from public.profiles
     where id = auth.uid() and role in ('admin', 'manager') and status = 'active'
  );
end;
$$;

create or replace function public.can_manage_accounts()
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return public.is_superadmin();
end;
$$;

create or replace function public.has_clan_role(p_clan_id uuid, p_roles text[])
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return public.is_active_user() and exists (
    select 1 from public.clan_permissions
     where clan_id = p_clan_id and user_id = auth.uid() and role = any(p_roles)
  );
end;
$$;

create or replace function public.can_view_clan(p_clan_id uuid)
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    return false;
  end if;
  if public.is_superadmin() then
    return true;
  end if;
  if exists (
    select 1 from public.clan_permissions
     where clan_id = p_clan_id and user_id = auth.uid()
  ) then
    return true;
  end if;
  return exists (
    select 1 from public.clan_permissions cp
      join public.members m on m.id = cp.member_id
     where cp.user_id = auth.uid() and m.clan_id = p_clan_id
  );
end;
$$;

create or replace function public.can_edit_clan(p_clan_id uuid)
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return public.is_superadmin()
      or public.has_clan_role(p_clan_id, array['owner', 'editor']);
end;
$$;

create or replace function public.can_manage_clan(p_clan_id uuid)
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return public.is_superadmin()
      or public.has_clan_role(p_clan_id, array['owner']);
end;
$$;

create or replace function public.admin_update_account(
  p_user_id uuid,
  p_display_name text default null,
  p_role text default null,
  p_status text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_old_role text;
  v_old_status text;
  v_admin_count integer;
begin
  if not public.is_superadmin() then
    raise exception '只有超级管理员可以管理账号';
  end if;

  select role, status into v_old_role, v_old_status
    from public.profiles where id = p_user_id;
  if not found then
    raise exception '账号不存在';
  end if;

  if p_user_id = auth.uid() and (p_role is not null or p_status is not null) then
    raise exception '不能修改自己的角色或状态';
  end if;
  if p_role is not null and p_role not in ('admin', 'manager', 'editor', 'viewer') then
    raise exception '角色无效';
  end if;
  if p_status is not null and p_status not in ('active', 'disabled') then
    raise exception '账号状态无效';
  end if;

  if ((p_role is not null and p_role <> 'admin') or (p_status is not null and p_status = 'disabled'))
     and v_old_role = 'admin' and v_old_status = 'active' then
    select count(*) into v_admin_count
      from public.profiles where role = 'admin' and status = 'active';
    if v_admin_count <= 1 then
      raise exception '至少保留一名启用状态的超级管理员';
    end if;
  end if;

  update public.profiles
     set display_name = case when p_display_name is null then display_name else nullif(trim(p_display_name), '') end,
         role = coalesce(p_role, role),
         status = coalesce(p_status, status)
   where id = p_user_id;
end;
$$;

create or replace function public.admin_create_account(
  p_email text,
  p_password text,
  p_display_name text default null,
  p_role text default 'viewer'
) returns uuid language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_email text;
  v_display text;
  v_role text;
  v_user_id uuid;
begin
  if not public.is_superadmin() then
    raise exception '只有超级管理员可以创建账号';
  end if;

  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception '邮箱格式不正确';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception '该邮箱已注册';
  end if;
  if coalesce(length(p_password), 0) < 6 then
    raise exception '初始密码至少 6 位';
  end if;

  v_role := coalesce(nullif(btrim(coalesce(p_role, '')), ''), 'viewer');
  if v_role not in ('admin', 'manager', 'editor', 'viewer') then
    raise exception '角色无效';
  end if;

  v_display := nullif(btrim(coalesce(p_display_name, split_part(v_email, '@', 1))), '');
  v_user_id := gen_random_uuid();

  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at
  ) values (
    v_user_id,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated',
    'authenticated',
    v_email,
    crypt(p_password, gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('display_name', coalesce(v_display, split_part(v_email, '@', 1))),
    now(),
    now()
  );

  insert into public.profiles (id, display_name, email, role, status)
  values (v_user_id, v_display, v_email, v_role, 'active')
  on conflict (id) do update set
    display_name = coalesce(excluded.display_name, profiles.display_name),
    email = excluded.email,
    role = excluded.role,
    status = 'active';

  return v_user_id;
end;
$$;

create or replace function public.admin_reset_password(
  p_user_id uuid,
  p_password text
) returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if not public.is_superadmin() then
    raise exception '只有超级管理员可以重置密码';
  end if;

  if p_user_id is null then
    raise exception '账号不存在';
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception '账号不存在';
  end if;

  if coalesce(length(p_password), 0) < 6 then
    raise exception '新密码至少 6 位';
  end if;

  update auth.users
     set encrypted_password = crypt(p_password, gen_salt('bf')),
         updated_at = now()
   where id = p_user_id;
end;
$$;

create or replace function public.admin_delete_account(
  p_user_id uuid
) returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_role text;
  v_status text;
  v_admin_count integer;
begin
  if not public.is_superadmin() then
    raise exception '只有超级管理员可以删除账号';
  end if;

  if p_user_id is null then
    raise exception '账号不存在';
  end if;

  if p_user_id = auth.uid() then
    raise exception '不能删除自己的账号，请由其他超级管理员操作';
  end if;

  select role, status into v_role, v_status
    from public.profiles
   where id = p_user_id;
  if not found then
    raise exception '账号不存在';
  end if;

  if v_role = 'admin' and v_status = 'active' then
    select count(*) into v_admin_count
      from public.profiles
     where role = 'admin' and status = 'active';
    if v_admin_count <= 1 then
      raise exception '至少保留一名启用状态的超级管理员';
    end if;
  end if;

  delete from auth.users where id = p_user_id;
end;
$$;

grant execute on function public.is_active_user() to anon, authenticated, service_role;
grant execute on function public.is_superadmin() to anon, authenticated, service_role;
grant execute on function public.is_platform_admin() to anon, authenticated, service_role;
grant execute on function public.can_manage_accounts() to authenticated, service_role;
grant execute on function public.has_clan_role(uuid, text[]) to anon, authenticated, service_role;
grant execute on function public.can_edit_clan(uuid) to anon, authenticated, service_role;
grant execute on function public.can_manage_clan(uuid) to anon, authenticated, service_role;
revoke all on function public.admin_update_account(uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_account(uuid, text, text, text) to authenticated, service_role;
revoke all on function public.admin_create_account(text, text, text, text) from public, anon;
grant execute on function public.admin_create_account(text, text, text, text) to authenticated, service_role;
revoke all on function public.admin_reset_password(uuid, text) from public, anon;
grant execute on function public.admin_reset_password(uuid, text) to authenticated, service_role;
revoke all on function public.admin_delete_account(uuid) from public, anon;
grant execute on function public.admin_delete_account(uuid) to authenticated, service_role;

-- ---------- 3. 触发器 ----------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, email, role, status)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1)),
    lower(new.email),
    case when lower(new.email) = '767142066@qq.com' then 'admin' else 'viewer' end,
    'active'
  )
  on conflict (id) do update set
    email = excluded.email,
    display_name = coalesce(nullif(profiles.display_name, ''), excluded.display_name);
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_user_updated()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.profiles p
     set email = lower(new.email),
         display_name = case
           when nullif(p.display_name, '') is null
           then coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1))
           else p.display_name
         end
   where p.id = new.id;
  return new;
end;
$$;
drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated after update on auth.users
  for each row execute function public.handle_user_updated();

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
alter table public.marriages enable row level security;
alter table public.relationships enable row level security;
alter table public.clan_permissions enable row level security;

-- profiles
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select
  using (id = auth.uid());
drop policy if exists "profiles_select_superadmin" on public.profiles;
create policy "profiles_select_superadmin" on public.profiles for select
  using (public.is_superadmin());
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert with check (id = auth.uid());
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "profiles_update_superadmin" on public.profiles;
create policy "profiles_update_superadmin" on public.profiles for update to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());
drop policy if exists "profiles_admin_delete" on public.profiles;
create policy "profiles_admin_delete" on public.profiles for delete using (public.is_superadmin());

-- clans
drop policy if exists "clans_select_all" on public.clans;
drop policy if exists "clans_select_scoped" on public.clans;
create policy "clans_select_scoped" on public.clans for select to authenticated
  using (public.can_view_clan(id));
drop policy if exists "clans_insert_auth" on public.clans;
create policy "clans_insert_auth" on public.clans for insert to authenticated
  with check (created_by = auth.uid() and public.is_active_user());
drop policy if exists "clans_update" on public.clans;
create policy "clans_update" on public.clans for update to authenticated using (public.can_manage_clan(id));
drop policy if exists "clans_delete" on public.clans;
create policy "clans_delete" on public.clans for delete to authenticated using (public.can_manage_clan(id));

-- members
drop policy if exists "members_select_all" on public.members;
drop policy if exists "members_select_scoped" on public.members;
create policy "members_select_scoped" on public.members for select to authenticated
  using (public.can_view_clan(clan_id));
drop policy if exists "members_insert" on public.members;
create policy "members_insert" on public.members for insert to authenticated
  with check (public.can_edit_clan(clan_id));
drop policy if exists "members_update" on public.members;
create policy "members_update" on public.members for update to authenticated
  using (public.can_edit_clan(clan_id));
drop policy if exists "members_delete" on public.members;
create policy "members_delete" on public.members for delete to authenticated
  using (public.can_edit_clan(clan_id));

-- marriages
drop policy if exists "marriages_select_all" on public.marriages;
drop policy if exists "marriages_select_scoped" on public.marriages;
create policy "marriages_select_scoped" on public.marriages for select to authenticated
  using (public.can_view_clan(clan_id));
drop policy if exists "marriages_insert" on public.marriages;
create policy "marriages_insert" on public.marriages for insert to authenticated
  with check (public.can_edit_clan(clan_id));
drop policy if exists "marriages_update" on public.marriages;
create policy "marriages_update" on public.marriages for update to authenticated
  using (public.can_edit_clan(clan_id));
drop policy if exists "marriages_delete" on public.marriages;
create policy "marriages_delete" on public.marriages for delete to authenticated
  using (public.can_edit_clan(clan_id));

-- relationships（旧）
drop policy if exists "relations_select_all" on public.relationships;
drop policy if exists "relations_select_scoped" on public.relationships;
create policy "relations_select_scoped" on public.relationships for select to authenticated
  using (public.can_view_clan(clan_id));
drop policy if exists "relations_insert" on public.relationships;
create policy "relations_insert" on public.relationships for insert to authenticated
  with check (public.can_edit_clan(clan_id));
drop policy if exists "relations_update" on public.relationships;
create policy "relations_update" on public.relationships for update to authenticated
  using (public.can_edit_clan(clan_id));
drop policy if exists "relations_delete" on public.relationships;
create policy "relations_delete" on public.relationships for delete to authenticated
  using (public.can_edit_clan(clan_id));

-- clan_permissions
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

-- ---------- 5. Storage ----------

insert into storage.buckets (id, name, public) values ('photos', 'photos', true)
  on conflict (id) do update set public = true;

drop policy if exists "photos_read" on storage.objects;
create policy "photos_read" on storage.objects for select using (bucket_id = 'photos');
drop policy if exists "photos_insert" on storage.objects;
create policy "photos_insert" on storage.objects for insert to authenticated with check (bucket_id = 'photos');
drop policy if exists "photos_update" on storage.objects;
create policy "photos_update" on storage.objects for update to authenticated using (bucket_id = 'photos');
drop policy if exists "photos_delete" on storage.objects;
create policy "photos_delete" on storage.objects for delete to authenticated using (bucket_id = 'photos');

-- ---------- 6. 示例数据（仅当数据库为空时插入，演示多任配偶各自子女） ----------

do $$
declare
  v_clan uuid;
  a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; g uuid; h uuid;
  m1 uuid; m2 uuid; m3 uuid;
begin
  if not exists (select 1 from public.clans limit 1) then
    insert into public.clans (name, surname, description, origin)
    values ('张氏族谱（示例）', '张', '示例族谱：演示性别、身份证号、多任配偶及各自子女。女性成员记录到配偶与子女为止。', '清河郡')
    returning id into v_clan;

    -- 第一代：张守业（男），两任配偶
    insert into public.members (clan_id, name, gender, id_card, generation, birth_date, death_date, birthplace, occupation, bio, is_deceased, display_order)
    values (v_clan, '张守业', 'male', '', 1, '1920-03-15', '1998-11-20', '河北清河', '农民', '家族第一代，勤勉持家。', true, 1)
    returning id into a;

    -- 第一任配偶：李秀兰（外姓配偶，不作为族谱成员单独记录）
    insert into public.marriages (clan_id, person_id, order_index, spouse_name, spouse_gender, spouse_birth_date, spouse_death_date, start_date, note)
    values (v_clan, a, 1, '李秀兰', 'female', '1923-07-08', '2001-02-11', '1945-06-01', '第一任妻子')
    returning id into m1;

    -- 第二任配偶：王氏
    insert into public.marriages (clan_id, person_id, order_index, spouse_name, spouse_gender, spouse_birth_date, start_date, note)
    values (v_clan, a, 2, '王氏', 'female', '1930-04-02', '1958-09-10', '第二任妻子')
    returning id into m2;

    -- 第一任的子女
    insert into public.members (clan_id, name, gender, id_card, generation, father_id, marriage_id, birth_date, birthplace, occupation, bio, display_order)
    values (v_clan, '张建国', 'male', '', 2, a, m1, '1950-05-12', '河北清河', '工程师', '第一任所生长子。', 2)
    returning id into c;
    insert into public.members (clan_id, name, gender, id_card, generation, father_id, marriage_id, birth_date, birthplace, occupation, bio, display_order)
    values (v_clan, '张建平', 'male', '', 2, a, m1, '1955-09-01', '河北清河', '教师', '第一任所生次子。', 3)
    returning id into d;
    -- 第二任的子女
    insert into public.members (clan_id, name, gender, id_card, generation, father_id, marriage_id, birth_date, birthplace, occupation, bio, display_order)
    values (v_clan, '张建文', 'male', '', 2, a, m2, '1962-11-20', '河北清河', '医生', '第二任所生。', 4)
    returning id into h;

    -- 张建国的配偶与子女（张建国为男性，正常延续）
    insert into public.marriages (clan_id, person_id, order_index, spouse_name, spouse_gender, spouse_birth_date, start_date, note)
    values (v_clan, c, 1, '王淑芬', 'female', '1952-12-20', '1975-10-01', '配偶')
    returning id into m3;
    insert into public.members (clan_id, name, gender, id_card, generation, father_id, marriage_id, birth_date, birthplace, occupation, display_order)
    values (v_clan, '张伟', 'male', '', 3, c, m3, '1978-04-18', '北京', '软件工程师', 5)
    returning id into f;

    -- 女性成员示例：张敏（女），只记录到配偶与子女，子女后代不再录入
    insert into public.members (clan_id, name, gender, id_card, generation, father_id, marriage_id, birth_date, birthplace, occupation, display_order)
    values (v_clan, '张敏', 'female', '', 3, d, null, '1982-08-25', '河北清河', '会计师', 6)
    returning id into g;
    insert into public.marriages (clan_id, person_id, order_index, spouse_name, spouse_gender, spouse_birth_date, start_date, note)
    values (v_clan, g, 1, '刘志强', 'male', '1980-06-12', '2005-05-01', '女性成员：记录到配偶与子女为止')
    returning id into b;
    insert into public.members (clan_id, name, gender, id_card, generation, mother_id, marriage_id, birth_date, birthplace, display_order)
    values (v_clan, '刘一诺', 'female', '', 4, g, b, '2008-03-10', '北京', 7)
    returning id into e;
  end if;
end $$;

-- ---------- 7. 表级授权（账号角色体系） ----------

grant usage on schema public to anon, authenticated, service_role;
grant select on public.clans, public.members, public.marriages, public.profiles to anon, authenticated, service_role;
grant select on public.clan_permissions to authenticated, service_role;
grant insert on public.profiles to authenticated, service_role;
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;
grant insert, update, delete on public.clans, public.members, public.marriages to authenticated, service_role;
grant insert, update, delete on public.clan_permissions to authenticated, service_role;

notify pgrst, 'reload schema';
