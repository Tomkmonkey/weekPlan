<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import AppModal from './AppModal.vue'
import { clonePeriods, isValidTime } from '../lib/schedule'
import { fetchReminder, saveReminder, sendTestEmail } from '../lib/api'

const props = defineProps({
  periods: { type: Array, required: true },
  serverOnline: { type: Boolean, default: false },
})

const emit = defineEmits(['close', 'save', 'server-online'])

const tab = ref('periods')

/* ------------------------------ 时段设置 ------------------------------ */

const draft = ref(clonePeriods(props.periods))
const error = ref('')

function resetDefaults() {
  draft.value = clonePeriods()
  error.value = ''
}

function submitPeriods() {
  for (const row of draft.value) {
    if (!isValidTime(row.start) || !isValidTime(row.end) || row.start >= row.end) {
      error.value = `${row.label}的结束时间需要晚于开始时间`
      return
    }
  }
  error.value = ''
  emit('save', draft.value.map((row) => ({ ...row })))
}

/* ------------------------------ 邮件提醒 ------------------------------ */

const LEAD_OPTIONS = [5, 10, 15, 20, 30, 45, 60, 90, 120]
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const online = ref(props.serverOnline)
const loading = ref(false)
const loadError = ref('')
const saving = ref(false)
const testing = ref(false)
const reminderStatus = ref(null)

const reminder = reactive({
  enabled: false,
  leadMinutes: 30,
  recipient: '',
  user: '',
  fromName: '我的每周安排',
  // 邮件里「确认这个安排」按钮需要网页的绝对地址，这里静默保存当前网页地址（或环境变量 APP_URL）。
  appUrl: '',
  password: '',
  hasPassword: false,
  envConfigured: false,
})

const leadOptions = computed(() => {
  const current = Number(reminder.leadMinutes)
  if (!Number.isFinite(current) || LEAD_OPTIONS.includes(current)) return LEAD_OPTIONS
  return [...LEAD_OPTIONS, current].sort((a, b) => a - b)
})

function setStatus(type, text) {
  reminderStatus.value = { type, text }
}

function splitRecipients(value) {
  return String(value || '')
    .split(/[,;，；\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

async function loadReminder() {
  loading.value = true
  loadError.value = ''
  reminderStatus.value = null
  try {
    const data = await fetchReminder()
    online.value = true
    reminder.enabled = Boolean(data.enabled)
    const lead = Number(data.leadMinutes)
    reminder.leadMinutes = Number.isFinite(lead) && lead >= 0 && lead <= 180 ? lead : 30
    reminder.recipient = data.recipient || ''
    reminder.user = data.user || ''
    reminder.fromName = data.fromName || '我的每周安排'
    reminder.appUrl =
      data.appUrl || (typeof window !== 'undefined' ? window.location.origin : '')
    reminder.hasPassword = Boolean(data.hasPassword)
    reminder.envConfigured = Boolean(data.envConfigured)
    reminder.password = ''
    emit('server-online')
  } catch (err) {
    online.value = false
    loadError.value = err.message || '无法连接提醒服务'
  } finally {
    loading.value = false
  }
}

function validateReminder({ requireEnabled = false } = {}) {
  if (!online.value) return '邮件提醒服务未连接'
  if (requireEnabled && !reminder.enabled) return '请先开启邮件提醒'

  const recipients = splitRecipients(reminder.recipient)
  const user = reminder.user.trim()

  if (!user) return '请填写发件 163 邮箱账号'
  if (!EMAIL_RE.test(user)) return '发件邮箱格式不正确'
  if (!reminder.password && !reminder.hasPassword) {
    return '请填写 163 邮箱的客户端授权码'
  }
  if (recipients.length === 0) return '请填写收件邮箱'
  if (recipients.some((address) => !EMAIL_RE.test(address))) {
    return '收件邮箱格式不正确'
  }
  return ''
}

async function handleSaveReminder() {
  // 关闭状态下允许保存空白配置；开启时才要求完整信息。
  const problem = reminder.enabled ? validateReminder({ requireEnabled: true }) : ''
  if (problem) {
    setStatus('error', problem)
    return
  }

  saving.value = true
  reminderStatus.value = null
  try {
    const payload = {
      enabled: reminder.enabled,
      leadMinutes: Number(reminder.leadMinutes),
      recipient: reminder.recipient.trim(),
      user: reminder.user.trim(),
      fromName: reminder.fromName.trim(),
      appUrl:
        reminder.appUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
    }
    if (reminder.password) payload.password = reminder.password

    const data = await saveReminder(payload)
    reminder.hasPassword = Boolean(data.hasPassword)
    reminder.password = ''
    online.value = true
    emit('server-online')
    setStatus(
      'ok',
      reminder.enabled
        ? '邮件提醒已保存，服务端会每分钟检查一次安排。'
        : '邮件提醒设置已保存（当前为关闭状态）。',
    )
  } catch (err) {
    setStatus('error', err.message || '保存失败')
  } finally {
    saving.value = false
  }
}

async function handleTestEmail() {
  const problem = validateReminder()
  if (problem) {
    setStatus('error', problem)
    return
  }

  testing.value = true
  reminderStatus.value = null
  try {
    const payload = {
      user: reminder.user.trim(),
      recipient: reminder.recipient.trim(),
      fromName: reminder.fromName.trim(),
    }
    if (reminder.password) payload.password = reminder.password

    const data = await sendTestEmail(payload)
    online.value = true
    emit('server-online')
    const recipients = Array.isArray(data.recipients)
      ? data.recipients.join('、')
      : reminder.recipient.trim()
    setStatus('ok', `测试邮件已发送至 ${recipients}，请查收。`)
  } catch (err) {
    setStatus('error', err.message || '测试邮件发送失败')
  } finally {
    testing.value = false
  }
}

onMounted(loadReminder)
</script>

<template>
  <AppModal label="设置" wide @close="emit('close')">
    <header class="dlg-head">
      <div>
        <p class="dlg-eyebrow">个人偏好</p>
        <h2 class="dlg-title">设置</h2>
      </div>
      <button type="button" class="icon-btn" aria-label="关闭" @click="emit('close')">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="m4 4 8 8M12 4l-8 8"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </header>

    <div class="settings-tabs" role="tablist" aria-label="设置分类">
      <button
        type="button"
        id="tab-periods"
        class="settings-tab"
        :class="{ 'is-active': tab === 'periods' }"
        role="tab"
        :aria-selected="tab === 'periods'"
        aria-controls="panel-periods"
        @click="tab = 'periods'"
      >
        时段设置
      </button>
      <button
        type="button"
        id="tab-reminder"
        class="settings-tab"
        :class="{ 'is-active': tab === 'reminder' }"
        role="tab"
        :aria-selected="tab === 'reminder'"
        aria-controls="panel-reminder"
        @click="tab = 'reminder'"
      >
        邮件提醒
      </button>
    </div>

    <section
      v-if="tab === 'periods'"
      id="panel-periods"
      role="tabpanel"
      aria-labelledby="tab-periods"
    >
      <p class="dlg-desc">调整三个时段的起止时间，修改会立即应用到每一天的排期。</p>

      <form class="settings-form" @submit.prevent="submitPeriods">
        <div v-for="row in draft" :key="row.key" class="settings-row">
          <span class="settings-name">
            <span class="settings-dot" :data-tone="row.tone" aria-hidden="true"></span>
            {{ row.label }}
          </span>
          <div class="time-range">
            <input
              type="time"
              v-model="row.start"
              step="300"
              :aria-label="`${row.label}开始时间`"
            />
            <span class="time-dash" aria-hidden="true">–</span>
            <input
              type="time"
              v-model="row.end"
              step="300"
              :aria-label="`${row.label}结束时间`"
            />
          </div>
        </div>

        <p v-if="error" class="form-error" role="alert">{{ error }}</p>

        <footer class="dlg-actions">
          <button type="button" class="btn-ghost" @click="resetDefaults">恢复默认</button>
          <span class="spacer"></span>
          <button type="button" class="btn-ghost" @click="emit('close')">取消</button>
          <button type="submit" class="btn-save">保存</button>
        </footer>
      </form>
    </section>

    <section
      v-else
      id="panel-reminder"
      role="tabpanel"
      aria-labelledby="tab-reminder"
    >
      <p class="dlg-desc">
        在每个安排开始前，通过 163 邮箱提醒你。提醒由部署后的服务端定时发送，关闭网页也不会错过。
      </p>

      <p v-if="loading" class="notice notice--info">正在读取服务端提醒设置…</p>

      <template v-else-if="!online">
        <p class="notice notice--warn">
          {{ loadError || '未连接到提醒服务。' }} 邮件提醒需要运行服务端（Docker 部署或 npm run
          server）；纯静态页面仍可正常编辑安排。
        </p>
        <div class="reminder-actions">
          <button type="button" class="btn-test" @click="loadReminder">重试连接</button>
        </div>
      </template>

      <form v-else class="reminder-form" @submit.prevent="handleSaveReminder">
        <div class="switch-row">
          <span class="switch-copy">
            <span class="switch-title">启用邮件提醒</span>
            <span class="switch-hint">服务端按每天的安排在开始前发送邮件，每个时段提醒一次。</span>
          </span>
          <button
            type="button"
            class="switch"
            :class="{ 'is-on': reminder.enabled }"
            role="switch"
            :aria-checked="reminder.enabled"
            aria-label="启用邮件提醒"
            @click="reminder.enabled = !reminder.enabled"
          ></button>
        </div>

        <div class="form-grid">
          <div class="field">
            <label class="field-label" for="reminder-lead">提前提醒</label>
            <select id="reminder-lead" v-model.number="reminder.leadMinutes">
              <option v-for="minutes in leadOptions" :key="minutes" :value="minutes">
                {{ minutes }} 分钟前
              </option>
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="reminder-recipient">收件邮箱</label>
            <input
              id="reminder-recipient"
              v-model="reminder.recipient"
              type="text"
              inputmode="email"
              placeholder="name@example.com"
              autocomplete="email"
            />
          </div>
        </div>

        <div class="form-grid">
          <div class="field">
            <label class="field-label" for="reminder-user">163 邮箱账号</label>
            <input
              id="reminder-user"
              v-model="reminder.user"
              type="text"
              inputmode="email"
              placeholder="yourname@163.com"
              autocomplete="username"
            />
          </div>
          <div class="field">
            <label class="field-label" for="reminder-from">发件人名称</label>
            <input
              id="reminder-from"
              v-model="reminder.fromName"
              type="text"
              placeholder="我的每周安排"
              maxlength="40"
              autocomplete="off"
            />
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="reminder-password">客户端授权码</label>
          <input
            id="reminder-password"
            v-model="reminder.password"
            type="password"
            :placeholder="reminder.hasPassword ? '已保存，留空表示不修改' : '在 163 邮箱中生成的授权码'"
            autocomplete="new-password"
          />
          <p class="field-hint">
            不是邮箱登录密码。请在 163 邮箱网页版「设置 → POP3/SMTP/IMAP」中开启 SMTP
            服务并生成客户端授权码，授权码只保存在服务器的数据目录中。
          </p>
        </div>

        <p v-if="reminder.envConfigured" class="notice notice--info">
          服务端已通过环境变量配置了邮箱账号与授权码，对应字段可以留空。
        </p>

        <p class="notice notice--info">
          服务端每分钟检查一次；提醒按具体日期的安排计算，同一天同一时段只发送一次。发送失败会在 10
          分钟后重试。
        </p>

        <p
          v-if="reminderStatus"
          class="notice"
          :class="`notice--${reminderStatus.type}`"
          role="status"
        >
          {{ reminderStatus.text }}
        </p>

        <footer class="dlg-actions reminder-actions">
          <button
            type="button"
            class="btn-test"
            :disabled="testing || saving"
            @click="handleTestEmail"
          >
            {{ testing ? '发送中…' : '发送测试邮件' }}
          </button>
          <span class="spacer"></span>
          <button type="button" class="btn-ghost" @click="emit('close')">关闭</button>
          <button type="submit" class="btn-save" :disabled="saving">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </footer>
      </form>
    </section>
  </AppModal>
</template>
