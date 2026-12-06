<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppHeader from './components/AppHeader.vue'
import ScheduleBoard from './components/ScheduleBoard.vue'
import EventDialog from './components/EventDialog.vue'
import SettingsDialog from './components/SettingsDialog.vue'
import { fetchState, putState } from './lib/api'
import {
  DEFAULT_PERIODS,
  DEFAULT_STATUS,
  STATUSES,
  WEEKDAY_LABELS,
  addDays,
  clonePeriods,
  defaultSchedule,
  formatMonthDay,
  fromISO,
  loadState,
  pad2,
  saveState,
  slotKey,
  startOfWeek,
  toISO,
} from './lib/schedule'

const stored = loadState()
const periods = ref(stored?.periods ?? clonePeriods(DEFAULT_PERIODS))
const schedule = ref(stored?.schedule ?? defaultSchedule())
let localSavedAt = stored?.savedAt ?? 0

const serverOnline = ref(false)
let syncing = false
let syncTimer = null

const today = ref(new Date())
const weekStart = ref(startOfWeek(today.value))

const todayISO = computed(() => toISO(today.value))
const weekStartISO = computed(() => toISO(weekStart.value))
const isCurrentWeek = computed(
  () => weekStartISO.value === toISO(startOfWeek(today.value)),
)
const weekRangeLabel = computed(() => {
  // Kept as a computed for future use in aria-live announcements.
  return `${formatMonthDay(weekStart.value)} – ${formatMonthDay(addDays(weekStart.value, 6))}`
})

const days = computed(() =>
  Array.from({ length: 7 }, (_, index) => {
    const date = addDays(weekStart.value, index)
    const iso = toISO(date)
    const weekday = WEEKDAY_LABELS[index]
    return {
      index,
      iso,
      date,
      dayNumber: pad2(date.getDate()),
      weekday,
      dayLabel: `${weekday} ${formatMonthDay(date)}`,
      isToday: iso === todayISO.value,
      slots: periods.value.map((period) => ({
        period,
        item: schedule.value[slotKey(iso, period.key)] ?? null,
      })),
    }
  }),
)

const editor = ref(null)
const settingsOpen = ref(false)
const toast = ref('')
let toastTimer = null

function showToast(message) {
  toast.value = message
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, 1800)
}

function persist() {
  localSavedAt = saveState({ periods: periods.value, schedule: schedule.value })
  scheduleServerSync()
}

function applyServerState(remote) {
  if (Array.isArray(remote.periods) && remote.periods.length === periods.value.length) {
    periods.value = remote.periods.map((period) => ({ ...period }))
  }
  schedule.value =
    remote.schedule && typeof remote.schedule === 'object' ? remote.schedule : {}
  localSavedAt = saveState({
    periods: periods.value,
    schedule: schedule.value,
    savedAt: Number(remote.updatedAt) || undefined,
  })
}

function scheduleServerSync() {
  window.clearTimeout(syncTimer)
  syncTimer = window.setTimeout(async () => {
    if (!serverOnline.value) return
    try {
      await putState({ periods: periods.value, schedule: schedule.value })
    } catch {
      serverOnline.value = false
    }
  }, 300)
}

async function syncWithServer() {
  if (syncing) return
  syncing = true
  try {
    const remote = await fetchState()
    serverOnline.value = true
    if (!remote.initialised || localSavedAt > (Number(remote.updatedAt) || 0)) {
      await putState({ periods: periods.value, schedule: schedule.value })
    } else {
      applyServerState(remote)
    }
  } catch {
    serverOnline.value = false
  } finally {
    syncing = false
  }
}

function handleServerOnline() {
  if (!serverOnline.value) syncWithServer()
}

// 在邮件里确认后，切回网页时同步一次服务端状态，避免旧数据覆盖「已确认」。
function handleVisibilityChange() {
  if (document.visibilityState === 'visible') syncWithServer()
}

function handleNavigate(offset) {
  weekStart.value = addDays(weekStart.value, offset * 7)
}

function handleThisWeek() {
  if (isCurrentWeek.value) {
    showToast('已经是本周了')
    return
  }
  weekStart.value = startOfWeek(today.value)
  showToast('已回到本周')
}

function handleJump(iso) {
  const date = fromISO(iso)
  if (Number.isNaN(date.getTime())) return
  weekStart.value = startOfWeek(date)
}

function handleSelect({ dayIndex, dateISO, period, item }) {
  editor.value = {
    dayIndex,
    dateISO,
    period,
    item: item ? { ...item } : null,
    dayLabel: `${WEEKDAY_LABELS[dayIndex]} ${formatMonthDay(fromISO(dateISO))}`,
  }
}

function handleSave({ name, note, status }) {
  const context = editor.value
  if (!context) return
  const cleanName = (name || '').trim()
  if (!cleanName) return

  const key = slotKey(context.dateISO, context.period.key)
  const wasEditing = Boolean(context.item)
  schedule.value = {
    ...schedule.value,
    [key]: {
      name: cleanName.slice(0, 20),
      note: (note || '').trim().slice(0, 20),
      status: STATUSES.includes(status) ? status : DEFAULT_STATUS,
    },
  }
  persist()
  editor.value = null
  showToast(wasEditing ? '安排已更新' : '安排已添加')
}

function handleRemove() {
  const context = editor.value
  if (!context) return
  const next = { ...schedule.value }
  delete next[slotKey(context.dateISO, context.period.key)]
  schedule.value = next
  persist()
  editor.value = null
  showToast('安排已删除')
}

function handleSettingsSave(nextPeriods) {
  periods.value = nextPeriods.map((period) => ({ ...period }))
  persist()
  settingsOpen.value = false
  showToast('时间设置已保存')
}

onMounted(() => {
  syncWithServer()
  document.addEventListener('visibilitychange', handleVisibilityChange)
})

onBeforeUnmount(() => {
  window.clearTimeout(toastTimer)
  window.clearTimeout(syncTimer)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})
</script>

<template>
  <div class="page">
    <div class="frame">
      <AppHeader
        :week-start="weekStartISO"
        :is-current-week="isCurrentWeek"
        @navigate="handleNavigate"
        @this-week="handleThisWeek"
        @jump="handleJump"
        @settings="settingsOpen = true"
      />

      <ScheduleBoard :days="days" :periods="periods" @select="handleSelect" />

      <p class="board-hint">点击时段添加安排</p>
      <p class="sr-only" aria-live="polite">当前显示 {{ weekRangeLabel }}</p>
    </div>

    <EventDialog
      v-if="editor"
      :key="`${editor.dateISO}-${editor.period.key}`"
      :context="editor"
      @close="editor = null"
      @save="handleSave"
      @remove="handleRemove"
    />

    <SettingsDialog
      v-if="settingsOpen"
      :periods="periods"
      :server-online="serverOnline"
      @close="settingsOpen = false"
      @save="handleSettingsSave"
      @server-online="handleServerOnline"
    />

    <Transition name="toast">
      <div v-if="toast" class="toast" role="status">{{ toast }}</div>
    </Transition>
  </div>
</template>
