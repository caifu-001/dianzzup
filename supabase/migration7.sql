-- ============================================================
-- 电子族谱 · 第七轮增量迁移（超级管理员创建账号）
-- 变更：
--   1) 新增 admin_create_account 安全函数
--   2) 仅超级管理员可调用；直接创建 Supabase Auth 用户并同步 profiles
--   3) 新账号默认邮箱已验证，可立即用初始密码登录
-- 用法：Supabase → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- 说明：前端只保留 publishable key，不需要 service_role key
-- ============================================================

create extension if not exists pgcrypto;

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

  -- 注册触发器会自动建 profile；这里再覆盖角色、昵称与状态，确保按超管指定值生效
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

revoke all on function public.admin_create_account(text, text, text, text) from public, anon;
grant execute on function public.admin_create_account(text, text, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
