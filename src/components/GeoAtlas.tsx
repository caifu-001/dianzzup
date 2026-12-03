import { useMemo, useState } from 'react'
import { Search, MapPin, ChevronRight, Users, X, Navigation, RotateCcw } from 'lucide-react'
import type { Member, Marriage } from '../lib/types'
import { parseBirthplace, generationLabel, generationNameAt } from '../lib/format'
import { AREA_DATA } from '../lib/areas'

interface Props {
  members: Member[]
  marriages: Marriage[]
  generationNames?: string
  onSelect: (member: Member) => void
}

interface RegionNode {
  key: string
  name: string
  members: Member[]
  children: RegionNode[]
  count: number
}

const PROVINCE_ALIAS: Record<string, string> = {
  北京: '北京市', 天津: '天津市', 上海: '上海市', 重庆: '重庆市',
  香港: '香港特别行政区', 澳门: '澳门特别行政区', 台湾: '台湾省',
  河北: '河北省', 河南: '河南省', 山西: '山西省', 山东: '山东省',
  辽宁: '辽宁省', 吉林: '吉林省', 黑龙江: '黑龙江省', 内蒙古: '内蒙古自治区',
  江苏: '江苏省', 浙江: '浙江省', 安徽: '安徽省', 福建: '福建省',
  江西: '江西省', 湖北: '湖北省', 湖南: '湖南省', 广东: '广东省',
  广西: '广西壮族自治区', 海南: '海南省', 四川: '四川省', 贵州: '贵州省',
  云南: '云南省', 西藏: '西藏自治区', 陕西: '陕西省', 甘肃: '甘肃省',
  青海: '青海省', 宁夏: '宁夏回族自治区', 新疆: '新疆维吾尔自治区',
}

function normalizeProvince(raw: string): string {
  const value = raw.trim()
  if (!value) return '未填写籍贯'
  if (PROVINCE_ALIAS[value]) return PROVINCE_ALIAS[value]
  const known = Object.keys(AREA_DATA)
  const hit = known.find((k) => value.startsWith(k) || k.startsWith(value))
  return hit || value
}

function makeNode(key: string, name: string): RegionNode {
  return { key, name, members: [], children: [], count: 0 }
}

function childOf(node: RegionNode, name: string): RegionNode {
  let child = node.children.find((c) => c.name === name)
  if (!child) {
    child = makeNode(`${node.key}/${name}`, name)
    node.children.push(child)
  }
  return child
}

function finishCount(node: RegionNode): number {
  node.count = node.members.length + node.children.reduce((sum, c) => sum + finishCount(c), 0)
  return node.count
}

/** 成员在当前层级下的简短地区标注（省略冗余的「市辖区」与已选上级） */
function placeHint(m: Member): string {
  const p = parseBirthplace(m.birthplace)
  const district = [p.city !== '市辖区' ? p.city : '', p.district].filter(Boolean).join(' ')
  return district || (p.province ? `${p.province}（本级）` : '')
}

function relationHint(m: Member, members: Member[], marriages: Marriage[]): string {
  const byId = new Map(members.map((x) => [x.id, x]))
  const parts: string[] = []
  const father = m.father_id ? byId.get(m.father_id) : null
  const mother = m.mother_id ? byId.get(m.mother_id) : null
  if (father) parts.push(`父：${father.name}`)
  if (mother) parts.push(`母：${mother.name}`)
  const spouseNames = marriages
    .filter((g) => (g.person_id === m.id && g.spouse_member_id) || g.spouse_member_id === m.id)
    .map((g) => byId.get(g.spouse_member_id!)?.name || g.spouse_name)
    .filter(Boolean)
  if (spouseNames.length) parts.push(`配偶：${spouseNames.join('、')}`)
  return parts.join(' · ')
}

export default function GeoAtlas({ members, marriages, generationNames, onSelect }: Props) {
  const [path, setPath] = useState<string[]>([])
  const [query, setQuery] = useState('')

  const { roots, unknown } = useMemo(() => {
    const rootMap = new Map<string, RegionNode>()
    const noPlace: Member[] = []
    for (const m of members) {
      const { province, city, district } = parseBirthplace(m.birthplace)
      if (!province) { noPlace.push(m); continue }
      const p = normalizeProvince(province)
      let pNode = rootMap.get(p)
      if (!pNode) { pNode = makeNode(`root/${p}`, p); rootMap.set(p, pNode) }
      if (!city) { pNode.members.push(m); continue }
      const cNode = childOf(pNode, city)
      if (!district) { cNode.members.push(m); continue }
      childOf(cNode, district).members.push(m)
    }
    const list = [...rootMap.values()]
    list.forEach(finishCount)
    list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
    return { roots: list, unknown: noPlace }
  }, [members])

  const totalWithPlace = members.length - unknown.length
  const coveredCities = useMemo(() => {
    const set = new Set<string>()
    const walk = (n: RegionNode) => {
      for (const c of n.children) { set.add(`${n.name}|${c.name}`); walk(c) }
    }
    roots.forEach(walk)
    return set.size
  }, [roots])

  const currentNodes = useMemo(() => {
    let level = roots
    for (const name of path) {
      const node = level.find((n) => n.name === name)
      if (!node) return roots
      level = node.children
    }
    return level
  }, [roots, path])

  const currentMembers = useMemo(() => {
    if (!path.length) return []
    let node: RegionNode | undefined = roots.find((n) => n.name === path[0])
    for (let i = 1; i < path.length && node; i++) node = node.children.find((c) => c.name === path[i])
    if (!node) return []
    // 汇总本级及所有下级地区的成员，避免「省/市」层级只看到直接登记的少数人
    const collect = (n: RegionNode): Member[] => {
      const list = [...n.members]
      for (const child of n.children) list.push(...collect(child))
      return list
    }
    return collect(node)
  }, [roots, path])

  const maxCount = Math.max(1, ...currentNodes.map((n) => n.count))

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    const regionHits: Array<{ node: RegionNode; crumbs: string[] }> = []
    const walk = (node: RegionNode, crumbs: string[]) => {
      const next = [...crumbs, node.name]
      if (node.name.toLowerCase().includes(q)) regionHits.push({ node, crumbs: next })
      node.children.forEach((c) => walk(c, next))
    }
    roots.forEach((r) => walk(r, []))

    const memberHits = members.filter((m) => {
      const place = parseBirthplace(m.birthplace)
      const hay = [m.name, m.id_card || '', m.occupation || '', place.province, place.city, place.district].join(' ').toLowerCase()
      return hay.includes(q)
    })
    return { regionHits, memberHits }
  }, [query, members, roots])

  function openRegion(crumbs: string[]) { setPath(crumbs); setQuery('') }

  return (
    <div className="geo-atlas">
      <div className="geo-head">
        <div>
          <h3><MapPin size={17} style={{ verticalAlign: -3, marginRight: 6 }} />地域图谱</h3>
          <div className="geo-sub">按省 / 市 / 区县查看家族分布，点击地区逐级下钻，点击成员查看其血脉关系</div>
        </div>
        <div className="geo-stats">
          <span><b>{roots.length}</b> 省级地区</span>
          <span><b>{coveredCities}</b> 市级地区</span>
          <span><b>{totalWithPlace}</b> 位已定位成员</span>
        </div>
      </div>

      <div className="geo-search">
        <Search size={17} />
        <input
          className="input"
          placeholder="搜索地区或成员姓名，如：重庆、忠县、殷圣林…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && <button className="btn btn-ghost btn-sm" onClick={() => setQuery('')}><X size={14} /></button>}
      </div>

      {searchResults ? (
        <div className="geo-results">
          {searchResults.regionHits.length === 0 && searchResults.memberHits.length === 0 && (
            <div className="tree-empty" style={{ height: 200 }}><div style={{ fontSize: 34 }}>🔍</div><div>没有找到匹配的地区或成员</div></div>
          )}
          {searchResults.regionHits.length > 0 && (
            <div className="geo-section">
              <div className="geo-section-title">匹配的地区（{searchResults.regionHits.length}）</div>
              <div className="geo-hits">
                {searchResults.regionHits.map(({ node, crumbs }) => (
                  <button key={node.key} className="geo-hit" onClick={() => openRegion(crumbs)}>
                    <MapPin size={14} />
                    <span>{crumbs.join(' › ')}</span>
                    <b>{node.count} 人</b>
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {searchResults.memberHits.length > 0 && (
            <div className="geo-section">
              <div className="geo-section-title">匹配的成员（{searchResults.memberHits.length}）</div>
              <div className="geo-member-list">
                {searchResults.memberHits.map((m) => {
                  const p = parseBirthplace(m.birthplace)
                  return (
                    <button key={m.id} className="geo-member" onClick={() => onSelect(m)}>
                      <span className={`geo-dot ${m.gender === 'female' ? 'female' : m.gender === 'male' ? 'male' : ''}`} />
                      <span className="geo-member-main">
                        <b>{m.name}</b>
                        <small>{generationLabel(m.generation)}{generationNameAt(generationNames, m.generation) ? ` · ${generationNameAt(generationNames, m.generation)}` : ''}</small>
                      </span>
                      <span className="geo-member-place">{[p.province, p.city !== '市辖区' ? p.city : '', p.district].filter(Boolean).join(' ')}</span>
                      <ChevronRight size={14} />
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="geo-crumbs">
            <button className={path.length === 0 ? 'active' : ''} onClick={() => setPath([])}><Navigation size={13} /> 全国总览</button>
            {path.map((name, i) => (
              <span key={`${name}-${i}`} className="geo-crumb">
                <ChevronRight size={13} />
                <button className={i === path.length - 1 ? 'active' : ''} onClick={() => setPath(path.slice(0, i + 1))}>{name}</button>
              </span>
            ))}
            {path.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setPath([])}><RotateCcw size={12} /> 复位</button>}
          </div>

          {currentNodes.length === 0 ? (
            <div className="tree-empty" style={{ height: 220 }}><div style={{ fontSize: 36 }}>🗺️</div><div>该地区暂无更细划分，可在下方查看成员</div></div>
          ) : (
            <div className="geo-grid">
              {currentNodes.map((node) => {
                const intensity = node.count / maxCount
                return (
                  <button
                    key={node.key}
                    className="geo-tile"
                    style={{ borderColor: `rgba(139,30,30,${0.2 + intensity * 0.6})`, background: `linear-gradient(135deg, rgba(255,253,248,1) 0%, rgba(201,162,39,${0.04 + intensity * 0.22}) 100%)` }}
                    onClick={() => { setPath([...path, node.name]); setQuery('') }}
                  >
                    <span className="geo-tile-name">{node.name}</span>
                    <span className="geo-tile-count" style={{ color: `rgba(139,30,30,${0.65 + intensity * 0.35})` }}>{node.count}</span>
                    <span className="geo-tile-bar"><i style={{ width: `${Math.max(8, intensity * 100)}%` }} /></span>
                    <span className="geo-tile-sub">{node.children.length ? `${node.children.length} 个下级地区` : '点击查看成员'}</span>
                  </button>
                )
              })}
            </div>
          )}

          {(path.length > 0 || unknown.length > 0) && (
            <div className="geo-section" style={{ marginTop: 18 }}>
              {path.length > 0 && (
                <>
                  <div className="geo-section-title">
                    <Users size={14} style={{ verticalAlign: -2, marginRight: 5 }} />
                    {path.join(' · ')} 的成员（{currentMembers.length}）
                    {path.length > 0 && <span style={{ fontWeight: 400, fontSize: 11, color: '#9c8c76', marginLeft: 8 }}>含下级地区</span>}
                  </div>
                  {currentMembers.length === 0
                    ? <div className="geo-empty-inline">该地区暂无成员。</div>
                    : (
                      <div className="geo-member-list">
                        {currentMembers.map((m) => (
                          <button key={m.id} className="geo-member" onClick={() => onSelect(m)}>
                            <span className={`geo-dot ${m.gender === 'female' ? 'female' : m.gender === 'male' ? 'male' : ''}`} />
                            <span className="geo-member-main">
                              <b>{m.name}</b>
                              <small>{generationLabel(m.generation)}{relationHint(m, members, marriages) ? ` · ${relationHint(m, members, marriages)}` : ''}</small>
                            </span>
                            <span className="geo-member-place">{placeHint(m)}</span>
                            <ChevronRight size={14} />
                          </button>
                        ))}
                      </div>
                    )}
                </>
              )}
              {path.length === 0 && unknown.length > 0 && (
                <>
                  <div className="geo-section-title">未填写籍贯（{unknown.length}）</div>
                  <div className="geo-member-list">
                    {unknown.map((m) => (
                      <button key={m.id} className="geo-member" onClick={() => onSelect(m)}>
                        <span className={`geo-dot ${m.gender === 'female' ? 'female' : m.gender === 'male' ? 'male' : ''}`} />
                        <span className="geo-member-main"><b>{m.name}</b><small>{generationLabel(m.generation)} · 未填写籍贯</small></span>
                        <ChevronRight size={14} />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
