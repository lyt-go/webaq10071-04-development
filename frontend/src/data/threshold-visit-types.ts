// 阈值监控「同一页面两次浏览器访问 · 按实际首字节分别验收」的领域类型。
// 一次验收组（VisitGroup）包含同一页面的两次访问（VisitRound），
// 每轮有各自的上限与实测首字节；组级意见只能在本轮两轮证据齐备后出具。

/** 一轮访问的证据状态：measured=实测首字节已返回；waiting=结果还没返回。 */
export type RoundStatus = 'waiting' | 'measured'

/** 单轮验收结论：待返回表示本轮证据缺失，不能下达标结论。 */
export type RoundVerdict = '通过' | '未达标' | '待返回'

/** 轮次角色：发布人分别按 500ms（慢轮标准）与 300ms（快轮标准）设置上限。 */
export type RoundRole = 'slow' | 'fast'

/**
 * 验收组阶段：
 * collecting       仍有访问的首字节结果未返回
 * ready            两轮实测齐备，尚未领取/出具
 * claimed          值班人已在正式领取入口领取
 * partial-issued   已出具只适用于某一次访问的单轮意见，整组意见未出具
 * issued           整组意见已正式出具
 * cancelled        值班人取消整组（已出具结果保留，未出具报告不得继续领取）
 */
export type GroupPhase =
  | 'collecting'
  | 'ready'
  | 'claimed'
  | 'partial-issued'
  | 'issued'
  | 'cancelled'

export interface VisitRound {
  /** round-1 / round-2 */
  key: string
  /** 实际发起次序（1、2），用于核对请求时序 */
  order: number
  /** 慢的一轮 / 快的一轮 */
  role: RoundRole
  /** 展示名称，如「第 1 次浏览器访问 · 慢的一轮」 */
  name: string
  /** 该轮自己的验收上限（毫秒），两次分别填 500 与 300 */
  limitMs: number | null
  /** 该轮实际首字节时间（毫秒）；null 表示结果尚未返回 */
  ttfbMs: number | null
  status: RoundStatus
  /** 相对验收组时间轴的请求发起时刻（毫秒） */
  requestStartMs: number
  /** 首字节到达时刻（毫秒）= requestStartMs + ttfbMs；未返回为 null */
  responseStartMs: number | null
  /** 实测登记时间（展示文本） */
  measuredAt: string | null
  /** 证据来源说明 */
  evidence: string
}

export interface RoundOpinion {
  roundKey: string
  scope: 'round'
  verdict: '通过' | '未达标'
  role: RoundRole
  limitMs: number
  ttfbMs: number
  conclusion: string
  reviewer: string
  issuedAt: string
}

export interface GroupOpinion {
  scope: 'group'
  verdict: '整组通过' | '整组未达标'
  conclusion: string
  reviewer: string
  issuedAt: string
}

/** 领取结果中每一轮的办理判定，必须能看出快访问能否办理。 */
export interface ClaimReceiptRow {
  roundKey: string
  order: number
  role: RoundRole
  roleLabel: string
  name: string
  limitMs: number | null
  ttfbMs: number | null
  verdict: RoundVerdict
  /** 该轮现在是否可以办理（出具该轮意见） */
  handleable: boolean
  handleText: string
}

export interface ClaimReceipt {
  claimId: string
  groupId: string
  groupCode: string
  page: string
  reviewer: string
  claimedAt: string
  rows: ClaimReceiptRow[]
  /** 快的一轮是否已有实测且通过、可办理 */
  fastHandleable: boolean
  /** 整组是否已获准（只有正式出具整组通过意见才为 true；单轮通过永远不会置真） */
  groupApproved: boolean
  /** 领取结果里给值班人/发布人看的组级结论 */
  groupConclusion: string
  /** 领取时已经出具的单轮意见 key */
  issuedRoundKeys: string[]
}

export interface ClaimRecord {
  id: string
  reviewer: string
  claimedAt: string
  status: 'active' | 'cancelled' | 'completed'
  receipt: ClaimReceipt
}

export interface GroupEvent {
  at: string
  type: string
  text: string
}

export interface VisitGroup {
  id: string
  /** 验收批次号，如 TTFB-DUAL-20261211-01 */
  code: string
  /** 同一页面路径/URL */
  page: string
  /** 该页面的第几轮验收（用于本轮/上一轮对照） */
  roundNo: number
  /** 轮次标题：本轮 / 上一轮 */
  roundTitle: string
  /** 上一轮验收组编号（仅对照，绝不作为本轮证据） */
  previousCode: string | null
  /** 上一轮结论快照文字 */
  previousSummary: string | null
  createdBy: string
  createdAt: string
  updatedAt: string
  rounds: VisitRound[]
  phase: GroupPhase
  /** 值班人是否已要求停止本轮 */
  stopRequested: boolean
  stopNote: string
  stoppedAt: string | null
  /** 已出具的、只适用于单轮访问的意见 */
  opinions: Record<string, RoundOpinion>
  /** 正式整组意见（两轮齐备后才可出具） */
  groupOpinion: GroupOpinion | null
  claims: ClaimRecord[]
  cancelledAt: string | null
  cancelReason: string
  events: GroupEvent[]
}

export interface ThresholdVisitState {
  version: number
  groups: VisitGroup[]
}

export interface VisitGroupInput {
  page: string
  createdBy?: string
  /** 两次访问各自的上限（毫秒），默认场景为 [500, 300] */
  limits: [string, string]
  /** 两次访问的实测首字节原始输入；空字符串表示该轮结果尚未返回 */
  ttfb: [string, string]
}

export interface VisitActionResult {
  ok: boolean
  message: string
  group?: VisitGroup
  receipt?: ClaimReceipt
}
