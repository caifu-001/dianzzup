-- ============================================================
-- 电子族谱 · 第十轮增量迁移（超级管理员删除账号）
-- 变更：
--   1) 新增 admin_delete_account 安全函数
--   2) 仅超级管理员可调用；禁止删除自己，至少保留一名启用的超管
--   3) 删除 auth.users 后，profiles 与 clan_permissions 自动级联清理，
--      该账号创建的族谱 created_by 自动置空（族谱数据保留）
-- 用法：Supabase → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- 说明：前端只保留 publishable key，不需要 service_role key
-- ============================================================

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

revoke all on function public.admin_delete_account(uuid) from public, anon;
grant execute on function public.admin_delete_account(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
