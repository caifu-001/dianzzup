import { useEffect, useMemo, useRef, useState } from 'react'
import { ZoomIn, ZoomOut, Maximize2, Crosshair } from 'lucide-react'
import type { Member, Marriage } from '../lib/types'
import { generationLabel, parseGenerationNames, ageInfo, isAliveFromDate } from '../lib/format'

interface Props {
  members: Member[]
  marriages: Marriage[]
  /** 族谱字辈排序，如「政|贤|圣|顺」；用于左侧分层标签 */
  generationNames?: string
  onSelect: (member: Member) => void
  selectedId?: string
  /** 聚焦成员：以他为当代，上方为祖辈直系链，下方为完整子孙树；为空则显示全族谱 */
  focusId?: string | null
  onFocusChange?: (id: string | null) => void
}

const CARD_W = 148
// 卡片增高以容纳已故成员两行年龄（在世 X 岁 / 现在 X 岁）；连线锚点均按 CARD_H 计算自动适配
const CARD_H = 120
const SPOUSE_W = 116
const COUPLE_GAP = 62
// 行距相应加大，保证子女连线（busY = CARD_H + 26）与下一行卡片不重叠
const ROW_H = 164
const TOP_PAD = 34
const BOTTOM_PAD = 46
const MIN_X = 174
const CHILD_GAP = 22
const FAMILY_GAP = 64

interface SpouseView {
  key: string
  name: string
  memberId: string | null
  order: number
  birthDate: string | null
  deathDate: string | null
  isDeceased: boolean
}

interface Unit {
  id: string
  member: Member
  spouses: SpouseView[]
  x: number
  y: number
  width: number
}

interface ChildEdge {
  from: string
  to: string
  /** 子女归属的婚姻；有值时从该夫妻连线中点分出 */
  marriageId?: string
  spouseIndex?: number
  order?: number
  /** 父母姓名，直接显示在子女卡片上 */
  parentLabel: string
}

interface Layout {
  units: Unit[]
  generations: number[]
  childEdges: ChildEdge[]
  parentLabelByChild: Map<string, string>
  width: number
  height: number
  focusMode: boolean
  focusGeneration: number
  focusMemberId: string | null
}

/** 旧数据没有 marriage_id 时，按父母姓名/成员 ID 反查对应婚姻 */
function findMarriageByParents(
  marriages: Marriage[], byId: Map<string, Member>, fatherId: string | null, motherId: string | null,
): Marriage | null {
  if (!fatherId || !motherId) return null
  const father = byId.get(fatherId)
  const mother = byId.get(motherId)
  return marriages.find((m) => m.person_id === fatherId
    && (m.spouse_member_id === motherId || (mother && m.spouse_name === mother.name)))
    || marriages.find((m) => m.person_id === motherId
      && (m.spouse_member_id === fatherId || (father && m.spouse_name === father.name)))
    || null
}

function spouseCardX(unit: Unit, index: number) {
  return unit.x + CARD_W + COUPLE_GAP + index * (SPOUSE_W + COUPLE_GAP)
}

function buildLayout(members: Member[], marriages: Marriage[], generationNames?: string, focusId?: string | null): Layout {
  // 聚焦模式：只保留「祖辈直系链 + 焦点本人 + 全部子孙」，让父亲/爷爷/子孙一目了然。
  const focusMode = Boolean(focusId && members.some((m) => m.id === focusId))
  let viewMembers = members
  let viewMarriages = marriages
  const depthById = new Map<string, number>()
  let focusGeneration = 1

  if (focusMode && focusId) {
    const allById = new Map(members.map((m) => [m.id, m]))
    const focus = allById.get(focusId)
    if (focus) {
      focusGeneration = focus.generation
      // 1. 向上直系链：父亲优先、其次母亲；chain 从最高祖先排到焦点。
      const chain: string[] = []
      const seen = new Set<string>([focus.id])
      let cur: Member | undefined = focus
      while (cur) {
        const pid = cur.father_id && allById.has(cur.father_id) ? cur.father_id
          : cur.mother_id && allById.has(cur.mother_id) ? cur.mother_id : null
        if (!pid || seen.has(pid)) break
        seen.add(pid)
        chain.unshift(pid)
        cur = allById.get(pid)
      }
      chain.push(focus.id)
      const last = chain.length - 1
      chain.forEach((id, i) => depthById.set(id, i - last))

      // 2. 向下：父子边双向挂载。女性作为焦点时，子女仅 mother_id 指向她，
      //    若只按 father_id 收集会漏掉她的子女。
      const allChildren = new Map<string, string[]>()
      const addChildEdge = (parent: string | null | undefined, child: string) => {
        if (!parent || !allById.has(parent) || parent === child) return
        const arr = allChildren.get(parent) || []
        if (!arr.includes(child)) arr.push(child)
        allChildren.set(parent, arr)
      }
      for (const m of members) {
        addChildEdge(m.father_id, m.id)
        addChildEdge(m.mother_id, m.id)
      }
      const visible = new Set(chain)
      const stack = [focus.id]
      const guard = new Set<string>()
      while (stack.length) {
        const id = stack.pop()!
        if (guard.has(id)) continue
        guard.add(id)
        for (const child of allChildren.get(id) || []) {
          if (!visible.has(child)) { visible.add(child); stack.push(child) }
        }
      }

      // 3. 纳入关联配偶成员：否则子女的父亲（本族成员）不在可见集，夫妻锚点缺失，连线画不出。
      //    配偶与本人同深度；正向 person_id=成员、反向 spouse_member_id=成员皆支持。
      for (const mar of marriages) {
        const ownerInView = mar.person_id && visible.has(mar.person_id) && allById.has(mar.person_id)
        const spouseInView = mar.spouse_member_id && visible.has(mar.spouse_member_id) && allById.has(mar.spouse_member_id)
        const ownerId = ownerInView ? mar.person_id : (spouseInView ? mar.spouse_member_id : null)
        const spouseId = ownerInView ? mar.spouse_member_id : (spouseInView ? mar.person_id : null)
        if (ownerId && spouseId && allById.has(spouseId) && !visible.has(spouseId)) {
          visible.add(spouseId)
          const d = depthById.get(ownerId)
          if (d !== undefined) depthById.set(spouseId, d)
        }
      }

      viewMembers = members.filter((m) => visible.has(m.id))
      viewMarriages = marriages.filter((m) => visible.has(m.person_id)
        || (m.spouse_member_id && visible.has(m.spouse_member_id)))

      // 子孙相对深度：从焦点起按双向父子边逐层展开。
      const queue: string[] = [focus.id]
      while (queue.length) {
        const id = queue.shift()!
        const d = depthById.get(id) ?? 0
        for (const child of allChildren.get(id) || []) {
          if (!depthById.has(child)) { depthById.set(child, d + 1); queue.push(child) }
        }
      }
    }
  }

  const byId = new Map(viewMembers.map((m) => [m.id, m]))
  const marriageById = new Map(viewMarriages.map((m) => [m.id, m]))

  // 夫妻关系：优先展示「已有成员关联」，同一对夫妻只保留一次，避免互相指向时重复出现。
  const spouseMap = new Map<string, SpouseView[]>()
  const consumedSpouse = new Map<string, string>()
  const seenPair = new Map<string, string>()
  const marriageAlias = new Map<string, string>()
  const orderedMarriages = [...viewMarriages].sort((a, b) => a.order_index - b.order_index)
  for (const mar of orderedMarriages) {
    if (!byId.has(mar.person_id)) continue
    let spouseId = mar.spouse_member_id
    if (spouseId && !byId.has(spouseId)) spouseId = null
    if (spouseId) {
      const pairKey = [mar.person_id, spouseId].sort().join('::')
      const kept = seenPair.get(pairKey)
      if (kept) {
        marriageAlias.set(mar.id, kept)
        continue
      }
      seenPair.set(pairKey, mar.id)
      consumedSpouse.set(spouseId, mar.person_id)
    }
    // 配偶年龄：优先用关联成员的日期，否则用婚姻记录中的配偶日期
    const spouseMember = spouseId ? byId.get(spouseId) : null
    const birthDate = spouseMember?.birth_date ?? mar.spouse_birth_date ?? null
    const deathDate = spouseMember?.death_date ?? mar.spouse_death_date ?? null
    const arr = spouseMap.get(mar.person_id) || []
    arr.push({
      key: mar.id,
      name: mar.spouse_name || (spouseId ? byId.get(spouseId)!.name : ''),
      memberId: spouseId,
      order: mar.order_index,
      birthDate,
      deathDate,
      isDeceased: spouseMember ? spouseMember.is_deceased : !isAliveFromDate(deathDate),
    })
    spouseMap.set(mar.person_id, arr)
  }

  // 已经被作为配偶展示的成员不再单独占据一行，避免同一人画两次。
  const units: Unit[] = viewMembers
    .filter((m) => !consumedSpouse.has(m.id))
    .map((m) => {
      const spouses = spouseMap.get(m.id) || []
      return {
        id: m.id,
        member: m,
        spouses,
        x: 0,
        y: 0,
        width: CARD_W + spouses.length * (COUPLE_GAP + SPOUSE_W),
      }
    })
  const unitById = new Map(units.map((u) => [u.id, u]))
  // 每段已渲染的婚姻对应一条夫妻连线，子女从该连线中点分出。
  const anchorByMarriage = new Map<string, { unitId: string; spouseIndex: number; order: number }>()
  for (const unit of units) {
    unit.spouses.forEach((spouse, index) => {
      anchorByMarriage.set(spouse.key, { unitId: unit.id, spouseIndex: index, order: spouse.order })
    })
  }
  function resolveMarriageAnchor(marriage: Marriage) {
    const canonicalId = marriageAlias.get(marriage.id) || marriage.id
    const direct = anchorByMarriage.get(canonicalId)
    if (direct) return { ...direct, marriageId: canonicalId }
    // 若婚姻持有人本身是别家的配偶卡片，则退回其所属家庭单位。
    const ownerId = consumedSpouse.get(marriage.person_id)
    if (ownerId) {
      const unit = unitById.get(ownerId)
      const index = unit?.spouses.findIndex((s) => s.memberId === marriage.person_id) ?? -1
      if (unit && index >= 0) {
        return { unitId: ownerId, spouseIndex: index, order: unit.spouses[index].order, marriageId: canonicalId }
      }
    }
    return null
  }

  // 子嗣连线：优先使用婚姻归属，明确区分「父亲 + 第N任配偶」。
  const parentOf = new Map<string, string>()
  const childEdges: ChildEdge[] = []
  for (const child of viewMembers) {
    if (!unitById.has(child.id)) continue
    const fatherId = child.father_id && byId.has(child.father_id) ? child.father_id : null
    const motherId = child.mother_id && byId.has(child.mother_id) ? child.mother_id : null

    let marriage: Marriage | null = null
    if (child.marriage_id && marriageById.has(child.marriage_id)) {
      marriage = marriageById.get(child.marriage_id)!
    }
    if (!marriage && fatherId && motherId) {
      marriage = findMarriageByParents(viewMarriages, byId, fatherId, motherId)
    }
    const anchor = marriage ? resolveMarriageAnchor(marriage) : null
    let parentId = anchor?.unitId || marriage?.person_id || fatherId || motherId
    if (parentId && consumedSpouse.has(parentId)) parentId = consumedSpouse.get(parentId)!
    if (!parentId || parentId === child.id || !unitById.has(parentId)) continue
    parentOf.set(child.id, parentId)

    // 父母姓名：优先取「夫妻卡片」上的双方，其次取成员档案里的父母字段。
    const anchorUnit = anchor ? unitById.get(anchor.unitId) : undefined
    const anchorSpouse = anchor && anchorUnit ? anchorUnit.spouses[anchor.spouseIndex] : undefined
    const parentNames = anchorUnit
      ? [anchorUnit.member.name, anchorSpouse?.name].filter(Boolean)
      : [fatherId ? byId.get(fatherId)?.name : null, motherId ? byId.get(motherId)?.name : null].filter(Boolean) as string[]

    childEdges.push({
      from: parentId,
      to: child.id,
      parentLabel: parentNames.join(' × '),
      ...(anchor ? { marriageId: anchor.marriageId, spouseIndex: anchor.spouseIndex, order: anchor.order } : {}),
    })
  }

  const childrenOf = new Map<string, string[]>()
  for (const [childId, parentId] of parentOf) {
    const arr = childrenOf.get(parentId) || []
    arr.push(childId)
    childrenOf.set(parentId, arr)
  }

  // 以「家庭」为单位布局：每个家庭的子女整体居中排在父母正下方，家庭之间横向排开。
  const widthCache = new Map<string, number>()
  const measuring = new Set<string>()
  function measure(id: string): number {
    const cached = widthCache.get(id)
    if (cached !== undefined) return cached
    if (measuring.has(id)) return unitById.get(id)?.width ?? 0
    measuring.add(id)
    const unit = unitById.get(id)!
    const kids = (childrenOf.get(id) || []).filter((k) => unitById.has(k))
    let w = unit.width
    if (kids.length) {
      const kidsWidth = kids.reduce((s, k) => s + measure(k), 0) + (kids.length - 1) * CHILD_GAP
      w = Math.max(w, kidsWidth)
    }
    measuring.delete(id)
    widthCache.set(id, w)
    return w
  }
  for (const unit of units) measure(unit.id)

  const placed = new Set<string>()
  function place(id: string, left: number) {
    if (placed.has(id)) return
    placed.add(id)
    const unit = unitById.get(id)!
    const w = widthCache.get(id)!
    unit.x = left + (w - unit.width) / 2
    const kids = (childrenOf.get(id) || []).filter((k) => unitById.has(k))
    if (kids.length) {
      const kidsWidth = kids.reduce((s, k) => s + widthCache.get(k)!, 0) + (kids.length - 1) * CHILD_GAP
      let x = left + (w - kidsWidth) / 2
      for (const kid of kids) {
        place(kid, x)
        x += widthCache.get(kid)! + CHILD_GAP
      }
    }
  }
  let cursor = MIN_X
  const roots = units.filter((u) => !parentOf.has(u.id))
  for (const root of roots) {
    place(root.id, cursor)
    cursor += widthCache.get(root.id)! + FAMILY_GAP
  }
  for (const unit of units) {
    if (placed.has(unit.id)) continue
    place(unit.id, cursor)
    cursor += widthCache.get(unit.id)! + FAMILY_GAP
  }

  // 左侧分层：全谱按字辈；聚焦模式按相对代（负数=祖辈，0=当代，正数=子孙）。
  const generationSet = new Set<number>()
  if (focusMode) {
    for (const unit of units) generationSet.add(depthById.get(unit.id) ?? 0)
  } else {
    for (const m of viewMembers) generationSet.add(m.generation)
    const names = parseGenerationNames(generationNames)
    for (let i = 1; i <= names.length; i++) generationSet.add(i)
  }
  const generations = [...generationSet].sort((a, b) => a - b)
  const rowOfGen = new Map(generations.map((g, i) => [g, i]))

  for (const unit of units) {
    const key = focusMode ? (depthById.get(unit.id) ?? 0) : unit.member.generation
    const row = rowOfGen.get(key) ?? 0
    unit.y = TOP_PAD + row * ROW_H
  }

  const maxRight = units.reduce((mx, u) => Math.max(mx, u.x + u.width), MIN_X + 600)
  const width = maxRight + 60
  const height = TOP_PAD + generations.length * ROW_H + BOTTOM_PAD
  const parentLabelByChild = new Map(childEdges.map((e) => [e.to, e.parentLabel]))
  return {
    units, generations, childEdges, parentLabelByChild, width, height,
    focusMode, focusGeneration, focusMemberId: focusMode ? (focusId ?? null) : null,
  }
}

function genderShort(m: Member) {
  return m.gender === 'male' ? '男' : m.gender === 'female' ? '女' : '其他'
}

function laneLabel(g: number, generationNames?: string) {
  const name = parseGenerationNames(generationNames)[g - 1]
  if (name) return name.endsWith('字辈') ? name : `${name}字辈`
  return `第${g}代 · ${generationLabel(g)}`
}

/** 聚焦模式的分层标签：以焦点为当代，向上祖辈、向下子孙 */
function focusLaneLabel(depth: number, focusGeneration: number, generationNames?: string) {
  let title: string
  if (depth === 0) title = '当代'
  else if (depth < 0) {
    const up = -depth
    title = ['', '父辈', '祖辈', '曾祖辈', '高祖辈', '天祖辈'][up] || `祖上${up}代`
  } else {
    title = ['', '子女', '孙辈', '曾孙辈', '玄孙辈'][depth] || `第${depth}代子孙`
  }
  const name = parseGenerationNames(generationNames)[focusGeneration + depth - 1]
  return name ? `${title} · ${name}字辈` : title
}

export default function FamilyTree({ members, marriages, generationNames, onSelect, selectedId, focusId, onFocusChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragging = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  const { units, generations, childEdges, parentLabelByChild, width, height,
    focusMode, focusGeneration, focusMemberId } = useMemo(
    () => buildLayout(members, marriages, generationNames, focusId),
    [members, marriages, generationNames, focusId],
  )
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const marriageGroups = useMemo(() => {
    const groups = new Map<string, ChildEdge[]>()
    for (const edge of childEdges) {
      if (!edge.marriageId || edge.spouseIndex === undefined) continue
      const key = `${edge.from}:${edge.marriageId}:${edge.spouseIndex}`
      const arr = groups.get(key) || []
      arr.push(edge)
      groups.set(key, arr)
    }
    return groups
  }, [childEdges])
  // 每个夫妻家庭使用独立颜色与连线高度，避免相邻家庭的子嗣线在视觉上合并成一条长线。
  const familyKeys = useMemo(() => [...marriageGroups.keys()], [marriageGroups])
  const familyColor = (key: string) => ['#a68a5b', '#3f7585', '#8b6a9a', '#6f884a', '#b56a45'][familyKeys.indexOf(key) % 5]
  const colorByChild = useMemo(() => {
    const map = new Map<string, string>()
    for (const [key, edges] of marriageGroups) {
      for (const edge of edges) map.set(edge.to, familyColor(key))
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marriageGroups, familyKeys])
  const looseChildEdges = useMemo(
    () => childEdges.filter((e) => !e.marriageId || e.spouseIndex === undefined),
    [childEdges],
  )

  useEffect(() => {
    setScale(1)
    setOffset({ x: 0, y: 0 })
  }, [members.length, focusId])

  function resetView() {
    setScale(1)
    setOffset({ x: 0, y: 0 })
  }

  function onWheel(e: React.WheelEvent) {
    e.preventDefault()
    const delta = e.deltaY > 0 ? 0.9 : 1.1
    setScale((s) => Math.min(2.5, Math.max(0.35, s * delta)))
  }

  function onPointerDown(e: React.PointerEvent) {
    if ((e.target as Element).closest('.tree-node')) return
    dragging.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!dragging.current) return
    setOffset({
      x: dragging.current.ox + (e.clientX - dragging.current.x),
      y: dragging.current.oy + (e.clientY - dragging.current.y),
    })
  }
  function onPointerUp() { dragging.current = null }

  if (!members.length) {
    return (
      <div className="tree-canvas">
        <div className="tree-empty">
          <div style={{ fontSize: 42 }}>🌳</div>
          <div>暂无成员数据，添加第一位家族成员开始绘制世系图</div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="tree-toolbar">
        <span style={{ fontSize: 12, color: 'var(--ink-soft)', marginRight: 'auto' }}>
          {focusMode
            ? `聚焦视图 · ${members.find((m) => m.id === focusMemberId)?.name ?? ''} 为当代 · 上为祖辈 / 下为子孙`
            : `共 ${members.length} 位成员 · 按字辈分层显示 · 滚轮缩放 / 拖动平移`}
        </span>
        {onFocusChange && (
          <>
            <select className="select" style={{ width: 168, fontSize: 12 }} value={focusMode ? (focusId ?? '') : ''}
              onChange={(e) => onFocusChange(e.target.value || null)} title="选择成员，以他为当代查看祖辈与子孙">
              <option value="">{focusMode ? '切换焦点…' : '聚焦某人…'}</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}（第{m.generation}代）</option>)}
            </select>
            {focusMode && (
              <button className="btn btn-sm" onClick={() => onFocusChange(null)} title="返回全族谱"><Crosshair size={14} /> 返回全谱</button>
            )}
          </>
        )}
        <button className="btn btn-sm" onClick={() => setScale((s) => Math.min(2.5, s * 1.15))} title="放大"><ZoomIn size={14} /></button>
        <button className="btn btn-sm" onClick={() => setScale((s) => Math.max(0.35, s / 1.15))} title="缩小"><ZoomOut size={14} /></button>
        <button className="btn btn-sm" onClick={resetView} title="复位"><Maximize2 size={14} /> 复位</button>
      </div>
      <div className="tree-canvas"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}>
        <svg ref={svgRef} width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMin meet">
          <defs>
            <marker id="arrow-parent" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
              <path d="M 0 0 L 8 4 L 0 8 z" fill="#a68a5b" />
            </marker>
            <marker id="arrow-spouse" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
              <path d="M 0 0 L 8 4 L 0 8 z" fill="#8b1e1e" />
            </marker>
          </defs>
          <g transform={`translate(${offset.x}, ${offset.y}) scale(${scale})`} style={{ transformOrigin: '0 0' }}>
            {/* 字辈分层线与标签 */}
            {generations.map((g, i) => {
              const y = TOP_PAD + i * ROW_H
              return (
                <g key={`lane-${g}`}>
                  <text x="24" y={y + CARD_H / 2 + 6} fontSize="17" fontWeight="700" fill="#8b1e1e">
                    {focusMode ? focusLaneLabel(g, focusGeneration, generationNames) : laneLabel(g, generationNames)}
                  </text>
                  {focusMode && g === 0 && (
                    <circle cx="14" cy={y + CARD_H / 2 - 2} r="5" fill="#8b1e1e" />
                  )}
                  <line x1="24" y1={y + ROW_H - 12} x2={width - 24} y2={y + ROW_H - 12}
                    stroke="#e6dccb" strokeWidth="1" strokeDasharray="6 6" />
                </g>
              )
            })}

            {/* 子嗣连线：每个家庭独立高度与颜色，从具体夫妻连线中点分出 */}
            {[...marriageGroups.entries()].map(([key, edges]) => {
              const first = edges[0]
              const unit = unitById.get(first.from)
              const kids = edges.map((e) => unitById.get(e.to)).filter((u): u is Unit => Boolean(u))
              if (!unit || kids.length === 0) return null
              const sx = spouseCardX(unit, first.spouseIndex!)
              const anchorX = (unit.x + CARD_W + sx) / 2
              const anchorY = unit.y + CARD_H / 2
              // 家庭块已彼此分开，横线固定在父母卡片正下方、子女卡片上方。
              const busY = unit.y + CARD_H + 26
              const centers = kids.map((k) => k.x + CARD_W / 2).sort((a, b) => a - b)
              // 横向分支必须同时覆盖夫妻锚点，否则单子女时线宽为 0，看起来像断线。
              const minX = Math.min(anchorX, centers[0])
              const maxX = Math.max(anchorX, centers[centers.length - 1])
              const color = familyColor(key)
              return (
                <g key={`marriage-children-${key}`}>
                  <circle cx={anchorX} cy={anchorY} r="4.5" fill={color} stroke="#fffdf8" strokeWidth="1.5" />
                  <path d={`M ${anchorX} ${anchorY + 4} L ${anchorX} ${busY}`}
                    fill="none" stroke={color} strokeWidth="1.8" />
                  <line x1={minX} y1={busY} x2={maxX} y2={busY} stroke={color} strokeWidth="1.8" />
                  {kids.map((kid) => {
                    const cx = kid.x + CARD_W / 2
                    return (
                      <path key={`descend-${kid.id}`} d={`M ${cx} ${busY} L ${cx} ${kid.y}`}
                        fill="none" stroke={color} strokeWidth="1.8" markerEnd="url(#arrow-parent)" />
                    )
                  })}
                  {minX < maxX && (
                    <text x={(minX + maxX) / 2} y={busY - 7} textAnchor="middle" fontSize="9" fill={color}>
                      {first.order ? `第${first.order}任子女` : '子女'}
                    </text>
                  )}
                </g>
              )
            })}

            {/* 没有婚姻信息的旧数据，仍从成员本人向下连线 */}
            {looseChildEdges.map((edge, i) => {
              const from = unitById.get(edge.from)
              const to = unitById.get(edge.to)
              if (!from || !to) return null
              const px = from.x + CARD_W / 2
              const py = from.y + CARD_H
              const cx = to.x + CARD_W / 2
              const cy = to.y
              const mid = (py + cy) / 2
              return (
                <path key={`child-loose-${i}`}
                  d={`M ${px} ${py} C ${px} ${mid}, ${cx} ${mid}, ${cx} ${cy}`}
                  fill="none" stroke="#a68a5b" strokeWidth="1.6" markerEnd="url(#arrow-parent)" />
              )
            })}

            {/* 家庭成员、夫妻关系 */}
            {units.map((unit) => {
              const m = unit.member
              const selected = selectedId === m.id
              return (
                <g key={unit.id}>
                  {unit.spouses.map((spouse, i) => {
                    const sx = spouseCardX(unit, i)
                    const fromX = i === 0
                      ? unit.x + CARD_W
                      : unit.x + CARD_W + i * (SPOUSE_W + COUPLE_GAP) - 8
                    const toX = sx - 4
                    const cy = unit.y + CARD_H / 2
                    return (
                      <g key={spouse.key}>
                        <line x1={fromX} y1={cy} x2={toX} y2={cy}
                          stroke="#8b1e1e" strokeWidth="1.6" markerEnd="url(#arrow-spouse)" />
                        <text x={(fromX + toX) / 2} y={cy - 8} textAnchor="middle" fontSize="12" fontWeight="700" fill="#8b1e1e">
                          夫妻
                        </text>
                        <g className={`tree-node ${spouse.memberId && spouse.memberId === selectedId ? 'node-selected' : ''}`}
                          transform={`translate(${sx}, ${unit.y})`}
                          onClick={(e) => {
                            if (!spouse.memberId) return
                            const target = members.find((x) => x.id === spouse.memberId)
                            if (target) { e.stopPropagation(); onSelect(target) }
                          }}
                          style={{ cursor: spouse.memberId ? 'pointer' : 'default' }}>
                          <rect width={SPOUSE_W} height={CARD_H} rx="7" fill="#fffaf0" stroke="#d9cbb3" strokeWidth="1.4" />
                          <text x={SPOUSE_W / 2} y="33" textAnchor="middle" fontSize="15" fontWeight="700" fill="#2b2018">
                            {spouse.name || '未命名配偶'}
                          </text>
                          <text x={SPOUSE_W / 2} y="55" textAnchor="middle" fontSize="10.5" fill="#8b7b66">
                            第{spouse.order}任配偶
                          </text>
                          {(() => {
                            const a = ageInfo(spouse.birthDate, spouse.deathDate, spouse.isDeceased)
                            if (!a.main && !a.extra) return null
                            return (
                              <>
                                {a.main && (
                                  <text x={SPOUSE_W / 2} y="76" textAnchor="middle" fontSize="9.5" fontWeight="600"
                                    fill={a.deceased ? '#8b1e1e' : '#3f6b45'}>
                                    {a.main}
                                  </text>
                                )}
                                {a.extra && (
                                  <text x={SPOUSE_W / 2} y="92" textAnchor="middle" fontSize="9" fontWeight="600" fill="#7a5b9a">
                                    {a.extra}
                                  </text>
                                )}
                              </>
                            )
                          })()}
                        </g>
                      </g>
                    )
                  })}

                  <g className={`tree-node ${selected ? 'node-selected' : ''} ${focusMemberId === m.id ? 'node-focus' : ''}`}
                    transform={`translate(${unit.x}, ${unit.y})`}
                    onClick={(e) => { e.stopPropagation(); onSelect(m) }}>
                    <rect className="node-card" width={CARD_W} height={CARD_H} rx="8"
                      fill={focusMemberId === m.id ? '#fff4e2' : '#fffdf8'}
                      stroke={focusMemberId === m.id ? '#8b1e1e' : '#d9cbb3'}
                      strokeWidth={focusMemberId === m.id ? 2.6 : 1.5} />
                    <rect x="0" y="0" width="4" height={CARD_H} rx="2"
                      fill={m.gender === 'female' ? '#b75656' : m.gender === 'other' ? '#7a5b9a' : '#28527a'} />
                    <text x="16" y="29" fontSize="16" fontWeight="700" fill="#2b2018">{m.name}</text>
                    <text x="16" y="48" fontSize="10.5" fill="#5c4a3a">
                      {genderShort(m)} · {generationLabel(m.generation)}
                    </text>
                    {parentLabelByChild.get(m.id) && (
                      <text x="16" y="68" fontSize="9.5" fill={colorByChild.get(m.id) || '#a68a5b'}>
                        {parentLabelByChild.get(m.id)} {m.gender === 'male' ? '之子' : m.gender === 'female' ? '之女' : '之子女'}
                      </text>
                    )}
                    {(() => {
                      const a = ageInfo(m.birth_date, m.death_date, m.is_deceased)
                      if (!a.main && !a.extra) return null
                      return (
                        <>
                          {a.main && (
                            <text x="16" y="86" fontSize="10" fontWeight="600"
                              fill={a.deceased ? '#8b1e1e' : '#3f6b45'}>
                              {a.main}
                            </text>
                          )}
                          {a.extra && (
                            <text x="16" y="102" fontSize="9.5" fontWeight="600" fill="#7a5b9a">
                              {a.extra}
                            </text>
                          )}
                        </>
                      )
                    })()}
                    {m.photo_url && (
                      <image href={m.photo_url} x={CARD_W - 44} y="10" width="32" height="32"
                        preserveAspectRatio="xMidYMid slice" rx="16" />
                    )}
                  </g>
                </g>
              )
            })}
          </g>
        </svg>
        <div className="tree-hint">
          {focusMode
            ? '上方为父辈/祖辈直系 · 下方为全部子孙 · 点击任一成员可改以他为当代 · 返回全谱看整体'
            : '点击成员查看详情与「以他为当代」· 子女卡片标注父母姓名 · 女性支系止于子女'}
        </div>
      </div>
    </div>
  )
}
