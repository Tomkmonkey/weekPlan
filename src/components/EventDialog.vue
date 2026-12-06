<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppModal from './AppModal.vue'
import { DEFAULT_STATUS, STATUSES } from '../lib/schedule'

const props = defineProps({
  context: { type: Object, required: true },
})

const emit = defineEmits(['close', 'save', 'remove'])

const isEditing = computed(() => Boolean(props.context.item))
const form = ref({
  name: props.context.item?.name ?? '',
  note: props.context.item?.note ?? '',
  status: props.context.item?.status ?? DEFAULT_STATUS,
})
const canSave = computed(() => form.value.name.trim().length > 0)

const nameInput = ref(null)
const confirmDelete = ref(false)
let confirmTimer = null

function submit() {
  if (!canSave.value) {
    nameInput.value?.focus()
    return
  }
  emit('save', {
    name: form.value.name.trim(),
    note: form.value.note.trim(),
    status: form.value.status,
  })
}

function onDelete() {
  if (!confirmDelete.value) {
    confirmDelete.value = true
    window.clearTimeout(confirmTimer)
    confirmTimer = window.setTimeout(() => {
      confirmDelete.value = false
    }, 3000)
    return
  }
  emit('remove')
}

onMounted(() => {
  const input = nameInput.value
  if (!input) return
  input.focus()
  if (isEditing.value) input.select()
})

onBeforeUnmount(() => window.clearTimeout(confirmTimer))
</script>

<template>
  <AppModal :label="isEditing ? '编辑安排' : '添加安排'" @close="emit('close')">
    <header class="dlg-head">
      <div>
        <p class="dlg-eyebrow">{{ context.dayLabel }} · {{ context.period.label }}</p>
        <h2 class="dlg-title">{{ isEditing ? '编辑安排' : '添加安排' }}</h2>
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

    <div class="period-chip" :data-tone="context.period.tone">
      <span class="chip-dot" aria-hidden="true"></span>
      <span>{{ context.period.label }}</span>
      <span class="chip-time">{{ context.period.start }} – {{ context.period.end }}</span>
    </div>

    <form class="event-form" @submit.prevent="submit">
      <div class="field">
        <label class="field-label" for="event-name">安排名称</label>
        <input
          id="event-name"
          ref="nameInput"
          v-model="form.name"
          type="text"
          placeholder="例如：餐饮服务"
          maxlength="20"
          autocomplete="off"
        />
      </div>

      <div class="field">
        <label class="field-label" for="event-note">备注 / 等级</label>
        <input
          id="event-note"
          v-model="form.note"
          type="text"
          placeholder="例如：普通班、Lv.3（选填）"
          maxlength="20"
          autocomplete="off"
        />
      </div>

      <div class="field">
        <span id="event-status-label" class="field-label">状态</span>
        <div class="segmented" role="group" aria-labelledby="event-status-label">
          <button
            v-for="status in STATUSES"
            :key="status"
            type="button"
            class="segmented-btn"
            :class="{ 'is-active': form.status === status }"
            :aria-pressed="form.status === status"
            @click="form.status = status"
          >
            {{ status }}
          </button>
        </div>
      </div>

      <p class="dlg-note">安排仅保存到 {{ context.dayLabel }}，不会影响其他日期。</p>

      <footer class="dlg-actions">
        <button
          v-if="isEditing"
          type="button"
          class="btn-danger"
          :class="{ 'is-confirming': confirmDelete }"
          @click="onDelete"
        >
          {{ confirmDelete ? '确认删除' : '删除' }}
        </button>
        <span class="spacer"></span>
        <button type="button" class="btn-ghost" @click="emit('close')">取消</button>
        <button type="submit" class="btn-save" :disabled="!canSave">保存</button>
      </footer>
    </form>
  </AppModal>
</template>
