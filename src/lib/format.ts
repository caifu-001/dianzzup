// 字段编码与展示格式化工具
// 地址：省|市|区县（兼容旧版纯文本）
// 日期：S:YYYY-MM-DD 阳历 / L:YYYY-MM-DD 农历 / U 不详 / A 在世（兼容旧版纯 YYYY-MM-DD）
// 辈分：generation 为绝对代次，以参考代映射为「祖上/子嗣 N 代」称谓

/** 辈分参考代：该代显示为「同辈」，往上为祖上，往下为子嗣 */
export const GEN_ANCHOR = 5
/** 下拉可选的代次范围 */
export const GEN_RANGE = Array.from({ length: 20 }, (_, i) => i + 1)

const CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

function cnNumber(n: number): string {
  if (n <= 10) return CN_NUM[n]
  if (n < 20) return '十' + CN_NUM[n - 10]
  const tens = Math.floor(n / 10)
  const ones = n % 10
  return CN_NUM[tens] + '十' + (ones ? CN_NUM[ones] : '')
}

/** 绝对代次 → 中文称谓（祖上N代 / 同辈 / 子嗣N代） */
export function generationLabel(gen: number): string {
  const d = gen - GEN_ANCHOR
  if (d === 0) return '同辈'
  if (d < 0) return `祖上${cnNumber(-d)}代`
  return `子嗣${cnNumber(d)}代`
}

/** 带代次提示的完整称谓 */
export function generationLabelFull(gen: number): string {
  return `${generationLabel(gen)}（第${gen}代）`
}

// ---------- 字辈 ----------

/** 字辈排序字符串 → 按代数组；支持 | / 空格 / 逗号 分隔 */
export function parseGenerationNames(v: string | null | undefined): string[] {
  return (v || '').split(/[|｜,，\s]+/).map((s) => s.trim()).filter(Boolean)
}

/** 取某代对应的字辈字；无则返回空 */
export function generationNameAt(v: string | null | undefined, gen: number): string {
  const names = parseGenerationNames(v)
  return names[gen - 1] || ''
}

/** 某代的字辈全称，如「政字辈」；无则返回空 */
export function generationNameLabel(v: string | null | undefined, gen: number): string {
  const name = generationNameAt(v, gen)
  if (!name) return ''
  return name.endsWith('字辈') ? name : `${name}字辈`
}

// ---------- 地址 ----------

/** 编码字符串 → { province, city, district }；旧版纯文本归入 province */
export function parseBirthplace(v: string | null | undefined): { province: string; city: string; district: string } {
  const raw = (v || '').trim()
  if (!raw) return { province: '', city: '', district: '' }
  if (raw.includes('|')) {
    const [province = '', city = '', district = ''] = raw.split('|')
    return { province, city, district }
  }
  return { province: raw, city: '', district: '' }
}

/** 三段 → 编码字符串 */
export function encodeBirthplace(province: string, city: string, district: string): string {
  return [province, city, district].filter(Boolean).join('|')
}

/** 编码 → 可展示文本；直辖市/特别行政区省略「市辖区」冗余层 */
export function formatBirthplace(v: string | null | undefined): string {
  const { province, city, district } = parseBirthplace(v)
  if (!province) return ''
  const parts: string[] = [province]
  if (city && city !== '市辖区') parts.push(city)
  if (district) parts.push(district)
  return parts.join(' ')
}

// ---------- 日期 ----------

export type DateType = 'solar' | 'lunar' | 'unknown' | 'alive' | 'empty'

export interface DateValue {
  type: DateType
  date: string // YYYY-MM-DD
}

/** 编码字符串 → 日期值 */
export function parseDateValue(v: string | null | undefined): DateValue {
  const raw = (v || '').trim()
  if (!raw) return { type: 'empty', date: '' }
  if (raw === 'U') return { type: 'unknown', date: '' }
  if (raw === 'A') return { type: 'alive', date: '' }
  if (raw.startsWith('L:')) return { type: 'lunar', date: raw.slice(2) }
  if (raw.startsWith('S:')) return { type: 'solar', date: raw.slice(2) }
  // 旧版纯日期视为阳历
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { type: 'solar', date: raw }
  return { type: 'empty', date: '' }
}

/** 日期值 → 编码字符串 */
export function encodeDateValue(v: DateValue): string | null {
  switch (v.type) {
    // 即使尚未填写具体日期，也保留类型前缀，这样 parse 能识别为阳历/农历并显示日期输入框
    case 'solar': return `S:${v.date}`
    case 'lunar': return `L:${v.date}`
    case 'unknown': return 'U'
    case 'alive': return 'A'
    case 'empty': return null
  }
}

/** 编码 → 可展示文本 */
export function formatDate(v: string | null | undefined, kind: 'birth' | 'death' = 'birth'): string {
  const { type, date } = parseDateValue(v)
  switch (type) {
    case 'solar': return date || '阳历不详'
    case 'lunar': return `农历 ${date || '不详'}`
    case 'unknown': return '不详'
    case 'alive': return '在世'
    case 'empty': return kind === 'death' ? '在世' : ''
  }
}

/** 从逝世日期编码推断是否在世 */
export function isAliveFromDate(v: string | null | undefined): boolean {
  const { type } = parseDateValue(v)
  return type === 'alive' || type === 'empty'
}

// ---------- 年龄 / 享年 ----------

interface DateParts { year: number; month: number | null; day: number | null; lunar: boolean }

/** 日期编码 → 年月日；仅阳历/农历且含年份时有效（兼容 S:1950 / 1950-05-01 等旧数据） */
function dateParts(v: string | null | undefined): DateParts | null {
  const { type, date } = parseDateValue(v)
  if (type !== 'solar' && type !== 'lunar') return null
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(date)
  if (!m) return null
  const year = Number(m[1])
  if (!Number.isFinite(year) || year < 1 || year > 2200) return null
  const month = m[2] ? Number(m[2]) : null
  const day = m[3] ? Number(m[3]) : null
  if (month !== null && (month < 1 || month > 12)) return null
  if (day !== null && (day < 1 || day > 31)) return null
  return { year, month, day, lunar: type === 'lunar' }
}

/**
 * 计算周岁/享年。
 * - 阳历且生日月日齐全：按生日是否已过精确计算
 * - 农历或仅有年份：按年份差粗算（农历与公历日期不可直接比较）
 * 返回 null 表示日期不详、无法计算。
 */
export function calcAge(
  birth: string | null | undefined,
  end: string | null | undefined = null,
): number | null {
  const b = dateParts(birth)
  if (!b) return null
  const e = end ? dateParts(end) : null
  if (end && !e) return null
  const ref = e || { year: new Date().getFullYear(), month: new Date().getMonth() + 1, day: new Date().getDate(), lunar: false }
  let age = ref.year - b.year
  // 仅当两端都是阳历且月日齐全时，按生日是否已过精算；否则按年份差粗算
  if (!b.lunar && !ref.lunar && b.month && b.day && ref.month && ref.day) {
    if (ref.month < b.month || (ref.month === b.month && ref.day < b.day)) age -= 1
  }
  return age >= 0 && age < 130 ? age : null
}

/** 年龄信息：在世仅「现年 X 岁」；已故同时给「在世 X 岁」（享年）与「现在 X 岁」（若在世至今） */
export function ageInfo(
  birth: string | null | undefined,
  death: string | null | undefined,
  isDeceased: boolean,
): { main: string; extra: string; deceased: boolean } {
  const deceased = isDeceased || !isAliveFromDate(death)
  const b = dateParts(birth)
  const e = deceased ? dateParts(death) : null
  const approx = !!b?.lunar || !!e?.lunar || !b?.month || !b?.day
  const prefix = approx ? '约' : ''
  if (!deceased) {
    const v = calcAge(birth, null)
    return { main: v === null ? '' : `现年${prefix} ${v} 岁`, extra: '', deceased: false }
  }
  const diedAge = calcAge(birth, death)
  const nowAge = calcAge(birth, null)
  return {
    main: diedAge === null ? '已故' : `在世${prefix} ${diedAge} 岁`,
    extra: nowAge === null ? '' : `现在${prefix} ${nowAge} 岁`,
    deceased: true,
  }
}

/** 单行年龄标签（兼容旧调用） */
export function ageLabel(
  birth: string | null | undefined,
  death: string | null | undefined,
  isDeceased: boolean,
): string {
  return ageInfo(birth, death, isDeceased).main
}
