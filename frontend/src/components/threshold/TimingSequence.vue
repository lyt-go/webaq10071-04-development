<template>
  <div class="tv-timing" :data-testid="`timing-sequence-${group.id}`">
    <div class="tv-timing-head">
      <strong>两次请求的实际时序</strong>
      <span class="tv-timing-hint">同一页面的两次浏览器访问，按组内相对时刻排列；色条长度表示从请求发起到首字节的等待（TTFB）</span>
    </div>

    <div class="tv-gantt" role="img" :aria-label="`${group.code} 两次请求实际时序图`">
      <div v-for="round in group.rounds" :key="round.key" class="tv-gantt-row" :data-testid="`timing-row-${group.id}-${round.key}`">
        <div class="tv-gantt-label">
          <span class="tv-role" :class="`role-${round.role}`">{{ roleLabel(round.role) }}</span>
          <span class="tv-order">第 {{ round.order }} 次请求</span>
        </div>
        <div class="tv-track">
          <div
            class="tv-bar"
            :class="barClass(round)"
            :style="barStyle(round)"
            :data-testid="`timing-bar-${group.id}-${round.key}`"
            :title="barTitle(round)"
          >
            <span v-if="round.status === 'measured'">TTFB {{ round.ttfbMs }}ms</span>
            <span v-else>首字节未返回</span>
          </div>
        </div>
        <div class="tv-gantt-end">
          <template v-if="round.status === 'measured'">t={{ round.responseStartMs }}ms 收到首字节</template>
          <template v-else>等待首字节…</template>
        </div>
      </div>
      <div class="tv-axis">
        <span>0ms</span>
        <span>{{ Math.round(horizon / 2) }}ms</span>
        <span>{{ horizon }}ms（组内相对时刻）</span>
      </div>
    </div>

    <ol class="tv-seq" data-testid="timing-sequence-list">
      <li v-for="round in group.rounds" :key="round.key" :data-testid="`timing-detail-${group.id}-${round.key}`">
        <span class="tv-seq-index">{{ round.order }}</span>
        <span>
          <b>{{ roleLabel(round.role) }}（第 {{ round.order }} 次访问）</b>
          请求发起于 t={{ round.requestStartMs }}ms；
          <template v-if="round.status === 'measured' && round.ttfbMs !== null">
            首字节到达于 t={{ round.responseStartMs }}ms，<b>实际首字节 {{ round.ttfbMs }}ms</b>，
            本轮上限 {{ round.limitMs }}ms，验收判定
            <span class="tv-verdict-inline" :class="verdictClass(round)">{{ verdictOf(round) }}</span>
            <span class="tv-evidence">（{{ round.evidence }}）</span>
          </template>
          <template v-else>
            请求已发出，但<b class="tv-pending-text">首字节结果还没返回</b>；本轮上限 {{ round.limitMs }}ms，暂不能判定。
          </template>
        </span>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import type { VisitGroup, VisitRound } from '@/data/threshold-visit-types'
import { clampPercent, roleLabel, timelineHorizonMs, verdictOf } from '@/domain/threshold-visit'

const props = defineProps<{ group: VisitGroup }>()

const horizon = computed(() => timelineHorizonMs(props.group))
const PENDING_BAR_MS = 300

function barDuration(round: VisitRound): number {
  return round.status === 'measured' && round.ttfbMs !== null ? round.ttfbMs : PENDING_BAR_MS
}

function barStyle(round: VisitRound): Record<string, string> {
  const left = clampPercent((round.requestStartMs / horizon.value) * 100)
  const width = clampPercent((barDuration(round) / horizon.value) * 100)
  return {
    left: `${left}%`,
    width: `${Math.max(width, 6)}%`,
  }
}

function barClass(round: VisitRound): string {
  const verdict = verdictOf(round)
  if (verdict === '通过') return 'bar-pass'
  if (verdict === '未达标') return 'bar-fail'
  return 'bar-waiting'
}

function verdictClass(round: VisitRound): string {
  const verdict = verdictOf(round)
  if (verdict === '通过') return 'tag-pass'
  if (verdict === '未达标') return 'tag-fail'
  return 'tag-wait'
}

function barTitle(round: VisitRound): string {
  if (round.status === 'measured') {
    return `${roleLabel(round.role)}：发起 t=${round.requestStartMs}ms，TTFB=${round.ttfbMs}ms，上限 ${round.limitMs}ms`
  }
  return `${roleLabel(round.role)}：发起 t=${round.requestStartMs}ms，首字节尚未返回，上限 ${round.limitMs}ms`
}
</script>

<style scoped>
.tv-timing {
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 10px;
  background: #fbfdfb;
  padding: 12px 14px;
  margin: 10px 0;
}
.tv-timing-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 10px;
}
.tv-timing-head strong {
  font-size: 14px;
  color: #163e32;
}
.tv-timing-hint {
  font-size: 12px;
  color: #50665e;
}
.tv-gantt-row {
  display: grid;
  grid-template-columns: 118px minmax(120px, 1fr) 176px;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.tv-gantt-label {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tv-order {
  font-size: 11px;
  color: #50665e;
}
.tv-track {
  position: relative;
  height: 26px;
  background: #e9efec;
  border-radius: 5px;
  overflow: hidden;
}
.tv-bar {
  position: absolute;
  top: 3px;
  height: 20px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  padding: 0 8px;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tv-bar.bar-pass {
  background: linear-gradient(90deg, #2f9e63, #1f7a4d);
}
.tv-bar.bar-fail {
  background: linear-gradient(90deg, #e05252, #b42318);
}
.tv-bar.bar-waiting {
  background: repeating-linear-gradient(45deg, #d99a2b, #d99a2b 6px, #f0c674 6px, #f0c674 12px);
  color: #4a3200;
}
.tv-gantt-end {
  font-size: 11px;
  color: #50665e;
}
.tv-axis {
  display: flex;
  justify-content: space-between;
  margin: 2px 0 0 128px;
  font-size: 10px;
  color: #7a8a82;
}
.tv-seq {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tv-seq li {
  display: flex;
  gap: 8px;
  font-size: 12.5px;
  line-height: 1.6;
  color: #274038;
  background: #fff;
  border: 1px solid #e2ebe5;
  border-radius: 8px;
  padding: 7px 10px;
}
.tv-seq-index {
  flex: 0 0 20px;
  height: 20px;
  border-radius: 50%;
  background: #175849;
  color: #fff;
  font-size: 12px;
  display: grid;
  place-items: center;
  margin-top: 2px;
}
.tv-verdict-inline {
  display: inline-block;
  padding: 0 8px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 12px;
}
.tag-pass {
  background: #c6f6d5;
  color: #1b5e21;
}
.tag-fail {
  background: #fed7d7;
  color: #9b2c2c;
}
.tag-wait {
  background: #feebc8;
  color: #9a4b00;
}
.tv-pending-text {
  color: #9a4b00;
}
.tv-evidence {
  color: #7a8a82;
  font-size: 11px;
}
@media (max-width: 720px) {
  .tv-gantt-row {
    grid-template-columns: 92px minmax(100px, 1fr);
  }
  .tv-gantt-end {
    grid-column: 2;
  }
  .tv-axis {
    margin-left: 102px;
  }
}
</style>
