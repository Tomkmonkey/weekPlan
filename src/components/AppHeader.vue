<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  addDays,
  formatWeekRange,
  fromISO,
  startOfWeek,
} from '../lib/schedule'

const props = defineProps({
  weekStart: { type: String, required: true },
  isCurrentWeek: { type: Boolean, default: false },
})

const emit = defineEmits(['navigate', 'this-week', 'jump', 'settings'])

const picker = ref(null)
const toggleButton = ref(null)
const menuOpen = ref(false)

const anchor = computed(() => fromISO(props.weekStart))
const previousLabel = computed(() => formatWeekRange(addDays(anchor.value, -7)))
const nextLabel = computed(() => formatWeekRange(addDays(anchor.value, 7)))
const currentLabel = computed(() => formatWeekRange(startOfWeek(new Date())))

function toggleMenu() {
  menuOpen.value = !menuOpen.value
}

function closeMenu({ restoreFocus = false } = {}) {
  if (!menuOpen.value) return
  menuOpen.value = false
  if (restoreFocus) toggleButton.value?.focus()
}

function navigate(offset) {
  closeMenu()
  emit('navigate', offset)
}

function goThisWeek() {
  closeMenu()
  emit('this-week')
}

function onJump(event) {
  const value = event.target.value
  if (!value) return
  closeMenu()
  emit('jump', value)
}

function onPointerDown(event) {
  if (menuOpen.value && picker.value && !picker.value.contains(event.target)) {
    menuOpen.value = false
  }
}

function onKeydown(event) {
  if (event.key === 'Escape') closeMenu({ restoreFocus: true })
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <header class="topbar">
    <div class="brand">
      <div class="avatar" aria-hidden="true">我</div>
      <div class="brand-text">
        <h1>我的每周安排</h1>
        <p>个人日程 · 每周工作安排</p>
      </div>
    </div>

    <div class="controls">
      <div ref="picker" class="week-picker">
        <button
          ref="toggleButton"
          type="button"
          class="glass-pill week-btn"
          :class="{ 'is-open': menuOpen }"
          aria-haspopup="dialog"
          :aria-expanded="menuOpen"
          aria-controls="week-menu"
          @click="toggleMenu"
        >
          <span class="week-label">{{ formatWeekRange(anchor) }}</span>
          <svg class="chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path
              d="M2.5 4.5 6 8l3.5-3.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>

        <Transition name="pop">
          <div
            v-if="menuOpen"
            id="week-menu"
            class="week-menu"
            role="dialog"
            aria-label="切换周"
          >
            <button type="button" class="menu-item" @click="navigate(-1)">
              <span>上一周</span>
              <span class="menu-range">{{ previousLabel }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              :class="{ 'is-current': isCurrentWeek }"
              @click="goThisWeek"
            >
              <span>回到本周</span>
              <span class="menu-range">{{ isCurrentWeek ? '当前显示' : currentLabel }}</span>
            </button>
            <button type="button" class="menu-item" @click="navigate(1)">
              <span>下一周</span>
              <span class="menu-range">{{ nextLabel }}</span>
            </button>
            <div class="menu-sep" aria-hidden="true"></div>
            <label class="menu-date">
              <span>选择日期</span>
              <input
                type="date"
                :value="weekStart"
                aria-label="选择一周中的任意日期"
                @change="onJump"
              />
            </label>
          </div>
        </Transition>
      </div>

      <button
        type="button"
        class="glass-pill btn-this-week"
        :aria-pressed="isCurrentWeek"
        @click="emit('this-week')"
      >
        本周
      </button>

      <button type="button" class="btn-primary btn-settings" @click="emit('settings')">
        设置
      </button>
    </div>
  </header>
</template>
