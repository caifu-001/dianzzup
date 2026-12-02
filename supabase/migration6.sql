-- ============================================================
-- 电子族谱 · 第六轮增量迁移（账号管理体系）
-- 变更：
--   1) profiles 增加 email / status，角色扩展为 admin(超级管理员)、manager(管理员)、editor、viewer
--   2) 指定邮箱 767142066@qq.com 自动成为超级管理员；新注册账号默认 viewer
--   3) 重建权限辅助函数，停用账号立即失去管理/编辑能力
--   4) 新增超级管理员专用账号管理函数：修改昵称、角色、启用状态，保护最后一名超管
--   5) 收紧 profiles 列权限，普通用户只能改自己的昵称/头像，不能直接改角色
-- 用法：Supabase → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- 1. profiles 字段扩展 ----------

alter table public.profiles
  add column if not exists email text,
  add column if not exists status text not null default 'active';

-- 旧约束只认 admin/editor/viewer，需要换成含 manager 的新约束
do $$
declare r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.profiles'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'manager', 'editor', 'viewer'));

do $$
begin
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.profiles'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
  ) then
    alter table public.profiles
      add constraint profiles_status_check check (status in ('active', 'disabled'));
  end if;
end $$;

alter table public.profiles alter column role set default 'viewer';

-- 回填已有账号邮箱
update public.profiles p
   set email = lower(u.email)
  from auth.users u
 where p.id = u.id
   and (p.email is null or p.email = '');

create unique index if not exists profiles_email_key
  on public.profiles (lower(email))
  where email is not null;

-- 初始化超级管理员（若该账号已注册）；未注册时由下方触发器在注册时自动设置
update public.profiles
   set role = 'admin', status = 'active'
 where lower(email) = '767142066@qq.com';

-- ---------- 2. 新用户/用户信息变更触发器 ----------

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

-- ---------- 3. 权限辅助函数（plpgsql security definer，防内联递归） ----------

create or replace function public.is_active_user()
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return exists (
    select 1 from public.profiles
     where id = auth.uid() and status = 'active'
  );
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

create or replace function public.can_edit_clan(p_clan_id uuid)
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return public.is_superadmin()
      or public.is_platform_admin()
      or public.has_clan_role(p_clan_id, array['owner', 'editor']);
end;
$$;

create or replace function public.can_manage_clan(p_clan_id uuid)
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return public.is_superadmin()
      or public.is_platform_admin()
      or public.has_clan_role(p_clan_id, array['owner']);
end;
$$;

grant execute on function public.is_active_user() to anon, authenticated, service_role;
grant execute on function public.is_superadmin() to anon, authenticated, service_role;
grant execute on function public.is_platform_admin() to anon, authenticated, service_role;
grant execute on function public.can_manage_accounts() to authenticated, service_role;
grant execute on function public.has_clan_role(uuid, text[]) to anon, authenticated, service_role;
grant execute on function public.can_edit_clan(uuid) to anon, authenticated, service_role;
grant execute on function public.can_manage_clan(uuid) to anon, authenticated, service_role;

-- ---------- 4. 超级管理员账号管理函数 ----------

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
  if p_user_id is null then
    raise exception '账号不存在';
  end if;

  select role, status into v_old_role, v_old_status
    from public.profiles
   where id = p_user_id;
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
      from public.profiles
     where role = 'admin' and status = 'active';
    if v_admin_count <= 1 then
      raise exception '至少保留一名启用状态的超级管理员';
    end if;
  end if;

  update public.profiles
     set display_name = case
           when p_display_name is null then display_name
           else nullif(trim(p_display_name), '')
         end,
         role = coalesce(p_role, role),
         status = coalesce(p_status, status)
   where id = p_user_id;
end;
$$;

revoke all on function public.admin_update_account(uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_account(uuid, text, text, text) to authenticated, service_role;

-- ---------- 5. RLS 与列权限 ----------

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "profiles_update_superadmin" on public.profiles;
create policy "profiles_update_superadmin" on public.profiles for update to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());

drop policy if exists "clans_insert_auth" on public.clans;
create policy "clans_insert_auth" on public.clans for insert to authenticated
  with check (created_by = auth.uid() and public.is_active_user());

-- 普通账号不能直接改 role/status；角色变更只能走上面的安全函数
revoke update on public.profiles from authenticated;
grant insert on public.profiles to authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;
grant select on public.profiles to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;
grant select on public.clans, public.members, public.marriages to anon, authenticated, service_role;
grant select on public.clan_permissions to authenticated, service_role;
grant insert, update, delete on public.clans, public.members, public.marriages to authenticated, service_role;
grant insert, update, delete on public.clan_permissions to authenticated, service_role;

-- 刷新 PostgREST 缓存，让新增函数立即可用
notify pgrst, 'reload schema';
