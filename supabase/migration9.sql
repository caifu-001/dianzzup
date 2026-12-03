-- ============================================================
-- 电子族谱 · 第九轮增量迁移（超级管理员重置账号密码）
-- 变更：
--   1) 新增 admin_reset_password 安全函数
--   2) 仅超级管理员可调用，直接改写 auth.users 的加密密码
--   3) 新密码立即生效，用户下次登录即需使用新密码
-- 用法：Supabase → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- 说明：前端只保留 publishable key，不需要 service_role key
-- ============================================================

create extension if not exists pgcrypto;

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

  -- crypt + gen_salt('bf') 与 Supabase Auth 的 bcrypt 校验方式一致
  update auth.users
     set encrypted_password = crypt(p_password, gen_salt('bf')),
         updated_at = now()
   where id = p_user_id;
end;
$$;

revoke all on function public.admin_reset_password(uuid, text) from public, anon;
grant execute on function public.admin_reset_password(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
