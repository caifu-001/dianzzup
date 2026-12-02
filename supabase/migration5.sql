-- ============================================================
-- 电子族谱 · 第五轮增量迁移（已有成员关系关联）
-- 变更：
--   1) marriages 增加 spouse_member_id：配偶指向系统内已有成员
--      （父子/父女/母子/母女沿用 members.father_id / mother_id，无需新字段）
--   2) 建立索引、补齐授权、刷新 PostgREST schema cache
-- 用法：Supabase → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- ============================================================

-- ---------- 1. 配偶关联成员字段 ----------
alter table public.marriages
  add column if not exists spouse_member_id uuid references public.members(id) on delete set null;

create index if not exists idx_marriages_spouse_member on public.marriages(spouse_member_id);

comment on column public.marriages.spouse_member_id is
  '配偶在本族谱中对应的成员 id；为空表示配偶为文本录入（非本族谱成员）';

-- ---------- 2. 授权 ----------
grant usage on schema public to anon, authenticated, service_role;
grant select on public.clans, public.members, public.marriages, public.profiles to anon, authenticated, service_role;
grant insert, update, delete on public.clans, public.members, public.marriages to authenticated, service_role;

-- ---------- 3. 刷新 PostgREST schema cache ----------
notify pgrst, 'reload schema';
