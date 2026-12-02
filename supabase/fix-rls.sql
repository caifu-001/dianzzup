-- ============================================================
-- 电子族谱 · RLS 权限修复脚本
-- 用途：解决登录后读取 profiles 返回 403 Forbidden 的问题
-- 用法：Supabase Dashboard → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- 1. 重建权限辅助函数 ----------
-- 用 plpgsql + security definer，避免被优化器内联到 RLS 表达式中
-- 内联会让函数体内的 profiles 查询继承调用者的 RLS，导致递归/403

create or replace function public.is_superadmin()
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
end;
$$;

create or replace function public.has_clan_role(p_clan_id uuid, p_roles text[])
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return exists (
    select 1 from public.clan_permissions
    where clan_id = p_clan_id and user_id = auth.uid() and role = any(p_roles)
  );
end;
$$;

create or replace function public.can_edit_clan(p_clan_id uuid)
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return public.is_superadmin() or public.has_clan_role(p_clan_id, array['owner', 'editor']);
end;
$$;

create or replace function public.can_manage_clan(p_clan_id uuid)
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return public.is_superadmin() or public.has_clan_role(p_clan_id, array['owner']);
end;
$$;

grant execute on function public.is_superadmin() to anon, authenticated, service_role;
grant execute on function public.has_clan_role(uuid, text[]) to anon, authenticated, service_role;
grant execute on function public.can_edit_clan(uuid) to anon, authenticated, service_role;
grant execute on function public.can_manage_clan(uuid) to anon, authenticated, service_role;

-- ---------- 2. 重建 profiles 的 SELECT 策略 ----------
-- 拆成两条 policy：自己可读 / 超管可读，避免 OR 表达式里函数调用引发的问题

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated
  using (id = auth.uid());

drop policy if exists "profiles_select_superadmin" on public.profiles;
create policy "profiles_select_superadmin" on public.profiles for select to authenticated
  using (public.is_superadmin());

-- ---------- 3. 补齐所有表级授权 ----------
grant usage on schema public to anon, authenticated, service_role;
grant select on public.clans, public.members, public.marriages, public.profiles to anon, authenticated, service_role;
grant select on public.clan_permissions to authenticated, service_role;
grant insert, update, delete on public.clans, public.members, public.marriages to authenticated, service_role;
grant insert, update, delete on public.clan_permissions to authenticated, service_role;
grant insert, update on public.profiles to authenticated, service_role;

do $$
begin
  if to_regclass('public.relationships') is not null then
    execute 'grant all on public.relationships to anon, authenticated, service_role';
  end if;
end $$;

-- ---------- 4. 刷新 PostgREST schema cache ----------
-- 表级 GRANT / 策略修改后，需要通知 PostgREST 重新加载缓存，
-- 否则新授权可能要等缓存过期才生效（表现为间歇性 403）
notify pgrst, 'reload schema';
