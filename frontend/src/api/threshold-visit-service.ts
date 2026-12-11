import {
  commitVisitState,
  resetThresholdVisitData,
  visitState,
} from '@/data/threshold-visit-store'
import type {
  ClaimRecord,
  VisitActionResult,
  VisitGroup,
  VisitGroupInput,
  VisitRound,
} from '@/data/threshold-visit-types'
import {
  buildClaimReceipt,
  compactDateStamp,
  continueClaimGuard,
  DEFAULT_CREATOR,
  DEFAULT_REVIEWER,
  groupOpinionGuard,
  nowText,
  verdictOf,
} from '@/domain/threshold-visit'

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function parsePositive(raw: string): number | null {
  const text = String(raw ?? '').trim()
  if (text === '') return null
  const value = Number(text)
  if (!Number.isFinite(value) || value <= 0) return Number.NaN
  return Math.round(value * 1000) / 1000
}

export function listVisitGroups(): VisitGroup[] {
  return visitState.value.groups
}

export function getVisitGroup(id: string): VisitGroup | undefined {
  return visitState.value.groups.find((group) => group.id === id)
}

/** 在一次不可变更新中修改某个组并落盘。 */
function mutateGroup(id: string, producer: (group: VisitGroup) => VisitGroup): VisitGroup | undefined {
  const state = visitState.value
  let updated: VisitGroup | undefined
  const groups = state.groups.map((group) => {
    if (group.id !== id) return group
    updated = producer(group)
    return updated
  })
  if (!updated) return undefined
  commitVisitState({ ...state, version: state.version + 1, groups })
  return updated
}

function pushEvent(group: VisitGroup, type: string, text: string): VisitGroup['events'] {
  return [...group.events, { at: nowText(), type, text }].slice(-60)
}

function lineageSnapshot(groups: VisitGroup[], page: string, excludeId: string): {
  previousCode: string | null
  previousSummary: string | null
  roundNo: number
} {
  const samePage = groups
    .filter((group) => group.page === page && group.id !== excludeId)
    .sort((a, b) => b.roundNo - a.roundNo || b.createdAt.localeCompare(a.createdAt))
  const latest = samePage[0]
  if (!latest) return { previousCode: null, previousSummary: null, roundNo: 1 }
  const roundNo = Math.max(1, latest.roundNo + 1)
  const detail = latest.rounds
    .map((round) => {
      const verdict = verdictOf(round)
      return `${round.role === 'slow' ? '慢轮' : '快轮'} ${round.ttfbMs ?? '未返回'}ms/${round.limitMs ?? '—'}ms→${verdict}`
    })
    .join('，')
  const conclusion = latest.groupOpinion?.verdict ?? (latest.phase === 'cancelled' ? '已取消' : '未出具整组意见')
  return {
    previousCode: latest.code,
    previousSummary: `上一轮 ${latest.code}（${detail}）整组结论：${conclusion}；仅作轮次对照，不替代本轮证据。`,
    roundNo,
  }
}

/** 发布人新增一组「同一页面两次浏览器访问」验收，上限分别填写（默认 500 / 300）。 */
export function createVisitGroup(input: VisitGroupInput): VisitActionResult {
  const page = input.page.trim()
  if (!page) return { ok: false, message: '请填写两次访问的同一页面路径或 URL' }

  const limit1 = parsePositive(input.limits[0])
  const limit2 = parsePositive(input.limits[1])
  if (limit1 === null || Number.isNaN(limit1)) {
    return { ok: false, message: '第 1 次访问（慢的一轮）的上限必须是正数毫秒，例如 500' }
  }
  if (limit2 === null || Number.isNaN(limit2)) {
    return { ok: false, message: '第 2 次访问（快的一轮）的上限必须是正数毫秒，例如 300' }
  }
  const ttfb1 = parsePositive(input.ttfb[0])
  const ttfb2 = parsePositive(input.ttfb[1])
  if (ttfb1 !== null && Number.isNaN(ttfb1)) return { ok: false, message: '第 1 次访问的实际首字节必须是正数毫秒；结果未返回请留空' }
  if (ttfb2 !== null && Number.isNaN(ttfb2)) return { ok: false, message: '第 2 次访问的实际首字节必须是正数毫秒；结果未返回请留空' }

  const state = visitState.value
  const stamp = compactDateStamp()
  const dateSeq = state.groups.filter((group) => group.code.startsWith(`TTFB-DUAL-${stamp}-`)).length + 1
  const code = `TTFB-DUAL-${stamp}-${String(dateSeq).padStart(2, '0')}`
  const lineage = lineageSnapshot(state.groups, page, '')
  const createdAt = nowText()

  const round1Start = 0
  const round2Start = ttfb1 !== null ? ttfb1 + 120 : 220
  const makeRound = (
    key: string,
    order: number,
    role: VisitRound['role'],
    limit: number,
    ttfb: number | null,
    start: number,
  ): VisitRound => ({
    key,
    order,
    role,
    name: `第 ${order} 次浏览器访问 · ${role === 'slow' ? '慢的一轮' : '快的一轮'}`,
    limitMs: limit,
    ttfbMs: ttfb,
    status: ttfb === null ? 'waiting' : 'measured',
    requestStartMs: start,
    responseStartMs: ttfb === null ? null : start + ttfb,
    measuredAt: ttfb === null ? null : createdAt,
    evidence: '同一页面浏览器访问实测（PerformanceResourceTiming.responseStart）',
  })

  const rounds = [
    makeRound('round-1', 1, 'slow', limit1 as number, ttfb1, round1Start),
    makeRound('round-2', 2, 'fast', limit2 as number, ttfb2, round2Start),
  ]

  const group: VisitGroup = {
    id: uid('vg'),
    code,
    page,
    roundNo: lineage.roundNo,
    roundTitle: '本轮',
    previousCode: lineage.previousCode,
    previousSummary: lineage.previousSummary,
    createdBy: input.createdBy?.trim() || DEFAULT_CREATOR,
    createdAt,
    updatedAt: createdAt,
    rounds,
    phase: rounds.every((round) => verdictOf(round) !== '待返回') ? 'ready' : 'collecting',
    stopRequested: false,
    stopNote: '',
    stoppedAt: null,
    opinions: {},
    groupOpinion: null,
    claims: [],
    cancelledAt: null,
    cancelReason: '',
    events: [
      {
        at: createdAt,
        type: '创建组',
        text: `发布人登记同一页面 ${page} 的两次浏览器访问，两次上限分别填写 ${limit1}ms 与 ${limit2}ms。`,
      },
      ...rounds
        .filter((round) => round.status === 'measured')
        .map((round) => ({
          at: createdAt,
          type: '实测登记',
          text: `${round.role === 'slow' ? '慢的一轮' : '快的一轮'}实际首字节 ${round.ttfbMs}ms，按上限 ${round.limitMs}ms 判定${verdictOf(round)}。`,
        })),
    ],
  }

  commitVisitState({ ...state, version: state.version + 1, groups: [group, ...state.groups] })
  return {
    ok: true,
    message: `已创建验收组 ${code}：按两次访问各自的实际首字节与上限分别验收（慢轮 ${limit1}ms / 快轮 ${limit2}ms）。`,
    group,
  }
}

/** 登记（或修正）某一轮的实际首字节；结果到达后该轮立即给出有效判定。 */
export function recordRoundTtfb(groupId: string, roundKey: string, rawMs: string): VisitActionResult {
  const ms = parsePositive(rawMs)
  if (ms === null || Number.isNaN(ms)) {
    return { ok: false, message: '实际首字节必须是正数毫秒' }
  }
  const group = getVisitGroup(groupId)
  if (!group) return { ok: false, message: `没有找到验收组 ${groupId}` }
  if (!group.rounds.some((round) => round.key === roundKey)) {
    return { ok: false, message: '该组里没有这一次访问' }
  }

  const updated = mutateGroup(groupId, (current) => {
    const rounds = current.rounds.map((round) => {
      if (round.key !== roundKey) return round
      return {
        ...round,
        ttfbMs: ms,
        status: 'measured' as const,
        measuredAt: nowText(),
        responseStartMs: round.requestStartMs + ms,
      }
    })
    const nextPhase =
      current.phase === 'cancelled' || current.phase === 'issued' || current.phase === 'partial-issued' || current.phase === 'claimed'
        ? current.phase
        : rounds.every((round) => verdictOf(round) !== '待返回')
          ? 'ready'
          : 'collecting'
    const target = rounds.find((round) => round.key === roundKey) as VisitRound
    return {
      ...current,
      rounds,
      phase: nextPhase,
      updatedAt: nowText(),
      events: pushEvent(current, '实测登记', `${target.role === 'slow' ? '慢的一轮' : '快的一轮'}实际首字节登记为 ${ms}ms（上限 ${target.limitMs}ms），判定：${verdictOf(target)}。`),
    }
  })
  if (!updated) return { ok: false, message: '登记失败' }
  const round = updated.rounds.find((item) => item.key === roundKey) as VisitRound
  return {
    ok: true,
    message: `${round.role === 'slow' ? '慢的一轮' : '快的一轮'}已按实际首字节 ${ms}ms 验收：${verdictOf(round)}（上限 ${round.limitMs}ms）。`,
    group: updated,
  }
}

/** 值班人要求停止本轮（仅记录停止意向，不自动出具任何意见）。 */
export function requestStopRound(groupId: string, note = ''): VisitActionResult {
  const group = getVisitGroup(groupId)
  if (!group) return { ok: false, message: `没有找到验收组 ${groupId}` }
  if (group.phase === 'cancelled') {
    return { ok: false, message: '整组已经取消，无需再停止本轮；已出具结果仍可在原入口复查。', group }
  }
  const updated = mutateGroup(groupId, (current) => ({
    ...current,
    stopRequested: true,
    stoppedAt: nowText(),
    stopNote: note.trim() || '值班人看到快访问已有实测、整组意见尚未领取，要求停止本轮。',
    updatedAt: nowText(),
    events: pushEvent(current, '停止本轮', note.trim() || '值班人要求停止本轮，本轮暂不整组出具。'),
  }))
  return { ok: true, message: '已记录停止本轮；本轮保持未出具整组意见。', group: updated }
}

/** 出具只适用于某一次访问的单轮意见（例如先交付快访问的通过意见）。 */
export function issueRoundOpinion(
  groupId: string,
  roundKey: string,
  reviewer: string = DEFAULT_REVIEWER,
): VisitActionResult {
  const group = getVisitGroup(groupId)
  if (!group) return { ok: false, message: `没有找到验收组 ${groupId}` }
  if (group.phase === 'cancelled') {
    return { ok: false, message: '整组已取消，不能继续出具尚未出具意见的报告；已出具的结果保留可查。', group }
  }
  const round = group.rounds.find((item) => item.key === roundKey)
  if (!round) return { ok: false, message: '该组里没有这一次访问' }
  const verdict = verdictOf(round)
  if (verdict === '待返回' || round.ttfbMs === null || round.limitMs === null) {
    return { ok: false, message: '该轮实际首字节尚未返回，证据不足，不能出具意见。' }
  }
  if (group.opinions[roundKey]) {
    return { ok: true, message: `该轮意见已经出具：${group.opinions[roundKey].verdict}，无需重复出具。`, group }
  }

  const issuedAt = nowText()
  const ttfbMs = round.ttfbMs as number
  const limitMs = round.limitMs as number
  const conclusion =
    verdict === '通过'
      ? `${round.role === 'slow' ? '慢的一轮' : '快的一轮'}实际首字节 ${ttfbMs}ms，不超过该轮上限 ${limitMs}ms，该次访问验收通过、可办理（本意见仅适用于这一次访问）。`
      : `${round.role === 'slow' ? '慢的一轮' : '快的一轮'}实际首字节 ${ttfbMs}ms，超过该轮上限 ${limitMs}ms，该次访问未达标、不可办理（本意见仅适用于这一次访问）。`

  const updated = mutateGroup(groupId, (current) => ({
    ...current,
    opinions: {
      ...current.opinions,
      [roundKey]: { roundKey, scope: 'round' as const, verdict, role: round.role, limitMs, ttfbMs, conclusion, reviewer, issuedAt },
    },
    phase: current.phase === 'issued' ? 'issued' : 'partial-issued',
    updatedAt: issuedAt,
    events: pushEvent(current, '出具单轮意见', `${reviewer}出具${round.role === 'slow' ? '慢的一轮' : '快的一轮'}意见：${verdict}；仅适用于该次访问，不代表整组获准。`),
  }))
  return {
    ok: true,
    message: `已出具${round.role === 'slow' ? '慢的一轮' : '快的一轮'}意见：${verdict}。该意见只适用于这一次访问，整组不会因此获准。`,
    group: updated,
  }
}

/** 停止本轮并立即为已经有实测的快访问交付单轮意见（题目允许的第一种交付方式）。 */
export function stopAndIssueFastOpinion(
  groupId: string,
  reviewer: string = DEFAULT_REVIEWER,
): VisitActionResult {
  const group = getVisitGroup(groupId)
  if (!group) return { ok: false, message: `没有找到验收组 ${groupId}` }
  if (group.phase === 'cancelled') {
    return { ok: false, message: '整组已取消，不能再交付意见。', group }
  }
  const fast = group.rounds.find((round) => round.role === 'fast')
  if (!fast) return { ok: false, message: '该组缺少快访问轮次' }
  if (verdictOf(fast) === '待返回') {
    return { ok: false, message: '快访问的实际首字节还没返回，无法只交付快访问意见；可以选择「停止本轮，暂不出具意见」。' }
  }

  const stopped = requestStopRound(groupId, '值班人停止本轮，并先交付只适用于快访问的意见。')
  if (!stopped.ok) return stopped
  return issueRoundOpinion(groupId, fast.key, reviewer)
}

/** 值班人在正式领取入口领取整组报告，生成逐轮领取结果回执。 */
export function claimGroup(groupId: string, reviewer: string = DEFAULT_REVIEWER): VisitActionResult {
  const group = getVisitGroup(groupId)
  if (!group) return { ok: false, message: `没有找到验收组 ${groupId}` }
  if (group.phase === 'cancelled') {
    return { ok: false, message: continueClaimGuard(group).message, group }
  }
  const active = [...group.claims].reverse().find((claim) => claim.status === 'active')
  if (active) {
    return {
      ok: true,
      message: '该组已在正式领取入口领取，以下为当前领取结果（按最新实测刷新判定）。',
      group,
      receipt: active.receipt,
    }
  }

  const claimedAt = nowText()
  const claimId = uid('CLM')
  const receipt = buildClaimReceipt(group, reviewer, claimId, claimedAt)
  const claim: ClaimRecord = { id: claimId, reviewer, claimedAt, status: 'active', receipt }

  const updated = mutateGroup(groupId, (current) => ({
    ...current,
    claims: [...current.claims, claim],
    phase: current.phase === 'ready' || current.phase === 'collecting' ? 'claimed' : current.phase,
    updatedAt: claimedAt,
    events: pushEvent(
      current,
      '领取',
      `${reviewer}在正式领取入口领取 ${current.code}：快访问${receipt.fastHandleable ? '可办理' : '暂不可办理'}；整组${receipt.groupApproved ? '已获准' : '未获准'}。`,
    ),
  }))
  return { ok: true, message: receipt.groupConclusion, group: updated, receipt }
}

/** 准备领取时取消整组：保留已出具结果，封死未出具报告的继续领取。 */
export function cancelGroup(groupId: string, reason = '', reviewer: string = DEFAULT_REVIEWER): VisitActionResult {
  const group = getVisitGroup(groupId)
  if (!group) return { ok: false, message: `没有找到验收组 ${groupId}` }
  if (group.phase === 'cancelled') {
    return {
      ok: true,
      message: `整组 ${group.code} 已取消：已出具的结果仍可在原入口说明和复查，尚未出具意见的报告不能继续领取。`,
      group,
    }
  }
  const cancelledAt = nowText()
  const updated = mutateGroup(groupId, (current) => ({
    ...current,
    phase: 'cancelled' as const,
    cancelledAt,
    cancelReason: reason.trim() || `${reviewer} 在准备领取时取消整组。`,
    updatedAt: cancelledAt,
    claims: current.claims.map((claim) => (claim.status === 'active' ? { ...claim, status: 'cancelled' as const } : claim)),
    events: pushEvent(
      current,
      '取消整组',
      `${reviewer}取消整组：${reason.trim() || '准备领取时取消整组'}。已出具的单轮结果保留；取消后不能继续领取尚未出具意见的报告。`,
    ),
  }))
  return {
    ok: true,
    message: `已取消整组 ${group.code}：已出具的结果仍可在原入口说明和复查；取消之后不能继续领取尚未出具意见的报告。`,
    group: updated,
  }
}

/** 两轮本轮证据齐备后，值班人出具正式整组意见。 */
export function issueGroupOpinion(groupId: string, reviewer: string = DEFAULT_REVIEWER): VisitActionResult {
  const group = getVisitGroup(groupId)
  if (!group) return { ok: false, message: `没有找到验收组 ${groupId}` }
  const guard = groupOpinionGuard(group)
  if (!guard.ok) return { ok: false, message: guard.message, group }

  const at = nowText()
  const verdicts = group.rounds.map((round) => verdictOf(round))
  const allPass = verdicts.every((verdict) => verdict === '通过')
  const detail = group.rounds
    .map((round) => `${round.role === 'slow' ? '慢的一轮' : '快的一轮'} ${round.ttfbMs}ms/上限 ${round.limitMs}ms → ${verdictOf(round)}`)
    .join('；')
  const verdict = allPass ? '整组通过' : '整组未达标'
  const conclusion = `依据本轮两次访问的实际首字节分别验收：${detail}。结论：${verdict}（不引用上一轮结果）。`

  const updated = mutateGroup(groupId, (current) => ({
    ...current,
    groupOpinion: { scope: 'group' as const, verdict, conclusion, reviewer, issuedAt: at },
    phase: 'issued' as const,
    updatedAt: at,
    claims: current.claims.map((claim) => (claim.status === 'active' ? { ...claim, status: 'completed' as const } : claim)),
    events: pushEvent(current, '出具整组意见', `${reviewer}出具正式整组意见：${verdict}。${detail}`),
  }))
  return { ok: true, message: `整组意见已出具：${verdict}。`, group: updated }
}

/** 在原入口继续领取：取消后返回守卫说明，同时保留已经出具的结果供界面展示。 */
export function continueClaimAtOriginalEntry(groupId: string): VisitActionResult {
  const group = getVisitGroup(groupId)
  if (!group) return { ok: false, message: `没有找到验收组 ${groupId}` }
  const guard = continueClaimGuard(group)
  return { ok: guard.ok, message: guard.message, group }
}

export function resetVisitGroups(): VisitActionResult {
  const fresh = resetThresholdVisitData()
  return { ok: true, message: '双访问阈值验收数据已重置为初始场景。', group: fresh.groups[0] }
}
