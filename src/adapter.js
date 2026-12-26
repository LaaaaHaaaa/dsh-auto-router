/**
 * `auto` provider 的适配器 —— 真正的「按优先级自动挑渠道」发生在这里。
 *
 * 架构：本适配器不实现任何上游协议，它只做**编排**。
 *   1. `listModels('auto')` 把各渠道同名模型合并成一条，模型选择器里就出现
 *      「Auto」分组，每个模型一条。
 *   2. 真正请求时（stream），按优先级依次把请求**转发**给某个真实渠道
 *      （`ctx.llm.stream({ ...options, provider, model })`），并原样透传 chunk。
 *   3. 该渠道失败时按失败类别决定「同渠道重试」还是「立刻换下一个渠道」；
 *      失败过头的渠道进入冷却，后续请求自动跳过。
 *
 * 关键取舍：只有在「还没吐出任何内容」时才允许换渠道。一旦有正文/推理/工具
 * 调用已经发给上层，就不能再重试，否则用户会看到重复内容 —— 这时把错误原样
 * 上报（和普通渠道行为一致）。
 *
 * 过程可见性：每个环节都往 {@link LiveTracker} 打点（开始 / 尝试 / 失败 / 成功），
 * 输入框下方的胶囊据此显示「现在正在用哪个渠道、失败过哪些」。只有会话主请求
 * 会被记录 —— 带 `purpose` 的辅助请求（会话标题、压缩、自动评审）不记，
 * 否则压缩一次就把胶囊里的渠道改掉。
 *
 * @module src/adapter
 */

import { effortRank } from './naming.js'
import { PROVIDER, PROVIDER_NAME, failureOf, shouldSwitchImmediately } from './router.js'

/** 重试退避上限。 */
const MAX_BACKOFF_MS = 4000

/**
 * 这一 chunk 是否算「已经产生内容」，产生内容之后不再换渠道。
 * `block-start` 只是块声明、`usage` 只是尾部统计，都不算内容。
 * @param {any} chunk
 * @returns {boolean}
 */
function commitsStream(chunk) {
  switch (chunk?.type) {
    case 'text-delta':
    case 'reasoning-delta':
    case 'tool-call-delta':
    case 'block-end':
      return true
    default:
      return false
  }
}

/**
 * 请求里是否带图片（决定优先挑支持图片的渠道）。
 * @param {any} messages
 * @returns {boolean}
 */
function wantsImages(messages) {
  if (!Array.isArray(messages)) return false
  for (const message of messages) {
    const content = message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block?.type === 'image') return true
    }
  }
  return false
}

/** 终态错误 chunk。 */
function finishError(failure) {
  return {
    type: 'finish',
    reason: { kind: 'error', failure },
  }
}

/** 终态取消 chunk。 */
function finishAborted(failure) {
  return {
    type: 'finish',
    reason: { kind: 'aborted', failure: failure ?? { message: '请求已取消', code: 'ABORTED' } },
  }
}

/**
 * 可被取消的等待。
 * @param {number} ms
 * @param {AbortSignal} [signal]
 * @returns {Promise<boolean>} 是否等完了（false = 被取消）
 */
function sleep(ms, signal) {
  if (!Number.isFinite(ms) || ms <= 0) return Promise.resolve(true)
  if (signal?.aborted === true) return Promise.resolve(false)
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      signal?.removeEventListener?.('abort', onAbort)
      resolve(true)
    }, ms)
    const onAbort = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(false)
    }
    signal?.addEventListener?.('abort', onAbort, { once: true })
  })
}

/**
 * 按结构实现 DSH 的 `LlmAdapter`（鸭子类型，不继承内核类，避免版本耦合）。
 *
 * ⚠ 基类的**每个**方法都必须实现：内核会直接调用 `adapter.imageRequestTarget()`
 * 等方法而不做存在性检查，缺一个就会在计量/压缩路径上抛 "is not a function"。
 */
export class AutoAdapter {
  /**
   * @param {import('./router.js').AutoRouter} router
   * @param {{ logger?: { info?: Function, warn?: Function, debug?: Function }, live?: import('./live.js').LiveTracker }} [options]
   */
  constructor(router, options = {}) {
    this.router = router
    this.ctx = router.ctx
    this.log = options.logger ?? {}
    /** 会话级实时渠道状态；没传就不记录（探测请求走的是同一条路径）。 */
    this.live = options.live ?? null
  }

  /** 分组显示名 —— 模型选择器里就是这一行标题。 */
  providerInfo(provider) {
    return { id: provider, name: PROVIDER_NAME }
  }

  /**
   * 内核级的重试策略。Auto 自己已经在内部重试并切换渠道了，所以这里把
   * 内核重试关掉（maxRetries 0），避免同一次失败被重试两遍。
   * 注意返回的是**已解析**形状（扁平 backoff 字段），内核不会再跑一遍 schema。
   */
  providerRetryPolicy() {
    return Object.freeze({
      mode: 'normal',
      maxRetries: 0,
      // 非空即可，maxRetries 为 0 时不会用到
      retryableCodes: Object.freeze(['TIMEOUT']),
      initialDelayMs: 800,
      maxDelayMs: MAX_BACKOFF_MS,
      jitterRatio: 0.2,
    })
  }

  /** 图片计价交给内核自己的中性估算。 */
  imageRequestPricing() {
    return undefined
  }

  /** 保留归一化后的原图，不额外缩放。 */
  imageRequestTarget(_provider, _model, image) {
    return {
      width: image.width,
      height: image.height,
      maxImageBytes: image.bytes,
      imageTargetBytes: image.bytes,
    }
  }

  /** 绑定一次「模型解析 + 派发」。 */
  async prepareCall(provider, model, signal) {
    return {
      model: await this.resolveModel(provider, model, signal),
      stream: options => this.stream(options),
    }
  }

  /**
   * 模型选择器读的目录：合并后的模型，每个附一条「N 渠道」徽标和渠道顺序描述。
   * @param {string} provider
   * @returns {Promise<any[]>}
   */
  async listModels(provider) {
    try {
      const catalog = await this.router.catalog()
      return catalog.models.map((model) => ({
        provider,
        id: model.key,
        name: model.name,
        description: model.description,
        badge: {
          text: {
            zh: `${model.candidates.length} 渠道`,
            en: `${model.candidates.length} ${model.candidates.length === 1 ? 'channel' : 'channels'}`,
          },
          tone: 'info',
        },
      }))
    } catch (error) {
      this.log.warn?.(`[auto-router] 目录构建失败：${error?.message ?? error}`)
      return []
    }
  }

  /**
   * 合并后的模型元数据：上下文窗口取所有渠道的最大值，推理档位取并集
   * （这样界面里能选到的档位一定是某个渠道支持的）。
   * @param {string} provider
   * @param {string} model
   * @param {AbortSignal} [signal]
   * @returns {Promise<any>}
   */
  async resolveModel(provider, model, signal) {
    let merged = null
    try {
      merged = await this.router.mergedInfo(model, signal)
    } catch {
      merged = null
    }
    if (merged === null) return { provider, id: model, name: model }
    return {
      provider,
      id: model,
      name: merged.name,
      ...(merged.description === undefined ? {} : { description: merged.description }),
      ...(merged.modalities.length === 0 ? {} : { inputModalities: merged.modalities }),
      ...(merged.contextWindow === undefined ? {} : { context: { contextWindow: merged.contextWindow } }),
      ...(merged.efforts.length === 0
        ? {}
        : {
          reasoning: {
            efforts: merged.efforts.map(id => ({ id, name: id })),
            ...(merged.defaultEffort === undefined ? {} : { defaultEffort: merged.defaultEffort }),
          },
        }),
    }
  }

  /**
   * 主入口：按优先级依次尝试各渠道。
   * @param {any} options GenerateOptions（provider = 'auto'）
   * @returns {AsyncGenerator<any>}
   */
  stream(options) {
    return this.#run(options)
  }

  /**
   * 生成转发给某个真实渠道的 options：把 provider/model 换掉，并按该渠道
   * 真实支持的档位调整 reasoningEffort（合并后界面可能给出它不支持的档位）。
   * @param {any} channel
   * @param {any} options
   * @returns {Promise<any>}
   */
  async #delegateOptions(channel, options) {
    const delegate = { ...options, provider: channel.provider, model: channel.model }
    const info = await this.router.channelInfo(channel, options.signal)
    const efforts = Array.isArray(info?.reasoning?.efforts)
      ? info.reasoning.efforts.map(effort => effort.id).filter(id => typeof id === 'string' && id !== '')
      : []
    const requested = options.reasoningEffort
    if (requested === undefined) {
      delete delegate.reasoningEffort
    } else if (efforts.length === 0) {
      // 该渠道的模型不支持推理档位，去掉这个字段（留着会被内核判为不支持）
      delete delegate.reasoningEffort
    } else if (efforts.includes(requested)) {
      delegate.reasoningEffort = requested
    } else if (effortRank(requested) === 0) {
      // 「关闭思考」但该渠道没有这个档位：不下发档位，别硬塞一个会开思考的档
      delete delegate.reasoningEffort
    } else {
      const wanted = effortRank(requested)
      let best
      for (const id of efforts) {
        const rank = effortRank(id)
        if (rank <= wanted && (best === undefined || rank > effortRank(best))) best = id
      }
      delegate.reasoningEffort = best ?? info?.reasoning?.defaultEffort ?? efforts[0]
    }
    return delegate
  }

  /**
   * 单次尝试：转发给一个渠道，把 chunk 透传出去。
   * 在「已有内容」之前失败时，不把任何 chunk 交给上层，这样换渠道是安全的。
   * @param {any} delegate - 已换好 provider/model 的 options
   * @param {AbortSignal} [signal]
   * @returns {AsyncGenerator<{t:'chunk',c:any}|{t:'failed',failure:any,aborted?:boolean,committed?:boolean}|{t:'done'}>}
   */
  async *#attempt(delegate, signal) {
    let buffered = []
    let committed = false
    const flush = function* () {
      for (const chunk of buffered.splice(0)) yield { t: 'chunk', c: chunk }
    }
    try {
      for await (const chunk of this.ctx.llm.stream(delegate)) {
        if (chunk?.type === 'finish') {
          const reason = chunk.reason ?? {}
          if (reason.kind === 'error' || reason.kind === 'aborted') {
            if (committed) yield* flush()
            yield {
              t: 'failed',
              failure: reason.failure ?? { message: '渠道返回了未知错误', code: 'UNKNOWN' },
              aborted: reason.kind === 'aborted',
              committed,
            }
            return
          }
          yield* flush()
          committed = true
          yield { t: 'chunk', c: chunk }
          yield { t: 'done' }
          return
        }
        if (committed) {
          yield { t: 'chunk', c: chunk }
          continue
        }
        buffered.push(chunk)
        if (commitsStream(chunk)) {
          committed = true
          yield* flush()
        }
      }
      if (committed) {
        yield { t: 'done' }
        return
      }
      yield {
        t: 'failed',
        failure: { message: '渠道返回了空流，没有任何内容', code: 'STREAM_CLOSED' },
        committed: false,
      }
    } catch (error) {
      if (signal?.aborted === true) {
        yield { t: 'failed', failure: { message: '请求已取消', code: 'ABORTED' }, aborted: true, committed }
        return
      }
      yield { t: 'failed', failure: failureOf(error), committed }
    }
  }

  /**
   * @param {any} options
   * @returns {AsyncGenerator<any>}
   */
  async *#run(options) {
    const signal = options.signal
    // 只记录会话主请求：带 purpose 的是辅助请求（标题/压缩/评审），记了会误导胶囊
    const sessionId = typeof options.sessionId === 'string' && options.sessionId !== ''
      && options.purpose === undefined ? options.sessionId : null
    const live = sessionId === null ? null : this.live
    if (signal?.aborted === true) {
      yield finishAborted()
      return
    }

    let plan
    try {
      plan = await this.router.channelPlan(options.model, { wantsImages: wantsImages(options.messages) })
    } catch (error) {
      const failure = failureOf(error)
      live?.finished(sessionId, failure)
      yield finishError(failure)
      return
    }
    if (plan.length === 0) {
      const failure = {
        message: `Auto 路由没有可用渠道：模型 "${options.model}" 没有任何渠道提供（可能都被停用或在模型列表里没有它）`,
        code: 'UNKNOWN_MODEL',
      }
      live?.finished(sessionId, failure)
      yield finishError(failure)
      return
    }

    const settings = this.router.settings.get()
    const retries = Math.max(0, Number(settings.retriesPerChannel ?? 0))
    const backoffBase = Math.max(50, Number(settings.backoffBaseMs ?? 500))
    let lastFailure = null
    live?.begin(sessionId, options.model)

    for (const entry of plan) {
      const channel = entry.channel ?? entry
      if (signal?.aborted === true) {
        yield finishAborted()
        return
      }

      let delegate
      try {
        delegate = await this.#delegateOptions(channel, options)
      } catch (error) {
        const failure = failureOf(error)
        lastFailure = failure
        this.router.markFailed(channel, failure)
        live?.failed(sessionId, channel, failure, false)
        this.log.warn?.(`[auto-router] 渠道 ${channel.provider} 元数据解析失败：${failure.message}`)
        continue
      }

      for (let attempt = 0; attempt <= retries; attempt++) {
        if (attempt > 0) {
          const delay = Math.min(backoffBase * 2 ** (attempt - 1), MAX_BACKOFF_MS)
          this.log.debug?.(`[auto-router] 渠道 ${channel.provider} 第 ${attempt} 次重试，等待 ${delay}ms`)
          const settled = await sleep(delay, signal)
          if (!settled) {
            live?.finished(sessionId, { message: '请求已取消', code: 'ABORTED' }, 'aborted')
            yield finishAborted()
            return
          }
        }

        live?.attempt(sessionId, channel, attempt, retries)
        let failure = null
        for await (const event of this.#attempt(delegate, signal)) {
          if (event.t === 'chunk') {
            yield event.c
            continue
          }
          if (event.t === 'done') {
            this.router.markOk(channel, options.model)
            live?.served(sessionId, channel)
            return
          }
          failure = event
          break
        }

        if (failure === null) {
          this.router.markOk(channel, options.model)
          live?.served(sessionId, channel)
          return
        }
        if (failure.aborted === true || signal?.aborted === true) {
          live?.finished(sessionId, failure.failure, 'aborted')
          yield finishAborted(failure.failure)
          return
        }
        if (failure.failure?.code === 'IMAGE_OFFLOAD_REQUIRED') {
          // 图片预算超限是内核「卸载旧图后重试」的握手信号，不是渠道故障：
          // 必须原样交回内核处理（保留 offloadImages），不能切渠道、不能冷却当前渠道。
          yield finishError(failure.failure)
          return
        }
        lastFailure = failure.failure
        if (failure.committed === true) {
          // 已经吐过内容了，换渠道会造成重复输出 —— 原样上报
          live?.finished(sessionId, failure.failure)
          yield finishError(failure.failure)
          return
        }
        const immediate = shouldSwitchImmediately(failure.failure)
        if (immediate) {
          this.log.warn?.(`[auto-router] 渠道 ${channel.provider} 失败(${failure.failure?.code ?? 'UNKNOWN'})，直接切换下一渠道`)
          live?.failed(sessionId, channel, failure.failure, false)
          break
        }
        const willRetry = attempt < retries
        live?.failed(sessionId, channel, failure.failure, willRetry)
        if (willRetry) continue
        this.log.warn?.(`[auto-router] 渠道 ${channel.provider} 重试 ${retries} 次仍失败(${failure.failure?.code ?? 'UNKNOWN'})，切换下一渠道`)
      }

      this.router.markFailed(channel, lastFailure ?? { message: '渠道失败', code: 'UNKNOWN' })
    }

    const finalFailure = lastFailure ?? { message: 'Auto 路由的所有渠道都失败了', code: 'UNKNOWN' }
    live?.finished(sessionId, finalFailure)
    yield finishError(finalFailure)
  }
}
