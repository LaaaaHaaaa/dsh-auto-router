/**
 * 「当前用的是哪个渠道」的实时记录 —— 给输入框下方的胶囊用。
 *
 * 为什么单独一个模块：路由本身（router.js）只关心「挑哪个渠道、失败了怎么切」，
 * 而胶囊要的是**过程**：正在试哪个渠道、这是第几次重试、之前哪些渠道失败过、
 * 最后由谁服务成功。这些是会话级的瞬时状态，和分组配置、冷却表都不同维度。
 *
 * 记录由 adapter 在真实请求里打点（begin / attempt / failed / served / finished），
 * 只在「会话主请求」上记录：带 `purpose` 的辅助请求（会话标题、压缩、自动评审）
 * 不算，否则压缩一次就把胶囊里的渠道改掉，会误导。
 *
 * 状态只在内存里，进程重启即清空 —— 它描述的是「此刻」，不该持久化。
 *
 * @module src/live
 */

/** 最多记住多少个会话的实时状态（超出按最近使用淘汰）。 */
const MAX_SESSIONS = 64

/** 单个请求最多记多少条失败渠道（防止无限切换把胶囊撑爆）。 */
const MAX_HISTORY = 8

/**
 * 把一条渠道引用压成 JSON 安全的快照。
 * @param {any} channel
 * @returns {{ provider: string, model: string, providerName: string } | null}
 */
function channelOf(channel) {
  if (channel === null || typeof channel !== 'object') return null
  const provider = String(channel.provider ?? '')
  if (provider === '') return null
  return {
    provider,
    model: String(channel.model ?? ''),
    providerName: String(channel.providerName ?? provider),
  }
}

/**
 * 把一条失败压成 JSON 安全的快照。
 * @param {any} failure
 * @returns {{ code: string, message: string }}
 */
function failureOf(failure) {
  return {
    code: String(failure?.code ?? 'UNKNOWN'),
    message: String(failure?.message ?? ''),
  }
}

/**
 * 会话级实时渠道状态。
 */
export class LiveTracker {
  constructor() {
    /** @type {Map<string, any>} sessionId → 状态（Map 的插入顺序即最近使用顺序） */
    this.sessions = new Map()
    /** 每次状态变化 +1，前端用它判断「要不要重绘」。 */
    this.rev = 0
  }

  /**
   * 取（或建）一个会话槽，并把这次访问挪到 LRU 末尾。
   * @param {string} sessionId
   * @returns {any}
   */
  #slot(sessionId) {
    const existing = this.sessions.get(sessionId)
    if (existing !== undefined) {
      this.sessions.delete(sessionId)
      this.sessions.set(sessionId, existing)
      return existing
    }
    const created = {
      group: '',
      status: 'idle',
      channel: null,
      attempt: 0,
      retries: 0,
      history: [],
      error: null,
      startedAt: 0,
      updatedAt: 0,
      rev: 0,
    }
    this.sessions.set(sessionId, created)
    while (this.sessions.size > MAX_SESSIONS) {
      const oldest = this.sessions.keys().next()
      if (oldest.done === true) break
      this.sessions.delete(oldest.value)
    }
    return created
  }

  /** 记一次变化：刷新时间戳与版本号。 */
  #touch(state) {
    this.rev += 1
    state.rev = this.rev
    state.updatedAt = Date.now()
  }

  /**
   * 一次 Auto 请求开始（重置这一会话的上一次结果）。
   * @param {string} sessionId
   * @param {string} group - 分组 id
   */
  begin(sessionId, group) {
    const state = this.#slot(sessionId)
    state.group = String(group ?? '')
    state.status = 'trying'
    state.channel = null
    state.attempt = 0
    state.retries = 0
    state.history = []
    state.error = null
    state.startedAt = Date.now()
    this.#touch(state)
  }

  /**
   * 准备向某个渠道发第 `attempt` 次尝试（0 = 首次）。
   * @param {string} sessionId
   * @param {any} channel
   * @param {number} attempt
   * @param {number} retries - 该渠道最多重试几次
   */
  attempt(sessionId, channel, attempt, retries) {
    const state = this.#slot(sessionId)
    state.status = 'trying'
    state.channel = channelOf(channel)
    state.attempt = Number.isFinite(attempt) ? attempt : 0
    state.retries = Number.isFinite(retries) ? retries : 0
    state.error = null
    this.#touch(state)
  }

  /**
   * 某个渠道失败。
   * @param {string} sessionId
   * @param {any} channel
   * @param {any} failure
   * @param {boolean} willRetry - 稍后还会在同一渠道重试（界面据此显示「重试中」而不是「已切换」）
   */
  failed(sessionId, channel, failure, willRetry) {
    const state = this.#slot(sessionId)
    const entry = { ...(channelOf(channel) ?? { provider: '', model: '', providerName: '' }), ...failureOf(failure), willRetry: willRetry === true, at: Date.now() }
    // 同一渠道重试只保留最新一条，避免「第1次、第2次…」把胶囊刷满
    const last = state.history.at(-1)
    if (last !== undefined && last.provider === entry.provider && last.model === entry.model) state.history[state.history.length - 1] = entry
    else state.history.push(entry)
    if (state.history.length > MAX_HISTORY) state.history.splice(0, state.history.length - MAX_HISTORY)
    this.#touch(state)
  }

  /**
   * 某个渠道成功服务了这次请求。
   * @param {string} sessionId
   * @param {any} channel
   */
  served(sessionId, channel) {
    const state = this.#slot(sessionId)
    state.status = 'served'
    state.channel = channelOf(channel)
    state.error = null
    this.#touch(state)
  }

  /**
   * 这次请求结束但没有成功（全部渠道失败 / 中途失败 / 被取消）。
   * @param {string} sessionId
   * @param {any} failure
   * @param {'failed'|'aborted'} [status]
   */
  finished(sessionId, failure, status = 'failed') {
    const state = this.#slot(sessionId)
    state.status = status
    state.error = failureOf(failure)
    this.#touch(state)
  }

  /**
   * 读一个会话的快照（不改动 LRU 顺序，避免只读的轮询把活跃会话挤掉）。
   * @param {string} sessionId
   * @returns {any | null}
   */
  get(sessionId) {
    const state = this.sessions.get(sessionId)
    if (state === undefined) return null
    return {
      group: state.group,
      status: state.status,
      channel: state.channel === null ? null : { ...state.channel },
      attempt: state.attempt,
      retries: state.retries,
      history: state.history.map(entry => ({ ...entry })),
      error: state.error === null ? null : { ...state.error },
      startedAt: state.startedAt,
      updatedAt: state.updatedAt,
      rev: state.rev,
    }
  }

  /**
   * 丢掉一个会话（会话销毁时调用）。
   * @param {string} sessionId
   */
  drop(sessionId) {
    if (this.sessions.delete(sessionId)) this.rev += 1
  }

  /** 清空全部。 */
  clear() {
    if (this.sessions.size > 0) this.rev += 1
    this.sessions.clear()
  }
}