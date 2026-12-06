import fs from 'node:fs'
import path from 'node:path'

const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data')
const STATE_FILE = path.join(DATA_DIR, 'state.json')
const REMINDER_FILE = path.join(DATA_DIR, 'reminder.json')
const SENT_FILE = path.join(DATA_DIR, 'sent-reminders.json')

export const STATUSES = ['已确认', '待确认']

// 新建安排默认「待确认」，由提醒邮件中的确认按钮改成「已确认」。
export const DEFAULT_STATUS = '待确认'

const DEFAULT_PERIODS = [
  { key: 'day', label: '日间', short: '日', start: '09:00', end: '17:00', tone: 'day' },
  { key: 'evening', label: '傍晚', short: '晚', start: '17:30', end: '21:00', tone: 'evening' },
  { key: 'night', label: '夜间', short: '夜', start: '21:00', end: '22:30', tone: 'night' },
]

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const SLOT_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})\|(day|evening|night)$/
const LEGACY_SLOT_KEY_RE = /^([0-6])\|(day|evening|night)$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export class ValidationError extends Error {}

function pad2(value) {
  return String(value).padStart(2, '0')
}

function dateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function startOfWeek(input = new Date()) {
  const date = new Date(input.getFullYear(), input.getMonth(), input.getDate())
  const offset = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - offset)
  return date
}

function addDays(date, days) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  next.setDate(next.getDate() + days)
  return next
}

function isValidSlotKey(key) {
  const match = SLOT_KEY_RE.exec(key)
  if (!match) return false
  const [, year, month, day] = match
  const date = new Date(Number(year), Number(month) - 1, Number(day))
  return (
    date.getFullYear() === Number(year) &&
    date.getMonth() === Number(month) - 1 &&
    date.getDate() === Number(day)
  )
}

/**
 * 旧版本按「星期几|时段」保存，迁移到当前这一周的具体日期。
 */
function migrateLegacySchedule(schedule, now = new Date()) {
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) {
    return { schedule, changed: false }
  }
  const weekStart = startOfWeek(now)
  const result = {}
  let changed = false
  for (const [key, item] of Object.entries(schedule)) {
    const legacy = LEGACY_SLOT_KEY_RE.exec(key)
    if (legacy) {
      const date = addDays(weekStart, Number(legacy[1]))
      result[`${dateKey(date)}|${legacy[2]}`] = item
      changed = true
    } else {
      result[key] = item
    }
  }
  return { schedule: result, changed }
}

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
}

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8')
    return JSON.parse(raw)
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn(`[store] 无法读取 ${file}：${error.message}`)
    }
    return fallback
  }
}

function writeJson(file, value) {
  ensureDataDir()
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  fs.renameSync(tmp, file)
  try {
    fs.chmodSync(file, 0o600)
  } catch {
    /* 某些挂载文件系统不支持 chmod，保持可用即可。 */
  }
}

function isValidTime(value) {
  return typeof value === 'string' && TIME_RE.test(value)
}

function sanitizePeriods(input) {
  if (!Array.isArray(input) || input.length !== DEFAULT_PERIODS.length) {
    throw new ValidationError('时段设置格式不正确')
  }
  return DEFAULT_PERIODS.map((fallback) => {
    const candidate = input.find((period) => period && period.key === fallback.key)
    if (
      !candidate ||
      !isValidTime(candidate.start) ||
      !isValidTime(candidate.end) ||
      candidate.start >= candidate.end
    ) {
      throw new ValidationError(`「${fallback.label}」的时间无效，结束时间需要晚于开始时间`)
    }
    return { ...fallback, start: candidate.start, end: candidate.end }
  })
}

function sanitizeSchedule(input) {
  if (input == null) return {}
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('安排数据格式不正确')
  }
  const schedule = {}
  for (const [key, item] of Object.entries(input)) {
    if (!isValidSlotKey(key)) continue
    if (!item || typeof item.name !== 'string' || item.name.trim() === '') continue
    schedule[key] = {
      name: item.name.replace(/[\r\n]+/g, ' ').trim().slice(0, 20),
      note:
        typeof item.note === 'string'
          ? item.note.replace(/[\r\n]+/g, ' ').trim().slice(0, 20)
          : '',
      status: STATUSES.includes(item.status) ? item.status : DEFAULT_STATUS,
    }
  }
  return schedule
}

export function readState() {
  let saved = readJson(STATE_FILE, null)
  if (!saved) {
    return {
      initialised: false,
      updatedAt: 0,
      periods: DEFAULT_PERIODS.map((period) => ({ ...period })),
      schedule: {},
    }
  }

  const migration = migrateLegacySchedule(saved.schedule)
  if (migration.changed) {
    saved = { ...saved, schedule: migration.schedule, updatedAt: Date.now() }
    try {
      writeJson(STATE_FILE, saved)
    } catch (error) {
      console.warn(`[store] 旧数据迁移写入失败：${error.message}`)
    }
  }

  let periods
  try {
    periods = sanitizePeriods(saved.periods)
  } catch {
    periods = DEFAULT_PERIODS.map((period) => ({ ...period }))
  }
  let schedule = {}
  try {
    schedule = sanitizeSchedule(saved.schedule)
  } catch {
    schedule = {}
  }
  return {
    initialised: true,
    updatedAt: Number(saved.updatedAt) || 0,
    periods,
    schedule,
  }
}

export function saveState(input) {
  const periods = sanitizePeriods(input?.periods)
  const migrated = migrateLegacySchedule(input?.schedule)
  const schedule = sanitizeSchedule(migrated.schedule)
  const record = {
    version: 1,
    updatedAt: Date.now(),
    periods,
    schedule,
  }
  writeJson(STATE_FILE, record)
  return { initialised: true, ...record }
}

/**
 * 把某个时段的状态改成「已确认」，用于提醒邮件里的确认按钮。
 */
export function confirmSlot(slotKey) {
  if (typeof slotKey !== 'string' || !isValidSlotKey(slotKey)) {
    return { ok: false, reason: 'invalid' }
  }
  const state = readState()
  const item = state.schedule?.[slotKey]
  if (!item) return { ok: false, reason: 'missing' }
  if (item.status === '已确认') return { ok: true, already: true, item }
  const confirmed = { ...item, status: '已确认' }
  saveState({ periods: state.periods, schedule: { ...state.schedule, [slotKey]: confirmed } })
  return { ok: true, already: false, item: confirmed }
}

function parseBool(value) {
  if (value === undefined) return null
  return !['false', '0', 'no', 'off'].includes(String(value).toLowerCase())
}

/**
 * 邮件里确认按钮需要绝对地址，只接受 http(s) 链接。
 */
export function normalizeAppUrl(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  if (!/^https?:\/\/[^\s]+$/i.test(raw)) return ''
  return raw.replace(/\/+$/, '')
}

function smtpFromEnv() {
  const port = Number.parseInt(process.env.SMTP_PORT || '465', 10) || 465
  const secureEnv = parseBool(process.env.SMTP_SECURE)
  return {
    host: process.env.SMTP_HOST || 'smtp.163.com',
    port,
    secure: secureEnv === null ? port === 465 : secureEnv,
  }
}

const ENV_MAIL = {
  get user() {
    return (process.env.MAIL_USER || '').trim()
  },
  get pass() {
    return process.env.MAIL_PASS || ''
  },
  get to() {
    return (process.env.MAIL_TO || '').trim()
  },
  get fromName() {
    return (process.env.MAIL_FROM_NAME || '').trim()
  },
}

function readStoredReminder() {
  const stored = readJson(REMINDER_FILE, {})
  return stored && typeof stored === 'object' ? stored : {}
}

/**
 * 服务端完整提醒配置（含授权码，仅服务端内部使用）。
 * 环境变量提供默认值；页面上保存过的设置优先。
 */
export function readReminderConfig() {
  const stored = readStoredReminder()
  const smtp = smtpFromEnv()
  const user = (typeof stored.user === 'string' && stored.user.trim()) || ENV_MAIL.user
  const pass = (typeof stored.pass === 'string' && stored.pass) || ENV_MAIL.pass
  const recipient =
    (typeof stored.recipient === 'string' && stored.recipient.trim()) || ENV_MAIL.to
  const fromName =
    (typeof stored.fromName === 'string' && stored.fromName.trim().slice(0, 40)) ||
    ENV_MAIL.fromName ||
    '我的每周安排'
  const envComplete = Boolean(ENV_MAIL.user && ENV_MAIL.pass && ENV_MAIL.to)
  const enabled =
    typeof stored.enabled === 'boolean' ? stored.enabled : envComplete
  const leadMinutes = Number.isInteger(stored.leadMinutes)
    ? Math.min(180, Math.max(0, stored.leadMinutes))
    : 30

  return {
    enabled,
    leadMinutes,
    recipient,
    user,
    pass,
    fromName,
    appUrl: normalizeAppUrl(process.env.APP_URL) || normalizeAppUrl(stored.appUrl),
    ...smtp,
    envConfigured: envComplete,
    configured: Boolean(enabled && user && pass && recipient),
  }
}

export function publicReminderConfig() {
  const config = readReminderConfig()
  return {
    enabled: config.enabled,
    leadMinutes: config.leadMinutes,
    recipient: config.recipient,
    user: config.user,
    fromName: config.fromName,
    appUrl: config.appUrl,
    host: config.host,
    port: config.port,
    secure: config.secure,
    hasPassword: Boolean(config.pass),
    envConfigured: config.envConfigured,
  }
}

export function parseRecipients(value) {
  if (typeof value !== 'string') return []
  return value
    .split(/[,;，；\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function validateEmailList(value, { required, label }) {
  const list = parseRecipients(value)
  if (required && list.length === 0) {
    throw new ValidationError(`请填写${label}`)
  }
  for (const address of list) {
    if (address.length > 254 || !EMAIL_RE.test(address)) {
      throw new ValidationError(`「${address}」不是有效的邮箱地址`)
    }
  }
  return list.join(', ')
}

function cleanText(value, maxLength, label) {
  if (typeof value !== 'string') return ''
  const clean = value.replace(/[\r\n]+/g, ' ').trim()
  if (clean.length > maxLength) {
    throw new ValidationError(`${label}不能超过 ${maxLength} 个字符`)
  }
  return clean
}

export function saveReminderConfig(payload = {}) {
  const next = { ...readStoredReminder() }

  if (payload.enabled !== undefined) {
    next.enabled = Boolean(payload.enabled)
  }

  if (payload.leadMinutes !== undefined) {
    const lead = Number(payload.leadMinutes)
    if (!Number.isInteger(lead) || lead < 0 || lead > 180) {
      throw new ValidationError('提前提醒时间需要是 0 – 180 之间的整数分钟')
    }
    next.leadMinutes = lead
  }

  if (payload.recipient !== undefined) {
    next.recipient = validateEmailList(payload.recipient, {
      required: false,
      label: '收件邮箱',
    })
  }

  if (payload.user !== undefined) {
    const user = cleanText(payload.user, 120, '发件邮箱')
    if (user && !EMAIL_RE.test(user)) {
      throw new ValidationError('发件邮箱格式不正确，请填写完整的 163 邮箱地址')
    }
    next.user = user
  }

  if (payload.fromName !== undefined) {
    next.fromName = cleanText(payload.fromName, 40, '发件人名称')
  }

  if (payload.appUrl !== undefined) {
    const raw = String(payload.appUrl ?? '').trim()
    if (raw && !normalizeAppUrl(raw)) {
      throw new ValidationError('网页访问地址需要以 http:// 或 https:// 开头')
    }
    next.appUrl = normalizeAppUrl(raw)
  }

  if (payload.clearPassword === true) {
    next.pass = ''
  } else if (typeof payload.password === 'string' && payload.password.trim() !== '') {
    if (payload.password.length > 200) {
      throw new ValidationError('客户端授权码过长')
    }
    next.pass = payload.password.trim()
  }

  const envComplete = Boolean(ENV_MAIL.user && ENV_MAIL.pass && ENV_MAIL.to)
  const effective = {
    enabled: typeof next.enabled === 'boolean' ? next.enabled : envComplete,
    recipient: (typeof next.recipient === 'string' ? next.recipient.trim() : '') || ENV_MAIL.to,
    user: (typeof next.user === 'string' ? next.user.trim() : '') || ENV_MAIL.user,
    pass: (typeof next.pass === 'string' && next.pass) || ENV_MAIL.pass,
  }

  if (effective.enabled) {
    const recipients = validateEmailList(effective.recipient, {
      required: true,
      label: '收件邮箱',
    })
    if (!effective.user) {
      throw new ValidationError('请填写发件 163 邮箱账号')
    }
    if (!effective.pass) {
      throw new ValidationError('请填写 163 邮箱的客户端授权码')
    }
    if (payload.recipient !== undefined) {
      next.recipient = recipients
    }
  }

  writeJson(REMINDER_FILE, next)

  return publicReminderConfig()
}

export function readSentLog() {
  const log = readJson(SENT_FILE, {})
  return log && typeof log === 'object' ? log : {}
}

export function writeSentLog(log) {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
  const pruned = {}
  for (const [key, entry] of Object.entries(log)) {
    const at = Number(entry?.at) || 0
    if (at >= cutoff) pruned[key] = entry
  }
  writeJson(SENT_FILE, pruned)
}

export { DEFAULT_PERIODS }
