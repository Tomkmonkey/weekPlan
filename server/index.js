import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ValidationError,
  confirmSlot,
  publicReminderConfig,
  readReminderConfig,
  readState,
  saveReminderConfig,
  saveState,
} from './store.js'
import {
  formatDateLabel,
  isValidConfirmToken,
  parseSlotKey,
  renderConfirmPage,
} from './confirm.js'
import { sendTestEmail } from './mailer.js'
import { startScheduler, stopScheduler } from './reminders.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT) || 3000

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '512kb' }))
app.use(express.urlencoded({ extended: false, limit: '16kb' }))

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'weekly-plan',
    time: new Date().toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    uptime: Math.round(process.uptime()),
  })
})

app.get('/api/state', (req, res) => {
  res.json(readState())
})

app.put('/api/state', (req, res, next) => {
  try {
    const state = saveState(req.body)
    res.json({
      ok: true,
      initialised: true,
      updatedAt: state.updatedAt,
    })
  } catch (error) {
    next(error)
  }
})

app.get('/api/reminder', (req, res) => {
  res.json(publicReminderConfig())
})

app.put('/api/reminder', (req, res, next) => {
  try {
    res.json({
      ok: true,
      ...saveReminderConfig(req.body),
    })
  } catch (error) {
    next(error)
  }
})

app.post('/api/reminder/test', async (req, res) => {
  const base = readReminderConfig()
  const body = req.body || {}
  const pick = (value, fallback) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback

  const config = {
    ...base,
    user: pick(body.user, base.user),
    recipient: pick(body.recipient, base.recipient),
    fromName: pick(body.fromName, base.fromName).replace(/[\r\n]+/g, ' '),
    pass: pick(body.password, base.pass),
  }

  try {
    const result = await sendTestEmail(config)
    res.json({
      ok: true,
      messageId: result.messageId,
      recipients: result.recipients,
    })
  } catch (error) {
    if (error.statusCode === 400) {
      res.status(400).json({ error: error.message })
      return
    }
    console.error(`[mail] 测试邮件发送失败：${error.message || error}`)
    res.status(502).json({ error: `邮件发送失败：${error.message || '未知错误'}` })
  }
})

/* ----------------------- 邮件里的「确认安排」 ----------------------- */

const SLOT_STATUS_CONFIRMED = '已确认'

function slotDetails(state, slotKey) {
  const parts = parseSlotKey(slotKey)
  if (!parts) return null
  const item = state.schedule?.[slotKey]
  if (!item) return null
  const period = (state.periods || []).find((entry) => entry && entry.key === parts.periodKey)
  if (!period) return null
  const details = [
    ['安排', item.name],
    ['日期', formatDateLabel(parts.date)],
    ['时段', `${period.label} ${period.start} – ${period.end}`],
    ['状态', item.status],
  ]
  if (item.note) details.push(['备注', item.note])
  return { item, details }
}

function sendConfirmPage(res, status, view) {
  res
    .status(status)
    .type('html')
    .send(renderConfirmPage({ ...view, appUrl: readReminderConfig().appUrl }))
}

function invalidLinkPage(res, status = 400) {
  sendConfirmPage(res, status, {
    kind: 'error',
    heading: '确认链接无效',
    message: '这个链接无法使用，可能是链接不完整。请打开网页，在对应的安排里手动确认。',
  })
}

app.get('/api/confirm', (req, res) => {
  const slotKey = typeof req.query.slot === 'string' ? req.query.slot : ''
  const token = typeof req.query.token === 'string' ? req.query.token : ''
  if (!isValidConfirmToken(slotKey, token)) {
    invalidLinkPage(res)
    return
  }

  const details = slotDetails(readState(), slotKey)
  if (!details) {
    sendConfirmPage(res, 404, {
      kind: 'error',
      heading: '安排不存在',
      message: '这个安排可能已经被删除，或者所在日期已经被清理。',
    })
    return
  }

  if (details.item.status === SLOT_STATUS_CONFIRMED) {
    sendConfirmPage(res, 200, {
      kind: 'done',
      heading: '这个安排已经确认过了',
      message: '无需重复操作，网页里的状态已经是「已确认」。',
      details: details.details,
    })
    return
  }

  sendConfirmPage(res, 200, {
    kind: 'form',
    heading: '确认这个安排？',
    message: '确认后，这个安排的状态会变成「已确认」，网页里的状态也会同步更新。',
    details: details.details,
    slotKey,
    token,
  })
})

app.post('/api/confirm', (req, res) => {
  const body = req.body || {}
  const slotKey = typeof body.slot === 'string' ? body.slot : ''
  const token = typeof body.token === 'string' ? body.token : ''
  if (!isValidConfirmToken(slotKey, token)) {
    invalidLinkPage(res)
    return
  }

  const result = confirmSlot(slotKey)
  if (!result.ok) {
    sendConfirmPage(res, 404, {
      kind: 'error',
      heading: '安排不存在',
      message: '这个安排可能已经被删除，或者所在日期已经被清理。',
    })
    return
  }

  sendConfirmPage(res, 200, {
    kind: 'done',
    heading: result.already ? '这个安排已经确认过了' : '安排已确认',
    message: result.already
      ? '无需重复操作，网页里的状态已经是「已确认」。'
      : '状态已改为「已确认」，网页刷新后即可看到。',
    details: slotDetails(readState(), slotKey)?.details ?? [],
  })
})

app.use('/api', (req, res) => {
  res.status(404).json({ error: '接口不存在' })
})
function sendIndex(res) {
  const indexFile = path.join(DIST, 'index.html')
  if (!fs.existsSync(indexFile)) {
    res
      .status(503)
      .type('text/plain; charset=utf-8')
      .send('前端尚未构建。请先运行 npm run build，或使用 Docker 镜像启动。')
    return
  }
  res.sendFile(indexFile, { headers: { 'Cache-Control': 'no-cache' } })
}

app.use(
  express.static(DIST, {
    index: false,
    maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
  }),
)

app.get('*', (req, res) => {
  sendIndex(res)
})

app.use((error, req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }
  if (error instanceof ValidationError) {
    res.status(400).json({ error: error.message })
    return
  }
  if (error.type === 'entity.parse.failed') {
    res.status(400).json({ error: '请求 JSON 格式不正确' })
    return
  }
  console.error(`[server] ${req.method} ${req.path} 处理失败：`, error)
  res.status(500).json({ error: '服务器内部错误' })
})

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] 我的每周安排已启动：http://localhost:${PORT}`)
  console.log(`[server] 数据目录：${path.resolve(process.env.DATA_DIR || 'data')}`)
  startScheduler()
})

function shutdown(signal) {
  console.log(`[server] 收到 ${signal}，正在退出…`)
  stopScheduler()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
