-- ============================================================
-- 电子族谱 · 第三轮增量迁移（表单增强）
-- 变更：
--   1) 日期列 date → text，以支持「阳历/农历/不详/在世」类型编码
--      编码规则：S:YYYY-MM-DD 阳历 / L:YYYY-MM-DD 农历 / U 不详 / A 在世
--      旧数据（纯 YYYY-MM-DD）转 text 后自动视为阳历，兼容
--   2) 重建权限辅助函数（plpgsql 防内联）+ profiles 策略 + 全表授权
--      （合并 fix-rls.sql，避免重复执行）
-- 用法：Supabase → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- 1. 日期列 date → text ----------
-- 用 using 显式转换；已是 text 时 col::text 仍合法，可重复执行
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'members'
      and column_name in ('birth_date', 'death_date') and data_type = 'date'
  ) then
    alter table public.members
      alter column birth_date type text using birth_date::text,
      alter column death_date type text using death_date::text;
  end if;
end $$;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'marriages'
      and column_name in ('spouse_birth_date', 'spouse_death_date') and data_type = 'date'
  ) then
    alter table public.marriages
      alter column spouse_birth_date type text using spouse_birth_date::text,
      alter column spouse_death_date type text using spouse_death_date::text;
  end if;
end $$;

-- ---------- 2. 权限辅助函数（plpgsql security definer，防内联递归） ----------

create or replace function public.is_superadmin()
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  return exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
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

-- ---------- 3. profiles 读取策略（拆分，避免 OR 表达式内联） ----------

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated
  using (id = auth.uid());
drop policy if exists "profiles_select_superadmin" on public.profiles;
create policy "profiles_select_superadmin" on public.profiles for select to authenticated
  using (public.is_superadmin());

-- ---------- 4. 全表授权 ----------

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

-- ---------- 5. 刷新 PostgREST schema cache ----------
notify pgrst, 'reload schema';
