-- ============================================================
-- 电子族谱 · 增量迁移脚本（针对已执行过旧版 schema.sql 的数据库）
-- 用法：Supabase Dashboard → SQL Editor → New query → 粘贴全文 → Run
--
-- 本次变更：
--   1) members 新增身份证号 id_card、婚姻归属 marriage_id
--   2) 新建 marriages 表（第 N 任配偶 + 各任子女归属）
--   3) 补齐 RLS 策略与权限授权
--   4) 为已有成员补建第一任配偶记录（如原先有 relationships 配偶关系）
--
-- 可重复执行（幂等）
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- 1. 字段补充 ----------

alter table public.members add column if not exists id_card text not null default '';
alter table public.members add column if not exists marriage_id uuid;

-- ---------- 2. 婚姻表 ----------

create table if not exists public.marriages (
  id uuid primary key default gen_random_uuid(),
  clan_id uuid not null references public.clans(id) on delete cascade,
  person_id uuid not null references public.members(id) on delete cascade,
  order_index int not null default 1,
  spouse_name text not null default '',
  spouse_gender text not null default 'female' check (spouse_gender in ('male', 'female', 'other')),
  spouse_id_card text not null default '',
  spouse_birth_date date,
  spouse_death_date date,
  spouse_birthplace text not null default '',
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
create index if not exists idx_members_marriage on public.members(marriage_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'fk_members_marriage') then
    alter table public.members
      add constraint fk_members_marriage
      foreign key (marriage_id) references public.marriages(id) on delete set null;
  end if;
end $$;

-- ---------- 3. RLS 与授权 ----------

alter table public.marriages enable row level security;

drop policy if exists "marriages_select_all" on public.marriages;
create policy "marriages_select_all" on public.marriages for select using (true);
drop policy if exists "marriages_insert" on public.marriages;
create policy "marriages_insert" on public.marriages for insert to authenticated
  with check (public.can_edit_clan(clan_id));
drop policy if exists "marriages_update" on public.marriages;
create policy "marriages_update" on public.marriages for update to authenticated
  using (public.can_edit_clan(clan_id));
drop policy if exists "marriages_delete" on public.marriages;
create policy "marriages_delete" on public.marriages for delete to authenticated
  using (public.can_edit_clan(clan_id));

-- anon / authenticated / service_role 需要表级 GRANT 才能读取
grant usage on schema public to anon, authenticated, service_role;
grant select on public.clans, public.members, public.marriages, public.profiles to anon, authenticated, service_role;
grant insert, update, delete on public.clans, public.members, public.marriages to authenticated, service_role;
grant select, insert, update, delete on public.clan_permissions to authenticated, service_role;
do $$
begin
  if to_regclass('public.relationships') is not null then
    execute 'grant all on public.relationships to anon, authenticated, service_role';
  end if;
end $$;

-- ---------- 4. 从旧配偶关系迁移为「第一任」婚姻记录 ----------

-- 旧 relationships 表中 spouse 关系 → marriages（第一任）
-- clan_id 直接取自关系行；配偶姓名/性别/身份证取自关系中的另一方成员（若存在）
-- 仅当该成员尚无婚姻记录时插入，避免重复执行产生重复数据
do $$
declare
  r record;
begin
  if to_regclass('public.relationships') is not null then
    for r in
      select rel.clan_id, rel.person_a as pid, rel.person_b as sid, rel.note
      from public.relationships rel
      where rel.type = 'spouse'
      union
      select rel.clan_id, rel.person_b as pid, rel.person_a as sid, rel.note
      from public.relationships rel
      where rel.type = 'spouse'
    loop
      if exists (select 1 from public.members where id = r.pid)
         and not exists (select 1 from public.marriages where person_id = r.pid) then
        insert into public.marriages (clan_id, person_id, order_index, spouse_name, spouse_gender, spouse_id_card, note)
        select
          r.clan_id,
          r.pid,
          1,
          coalesce(sp.name, ''),
          coalesce(sp.gender, 'female'),
          coalesce(sp.id_card, ''),
          case when coalesce(r.note, '') = '' then '由旧版配偶关系迁移' else r.note end
        from public.members sp
        where sp.id = r.sid;
      end if;
    end loop;
  end if;
end $$;

-- 旧成员的子女（无 marriage_id）归到其父亲的第一任婚姻下
do $$
declare
  r record;
begin
  for r in
    select m.id as child_id, m.father_id
    from public.members m
    where m.marriage_id is null and m.father_id is not null
  loop
    update public.members cm
    set marriage_id = mm.id
    from public.marriages mm
    where mm.id = (
      select id from public.marriages where person_id = r.father_id and order_index = 1 limit 1
    )
    and cm.id = r.child_id;
  end loop;
end $$;
