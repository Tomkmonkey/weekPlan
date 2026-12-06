import nodemailer from 'nodemailer'
import { parseRecipients } from './store.js'
import { confirmLink } from './confirm.js'

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function pad2(value) {
  return String(value).padStart(2, '0')
}

function configError(message) {
  const error = new Error(message)
  error.statusCode = 400
  return error
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function formatDateLabel(date) {
  return `${pad2(date.getMonth() + 1)}月${pad2(date.getDate())}日 ${WEEKDAY_LABELS[(date.getDay() + 6) % 7]}`
}

export function assertMailConfig(config, { requireRecipient = true } = {}) {
  if (!config || !config.host) throw configError('SMTP 服务器未配置')
  if (!config.user) throw configError('请填写发件 163 邮箱账号')
  if (!EMAIL_RE.test(config.user)) throw configError('发件邮箱格式不正确')
  if (!config.pass) throw configError('请填写 163 邮箱的客户端授权码')
  const recipients = parseRecipients(config.recipient)
  if (requireRecipient && recipients.length === 0) {
    throw configError('请填写收件邮箱')
  }
  for (const address of recipients) {
    if (!EMAIL_RE.test(address)) {
      throw configError(`收件邮箱「${address}」格式不正确`)
    }
  }
  return recipients
}

function createTransport(config) {
  return nodemailer.createTransport({
    host: config.host,
    port: Number(config.port) || 465,
    secure: config.secure !== false,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    tls: { minVersion: 'TLSv1.2' },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 25000,
  })
}

function fromAddress(config) {
  return { name: config.fromName || '我的每周安排', address: config.user }
}

async function deliver(config, message) {
  const transport = createTransport(config)
  try {
    return await transport.sendMail(message)
  } finally {
    transport.close()
  }
}

function reminderParts(config, reminder) {
  const { item, period, start, minutesLeft } = reminder
  const dateLabel = formatDateLabel(start)
  const leadText = minutesLeft > 0 ? `还有 ${minutesLeft} 分钟` : '即将开始'
  const subject = `【每周安排】${leadText} · ${period.label} ${period.start} · ${item.name}`
  return { dateLabel, leadText, subject }
}

export function reminderHtml(config, reminder) {
  const { item, period, start, minutesLeft } = reminder
  const { dateLabel, leadText, subject } = reminderParts(config, reminder)
  const row = (label, value) => `
    <tr>
      <td style="padding:9px 0;border-bottom:1px solid #edf1f8;color:#8792a4;font-size:12px;width:72px;vertical-align:top;">${label}</td>
      <td style="padding:9px 0;border-bottom:1px solid #edf1f8;color:#28364d;font-size:13px;vertical-align:top;">${value}</td>
    </tr>`

  const noteRow = item.note
    ? row('备注', escapeHtml(item.note))
    : ''
  const timeRange = `${period.start} – ${period.end}`
  const appUrl = config.appUrl || ''
  const link = item.status === '已确认' ? '' : confirmLink(config.appUrl, reminder.key)
  const confirmBlock = link
    ? `<div style="margin-top:16px;padding:14px 16px;border-radius:12px;background:#fff8ed;border:1px solid #fbe2c4;">
                  <p style="margin:0 0 10px;font-size:12px;line-height:1.7;color:#8a5b00;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">这个安排还是「待确认」，点一下即可确认。</p>
                  <a href="${escapeHtml(link)}" style="display:inline-block;padding:9px 18px;border-radius:9px;background:#315eaa;color:#ffffff;font-size:13px;font-weight:500;text-decoration:none;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">确认这个安排</a>
                </div>`
    : ''
  const intro =
    minutesLeft > 0
      ? `距离开始还有 <strong style="color:#315eaa;">${minutesLeft} 分钟</strong>，请提前安排时间。`
      : '这个安排<strong style="color:#315eaa;">即将开始</strong>，请留意时间。'

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background:#edf1f9;-webkit-font-smoothing:antialiased;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(leadText)}，${escapeHtml(item.name)}（${escapeHtml(dateLabel)} ${escapeHtml(period.label)} ${escapeHtml(period.start)}）</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#edf1f9;">
      <tr>
        <td align="center" style="padding:28px 14px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;border:1px solid #e5ebf5;overflow:hidden;box-shadow:0 20px 50px -34px rgba(38,61,96,.5);">
            <tr>
              <td style="padding:20px 26px;background:#f9fbfe;border-bottom:1px solid #eaf0f9;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td>
                      <span style="display:inline-block;width:36px;height:36px;line-height:36px;text-align:center;border-radius:11px;background:#315eaa;color:#ffffff;font-size:16px;font-weight:700;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">我</span>
                    </td>
                    <td style="padding-left:11px;">
                      <span style="display:block;font-size:16px;font-weight:700;color:#17243a;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">我的每周安排</span>
                      <span style="display:block;margin-top:2px;font-size:11px;color:#77849a;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">个人日程 · 每周工作安排</span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 26px 8px;">
                <p style="margin:0 0 7px;font-size:12px;font-weight:600;letter-spacing:.06em;color:#315eaa;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">安排提醒 · ${escapeHtml(leadText)}</p>
                <h1 style="margin:0 0 8px;font-size:22px;line-height:1.35;color:#17243a;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">${escapeHtml(item.name)}</h1>
                <p style="margin:0 0 18px;font-size:13px;line-height:1.7;color:#5d6a80;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">${intro}</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #edf1f8;">
                  ${row('日期', `${escapeHtml(dateLabel)}`)}
                  ${row('时段', `<span style="color:#315eaa;">${escapeHtml(period.label)}</span> · ${escapeHtml(timeRange)}`)}
                  ${row('状态', escapeHtml(item.status))}
                  ${noteRow}
                </table>
                ${confirmBlock}
              </td>
            </tr>
            ${
              appUrl
                ? `<tr>
              <td style="padding:16px 26px 24px;">
                <a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:10px 20px;border-radius:10px;background:#315eaa;color:#ffffff;font-size:13px;font-weight:500;text-decoration:none;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">查看每周安排</a>
              </td>
            </tr>`
                : '<tr><td style="height:16px;"></td></tr>'
            }
            <tr>
              <td style="padding:14px 26px;background:#f9fbfe;border-top:1px solid #eaf0f9;">
                <p style="margin:0;font-size:11px;line-height:1.6;color:#8a95a6;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">由「我的每周安排」自动发送，可在网页的「设置 → 邮件提醒」中调整或关闭。</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function reminderText(config, reminder) {
  const { item, period, start, minutesLeft } = reminder
  const { dateLabel, leadText, subject } = reminderParts(config, reminder)
  const lines = [
    '我的每周安排 · 安排提醒',
    '',
    `${leadText}：${item.name}`,
    `日期：${dateLabel}`,
    `时段：${period.label} ${period.start} – ${period.end}`,
    `状态：${item.status}`,
  ]
  if (item.note) lines.push(`备注：${item.note}`)
  const link = item.status === '已确认' ? '' : confirmLink(config.appUrl, reminder.key)
  if (link) lines.push('', `确认这个安排（状态改为「已确认」）：${link}`)
  lines.push('', '由「我的每周安排」自动发送，可在网页的「设置 → 邮件提醒」中调整或关闭。')
  return { subject, text: lines.join('\n') }
}

export async function sendReminderEmail(config, reminder) {
  const recipients = assertMailConfig(config)
  const { subject, text } = reminderText(config, reminder)
  const info = await deliver(config, {
    from: fromAddress(config),
    to: recipients,
    subject,
    text,
    html: reminderHtml(config, reminder),
  })
  return { messageId: info.messageId, subject }
}

export async function sendTestEmail(config, options = {}) {
  const testConfig = { ...config, recipient: options.recipient || config.recipient }
  const recipients = assertMailConfig(testConfig)
  const subject = '【每周安排】邮件提醒测试'
  const intro =
    '这是一封测试邮件。如果你收到了它，说明「我的每周安排」的 163 邮箱提醒已经配置成功。'
  const host = escapeHtml(`${config.host}:${config.port}`)
  const user = escapeHtml(config.user)
  const lead = Number(config.leadMinutes) || 0

  const html = `<!doctype html>
<html lang="zh-CN">
  <head><meta charset="utf-8" /></head>
  <body style="margin:0;padding:0;background:#edf1f9;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#edf1f9;">
      <tr>
        <td align="center" style="padding:28px 14px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;border:1px solid #e5ebf5;overflow:hidden;">
            <tr>
              <td style="padding:22px 26px;background:#f9fbfe;border-bottom:1px solid #eaf0f9;">
                <span style="font-size:16px;font-weight:700;color:#17243a;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">我的每周安排</span>
              </td>
            </tr>
            <tr>
              <td style="padding:26px;">
                <p style="margin:0 0 8px;font-size:12px;font-weight:600;color:#1f6b3a;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">测试成功</p>
                <h1 style="margin:0 0 12px;font-size:21px;color:#17243a;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">邮件提醒已就绪</h1>
                <p style="margin:0 0 16px;font-size:13px;line-height:1.7;color:#5d6a80;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">${intro}</p>
                <p style="margin:0;font-size:12px;line-height:1.8;color:#8792a4;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
                  发件账号：${user}<br />
                  SMTP 服务器：${host}<br />
                  提前提醒：${lead} 分钟
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:14px 26px;background:#f9fbfe;border-top:1px solid #eaf0f9;">
                <p style="margin:0;font-size:11px;color:#8a95a6;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">这封邮件由「我的每周安排」发送。</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  const info = await deliver(config, {
    from: fromAddress(config),
    to: recipients,
    subject,
    text:
      `我的每周安排 · 邮件提醒测试\n\n` +
      `${intro}\n\n发件账号：${config.user}\nSMTP 服务器：${config.host}:${config.port}\n提前提醒：${lead} 分钟\n`,
    html,
  })
  return { messageId: info.messageId, subject, recipients }
}
