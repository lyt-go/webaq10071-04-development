<template>
  <section class="dual-panel" id="threshold-dual-panel" data-testid="threshold-dual-panel">
    <header class="dual-panel-head">
      <div>
        <h3 class="dual-panel-title">双访问阈值验收 · 同一页面两次浏览器访问</h3>
        <p class="dual-panel-desc">
          为同一页面的两次访问分别填写上限（慢轮 500 毫秒、快轮 300 毫秒），并登记各自的<b>实际首字节时间</b>；
          系统按本轮实测分别判定慢的一轮未达标、快的一轮通过。一次结果未返回时，另一轮仍可判定，
          但整组意见不会提前获准，也不会被上一轮通过替代。
        </p>
      </div>
      <div class="dual-panel-actions">
        <button class="btn primary" type="button" data-testid="dual-open-create" @click="openCreate">
          新增两次访问验收组
        </button>
        <RouterLink class="btn dual-claim-link" to="/threshold-claim" data-testid="dual-goto-claim">
          切换到正式领取入口（发布审核）
        </RouterLink>
        <button class="btn" type="button" data-testid="dual-reset" @click="confirmReset = true">
          重置验收场景
        </button>
      </div>
    </header>

    <div class="dual-rule-strip" data-testid="dual-rule-strip">
      <span>验收口径：实际首字节 ≤ 该轮上限 → 通过；超过上限 → 未达标；结果未返回 → 待返回（证据缺失）。</span>
      <span>轮次隔离：缺少本轮证据时，不会被上一轮通过替代；原已完成的访问始终保留可供复查。</span>
      <span>复查顺序：先在本工作台核对两次请求的实际时序，再到「正式领取入口」查办当前意见。</span>
    </div>

    <p v-if="panelMessage" class="dual-panel-message" :class="panelMessage.ok ? 'msg-ok' : 'msg-error'" data-testid="dual-panel-message">
      {{ panelMessage.message }}
    </p>

    <div class="dual-group-list">
      <DualVisitCard
        v-for="group in sortedGroups"
        :key="group.id"
        :group="group"
        mode="workbench"
      />
      <div v-if="!sortedGroups.length" class="dual-empty">
        还没有双访问验收组，点击「新增两次访问验收组」，把两次上限分别填为 500 毫秒和 300 毫秒。
      </div>
    </div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="dual-create-modal" @click.self="closeCreate">
      <form class="modal dual-create-modal-box" @submit.prevent="submitCreate">
        <h3>新增双访问阈值验收组</h3>
        <p class="dual-modal-hint">同一页面做两次浏览器访问；两次上限分别填 500 毫秒与 300 毫秒。实测首字节可先留空，表示该轮结果还没返回。</p>

        <label class="create-field">
          <span>同一页面路径 / URL</span>
          <input id="dual-page" v-model="form.page" data-testid="dual-create-page" placeholder="/release-check" required />
        </label>

        <div class="dual-form-grid">
          <label class="create-field">
            <span>第 1 次访问 · 慢的一轮上限（毫秒，填 500）</span>
            <input id="dual-limit-1" v-model="form.limits[0]" type="number" step="1" data-testid="dual-limit-1" />
          </label>
          <label class="create-field">
            <span>第 2 次访问 · 快的一轮上限（毫秒，填 300）</span>
            <input id="dual-limit-2" v-model="form.limits[1]" type="number" step="1" data-testid="dual-limit-2" />
          </label>
          <label class="create-field">
            <span>第 1 次实际首字节（毫秒；留空 = 结果未返回）</span>
            <input id="dual-ttfb-1" v-model="form.ttfb[0]" type="number" step="1" data-testid="dual-ttfb-1" placeholder="例如 683（超过 500 即未达标）" />
          </label>
          <label class="create-field">
            <span>第 2 次实际首字节（毫秒；留空 = 结果未返回）</span>
            <input id="dual-ttfb-2" v-model="form.ttfb[1]" type="number" step="1" data-testid="dual-ttfb-2" placeholder="例如 214（低于 300 即通过）" />
          </label>
          <label class="create-field">
            <span>发布人</span>
            <input id="dual-creator" v-model="form.createdBy" data-testid="dual-create-creator" />
          </label>
        </div>

        <p v-if="createError" class="error-text" data-testid="dual-create-error">{{ createError }}</p>

        <div class="page-actions dual-modal-actions">
          <button class="btn" type="button" data-testid="dual-create-cancel" @click="closeCreate">取消</button>
          <button class="btn primary" type="submit" data-testid="dual-create-submit">创建并按实际首字节验收</button>
        </div>
      </form>
    </div>

    <div v-if="confirmReset" class="modal-backdrop" data-testid="dual-reset-confirm">
      <div class="modal dual-reset-box">
        <h3>重置双访问验收场景？</h3>
        <p>将清除当前浏览器里的验收组、领取与取消记录，恢复为内置的三轮示例场景（含 500/683 未达标、300/214 通过与一轮返回中）。</p>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="dual-reset-abort" @click="confirmReset = false">取消</button>
          <button class="btn danger-btn" type="button" data-testid="dual-reset-confirm-btn" @click="doReset">确认重置</button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'

import DualVisitCard from './DualVisitCard.vue'
import { visitState } from '@/data/threshold-visit-store'
import { DEFAULT_CREATOR } from '@/domain/threshold-visit'
import { createVisitGroup, resetVisitGroups } from '@/api/threshold-visit-service'

const showCreate = ref(false)
const confirmReset = ref(false)
const createError = ref('')
const panelMessage = ref<{ ok: boolean; message: string } | null>(null)
const form = ref({
  page: '/release-check',
  limits: ['500', '300'] as [string, string],
  ttfb: ['', ''] as [string, string],
  createdBy: DEFAULT_CREATOR,
})

const sortedGroups = computed(() =>
  [...visitState.value.groups].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
)

onMounted(() => {
  if (typeof window !== 'undefined' && window.location.hash === '#threshold-dual-panel') {
    document.getElementById('threshold-dual-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
})

function openCreate(): void {
  createError.value = ''
  form.value = {
    page: '/release-check',
    limits: ['500', '300'],
    ttfb: ['', ''],
    createdBy: DEFAULT_CREATOR,
  }
  showCreate.value = true
}

function closeCreate(): void {
  showCreate.value = false
  createError.value = ''
}

async function submitCreate(): Promise<void> {
  createError.value = ''
  const result = createVisitGroup({
    page: form.value.page,
    createdBy: form.value.createdBy,
    limits: form.value.limits,
    ttfb: form.value.ttfb,
  })
  if (!result.ok) {
    createError.value = result.message
    return
  }
  showCreate.value = false
  panelMessage.value = { ok: true, message: result.message }
  const newId = result.group?.id
  await nextTick()
  if (newId) {
    document.querySelector(`[data-testid="visit-group-${newId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

function doReset(): void {
  const result = resetVisitGroups()
  confirmReset.value = false
  panelMessage.value = { ok: result.ok, message: result.message }
}
</script>

<style scoped>
.dual-panel {
  background: #f4f8f5;
  border: 1px solid #b9d6c6;
  border-radius: 14px;
  padding: 16px 18px;
  margin: 4px 0 18px;
}
.dual-panel-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.dual-panel-title {
  margin: 0 0 6px;
  font-size: 19px;
  color: #163e32;
  letter-spacing: -0.01em;
}
.dual-panel-desc {
  margin: 0;
  max-width: 860px;
  font-size: 13px;
  line-height: 1.8;
  color: #41564d;
}
.dual-panel-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  flex-shrink: 0;
}
.dual-claim-link {
  text-decoration: none;
  display: inline-flex;
  align-items: center;
}
.dual-rule-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
  margin: 12px 0;
  padding: 9px 12px;
  background: #e6ede7;
  border-radius: 8px;
  font-size: 12.5px;
  color: #344e40;
  line-height: 1.6;
}
.dual-panel-message {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
}
.msg-ok {
  background: #e6f6ec;
  color: #1b5e21;
  border: 1px solid #b7e0c6;
}
.msg-error {
  background: #fdecec;
  color: #9b2c2c;
  border: 1px solid #f3c2c2;
}
.dual-group-list {
  display: flex;
  flex-direction: column;
}
.dual-empty {
  background: #fff;
  border: 1px dashed #9eafa4;
  border-radius: 10px;
  padding: 28px;
  text-align: center;
  color: #50665e;
  font-size: 13px;
}
.dual-create-modal-box {
  width: min(720px, 100%);
}
.dual-modal-hint {
  font-size: 12.5px;
  color: #50665e;
  line-height: 1.7;
  margin: 0 0 12px;
}
.dual-form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 14px;
}
.dual-modal-actions {
  justify-content: flex-end;
  margin-top: 8px;
}
.dual-reset-box {
  width: min(460px, 100%);
}
.danger-btn {
  border-color: #d98b8b;
  color: #9b2c2c;
  background: #fff;
}
@media (max-width: 720px) {
  .dual-form-grid {
    grid-template-columns: 1fr;
  }
  .dual-panel-actions .btn {
    flex: 1 1 auto;
    justify-content: center;
  }
}
</style>
