-- ============================================================
-- migration8.sql —— 族谱可见范围隔离：相关人员只能查看自己的族谱
--
-- 目标：
--   1) 未登录访客看不到任何族谱及成员数据
--   2) 超级管理员（profiles.role='admin'）可见全部族谱
--   3) 其余账号（管理员/编辑者/浏览者）只能看到：
--      - 在 clan_permissions 中被授权的族谱
--      - 或绑定成员（clan_permissions.member_id）所在的族谱
--   4) 创建族谱时自动授予创建者 owner 权限，避免创建后自己看不到
--
-- 幂等：可重复执行。执行后前端按 Ctrl+F5 刷新。
-- ============================================================

-- ---------- 1. 可见范围判定函数 ----------
-- 注意：用 plpgsql security definer，避免 LANGUAGE sql 在 RLS 策略中被内联导致递归。
create or replace function public.can_view_clan(p_clan_id uuid)
returns boolean language plpgsql security definer set search_path = public stable as $$
begin
  -- 未登录 / 停用账号一律不可见
  if auth.uid() is null or not public.is_active_user() then
    return false;
  end if;

  -- 超级管理员可见全部
  if public.is_superadmin() then
    return true;
  end if;

  -- 已被授予该族谱权限（owner/editor/viewer 任一）
  if exists (
    select 1 from public.clan_permissions
     where clan_id = p_clan_id and user_id = auth.uid()
  ) then
    return true;
  end if;

  -- 或：绑定成员所在族谱（兼容仅设置 member_id 的旧数据）
  return exists (
    select 1 from public.clan_permissions cp
      join public.members m on m.id = cp.member_id
     where cp.user_id = auth.uid() and m.clan_id = p_clan_id
  );
end;
$$;

-- ---------- 2. 修正编辑/管理判定：管理员也必须被授权族谱 ----------
-- 原逻辑里 is_platform_admin() 让 manager 可编辑/管理全部族谱，与“只能查看自己的族谱”冲突。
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

-- ---------- 3. 收紧 RLS：族谱与数据按可见范围过滤 ----------
drop policy if exists "clans_select_all" on public.clans;
drop policy if exists "clans_select_scoped" on public.clans;
create policy "clans_select_scoped" on public.clans for select to authenticated
  using (public.can_view_clan(id));

drop policy if exists "members_select_all" on public.members;
drop policy if exists "members_select_scoped" on public.members;
create policy "members_select_scoped" on public.members for select to authenticated
  using (public.can_view_clan(clan_id));

drop policy if exists "marriages_select_all" on public.marriages;
drop policy if exists "marriages_select_scoped" on public.marriages;
create policy "marriages_select_scoped" on public.marriages for select to authenticated
  using (public.can_view_clan(clan_id));

drop policy if exists "relations_select_all" on public.relationships;
drop policy if exists "relations_select_scoped" on public.relationships;
create policy "relations_select_scoped" on public.relationships for select to authenticated
  using (public.can_view_clan(clan_id));

-- 权限表：本人可见自己的授权；管理者可见其可管理族谱的授权（超管通过 can_manage_clan 全可见）
drop policy if exists "perm_select" on public.clan_permissions;
create policy "perm_select" on public.clan_permissions for select to authenticated
  using (user_id = auth.uid() or public.can_manage_clan(clan_id));

-- ---------- 4. 创建族谱自动授予 owner ----------
create or replace function public.grant_clan_owner_on_insert()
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

-- 复用 schema.sql 中的同名触发器，避免重复触发
drop trigger if exists on_clan_created on public.clans;
create trigger on_clan_created after insert on public.clans
  for each row execute function public.grant_clan_owner_on_insert();

-- 历史数据补齐：已有族谱的创建者若还没有权限记录，补为 owner
insert into public.clan_permissions (clan_id, user_id, role)
select c.id, c.created_by, 'owner'
  from public.clans c
 where c.created_by is not null
   and not exists (
     select 1 from public.clan_permissions cp
      where cp.clan_id = c.id and cp.user_id = c.created_by
   )
on conflict (clan_id, user_id) do nothing;

-- ---------- 5. 授权与缓存刷新 ----------
grant execute on function public.can_view_clan(uuid) to anon, authenticated, service_role;
grant execute on function public.can_edit_clan(uuid) to anon, authenticated, service_role;
grant execute on function public.can_manage_clan(uuid) to anon, authenticated, service_role;
grant select on public.clans, public.members, public.marriages, public.relationships to authenticated, service_role;
grant insert, update, delete on public.clan_permissions to authenticated, service_role;

notify pgrst, 'reload schema';
