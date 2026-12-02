import { useMemo } from 'react'
import { AREA_DATA } from '../lib/areas'
import { parseBirthplace, encodeBirthplace } from '../lib/format'

interface Props {
  value: string
  onChange: (encoded: string) => void
  /** 字段标签，如「出生地」「配偶籍贯」 */
  label?: string
}

const PROVINCES = Object.keys(AREA_DATA)

/** 省 / 市 / 区县 三级联动选择器。直辖市形如 北京市 → 市辖区 → 东城区 */
export default function AreaSelect({ value, onChange, label }: Props) {
  const { province, city, district } = useMemo(() => parseBirthplace(value), [value])

  // 旧数据可能是纯文本（不在省列表中），放入「其他」选项以免丢失
  const provinceList = useMemo(
    () => province && !PROVINCES.includes(province) ? [province, ...PROVINCES] : PROVINCES,
    [province],
  )
  const cityList = province ? Object.keys(AREA_DATA[province] || {}) : []
  const districtList = province && city ? (AREA_DATA[province]?.[city] || []) : []

  function setProvince(p: string) {
    onChange(encodeBirthplace(p, '', ''))
  }
  function setCity(c: string) {
    onChange(encodeBirthplace(province, c, ''))
  }
  function setDistrict(d: string) {
    onChange(encodeBirthplace(province, city, d))
  }

  const selectCls = 'select'

  return (
    <div className="field">
      {label && <label className="label">{label}</label>}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <select className={selectCls} value={province} onChange={(e) => setProvince(e.target.value)} style={{ flex: '1 1 96px', minWidth: 0 }}>
          <option value="">— 省 —</option>
          {provinceList.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select className={selectCls} value={city} onChange={(e) => setCity(e.target.value)} disabled={!province} style={{ flex: '1 1 96px', minWidth: 0 }}>
          <option value="">— 市 —</option>
          {cityList.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className={selectCls} value={district} onChange={(e) => setDistrict(e.target.value)} disabled={!province || !city} style={{ flex: '1 1 96px', minWidth: 0 }}>
          <option value="">— 区县 —</option>
          {districtList.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
    </div>
  )
}
