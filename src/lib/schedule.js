export const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

export const DEFAULT_PERIODS = Object.freeze([
  { key: 'day', label: '日间', short: '日', start: '09:00', end: '17:00', tone: 'day' },
  { key: 'evening', label: '傍晚', short: '晚', start: '17:30', end: '21:00', tone: 'evening' },
  { key: 'night', label: '夜间', short: '夜', start: '21:00', end: '22:30', tone: 'night' },
])

export const STATUSES = ['已确认', '待确认']

const STORAGE_KEY = 'weekly-plan:v1'
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const SLOT_KEY_RE = /^[0-6]\|(day|evening|night)$/

export const pad2 = (n) => String(n).padStart(2, '0')

export function toISO(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function fromISO(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function startOfWeek(input = new Date()) {
  const date = new Date(input.getFullYear(), input.getMonth(), input.getDate())
  const offset = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - offset)
  return date
}

export function addDays(date, days) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  next.setDate(next.getDate() + days)
  return next
}

export function weekdayLabel(date) {
  return WEEKDAY_LABELS[(date.getDay() + 6) % 7]
}

export function formatMonthDay(date) {
  return `${pad2(date.getMonth() + 1)}月${pad2(date.getDate())}日`
}

export function formatWeekRange(start) {
  return `${formatMonthDay(start)} – ${formatMonthDay(addDays(start, 6))}`
}

export function formatDayLabel(date) {
  return `${weekdayLabel(date)} ${formatMonthDay(date)}`
}

export function slotKey(dayIndex, periodKey) {
  return `${dayIndex}|${periodKey}`
}

export function clonePeriods(periods = DEFAULT_PERIODS) {
  return periods.map((period) => ({ ...period }))
}

export function defaultSchedule() {
  const schedule = {}
  for (let day = 0; day < 5; day += 1) {
    schedule[slotKey(day, 'day')] = { name: '餐饮服务', note: '普通班', status: '已确认' }
    schedule[slotKey(day, 'evening')] = { name: '前台收银', note: 'Lv.3', status: '已确认' }
  }
  return schedule
}

export function isValidTime(value) {
  return typeof value === 'string' && TIME_RE.test(value)
}

function sanitizeItem(item) {
  if (!item || typeof item.name !== 'string' || item.name.trim() === '') return null
  const note = typeof item.note === 'string' ? item.note.trim().slice(0, 20) : ''
  return {
    name: item.name.trim().slice(0, 20),
    note,
    status: STATUSES.includes(item.status) ? item.status : STATUSES[0],
  }
}

function sanitizePeriods(value) {
  if (!Array.isArray(value) || value.length !== DEFAULT_PERIODS.length) return null
  const result = []
  for (const fallback of DEFAULT_PERIODS) {
    const candidate = value.find((period) => period && period.key === fallback.key)
    if (
      !candidate ||
      !isValidTime(candidate.start) ||
      !isValidTime(candidate.end) ||
      candidate.start >= candidate.end
    ) {
      return null
    }
    result.push({ ...fallback, start: candidate.start, end: candidate.end })
  }
  return result
}

export function loadState() {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    const periods = sanitizePeriods(data?.periods) ?? clonePeriods()
    const schedule = {}
    if (data?.schedule && typeof data.schedule === 'object') {
      for (const [key, item] of Object.entries(data.schedule)) {
        if (!SLOT_KEY_RE.test(key)) continue
        const clean = sanitizeItem(item)
        if (clean) schedule[key] = clean
      }
    }
    return {
      periods,
      schedule,
      savedAt: Number(data?.savedAt) || 0,
    }
  } catch {
    return null
  }
}

export function saveState({ periods, schedule, savedAt: stamp }) {
  if (typeof window === 'undefined') return 0
  const savedAt = Number(stamp) || Date.now()
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, savedAt, periods, schedule }),
    )
  } catch {
    /* Storage can be unavailable (private mode, quota); the page keeps working in memory. */
  }
  return savedAt
}
