import { useMemo, useRef, useState, useEffect } from 'react'
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react'
import type { Member, Marriage } from '../lib/types'
import { generationLabel, formatDate, formatBirthplace } from '../lib/format'

interface Props {
  members: Member[]
  marriages: Marriage[]
  onSelect: (member: Member) => void
  selectedId?: string
}

const NODE_W = 156
const NODE_H = 78
const GAP_X = 28
const GAP_Y = 96
const PAD_X = 60
const PAD_Y = 50
const CHINESE_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const orderLabel = (n: number) => CHINESE_NUM[n - 1] || String(n)

interface TreeNode {
  member: Member
  x: number
  y: number
  children: TreeNode[]
  spouses: Array<{ name: string; order: number }>
}

function buildTree(members: Member[], marriages: Marriage[]): { roots: TreeNode[]; width: number; height: number } {
  const byId = new Map(members.map((m) => [m.id, m]))
  const marriageById = new Map(marriages.map((m) => [m.id, m]))

  // 每位成员的多任配偶
  const spousesOf = new Map<string, Array<{ name: string; order: number }>>()
  for (const m of marriages) {
    const arr = spousesOf.get(m.person_id) || []
    arr.push({ name: m.spouse_name, order: m.order_index })
    spousesOf.set(m.person_id, arr)
  }
  for (const arr of spousesOf.values()) arr.sort((a, b) => a.order - b.order)

  // 子女归属：优先 marriage_id → 婚姻持有人；否则 father_id / mother_id
  const childrenMap = new Map<string, Member[]>()
  const parentOf = new Map<string, string>()
  for (const m of members) {
    let parent: string | null = null
    if (m.marriage_id && marriageById.has(m.marriage_id)) {
      parent = marriageById.get(m.marriage_id)!.person_id
    }
    if (!parent && m.father_id && byId.has(m.father_id)) parent = m.father_id
    if (!parent && m.mother_id && byId.has(m.mother_id)) parent = m.mother_id
    if (parent && parent !== m.id) {
      parentOf.set(m.id, parent)
      const arr = childrenMap.get(parent) || []
      arr.push(m)
      childrenMap.set(parent, arr)
    }
  }

  // 女性成员的子女不再继续展开其后代（族谱规则）
  function childrenAllowed(member: Member): boolean {
    return member.gender !== 'female'
  }

  const roots = members.filter((m) => !parentOf.has(m.id))
  let leaf = 0
  const nodes: TreeNode[] = []

  function place(member: Member, depth: number, expand: boolean): TreeNode {
    const allKids = (childrenMap.get(member.id) || []).slice().sort((a, b) => a.display_order - b.display_order)
    const kids = expand ? allKids : []
    const childNodes = kids.map((k) => place(k, depth + 1, true))
    let x: number
    if (childNodes.length === 0) {
      x = PAD_X + leaf * (NODE_W + GAP_X)
      leaf++
    } else {
      x = (childNodes[0].x + childNodes[childNodes.length - 1].x) / 2
    }
    const node: TreeNode = {
      member, x, y: PAD_Y + depth * (NODE_H + GAP_Y),
      children: childNodes, spouses: spousesOf.get(member.id) || [],
    }
    nodes.push(node)
    return node
  }

  const rootNodes = roots.map((r) => place(r, 0, childrenAllowed(r)))
  const width = Math.max(800, PAD_X * 2 + leaf * (NODE_W + GAP_X) - GAP_X)
  const maxDepth = nodes.reduce((mx, n) => Math.max(mx, n.y), 0)
  const height = Math.max(420, maxDepth + NODE_H + PAD_Y)
  return { roots: rootNodes, width, height }
}

function initials(name: string) {
  return name.replace(/\s/g, '').slice(-2)
}

function yearText(m: Member) {
  const bd = formatDate(m.birth_date, 'birth')
  const dd = formatDate(m.death_date, 'death')
  const b = bd && bd !== '不详' ? bd : ''
  const d = dd && dd !== '在世' && dd !== '不详' ? dd : ''
  return b ? `${b}${d ? ` – ${d}` : ''}` : ''
}

export default function FamilyTree({ members, marriages, onSelect, selectedId }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragging = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  const { roots, width, height } = useMemo(() => buildTree(members, marriages), [members, marriages])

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

  function renderNode(node: TreeNode, key: string) {
    const { member, x, y, spouses } = node
    const selected = selectedId === member.id
    return (
      <g key={key}>
        {node.children.map((c, i) => {
          const px = x + NODE_W / 2
          const cx = c.x + NODE_W / 2
          const py = y + NODE_H
          const cy = c.y
          const mid = (py + cy) / 2
          return (
            <path key={`e-${key}-${i}`}
              d={`M ${px} ${py} C ${px} ${mid}, ${cx} ${mid}, ${cx} ${cy}`}
              fill="none" stroke="#c9b99c" strokeWidth="1.8" />
          )
        })}
        <g className={`tree-node ${selected ? 'node-selected' : ''}`}
          transform={`translate(${x}, ${y})`}
          onClick={(e) => { e.stopPropagation(); onSelect(member) }}>
          <rect className="node-card" width={NODE_W} height={NODE_H} rx="8"
            fill="#fffdf8" stroke="#d9cbb3" strokeWidth="1.5" />
          <rect x="0" y="0" width="4" height={NODE_H} rx="2"
            fill={member.gender === 'female' ? '#b75656' : member.gender === 'other' ? '#7a5b9a' : '#28527a'} />
          {member.photo_url ? (
            <image href={member.photo_url} x="12" y="14" width="42" height="42" preserveAspectRatio="xMidYMid slice" clipPath="url(#avatarClip)" />
          ) : (
            <circle cx="33" cy="35" r="21" fill="#f0e6d2" stroke="#e5d6b7" />
          )}
          <text x="33" y="40" textAnchor="middle" fontSize="15" fontWeight="700" fill="#8b1e1e">{initials(member.name)}</text>
          <text x="64" y="30" fontSize="15" fontWeight="700" fill="#2b2018">{member.name}</text>
          <text x="64" y="48" fontSize="10.5" fill="#5c4a3a">
            {member.gender === 'male' ? '男' : member.gender === 'female' ? '女' : '其他'} · {generationLabel(member.generation)}
          </text>
          <text x="12" y="69" fontSize="10" fill="#8b7b66">{yearText(member) || formatBirthplace(member.birthplace) || ''}</text>
          {spouses.length > 0 && (
            <g transform={`translate(${NODE_W + 12}, 6)`}>
              {spouses.slice(0, 3).map((s, i) => (
                <g key={i} transform={`translate(0, ${i * 20})`}>
                  <rect width="118" height="18" rx="4" fill="#faf5e9" stroke="#e2d4b8" strokeWidth="1" />
                  <text x="6" y="12.5" fontSize="9.5" fill="#5c4a3a">第{orderLabel(s.order)}任 · {s.name}</text>
                </g>
              ))}
              {spouses.length > 3 && (
                <text x="6" y={3 * 20 + 12} fontSize="9" fill="#8b7b66">另 {spouses.length - 3} 任…</text>
              )}
            </g>
          )}
        </g>
        {node.children.map((c, i) => renderNode(c, `${key}-${i}`))}
      </g>
    )
  }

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
          共 {members.length} 位成员 · {marriages.length} 段婚姻 · 滚轮缩放 / 拖动平移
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
            <clipPath id="avatarClip"><circle cx="33" cy="35" r="21" /></clipPath>
          </defs>
          <g transform={`translate(${offset.x}, ${offset.y}) scale(${scale})`} style={{ transformOrigin: '0 0' }}>
            {roots.map((r, i) => renderNode(r, `r-${i}`))}
          </g>
        </svg>
        <div className="tree-hint">点击成员查看详情 · 拖拽移动画布 · 滚轮缩放 · 女性支系止于子女</div>
      </div>
    </div>
  )
}
