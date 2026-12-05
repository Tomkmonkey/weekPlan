<script setup>
import SlotCard from './SlotCard.vue'

defineProps({
  days: { type: Array, required: true },
  periods: { type: Array, required: true },
})

const emit = defineEmits(['select'])
</script>

<template>
  <section class="board" aria-label="每周安排">
    <div class="board-head">
      <span class="col-label">日期</span>
      <span v-for="period in periods" :key="period.key" class="col-label col-period">
        <span class="col-name">{{ period.label }}</span>
        <span class="col-dot" aria-hidden="true">·</span>
        <span class="col-time">{{ period.start }} – {{ period.end }}</span>
      </span>
    </div>

    <div class="board-grid">
      <div v-for="day in days" :key="day.iso" class="day-row">
        <div class="date-tile" :class="{ 'is-today': day.isToday }">
          <span class="date-num">{{ day.dayNumber }}</span>
          <span class="date-weekday">
            <span v-if="day.isToday" class="today-dot" aria-hidden="true"></span>
            {{ day.weekday }}<span v-if="day.isToday" class="sr-only">（今天）</span>
          </span>
        </div>

        <SlotCard
          v-for="slot in day.slots"
          :key="slot.period.key"
          :period="slot.period"
          :item="slot.item"
          :day-label="day.dayLabel"
          @open="
            emit('select', {
              dayIndex: day.index,
              dateISO: day.iso,
              period: slot.period,
              item: slot.item,
            })
          "
        />
      </div>
    </div>
  </section>
</template>
