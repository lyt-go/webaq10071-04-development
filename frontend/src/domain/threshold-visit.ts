import type {
  ClaimReceipt,
  ClaimReceiptRow,
  GroupPhase,
  RoundVerdict,
  RoundRole,
  VisitGroup,
  VisitRound,
} from '@/data/threshold-visit-types'

export const DEFAULT_SLOW_LIMIT_MS = 500
export const DEFAULT_FAST_LIMIT_MS = 300
export const DEFAULT_REVIEWER = '值班人 · 周值'
export const DEFAULT_CREATOR = '发布人 · 林岚'

export const PHASE_LABELS: Record<GroupPhase, string> = {
  collecting: '结果返回中',
  ready: '待领取',
  claimed: '已领取 · 查办中',
  'partial-issued': '已出单轮意见 · 整组未出具',
  issued: '整组意见已出具',
  cancelled: '整组已取消',
}

export const ROLE_LABELS: Record<RoundRole, string> = {
  slow: '慢的一轮',
  fast: '快的一轮',
}

/**
 * 单轮验收：只认本轮登记的实际首字节与该轮自己的上限。
 * 上限按「不超过即通过」处理（超过上限才是未达标）；实测未返回一律「待返回」。
 */
export function verdictOf(round: VisitRound): RoundVerdict {
  if (round.status !== 'measured' || round.ttfbMs === null || round.limitMs === null) {
    return '待返回'
  }
  return round.ttfbMs <= round.limitMs ? '通过' : '未达标'
}

export function roleLabel(role: RoundRole): string {
  return ROLE_LABELS[role]
}

export function roundById(group: VisitGroup, roundKey: string): VisitRound | undefined {
  return group.rounds.find((round) => round.key === roundKey)
}

export function allRoundsMeasured(group: VisitGroup): boolean {
  return group.rounds.length === 2 && group.rounds.every((round) => verdictOf(round) !== '待返回')
}

export function waitingRounds(group: VisitGroup): VisitRound[] {
  return group.rounds.filter((round) => verdictOf(round) === '待返回')
}

/** 该轮现在能否办理（出具单轮意见）：必须有本轮实测且判定明确，组未取消。 */
export function roundHandleable(group: VisitGroup, round: VisitRound): boolean {
  return group.phase !== 'cancelled' && verdictOf(round) !== '待返回'
}

function handleTextFor(group: VisitGroup, round: VisitRound): { handleable: boolean; text: string } {
  const label = ROLE_LABELS[round.role]
  const verdict = verdictOf(round)
  const limit = round.limitMs ?? '—'
  if (verdict === '待返回') {
    return {
      handleable: false,
      text: `${label}上限 ${limit}ms，实际首字节尚未返回：本轮证据缺失，暂不可办理，也不能用上一轮结论替代`,
    }
  }
  const ttfb = round.ttfbMs as number
  if (verdict === '通过') {
    return {
      handleable: roundHandleable(group, round),
      text: `${label}实际首字节 ${ttfb}ms ${ttfb <= (round.limitMs ?? 0) ? '≤' : '>'} 上限 ${limit}ms → 通过，${
        group.phase === 'cancelled' ? '结果保留可复查（整组已取消，不能继续领取新意见）' : '该次访问可办理'
      }`,
    }
  }
  return {
    handleable: false,
    text: `${label}实际首字节 ${ttfb}ms 超过上限 ${limit}ms → 未达标，不可办理`,
  }
}

/**
 * 生成领取结果回执：逐轮说明快访问能否办理；
 * groupApproved 只有在整组意见正式出具为「整组通过」时才为 true，
 * 任何单轮通过（哪怕是快轮）都不能让整组获准。
 */
export function buildClaimReceipt(group: VisitGroup, reviewer: string, claimId: string, claimedAt: string): ClaimReceipt {
  const rows: ClaimReceiptRow[] = group.rounds.map((round) => {
    const handle = handleTextFor(group, round)
    return {
      roundKey: round.key,
      order: round.order,
      role: round.role,
      roleLabel: ROLE_LABELS[round.role],
      name: round.name,
      limitMs: round.limitMs,
      ttfbMs: round.ttfbMs,
      verdict: verdictOf(round),
      handleable: handle.handleable,
      handleText: handle.text,
    }
  })

  const fastRow = rows.find((row) => row.role === 'fast')
  const slowRow = rows.find((row) => row.role === 'slow')
  const fastHandleable = Boolean(fastRow?.handleable && fastRow.verdict === '通过')
  const groupApproved = group.groupOpinion?.verdict === '整组通过'

  let groupConclusion: string
  if (group.phase === 'cancelled') {
    const issued = Object.values(group.opinions)
      .map((opinion) => `${ROLE_LABELS[opinion.role]}已出具「${opinion.verdict}」意见`)
      .join('；')
    groupConclusion =
      `整组已取消：${issued ? `已出具的结果（${issued}）仍可在原入口说明和复查；` : '此前没有出具单轮意见；'}` +
      '尚未出具意见的报告不能继续领取，整组未获准。'
  } else if (group.groupOpinion) {
    groupConclusion = `整组正式意见：${group.groupOpinion.verdict}（${group.groupOpinion.conclusion}）`
  } else if (!allRoundsMeasured(group)) {
    const waitingNames = waitingRounds(group).map((round) => ROLE_LABELS[round.role]).join('、')
    const fastPart = fastRow && fastRow.verdict === '通过'
      ? `快访问已有本轮实测 ${fastRow.ttfbMs}ms（上限 ${fastRow.limitMs}ms）并判定通过，该快访问可单独办理；`
      : ''
    groupConclusion =
      `${fastPart}${waitingNames}的首字节结果尚未返回、本轮证据未齐，整组意见未出具；` +
      '不能仅凭快访问通过就让整组获准，也不会被上一轮通过替代。'
  } else {
    const slowVerdict = slowRow?.verdict
    const fastVerdict = fastRow?.verdict
    groupConclusion =
      `两次本轮实测齐备：慢的一轮 ${slowRow?.ttfbMs ?? '—'}ms（上限 ${slowRow?.limitMs ?? '—'}ms）${slowVerdict}，` +
      `快的一轮 ${fastRow?.ttfbMs ?? '—'}ms（上限 ${fastRow?.limitMs ?? '—'}ms）${fastVerdict}；` +
      (slowVerdict === '未达标'
        ? '存在未达标轮次，整组不予获准，需发布人核对后查办。'
        : '两轮均通过，仍需值班人在正式领取入口出具整组意见后才算获准。')
  }

  return {
    claimId,
    groupId: group.id,
    groupCode: group.code,
    page: group.page,
    reviewer,
    claimedAt,
    rows,
    fastHandleable,
    groupApproved,
    groupConclusion,
    issuedRoundKeys: Object.keys(group.opinions),
  }
}

/** 出具整组意见的前置校验：本轮两次证据必须齐备且组未取消。 */
export function groupOpinionGuard(group: VisitGroup): { ok: boolean; message: string } {
  if (group.phase === 'cancelled') {
    return { ok: false, message: '整组已取消，不能再出具整组意见；已出具的单轮结果仍可复查。' }
  }
  if (!allRoundsMeasured(group)) {
    const names = waitingRounds(group)
      .map((round) => `${ROLE_LABELS[round.role]}（上限 ${round.limitMs ?? '—'}ms）`)
      .join('、')
    return {
      ok: false,
      message: `本轮两次访问证据未齐：${names}的实际首字节尚未返回；缺少本轮证据不能出具整组意见，也不会被上一轮通过替代。`,
    }
  }
  return { ok: true, message: '' }
}

/** 取消后继续在原入口领取的守卫说明。 */
export function continueClaimGuard(group: VisitGroup): { ok: boolean; message: string } {
  if (group.phase !== 'cancelled') {
    return { ok: true, message: '该组仍在领取流程中，可直接查办当前意见。' }
  }
  const issued = Object.values(group.opinions)
    .map((opinion) => `${ROLE_LABELS[opinion.role]}「${opinion.verdict}」意见（${opinion.issuedAt}）`)
    .join('；')
  const unissued = group.rounds
    .filter((round) => !group.opinions[round.key])
    .map((round) => ROLE_LABELS[round.role])
    .join('、')
  return {
    ok: false,
    message:
      `已在原入口（发布审核领取）打开 ${group.code}：${issued ? `已经出具的结果仍可说明——${issued}；` : '该组此前未出具单轮意见；'}` +
      `${unissued ? `但${unissued}尚未出具意见，取消整组后不能继续领取` : '整组意见尚未正式出具，取消后不能继续领取'}。`,
  }
}

/** 时序图横轴范围（毫秒），保证未返回轮与两条请求都能落位。 */
export function timelineHorizonMs(group: VisitGroup): number {
  let maxEnd = 1200
  for (const round of group.rounds) {
    if (round.responseStartMs !== null) {
      maxEnd = Math.max(maxEnd, round.responseStartMs + 160)
    } else {
      // 未返回轮：至少画出请求发起后一段「等待中」的轨道
      maxEnd = Math.max(maxEnd, round.requestStartMs + 320)
    }
  }
  return Math.ceil(maxEnd / 100) * 100
}

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

/** 把 'YYYY-MM-DD HH:mm:ss' 或 ISO 文本格式化为更短的展示形式。 */
export function formatAt(text: string | null | undefined): string {
  if (!text) return '—'
  const match = text.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/)
  if (!match) return text
  const [, , month, day, hour, minute] = match
  return `${month}-${day} ${hour}:${minute}`
}

export function nowText(): string {
  const date = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}:${pad(date.getSeconds())}`
}

export function compactDateStamp(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}
