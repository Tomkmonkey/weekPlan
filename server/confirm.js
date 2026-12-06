import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { normalizeAppUrl } from './store.js'

const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data')
const SECRET_FILE = path.join(DATA_DIR, 'confirm-secret')
const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const PERIOD_KEYS = ['day', 'evening', 'night']
const TOKEN_LENGTH = 32

let cachedSecret = ''

function pad2(value) {
  return String(value).padStart(2, '0')
}

/**
 * 确认链接的签名密钥：优先环境变量，其次数据目录里的随机密钥（首次自动生成）。
 */
function secret() {
  if (cachedSecret) return cachedSecret
  const fromEnv = (process.env.CONFIRM_SECRET || '').trim()
  if (fromEnv) {
    cachedSecret = fromEnv
    return cachedSecret
  }
  try {
    const saved = fs.readFileSync(SECRET_FILE, 'utf8').trim()
    if (saved) {
      cachedSecret = saved
      return cachedSecret
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn(`[confirm] 读取确认密钥失败：${error.message}`)
    }
  }
  const created = crypto.randomBytes(32).toString('hex')
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(SECRET_FILE, `${created}\n`, { mode: 0o600 })
  } catch (error) {
    // 只写内存也能用，只是服务重启后旧邮件里的链接会失效。
    console.warn(`[confirm] 保存确认密钥失败：${error.message}`)
  }
  cachedSecret = created
  return cachedSecret
}

export function confirmToken(slotKey) {
  return crypto
    .createHmac('sha256', secret())
    .update(String(slotKey))
    .digest('base64url')
    .slice(0, TOKEN_LENGTH)
}

export function isValidConfirmToken(slotKey, token) {
  if (typeof slotKey !== 'string' || !isValidSlotKey(slotKey)) return false
  if (typeof token !== 'string' || token.length !== TOKEN_LENGTH) return false
  const expected = confirmToken(slotKey)
  const actual = Buffer.from(token)
  const target = Buffer.from(expected)
  return actual.length === target.length && crypto.timingSafeEqual(actual, target)
}

function isValidSlotKey(slotKey) {
  const [date, periodKey] = slotKey.split('|')
  if (!PERIOD_KEYS.includes(periodKey)) return false
  const match = DATE_RE.exec(date || '')
  if (!match) return false
  const [, year, month, day] = match
  const parsed = new Date(Number(year), Number(month) - 1, Number(day))
  return (
    parsed.getFullYear() === Number(year) &&
    parsed.getMonth() === Number(month) - 1 &&
    parsed.getDate() === Number(day)
  )
}

export function parseSlotKey(slotKey) {
  if (typeof slotKey !== 'string' || !isValidSlotKey(slotKey)) return null
  const [date, periodKey] = slotKey.split('|')
  const [year, month, day] = date.split('-').map(Number)
  return {
    date: new Date(year, month - 1, day),
    periodKey,
    dateKey: date,
  }
}

export function formatDateLabel(date) {
  return `${pad2(date.getMonth() + 1)}月${pad2(date.getDate())}日 ${WEEKDAY_LABELS[(date.getDay() + 6) % 7]}`
}

/**
 * 提醒邮件里的确认链接，缺少网页地址时返回空字符串。
 */
export function confirmLink(appUrl, slotKey) {
  const base = normalizeAppUrl(appUrl)
  if (!base || !isValidSlotKey(slotKey)) return ''
  const query = `slot=${encodeURIComponent(slotKey)}&token=${confirmToken(slotKey)}`
  return `${base}/api/confirm?${query}`
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function detailRow(label, value) {
  return `<tr>
    <td style="padding:9px 0;border-bottom:1px solid #edf1f8;color:#8792a4;font-size:12px;width:64px;vertical-align:top;">${label}</td>
    <td style="padding:9px 0;border-bottom:1px solid #edf1f8;color:#28364d;font-size:13px;vertical-align:top;">${value}</td>
  </tr>`
}

/**
 * 确认页：表单（form）、成功（done）、异常（error）三种状态。
 */
export function renderConfirmPage({
  kind = 'error',
  heading,
  message,
  details = [],
  slotKey = '',
  token = '',
  appUrl = '',
}) {
  const form =
    kind === 'form'
      ? `<form method="post" action="/api/confirm" style="margin:18px 0 0;">
          <input type="hidden" name="slot" value="${escapeHtml(slotKey)}" />
          <input type="hidden" name="token" value="${escapeHtml(token)}" />
          <button type="submit" style="display:block;width:100%;padding:12px 20px;border:0;border-radius:10px;background:#315eaa;color:#ffffff;font-size:14px;font-weight:600;font-family:'PingFang SC','Microsoft YaHei',sans-serif;cursor:pointer;">确认这个安排</button>
        </form>`
      : ''

  const rows = details.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #edf1f8;">${details
        .map(([label, value]) => detailRow(escapeHtml(label), escapeHtml(value)))
        .join('')}</table>`
    : ''

  const appLink = normalizeAppUrl(appUrl)
    ? `<p style="margin:18px 0 0;font-size:12px;color:#8792a4;font-family:'PingFang SC','Microsoft YaHei',sans-serif;"><a href="${escapeHtml(
        normalizeAppUrl(appUrl),
      )}" style="color:#315eaa;text-decoration:none;">打开「我的每周安排」</a></p>`
    : ''

  const accent =
    kind === 'done' ? { color: '#1f6b3a', text: '已确认' } : kind === 'form' ? { color: '#315eaa', text: '安排确认' } : { color: '#a8453b', text: '无法确认' }

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(heading)}</title>
  </head>
  <body style="margin:0;padding:0;background:#edf1f9;-webkit-font-smoothing:antialiased;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#edf1f9;">
      <tr>
        <td align="center" style="padding:36px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:18px;border:1px solid #e5ebf5;overflow:hidden;box-shadow:0 20px 50px -34px rgba(38,61,96,.5);">
            <tr>
              <td style="padding:22px 26px 0;">
                <p style="margin:0;font-size:12px;font-weight:600;letter-spacing:.06em;color:${accent.color};font-family:'PingFang SC','Microsoft YaHei',sans-serif;">${accent.text}</p>
                <h1 style="margin:8px 0 10px;font-size:21px;line-height:1.35;color:#17243a;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">${escapeHtml(heading)}</h1>
                <p style="margin:0 0 16px;font-size:13px;line-height:1.7;color:#5d6a80;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">${escapeHtml(message)}</p>
                ${rows}
                ${form}
                ${appLink}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 26px 22px;">
                <p style="margin:0;font-size:11px;line-height:1.6;color:#8a95a6;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">由「我的每周安排」处理，确认后网页里的状态会同步更新。</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}
