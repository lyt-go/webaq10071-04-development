import { ref } from 'vue'

import { SEED_VISIT_STATE } from './threshold-visit-seed'
import type { ThresholdVisitState } from './threshold-visit-types'

// 双访问阈值验收的独立持久化单元，与通用清单的 load-timeline:entries 分开，
// 但同样保存在浏览器 localStorage，刷新 / 重开仍在。
const STORAGE_KEY = 'load-timeline:threshold-visit:v1'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readState(): ThresholdVisitState {
  const fallback = clone(SEED_VISIT_STATE)
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    } catch {
      /* 隐私模式等场景下写入失败时仅保留内存态 */
    }
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as ThresholdVisitState
    if (!parsed || !Array.isArray(parsed.groups)) {
      return fallback
    }
    return parsed
  } catch {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    } catch {
      /* noop */
    }
    return fallback
  }
}

// 模块级单例响应式状态：工作台面板与正式领取入口共享同一份数据。
export const visitState = ref<ThresholdVisitState>(readState())

export function persistVisitState(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(visitState.value))
    } catch {
      /* noop */
    }
  }
}

/** 以不可变更新后的状态提交并落盘，保证 Vue 响应式与两个入口同步。 */
export function commitVisitState(next: ThresholdVisitState): void {
  visitState.value = next
  persistVisitState()
}

export function resetThresholdVisitData(): ThresholdVisitState {
  const fresh = clone(SEED_VISIT_STATE)
  commitVisitState(fresh)
  return fresh
}

export function thresholdVisitStorageKey(): string {
  return STORAGE_KEY
}
