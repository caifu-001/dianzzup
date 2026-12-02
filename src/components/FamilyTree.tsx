import { useMemo, useRef, useState, useEffect } from 'react'
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react'
import type { Member, Relationship } from '../lib/types'

interface Props {
  members: Member[]
  relationships: Relationship[]
  onSelect: (member: Member) => void
  selectedId?: string
}

const NODE_W = 156
const NODE_H = 78
const GAP_X = 28
const GAP_Y = 96
const PAD_X = 60
const PAD_Y = 50

interface TreeNode {
  member: Member
  x: number
  y: number
  children: TreeNode[]
  spouse?: Member
}

function buildTree(members: Member[], relationships: Relationship[]): { roots: TreeNode[]; width: number; height: number } {
  const byId = new Map(members.map((m) => [m.id, m]))
  const spouseMap = new Map<string, string>()
  for (const r of relationships) {
    if (r.type !== 'spouse') continue
    spouseMap.set(r.person_a, r.person_b)
    spouseMap.set(r.person_b, r.person_a)
  }

  const childrenMap = new Map<string, Member[]>()
  const parentOf = new Map<string, string>()
  for (const m of members) {
    const parent = m.father_id && byId.has(m.father_id)
      ? m.father_id
      : m.mother_id && byId.has(m.mother_id) ? m.mother_id : null
    if (parent) {
      parentOf.set(m.id, parent)
      const arr = childrenMap.get(parent) || []
      arr.push(m)
      childrenMap.set(parent, arr)
    }
  }

  const roots = members.filter((m) => !parentOf.has(m.id))
  let leaf = 0
  const nodes: TreeNode[] = []

  function place(member: Member, depth: number): TreeNode {
    const kids = (childrenMap.get(member.id) || []).slice().sort((a, b) => a.display_order - b.display_order)
    const childNodes = kids.map((k) => place(k, depth + 1))
    let x: number
    if (childNodes.length === 0) {
      x = PAD_X + leaf * (NODE_W + GAP_X)
      leaf++
    } else {
      x = (childNodes[0].x + childNodes[childNodes.length - 1].x) / 2
    }
    const spouseId = spouseMap.get(member.id)
    const spouse = spouseId ? byId.get(spouseId) : undefined
    const node: TreeNode = { member, x, y: PAD_Y + depth * (NODE_H + GAP_Y), children: childNodes, spouse }
    nodes.push(node)
    return node
  }

  const rootNodes = roots.map((r) => place(r, 0))
  const width = Math.max(800, PAD_X * 2 + leaf * (NODE_W + GAP_X) - GAP_X)
  const maxDepth = nodes.reduce((mx, n) => Math.max(mx, n.children.length ? n.y + (NODE_H + GAP_Y) : n.y), 0)
  const height = Math.max(420, maxDepth + NODE_H + PAD_Y)
  return { roots: rootNodes, width, height }
}

function initials(name: string) {
  return name.replace(/\s/g, '').slice(-2)
}

function yearText(m: Member) {
  const b = m.birth_date ? m.birth_date.slice(0, 4) : ''
  const d = m.death_date ? m.death_date.slice(0, 4) : (m.is_deceased ? '?' : '')
  return b ? `${b}${d ? ` – ${d}` : ''}` : ''
}

export default function FamilyTree({ members, relationships, onSelect, selectedId }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragging = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  const { roots, width, height } = useMemo(() => buildTree(members, relationships), [members, relationships])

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
    const { member, x, y, spouse } = node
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
            <path
              key={`e-${key}-${i}`}
              d={`M ${px} ${py} C ${px} ${mid}, ${cx} ${mid}, ${cx} ${cy}`}
              fill="none" stroke="#c9b99c" strokeWidth="1.8"
            />
          )
        })}
        <g
          className={`tree-node ${selected ? 'node-selected' : ''}`}
          transform={`translate(${x}, ${y})`}
          onClick={(e) => { e.stopPropagation(); onSelect(member) }}
        >
          <rect className="node-card" width={NODE_W} height={NODE_H} rx="8"
            fill="#fffdf8" stroke="#d9cbb3" strokeWidth="1.5" />
          <rect x="0" y="0" width="4" height={NODE_H} rx="2"
            fill={member.gender === 'female' ? '#b75656' : member.gender === 'other' ? '#7a5b9a' : '#28527a'} />
          {member.photo_url ? (
            <image href={member.photo_url} x="12" y="14" width="42" height="42" preserveAspectRatio="xMidYMid slice" clipPath="url(#avatarClip)" />
          ) : (
            <circle cx="33" cy="35" r="21" fill="#f0e6d2" stroke="#e5d6b7" />
          )}
          <text x="33" y="40" textAnchor="middle" fontSize="15" fontWeight="700" fill="#8b1e1e">
            {initials(member.name)}
          </text>
          <text x="64" y="30" fontSize="15" fontWeight="700" fill="#2b2018">{member.name}</text>
          <text x="64" y="48" fontSize="10.5" fill="#5c4a3a">
            {member.gender === 'male' ? '男' : member.gender === 'female' ? '女' : '其他'} · 第{member.generation}代
          </text>
          <text x="12" y="69" fontSize="10" fill="#8b7b66">{yearText(member) || member.birthplace || ''}</text>
          {spouse && (
            <g transform={`translate(${NODE_W + 12}, 12)`}>
              <rect width="118" height="54" rx="6" fill="#faf5e9" stroke="#e2d4b8" strokeWidth="1.2" />
              <text x="10" y="22" fontSize="12" fontWeight="600" fill="#5c4a3a">配偶 · {spouse.name}</text>
              <text x="10" y="40" fontSize="9.5" fill="#8b7b66">{yearText(spouse)}</text>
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
          共 {members.length} 位成员 · {relationships.filter((r) => r.type === 'spouse').length} 段婚姻 · 滚轮缩放 / 拖动平移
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
        onPointerCancel={onPointerUp}
      >
        <svg ref={svgRef} width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMin meet">
          <defs>
            <clipPath id="avatarClip"><circle cx="33" cy="35" r="21" /></clipPath>
          </defs>
          <g transform={`translate(${offset.x}, ${offset.y}) scale(${scale})`} style={{ transformOrigin: '0 0' }}>
            {roots.map((r, i) => renderNode(r, `r-${i}`))}
          </g>
        </svg>
        <div className="tree-hint">点击成员查看详情 · 拖拽移动画布 · 滚轮缩放</div>
      </div>
    </div>
  )
}
