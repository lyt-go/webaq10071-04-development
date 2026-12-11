<template>
  <section class="claim-page" data-testid="threshold-claim-page">
    <header class="page-head claim-head">
      <div>
        <h2>发布审核 · 正式领取入口</h2>
        <p class="page-desc" data-testid="claim-entry-intro">
          值班人在此领取阈值监控的双访问验收报告、查办当前意见。领取结果会逐轮说明
          <b>快访问能否办理</b>，并明确整组是否获准：快轮通过只代表那次快访问可办理，
          不能因此让整组获准；缺少本轮证据时不会被上一轮通过替代。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn primary" to="/threshold" data-testid="goto-workbench-timing">
          先回阈值工作台核对两次请求实际时序
        </RouterLink>
      </div>
    </header>

    <div class="stat-row claim-stats">
      <article class="stat-card">
        <span class="stat-label">待领取 / 查办中</span>
        <strong class="stat-value" data-testid="claim-stat-active">{{ activeGroups.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已出具整组意见</span>
        <strong class="stat-value" data-testid="claim-stat-issued">{{ issuedGroups.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已取消整组（结果保留可查）</span>
        <strong class="stat-value" data-testid="claim-stat-cancelled">{{ cancelledGroups.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">含未返回结果的组</span>
        <strong class="stat-value" data-testid="claim-stat-waiting">{{ waitingGroups.length }}</strong>
      </article>
    </div>

    <div class="claim-flow-hint" data-testid="claim-flow-hint">
      复核路径：① 在「阈值监控」工作台核对两次请求的实际时序与实测首字节 → ② 回到本正式领取入口
      点击「领取整组」查看逐轮领取结果 → ③ 出具单轮意见或整组意见；需要停止/取消时使用组内对应操作。
    </div>

    <section class="claim-section" data-testid="claim-section-active">
      <h3 class="claim-section-title">待领取的发布审核报告</h3>
      <DualVisitCard
        v-for="group in activeGroups"
        :key="group.id"
        :group="group"
        mode="claim"
      />
      <p v-if="!activeGroups.length" class="claim-empty">当前没有待领取或查办中的报告。</p>
    </section>

    <section class="claim-section" data-testid="claim-section-issued">
      <h3 class="claim-section-title">已出具意见的报告（仍可复查时序与结论）</h3>
      <DualVisitCard
        v-for="group in issuedGroups"
        :key="group.id"
        :group="group"
        mode="claim"
      />
      <p v-if="!issuedGroups.length" class="claim-empty">还没有正式出具整组意见的报告。</p>
    </section>

    <section class="claim-section" data-testid="claim-section-cancelled">
      <h3 class="claim-section-title">已取消整组 · 在原入口继续领取说明</h3>
      <p class="claim-section-note">
        取消后在本入口仍可看到已经出具的结果与已完成访问的实测时序；「在原入口继续领取」只会复述保留结果，
        尚未出具意见的报告不能继续领取。
      </p>
      <DualVisitCard
        v-for="group in cancelledGroups"
        :key="group.id"
        :group="group"
        mode="claim"
      />
      <p v-if="!cancelledGroups.length" class="claim-empty">暂无已取消的整组。</p>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'

import DualVisitCard from '@/components/threshold/DualVisitCard.vue'
import { visitState } from '@/data/threshold-visit-store'
import { verdictOf } from '@/domain/threshold-visit'
import type { VisitGroup } from '@/data/threshold-visit-types'

const route = useRoute()

function byUpdatedDesc(a: VisitGroup, b: VisitGroup): number {
  return b.updatedAt.localeCompare(a.updatedAt)
}

const activeGroups = computed(() =>
  visitState.value.groups
    .filter((group) => group.phase !== 'cancelled' && group.phase !== 'issued')
    .sort(byUpdatedDesc),
)
const issuedGroups = computed(() =>
  visitState.value.groups.filter((group) => group.phase === 'issued').sort(byUpdatedDesc),
)
const cancelledGroups = computed(() =>
  visitState.value.groups.filter((group) => group.phase === 'cancelled').sort(byUpdatedDesc),
)
const waitingGroups = computed(() =>
  visitState.value.groups.filter((group) => group.rounds.some((round) => verdictOf(round) === '待返回')),
)

function scrollToSelected(): void {
  const id = route.query.group
  if (typeof id !== 'string' || !id) return
  requestAnimationFrame(() => {
    document.querySelector(`[data-testid="visit-group-${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

onMounted(scrollToSelected)
watch(() => route.query.group, scrollToSelected)
</script>

<style scoped>
.claim-page {
  max-width: 1180px;
}
.claim-head {
  align-items: flex-start;
}
.claim-head h2 {
  font-size: clamp(22px, 3vw, 32px);
}
.claim-head .page-desc {
  max-width: 820px;
  line-height: 1.8;
}
.claim-stats {
  margin: 14px 0;
}
.claim-flow-hint {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-left: 4px solid #175849;
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  line-height: 1.8;
  color: #344e40;
  margin-bottom: 18px;
}
.claim-section {
  margin-bottom: 26px;
}
.claim-section-title {
  font-size: 17px;
  color: #163e32;
  margin: 0 0 6px;
  padding-bottom: 6px;
  border-bottom: 2px solid #d7e3db;
}
.claim-section-note {
  font-size: 12.5px;
  color: #50665e;
  line-height: 1.7;
  margin: 0 0 10px;
}
.claim-empty {
  background: #fff;
  border: 1px dashed #9eafa4;
  border-radius: 10px;
  padding: 22px;
  text-align: center;
  color: #50665e;
  font-size: 13px;
}
</style>
