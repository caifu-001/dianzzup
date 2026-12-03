-- ============================================================
-- 电子族谱 · 第十一轮增量迁移（现户口地）
-- 变更：
--   1) members 增加 current_household 现户口地（省|市|区县），默认空
--   2) marriages 增加 spouse_current_household 配偶现户口地，默认空
--   3) 均为可选字段，旧数据安全兼容
-- 用法：Supabase → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- ============================================================

alter table public.members
  add column if not exists current_household text not null default '';

alter table public.marriages
  add column if not exists spouse_current_household text not null default '';

notify pgrst, 'reload schema';
