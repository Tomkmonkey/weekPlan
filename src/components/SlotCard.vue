<script setup>
import { computed } from 'vue'

const props = defineProps({
  period: { type: Object, required: true },
  item: { type: Object, default: null },
  dayLabel: { type: String, required: true },
})

defineEmits(['open'])

const ariaLabel = computed(() => {
  const when = `${props.dayLabel}，${props.period.label} ${props.period.start} 至 ${props.period.end}`
  if (!props.item) return `${when}，暂无安排，点击添加`
  return `${when}，${props.item.name}${props.item.note ? ` ${props.item.note}` : ''}，${props.item.status}，点击编辑`
})
</script>

<template>
  <button
    type="button"
    class="slot"
    :class="[`slot--${period.tone}`, { 'slot--empty': !item }]"
    :aria-label="ariaLabel"
    @click="$emit('open')"
  >
    <span class="slot-period" aria-hidden="true">
      <span class="period-dot"></span>
      {{ period.label }} · {{ period.start }} – {{ period.end }}
    </span>

    <span v-if="item" class="slot-main">
      <span class="slot-tag" aria-hidden="true">{{ period.short }}</span>
      <span class="slot-info">
        <span class="slot-title">
          {{ item.name }}<template v-if="item.note"><span class="slot-dot"> · </span>{{ item.note }}</template>
        </span>
        <span class="slot-sub">{{ period.label }}安排 · {{ item.status }}</span>
      </span>
      <svg class="slot-action" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M10.1 2.9a1.3 1.3 0 0 1 1.9 0l1.1 1.1a1.3 1.3 0 0 1 0 1.9l-7 7-3.2.9.9-3.2 7-7Z"
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linejoin="round"
        />
        <path d="m9.2 3.8 3 3" stroke="currentColor" stroke-width="1.2" />
      </svg>
    </span>

    <span v-else class="slot-main slot-main--empty">
      <span class="slot-empty-label">暂无安排</span>
      <span class="slot-add" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M6 1.5v9M1.5 6h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </svg>
      </span>
    </span>
  </button>
</template>
