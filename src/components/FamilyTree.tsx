import { useEffect, useMemo, useRef, useState } from 'react'
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react'
import type { Member, Marriage } from '../lib/types'
import { generationLabel, parseGenerationNames } from '../lib/format'

interface Props {
  members: Member[]
  marriages: Marriage[]
  /** 族谱字辈排序，如「政|贤|圣|顺」；用于左侧分层标签 */
  generationNames?: string
  onSelect: (member: Member) => void
  selectedId?: string
}

const CARD_W = 148
const CARD_H = 82
const SPOUSE_W = 116
const COUPLE_GAP = 62
const ROW_H = 142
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

function buildLayout(members: Member[], marriages: Marriage[], generationNames?: string): Layout {
  const byId = new Map(members.map((m) => [m.id, m]))
  const marriageById = new Map(marriages.map((m) => [m.id, m]))

  // 夫妻关系：优先展示「已有成员关联」，同一对夫妻只保留一次，避免互相指向时重复出现。
  const spouseMap = new Map<string, SpouseView[]>()
  const consumedSpouse = new Map<string, string>()
  const seenPair = new Map<string, string>()
  const marriageAlias = new Map<string, string>()
  const orderedMarriages = [...marriages].sort((a, b) => a.order_index - b.order_index)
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
    const arr = spouseMap.get(mar.person_id) || []
    arr.push({
      key: mar.id,
      name: mar.spouse_name || (spouseId ? byId.get(spouseId)!.name : ''),
      memberId: spouseId,
      order: mar.order_index,
    })
    spouseMap.set(mar.person_id, arr)
  }

  // 已经被作为配偶展示的成员不再单独占据一行，避免同一人画两次。
  const units: Unit[] = members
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
  for (const child of members) {
    if (!unitById.has(child.id)) continue
    const fatherId = child.father_id && byId.has(child.father_id) ? child.father_id : null
    const motherId = child.mother_id && byId.has(child.mother_id) ? child.mother_id : null

    let marriage: Marriage | null = null
    if (child.marriage_id && marriageById.has(child.marriage_id)) {
      marriage = marriageById.get(child.marriage_id)!
    }
    if (!marriage && fatherId && motherId) {
      marriage = findMarriageByParents(marriages, byId, fatherId, motherId)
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

  // 左侧分层：字辈中配置了但尚无成员的代也保留空行，效果与手绘族谱一致。
  const generationSet = new Set<number>(members.map((m) => m.generation))
  const names = parseGenerationNames(generationNames)
  for (let i = 1; i <= names.length; i++) generationSet.add(i)
  const generations = [...generationSet].sort((a, b) => a - b)
  const rowOfGen = new Map(generations.map((g, i) => [g, i]))

  for (const unit of units) {
    const row = rowOfGen.get(unit.member.generation) ?? 0
    unit.y = TOP_PAD + row * ROW_H
  }

  const maxRight = units.reduce((mx, u) => Math.max(mx, u.x + u.width), MIN_X + 600)
  const width = maxRight + 60
  const height = TOP_PAD + generations.length * ROW_H + BOTTOM_PAD
  const parentLabelByChild = new Map(childEdges.map((e) => [e.to, e.parentLabel]))
  return { units, generations, childEdges, parentLabelByChild, width, height }
}

function genderShort(m: Member) {
  return m.gender === 'male' ? '男' : m.gender === 'female' ? '女' : '其他'
}

function laneLabel(g: number, generationNames?: string) {
  const name = parseGenerationNames(generationNames)[g - 1]
  if (name) return name.endsWith('字辈') ? name : `${name}字辈`
  return `第${g}代 · ${generationLabel(g)}`
}

export default function FamilyTree({ members, marriages, generationNames, onSelect, selectedId }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragging = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  const { units, generations, childEdges, parentLabelByChild, width, height } = useMemo(
    () => buildLayout(members, marriages, generationNames),
    [members, marriages, generationNames],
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
  }, [members.length])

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
          共 {members.length} 位成员 · 按字辈分层显示 · 滚轮缩放 / 拖动平移
        </span>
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
                    {laneLabel(g, generationNames)}
                  </text>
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
                        </g>
                      </g>
                    )
                  })}

                  <g className={`tree-node ${selected ? 'node-selected' : ''}`}
                    transform={`translate(${unit.x}, ${unit.y})`}
                    onClick={(e) => { e.stopPropagation(); onSelect(m) }}>
                    <rect className="node-card" width={CARD_W} height={CARD_H} rx="8"
                      fill="#fffdf8" stroke="#d9cbb3" strokeWidth="1.5" />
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
        <div className="tree-hint">点击成员查看详情 · 子女卡片标注父母姓名，连线颜色与父母对应 · 女性支系止于子女</div>
      </div>
    </div>
  )
}
