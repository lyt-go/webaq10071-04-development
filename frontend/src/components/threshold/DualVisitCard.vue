<template>
  <article
    class="dv-card"
    :class="{ 'is-cancelled': group.phase === 'cancelled', 'is-issued': group.phase === 'issued' }"
    :data-testid="`visit-group-${group.id}`"
    :data-group-code="group.code"
    :data-phase="group.phase"
  >
    <header class="dv-card-head">
      <div class="dv-head-info">
        <div class="dv-code-line">
          <span class="dv-code" data-testid="group-code">{{ group.code }}</span>
          <span class="dv-badge phase-badge" :class="`phase-${group.phase}`" data-testid="phase-badge">
            {{ PHASE_LABELS[group.phase] }}
          </span>
          <span class="dv-badge title-badge">{{ group.roundTitle }}</span>
          <span v-if="group.stopRequested" class="dv-badge stop-badge" data-testid="stop-badge">已要求停止本轮</span>
        </div>
        <div class="dv-meta-line">
          <span>同一页面：<code class="dv-page" data-testid="group-page">{{ group.page }}</code></span>
          <span>发布人：{{ group.createdBy }}</span>
          <span>更新：{{ formatAt(group.updatedAt) }}</span>
        </div>
        <div v-if="group.previousCode" class="dv-lineage" data-testid="lineage-note">
          <span class="dv-lineage-tag">轮次对照</span>
          上一轮 <b>{{ group.previousCode }}</b>
          <span class="dv-lineage-text">{{ group.previousSummary }}</span>
        </div>
      </div>
      <div class="dv-head-actions">
        <RouterLink
          v-if="mode === 'workbench'"
          class="btn primary dv-route-btn"
          :to="{ path: '/threshold-claim', query: { group: group.id } }"
          :data-testid="`open-claim-${group.id}`"
        >
          切换到正式领取入口查办
        </RouterLink>
        <a
          v-else
          class="btn dv-route-btn"
          href="/threshold#threshold-dual-panel"
          :data-testid="`goto-workbench-${group.id}`"
        >
          先回阈值工作台核对时序
        </a>
      </div>
    </header>

    <TimingSequence :group="group" />

    <div class="dv-rounds">
      <div
        v-for="round in group.rounds"
        :key="round.key"
        class="dv-round"
        :data-testid="`round-card-${group.id}-${round.key}`"
      >
        <div class="dv-round-main">
          <span class="tv-role" :class="`role-${round.role}`" data-testid="round-role">
            {{ roleLabel(round.role) }}
          </span>
          <span class="dv-round-name">{{ round.name }}</span>
          <span class="dv-field">上限 <b data-testid="round-limit">{{ round.limitMs }} 毫秒</b></span>
          <span class="dv-field">
            实际首字节
            <b :data-testid="`round-ttfb-${round.key}`" :class="{ 'tv-pending-text': verdictOf(round) === '待返回' }">
              {{ round.ttfbMs === null ? '结果未返回' : `${round.ttfbMs} 毫秒` }}
            </b>
          </span>
          <span class="dv-verdict" :class="verdictClass(round)" :data-testid="`round-verdict-${round.key}`">
            {{ verdictOf(round) }}
          </span>
          <span class="dv-handle" :class="roundHandleable(group, round) ? 'ok' : 'no'" :data-testid="`round-handle-${round.key}`">
            {{ handleShort(round) }}
          </span>
        </div>

        <div class="dv-round-ops">
          <button
            class="link"
            type="button"
            :data-testid="`record-ttfb-btn-${round.key}`"
            @click="startRecord(round)"
          >
            {{ round.status === 'measured' ? '修改实测首字节' : '登记实测首字节' }}
          </button>
          <form
            v-if="recordingKey === round.key"
            class="dv-record-form"
            :data-testid="`record-form-${round.key}`"
            @submit.prevent="saveRecord(round)"
          >
            <input
              v-model="ttfbInput"
              type="number"
              step="1"
              inputmode="numeric"
              :data-testid="`ttfb-input-${round.key}`"
              :placeholder="`输入实际首字节毫秒，如 ${round.role === 'slow' ? 683 : 214}`"
              :aria-label="`${roleLabel(round.role)}实际首字节毫秒`"
            />
            <button class="btn primary" type="submit" :data-testid="`record-ttfb-save-${round.key}`">
              保存实测并按上限判定
            </button>
            <button class="btn ghost" type="button" @click="cancelRecord">取消</button>
          </form>
          <button
            class="link dv-opinion-btn"
            type="button"
            :disabled="!roundHandleable(group, round) || Boolean(group.opinions[round.key])"
            :title="group.phase === 'cancelled' ? '整组已取消' : verdictOf(round) === '待返回' ? '该轮结果尚未返回' : ''"
            :data-testid="`issue-round-${round.key}`"
            @click="doIssueRound(round)"
          >
            {{ group.opinions[round.key] ? '该轮意见已出具' : '出具该轮意见（仅适用本次访问）' }}
          </button>
        </div>

        <div
          v-if="group.opinions[round.key]"
          class="dv-opinion"
          :data-testid="`round-opinion-${round.key}`"
        >
          <span class="dv-opinion-title">已出具单轮意见（{{ group.opinions[round.key].reviewer }} · {{ formatAt(group.opinions[round.key].issuedAt) }}）：</span>
          {{ group.opinions[round.key].conclusion }}
        </div>
      </div>
    </div>

    <div
      v-if="receipt"
      class="dv-receipt"
      data-testid="claim-receipt"
      aria-live="polite"
    >
      <h4>
        领取结果
        <span class="dv-receipt-id">{{ receipt.claimId }} · {{ receipt.reviewer }} · {{ formatAt(receipt.claimedAt) }}</span>
      </h4>
      <ul class="dv-receipt-rows">
        <li v-for="row in receipt.rows" :key="row.roundKey" :data-testid="`receipt-row-${row.roundKey}`">
          <span class="tv-role" :class="`role-${row.role}`">{{ row.roleLabel }}</span>
          <span class="dv-receipt-detail">
            上限 {{ row.limitMs ?? '—' }}ms ／ 实际首字节 {{ row.ttfbMs ?? '未返回' }}ms ／ 判定
            <b :class="row.verdict === '通过' ? 'ok-text' : row.verdict === '未达标' ? 'fail-text' : 'warn-text'">{{ row.verdict }}</b>
            —— <span :class="row.handleable ? 'ok-text' : 'fail-text'">{{ row.handleText }}</span>
          </span>
        </li>
      </ul>
      <p class="dv-receipt-conclusion" data-testid="receipt-conclusion">{{ receipt.groupConclusion }}</p>
      <p class="dv-receipt-flags">
        快访问能否办理：
        <b :class="receipt.fastHandleable ? 'ok-text' : 'fail-text'" data-testid="fast-handle-flag">
          {{ receipt.fastHandleable ? '看得出：快访问通过，可以办理' : '快访问暂不能办理（实测缺失或未达标）' }}
        </b>
        ；整组获准：
        <b :class="receipt.groupApproved ? 'ok-text' : 'fail-text'" data-testid="group-approved-flag">
          {{ receipt.groupApproved ? '整组已获准' : '整组未获准（快轮通过不会让整组获准）' }}
        </b>
      </p>
    </div>

    <div v-if="group.groupOpinion" class="dv-group-opinion" data-testid="group-opinion-block">
      <span class="dv-opinion-title">正式整组意见（{{ group.groupOpinion.reviewer }} · {{ formatAt(group.groupOpinion.issuedAt) }}）：</span>
      <b :class="group.groupOpinion.verdict === '整组通过' ? 'ok-text' : 'fail-text'">{{ group.groupOpinion.verdict }}</b>
      <p>{{ group.groupOpinion.conclusion }}</p>
    </div>

    <p v-if="feedback" class="dv-feedback" :class="feedback.ok ? 'feedback-ok' : 'feedback-error'" data-testid="card-feedback" role="status">
      {{ feedback.message }}
    </p>
    <p v-if="continueMessage" class="dv-feedback feedback-warn" data-testid="continue-message" role="status">
      {{ continueMessage }}
    </p>

    <div class="dv-action-bar" data-testid="action-bar">
      <template v-if="mode === 'claim'">
        <button
          v-if="group.phase !== 'cancelled' && !latestActiveClaim"
          class="btn primary"
          type="button"
          data-testid="claim-group"
          @click="doClaim"
        >
          领取整组（正式领取入口）
        </button>
        <button v-else-if="group.phase !== 'cancelled'" class="btn" type="button" disabled data-testid="claim-group-done">
          已领取，结果见上
        </button>
        <button
          v-else
          class="btn primary"
          type="button"
          data-testid="continue-claim"
          @click="doContinue"
        >
          在原入口继续领取
        </button>
        <button
          v-if="group.phase !== 'cancelled'"
          class="btn"
          type="button"
          data-testid="issue-group-opinion"
          @click="doIssueGroup"
        >
          出具整组意见
        </button>
        <button
          v-if="group.phase !== 'cancelled'"
          class="btn"
          type="button"
          data-testid="stop-round"
          @click="stopPanelOpen = !stopPanelOpen"
        >
          停止本轮
        </button>
        <button
          v-if="group.phase !== 'cancelled'"
          class="btn danger-btn"
          type="button"
          data-testid="cancel-group"
          @click="confirmCancel = true"
        >
          取消整组
        </button>
      </template>
      <template v-else>
        <button
          v-if="group.phase !== 'cancelled'"
          class="btn"
          type="button"
          data-testid="stop-round"
          @click="stopPanelOpen = !stopPanelOpen"
        >
          停止本轮
        </button>
        <button
          v-if="group.phase !== 'cancelled'"
          class="btn danger-btn"
          type="button"
          data-testid="cancel-group"
          @click="confirmCancel = true"
        >
          取消整组
        </button>
      </template>
    </div>

    <div v-if="stopPanelOpen && group.phase !== 'cancelled'" class="dv-stop-panel" data-testid="stop-panel">
      <p>值班人看到快访问已有实测、整组意见还没领取而要求停止本轮时，可以二选一：</p>
      <div class="dv-stop-actions">
        <button class="btn primary" type="button" data-testid="stop-issue-fast" @click="doStopIssueFast">
          停止本轮，并先交付只适用于快访问的意见
        </button>
        <button class="btn" type="button" data-testid="stop-only" @click="doStopOnly">
          停止本轮，让这轮保持未出具
        </button>
        <button class="btn ghost" type="button" @click="stopPanelOpen = false">返回</button>
      </div>
    </div>

    <div v-if="confirmCancel" class="dv-confirm" data-testid="cancel-confirm">
      <p>
        准备领取时取消整组 <b>{{ group.code }}</b>？取消后，已经出具的结果仍可在原入口说明和复查；
        取消之后不能继续领取尚未出具意见的报告。
      </p>
      <div class="dv-stop-actions">
        <button class="btn danger-btn" type="button" data-testid="cancel-group-confirm" @click="doCancel">
          确认取消整组
        </button>
        <button class="btn ghost" type="button" data-testid="cancel-group-abort" @click="confirmCancel = false">
          不取消，继续领取
        </button>
      </div>
    </div>

    <div v-if="group.phase === 'cancelled'" class="dv-cancelled" data-testid="cancel-notice" aria-live="polite">
      <p>
        <b>整组已取消</b>（{{ formatAt(group.cancelledAt) }}）。{{ group.cancelReason }}
      </p>
      <p>
        同一页面原已完成的访问与实测时序仍保留，可供值班人复查；已出具的结果如上所示。
        取消之后不能继续领取尚未出具意见的报告。
      </p>
    </div>

    <details class="dv-events">
      <summary>操作留痕（{{ group.events.length }} 条）</summary>
      <ul>
        <li v-for="(evt, index) in group.events" :key="evt.at + '-' + index">
          <time>{{ formatAt(evt.at) }}</time>
          <span class="dv-event-type">{{ evt.type }}</span>
          <span>{{ evt.text }}</span>
        </li>
      </ul>
    </details>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import TimingSequence from './TimingSequence.vue'
import type { VisitGroup, VisitRound } from '@/data/threshold-visit-types'
import {
  PHASE_LABELS,
  formatAt,
  roleLabel,
  roundHandleable,
  verdictOf,
} from '@/domain/threshold-visit'
import {
  cancelGroup,
  claimGroup,
  continueClaimAtOriginalEntry,
  issueGroupOpinion,
  issueRoundOpinion,
  recordRoundTtfb,
  requestStopRound,
  stopAndIssueFastOpinion,
} from '@/api/threshold-visit-service'

const props = defineProps<{ group: VisitGroup; mode: 'workbench' | 'claim' }>()

const recordingKey = ref<string | null>(null)
const ttfbInput = ref('')
const confirmCancel = ref(false)
const stopPanelOpen = ref(false)
const feedback = ref<{ ok: boolean; message: string } | null>(null)
const continueMessage = ref('')

const latestClaim = computed(() => {
  const claims = props.group.claims
  return claims.length > 0 ? claims[claims.length - 1] : null
})
const latestActiveClaim = computed(() => [...props.group.claims].reverse().find((claim) => claim.status === 'active') ?? null)

// 领取结果以领取时落盘的回执为准：取消整组、刷新重进后，
// 「快访问当时可办理、整组未获准」的领取结论仍原样可查。
const receipt = computed(() => latestClaim.value?.receipt ?? null)

function verdictClass(round: VisitRound): string {
  const verdict = verdictOf(round)
  if (verdict === '通过') return 'verdict-pass'
  if (verdict === '未达标') return 'verdict-fail'
  return 'verdict-wait'
}

function handleShort(round: VisitRound): string {
  const verdict = verdictOf(round)
  if (verdict === '待返回') return '证据未齐 · 暂不可办理'
  if (verdict === '通过') return '通过 · 可办理'
  return '未达标 · 不可办理'
}

function showResult(result: { ok: boolean; message: string }): void {
  feedback.value = { ok: result.ok, message: result.message }
}

function startRecord(round: VisitRound): void {
  recordingKey.value = round.key
  ttfbInput.value = round.ttfbMs === null ? '' : String(round.ttfbMs)
  feedback.value = null
}

function cancelRecord(): void {
  recordingKey.value = null
  ttfbInput.value = ''
}

function saveRecord(round: VisitRound): void {
  const result = recordRoundTtfb(props.group.id, round.key, ttfbInput.value)
  showResult(result)
  if (result.ok) cancelRecord()
}

function doIssueRound(round: VisitRound): void {
  showResult(issueRoundOpinion(props.group.id, round.key))
}

function doClaim(): void {
  continueMessage.value = ''
  showResult(claimGroup(props.group.id))
}

function doContinue(): void {
  const result = continueClaimAtOriginalEntry(props.group.id)
  continueMessage.value = result.message
  if (result.ok) feedback.value = { ok: true, message: result.message }
}

function doIssueGroup(): void {
  showResult(issueGroupOpinion(props.group.id))
}

function doStopOnly(): void {
  stopPanelOpen.value = false
  showResult(requestStopRound(props.group.id))
}

function doStopIssueFast(): void {
  stopPanelOpen.value = false
  showResult(stopAndIssueFastOpinion(props.group.id))
}

function doCancel(): void {
  confirmCancel.value = false
  showResult(cancelGroup(props.group.id))
}
</script>

<style scoped>
.dv-card {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 12px;
  padding: 16px;
  margin-bottom: 16px;
  box-shadow: 0 1px 2px rgb(22 62 50 / 4%);
}
.dv-card.is-cancelled {
  border-style: dashed;
  background: #f7f8f6;
}
.dv-card.is-issued {
  border-color: #9fc7b2;
}
.dv-card-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  align-items: flex-start;
}
.dv-head-info {
  min-width: 0;
  flex: 1;
}
.dv-code-line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.dv-code {
  font: 700 15px/1.4 'IBM Plex Mono', monospace;
  color: #163e32;
}
.dv-badge {
  display: inline-block;
  font-size: 11.5px;
  font-weight: 700;
  padding: 2px 10px;
  border-radius: 999px;
}
.phase-collecting { background: #feebc8; color: #9a4b00; }
.phase-ready { background: #dbeafe; color: #1d4ed8; }
.phase-claimed { background: #e0e7ff; color: #3730a3; }
.phase-partial-issued { background: #fef3c7; color: #92400e; }
.phase-issued { background: #c6f6d5; color: #1b5e21; }
.phase-cancelled { background: #e5e7eb; color: #4b5563; }
.title-badge { background: #e6ede7; color: #344e40; }
.stop-badge { background: #fed7d7; color: #9b2c2c; }
.dv-meta-line {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 6px;
  font-size: 12.5px;
  color: #50665e;
}
.dv-page {
  font-family: 'IBM Plex Mono', monospace;
  background: #eef3ef;
  padding: 1px 6px;
  border-radius: 4px;
  color: #163e32;
}
.dv-lineage {
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.6;
  color: #50665e;
  background: #f5f7f4;
  border-left: 3px solid #708c70;
  border-radius: 0 6px 6px 0;
  padding: 6px 10px;
}
.dv-lineage-tag {
  display: inline-block;
  background: #708c70;
  color: #fff;
  border-radius: 4px;
  padding: 0 6px;
  margin-right: 6px;
  font-size: 11px;
}
.dv-lineage-text {
  margin-left: 4px;
}
.dv-head-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}
.dv-route-btn {
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}
.dv-rounds {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dv-round {
  border: 1px solid #e2ebe5;
  border-radius: 10px;
  padding: 10px 12px;
  background: #fcfdfc;
}
.dv-round-main {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  font-size: 13px;
}
.dv-round-name {
  font-weight: 700;
  color: #192e27;
}
.dv-field {
  color: #50665e;
  font-size: 12.5px;
}
.dv-field b {
  color: #192e27;
  font-family: 'IBM Plex Mono', monospace;
}
.dv-verdict {
  padding: 2px 10px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 12px;
}
.verdict-pass { background: #c6f6d5; color: #1b5e21; }
.verdict-fail { background: #fed7d7; color: #9b2c2c; }
.verdict-wait { background: #feebc8; color: #9a4b00; }
.dv-handle {
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 6px;
}
.dv-handle.ok { background: #e6f6ec; color: #1b5e21; }
.dv-handle.no { background: #fdecec; color: #9b2c2c; }
.dv-round-ops {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin-top: 8px;
}
.dv-record-form {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  flex: 1 1 320px;
}
.dv-record-form input {
  width: 180px;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 7px 9px;
  font: inherit;
}
.dv-opinion-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.dv-opinion {
  margin-top: 8px;
  font-size: 12.5px;
  line-height: 1.6;
  color: #274038;
  background: #f0f7f2;
  border: 1px solid #cfe3d6;
  border-radius: 8px;
  padding: 8px 10px;
}
.dv-opinion-title {
  font-weight: 700;
  color: #163e32;
}
.dv-receipt {
  margin-top: 12px;
  border: 1px solid #b9d6c6;
  background: #f2f9f5;
  border-radius: 10px;
  padding: 12px 14px;
}
.dv-receipt h4 {
  margin: 0 0 8px;
  font-size: 14px;
  color: #163e32;
}
.dv-receipt-id {
  font-weight: 400;
  font-size: 11.5px;
  color: #50665e;
  margin-left: 8px;
}
.dv-receipt-rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dv-receipt-rows li {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 12.5px;
  line-height: 1.6;
}
.dv-receipt-detail {
  color: #274038;
}
.ok-text { color: #1b5e21; }
.fail-text { color: #9b2c2c; }
.warn-text { color: #9a4b00; }
.dv-receipt-conclusion {
  margin: 10px 0 6px;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.7;
  color: #163e32;
  background: #fff;
  border-radius: 8px;
  padding: 8px 10px;
  border: 1px dashed #9fc7b2;
}
.dv-receipt-flags {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.8;
}
.dv-group-opinion {
  margin-top: 12px;
  border-radius: 10px;
  padding: 10px 14px;
  background: #eef6f0;
  border: 1px solid #9fc7b2;
  font-size: 13px;
  line-height: 1.7;
}
.dv-group-opinion p {
  margin: 6px 0 0;
}
.dv-feedback {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.6;
  border-radius: 8px;
  padding: 8px 12px;
}
.feedback-ok {
  background: #e6f6ec;
  color: #1b5e21;
  border: 1px solid #b7e0c6;
}
.feedback-error {
  background: #fdecec;
  color: #9b2c2c;
  border: 1px solid #f3c2c2;
}
.feedback-warn {
  background: #fef3e2;
  color: #9a4b00;
  border: 1px solid #f0d2a3;
}
.dv-action-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid #e2ebe5;
}
.danger-btn {
  border-color: #d98b8b;
  color: #9b2c2c;
  background: #fff;
}
.danger-btn:hover {
  background: #fdecec;
}
.dv-stop-panel,
.dv-confirm {
  margin-top: 10px;
  border-radius: 10px;
  padding: 12px 14px;
  font-size: 13px;
  line-height: 1.7;
}
.dv-stop-panel {
  background: #f8fafc;
  border: 1px solid #cbd5e1;
}
.dv-confirm {
  background: #fdecec;
  border: 1px solid #f0b4b4;
  color: #7a2727;
}
.dv-stop-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.dv-cancelled {
  margin-top: 10px;
  border-radius: 10px;
  padding: 10px 14px;
  background: #f1f2f0;
  border: 1px dashed #9aa5a0;
  font-size: 12.5px;
  line-height: 1.7;
  color: #44504a;
}
.dv-cancelled p {
  margin: 4px 0;
}
.dv-events {
  margin-top: 12px;
  font-size: 12px;
  color: #50665e;
}
.dv-events summary {
  cursor: pointer;
  font-weight: 700;
}
.dv-events ul {
  margin: 8px 0 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dv-events time {
  font-family: 'IBM Plex Mono', monospace;
  margin-right: 6px;
  color: #7a8a82;
}
.dv-event-type {
  display: inline-block;
  background: #e6ede7;
  border-radius: 4px;
  padding: 0 6px;
  margin-right: 6px;
  color: #344e40;
}
@media (max-width: 720px) {
  .dv-card {
    padding: 12px;
  }
  .dv-head-actions {
    width: 100%;
  }
  .dv-route-btn {
    width: 100%;
    justify-content: center;
  }
}
</style>
