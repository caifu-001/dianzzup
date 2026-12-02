-- ============================================================
-- 电子族谱 · 第四轮增量迁移（字辈 / 账号绑定成员 / 血脉检测）
-- 变更：
--   1) clans 增加 generation_names（字辈排序，按代用 | 分隔，如「仁|义|礼|智|信」）
--   2) clan_permissions 增加 member_id（该账号在族谱中对应的成员节点）
--   3) 新增 match_lineage(p_marker jsonb)：血脉匹配函数，
--      以「姓名+性别+生辰+父辈+子女」比对连续 4 代，返回匹配到的成员
--   4) 补齐授权 + 刷新 PostgREST schema cache
-- 用法：Supabase → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（幂等）
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- 1. 字辈排序字段 ----------
alter table public.clans add column if not exists generation_names text not null default '';

-- ---------- 2. 账号绑定成员字段 ----------
alter table public.clan_permissions add column if not exists member_id uuid references public.members(id) on delete set null;
create index if not exists idx_clan_permissions_member on public.clan_permissions(member_id);

-- ============================================================
-- 3. 血脉匹配函数
--
-- 输入 marker jsonb：
-- {
--   "generation": 5,
--   "self":      { "name": "张三", "gender": "male", "birth": "S:1980-01-01" },
--   "father":    { "name": "张父", "gender": "male", "birth": "..." },   // 可空
--   "grandfather": {...},                                               // 可空
--   "children":  [ { "name": "张一", "gender": "male", "birth": "..." } ] // 可空
-- }
--
-- 判定：以 self 为中心，向上（父、祖父、曾祖）与向下（子女）拼成的 4 代链条，
--       每一代的「姓名 + 性别 + 生辰」都相同，且父辈/子女结构一致 → 视为同一血脉。
-- 返回：匹配到的成员 id / name / generation / 匹配代数 / 相似度说明
-- ============================================================
create or replace function public.match_lineage(p_marker jsonb)
returns table (
  member_id uuid,
  member_name text,
  generation int,
  matched_gens int,
  detail text
)
language plpgsql security definer set search_path = public stable as $$
declare
  v_self_name text := lower(trim(coalesce(p_marker->'self'->>'name', '')));
  v_self_gender text := coalesce(p_marker->'self'->>'gender', '');
  v_self_birth text := coalesce(p_marker->'self'->>'birth', '');
  v_gen int := coalesce((p_marker->>'generation')::int, 0);
  v_target record;
  v_self record;
  v_f record;
  v_gf record;
  v_ggf record;
  v_child record;
  v_score int;
  v_detail text;
  v_child_json jsonb := coalesce(p_marker->'children', '[]'::jsonb);
  v_c record;
  v_all_child_match boolean := true;
  v_expect_child_count int := jsonb_array_length(v_child_json);
  v_real_child_count int;
begin
  -- 必须有姓名才可比对
  if v_self_name = '' then
    return;
  end if;

  for v_target in
    select m.* from public.members m
    where lower(trim(m.name)) = v_self_name
      and m.gender = v_self_gender
      and coalesce(m.birth_date, '') = v_self_birth
  loop
    v_score := 1; -- self 已匹配
    v_detail := '本人';

    -- 父辈比对
    if p_marker->'father' is not null and v_target.father_id is not null then
      select * into v_f from public.members where id = v_target.father_id;
      if found and lower(trim(v_f.name)) = lower(trim(coalesce(p_marker->'father'->>'name', '')))
         and v_f.gender = coalesce(p_marker->'father'->>'gender', '')
         and coalesce(v_f.birth_date, '') = coalesce(p_marker->'father'->>'birth', '') then
        v_score := v_score + 1;
        v_detail := v_detail || '、父辈';
      end if;
    end if;

    -- 祖父比对
    if p_marker->'grandfather' is not null and v_target.father_id is not null then
      select * into v_f from public.members where id = v_target.father_id;
      if found and v_f.father_id is not null then
        select * into v_gf from public.members where id = v_f.father_id;
        if found and lower(trim(v_gf.name)) = lower(trim(coalesce(p_marker->'grandfather'->>'name', '')))
           and v_gf.gender = coalesce(p_marker->'grandfather'->>'gender', '')
           and coalesce(v_gf.birth_date, '') = coalesce(p_marker->'grandfather'->>'birth', '') then
          v_score := v_score + 1;
          v_detail := v_detail || '、祖辈';
        end if;
      end if;
    end if;

    -- 曾祖比对
    if p_marker->'greatgrandfather' is not null and v_target.father_id is not null then
      select * into v_f from public.members where id = v_target.father_id;
      if found and v_f.father_id is not null then
        select * into v_gf from public.members where id = v_f.father_id;
        if found and v_gf.father_id is not null then
          select * into v_ggf from public.members where id = v_gf.father_id;
          if found and lower(trim(v_ggf.name)) = lower(trim(coalesce(p_marker->'greatgrandfather'->>'name', '')))
             and v_ggf.gender = coalesce(p_marker->'greatgrandfather'->>'gender', '')
             and coalesce(v_ggf.birth_date, '') = coalesce(p_marker->'greatgrandfather'->>'birth', '') then
            v_score := v_score + 1;
            v_detail := v_detail || '、曾祖';
          end if;
        end if;
      end if;
    end if;

    -- 子女比对：每个 marker 子女都能在库中匹配到（姓名+性别+生辰）
    if v_expect_child_count > 0 then
      for v_c in select * from jsonb_array_elements(v_child_json) loop
        select 1 into v_real_child_count
        from public.members c
        where (c.father_id = v_target.id or c.mother_id = v_target.id)
          and lower(trim(c.name)) = lower(trim(coalesce(v_c.value->>'name', '')))
          and c.gender = coalesce(v_c.value->>'gender', '')
          and coalesce(c.birth_date, '') = coalesce(v_c.value->>'birth', '')
        limit 1;
        if not found then
          v_all_child_match := false;
          exit;
        end if;
      end loop;
      if v_all_child_match then
        v_score := v_score + 1;
        v_detail := v_detail || '、子女';
      end if;
    end if;

    -- 连续 4 代相同 → 判定为同一血脉
    if v_score >= 4 then
      member_id := v_target.id;
      member_name := v_target.name;
      generation := v_target.generation;
      matched_gens := v_score;
      detail := v_detail;
      return next;
    end if;
  end loop;
end;
$$;

grant execute on function public.match_lineage(jsonb) to anon, authenticated, service_role;

-- ---------- 4. 全表授权 ----------
grant usage on schema public to anon, authenticated, service_role;
grant select on public.clans, public.members, public.marriages, public.profiles to anon, authenticated, service_role;
grant select on public.clan_permissions to authenticated, service_role;
grant insert, update, delete on public.clans, public.members, public.marriages to authenticated, service_role;
grant insert, update, delete on public.clan_permissions to authenticated, service_role;
grant insert, update on public.profiles to authenticated, service_role;

-- ---------- 5. 刷新 PostgREST schema cache ----------
notify pgrst, 'reload schema';
