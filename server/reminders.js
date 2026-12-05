import cron from 'node-cron'
import { readReminderConfig, readSentLog, readState, writeSentLog } from './store.js'
import { sendReminderEmail } from './mailer.js'

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const RETRY_FAILED_AFTER_MS = 10 * 60 * 1000
const SEND_WINDOW_GRACE_MS = 60 * 1000

function pad2(value) {
  return String(value).padStart(2, '0')
}

function dateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function splitTime(value) {
  const [hours, minutes] = String(value).split(':').map(Number)
  return { hours, minutes }
}

/**
 * 找出当前时刻需要发送的提醒，不产生副作用，方便测试。
 * 同时检查今天和明天：凌晨开始的时段，其提前提醒会落在前一天晚上。
 */
export function collectDueReminders(now, state, config, sentLog = {}) {
  if (!config.enabled) return []

  const due = []

  for (const dayOffset of [0, 1]) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset)
    const weekdayIndex = (day.getDay() + 6) % 7
    const dayKey = dateKey(day)

    for (const period of state.periods) {
      if (!period || typeof period.start !== 'string') continue
      const item = state.schedule?.[`${weekdayIndex}|${period.key}`]
      if (!item) continue

      const { hours, minutes } = splitTime(period.start)
      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) continue

      const start = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        hours,
        minutes,
        0,
        0,
      )
      const sendAt = new Date(start.getTime() - config.leadMinutes * 60 * 1000)
      if (now < sendAt || now.getTime() >= start.getTime() + SEND_WINDOW_GRACE_MS) {
        continue
      }

      const key = `${dayKey}|${weekdayIndex}|${period.key}`
      const record = sentLog[key]
      if (record) {
        if (record.status === 'sent') continue
        const attemptedAt = Number(record.at) || 0
        if (record.status === 'failed' && now.getTime() - attemptedAt < RETRY_FAILED_AFTER_MS) {
          continue
        }
      }

      due.push({
        key,
        item,
        period,
        start,
        weekdayLabel: WEEKDAY_LABELS[weekdayIndex],
        minutesLeft: Math.max(0, Math.round((start.getTime() - now.getTime()) / 60000)),
      })
    }
  }

  return due
}

let running = false
let task = null
let startupTimer = null
let warnedNotConfiguredAt = 0

export async function runReminderCheck(now = new Date()) {
  if (running) return { sent: 0, skipped: true }
  running = true

  try {
    const config = readReminderConfig()
    if (!config.enabled) return { sent: 0 }
    if (!config.configured) {
      if (Date.now() - warnedNotConfiguredAt > 60 * 60 * 1000) {
        warnedNotConfiguredAt = Date.now()
        console.warn('[reminders] 已开启邮件提醒，但发件账号、授权码或收件邮箱不完整')
      }
      return { sent: 0, misconfigured: true }
    }

    const state = readState()
    const sentLog = readSentLog()
    const due = collectDueReminders(now, state, config, sentLog)
    let sent = 0

    for (const reminder of due) {
      try {
        const result = await sendReminderEmail(config, reminder)
        sentLog[reminder.key] = {
          status: 'sent',
          at: Date.now(),
          subject: result.subject,
        }
        sent += 1
        console.log(
          `[reminders] 已发送：${reminder.key} · ${reminder.item.name} · ${result.subject}`,
        )
      } catch (error) {
        sentLog[reminder.key] = {
          status: 'failed',
          at: Date.now(),
          error: String(error.message || error).slice(0, 300),
        }
        console.error(`[reminders] 发送失败（${reminder.key}）：${error.message || error}`)
      }
      // 每条提醒处理完立即落盘，避免进程重启导致重复发送。
      writeSentLog(sentLog)
    }

    return { sent, due: due.length }
  } finally {
    running = false
  }
}

export function startScheduler() {
  if (task) return task
  task = cron.schedule('* * * * *', () => {
    runReminderCheck().catch((error) => {
      console.error(`[reminders] 定时检查失败：${error.message || error}`)
    })
  })
  // 启动后补一次检查，覆盖重启前一两分钟内到期但尚未发送的提醒。
  startupTimer = setTimeout(() => {
    runReminderCheck().catch((error) => {
      console.error(`[reminders] 启动检查失败：${error.message || error}`)
    })
  }, 2500)
  console.log('[reminders] 提醒任务已启动（每分钟检查一次）')
  return task
}

export function stopScheduler() {
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  if (task) {
    task.stop()
    task = null
  }
}
