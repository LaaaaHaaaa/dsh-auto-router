/**
 * Auto 路由核心：扫描渠道 → 按用户手动分组 → 按组内顺序路由 → 失败冷却。
 *
 * 分组是**手动**的：一个「Auto 模型」= 设置里的一条分组（id / 名字 / 渠道列表，
 * 列表顺序就是优先级）。插件不再按模型名自动合并。`suggest()` 只是保留了一个
 * 「按名称生成」的能力，供首次种子或界面上的显式按钮使用，运行期不会自动应用。
 *
 * 数据来源只有 `ctx.llm`：`listProviders()` 给出已配置的渠道，`listModels()`
 * 给出每个渠道真实可用的模型。所以「DSH 已有的 API key / 可用渠道模型」不需要
 * 插件自己去读环境变量或配置文件 —— 内核已经按配置和凭据解析过了。
 *
 * @module src/router
 */

import { buildAliasIndex, chooseModelKey, effortRank, supportsImages } from './naming.js'

/** 本插件注册的 provider 路由名（模型选择器里的分组 id）。 */
export const PROVIDER = 'auto'

/** 模型选择器里显示的分组名。 */
export const PROVIDER_NAME = 'Auto'

/** 渠道扫描缓存时长：模型菜单每次打开都会重建目录，太短会反复扫全部渠道。 */
const SCAN_TTL_MS = 15_000
/** 单渠道模型元数据（上下文窗口/推理档位）缓存时长。 */
const RESOLVE_TTL_MS = 60_000

/**
 * 403 这类拒绝里出现这些词，说明是凭据问题（整把 key 都不可用），
 * 而不是「这个模型要会员」。用来决定冷却范围：整渠道还是单渠道+单模型。
 */
const CREDENTIAL_HINT = /api[\s_-]?key|unauthori[sz]ed|invalid[\s_-]?key|authentication|鉴权|密钥|key\s*无效|token\s*(?:无效|invalid|expired)/i

/** 名字末尾是构建号/日期戳（`-1017`、`-1214`）时，展示名不优先取它。 */
const BUILD_TAIL = /[-_. ]\d{3,}$/

/**
 * 把一次失败归类。分类同时决定「冷却多久」和「要不要重试」。
 * @param {{ code?: string, status?: number, message?: string }} [failure]
 * @returns {'quota'|'auth'|'rate'|'model'|'size'|'invalid'|'transient'}
 */
export function classifyFailure(failure) {
  const code = String(failure?.code ?? '')
  const status = Number(failure?.status ?? 0)
  const message = String(failure?.message ?? '')

  // 先看强信号：明确的配额码、HTTP 状态。状态优先于 AUTH 之类的泛码 ——
  // 同一个 403 既可能是「key 失效」（整把 key 都废），也可能是「这个模型要
  // 会员」（只该冷却这一条渠道+模型），得看措辞区分。
  if (code === 'QUOTA' || code === 'ACCOUNT_QUOTA') return 'quota'
  if (code === 'RATE_LIMIT' || status === 429) return 'rate'
  if (status === 401) return 'auth'
  if (status === 403) return CREDENTIAL_HINT.test(message) ? 'auth' : 'model'
  if (code === 'AUTH' || code === 'INVALID_CREDENTIAL' || code === 'MISSING_CREDENTIAL'
    || code === 'ACCOUNT_SIGN_IN_REQUIRED' || code === 'ACCOUNT_TOKEN_INVALID') return 'auth'
  if (code === 'UNKNOWN_MODEL' || code === 'MODEL_UNSUPPORTED' || code === 'NO_ADAPTER'
    || code === 'UNSUPPORTED_CONTENT' || code === 'UNSUPPORTED_OPTION' || code === 'UNSUPPORTED_REASONING_EFFORT') return 'model'
  if (code === 'CONTEXT_WINDOW_EXCEEDED' || code === 'IMAGE_OFFLOAD_REQUIRED') return 'size'
  if (code === 'INVALID_REQUEST' || code === 'INVALID_CONFIG') return 'invalid'
  return 'transient'
}

/**
 * 这类失败是否「重试没意义、应当立刻换渠道」。
 *
 * 用户的核心场景是「A key 限额了自动用 B key」，所以配额、鉴权、限流必须
 * 立刻切换；只有瞬时错误（超时、断流、5xx、空回复）才值得在同一渠道重试。
 * @param {{ code?: string, status?: number, message?: string } | undefined} failure
 * @returns {boolean}
 */
export function shouldSwitchImmediately(failure) {
  return classifyFailure(failure) !== 'transient'
}

/** 一条失败信息归一化成 `{ code, message, status?, offloadImages? }`。 */
export function failureOf(error) {
  if (error !== null && typeof error === 'object') {
    const failure = error.failure
    if (failure !== null && typeof failure === 'object') return failure
    const offloadImages = Number(error.offloadImages)
    return {
      message: String(error.message ?? error),
      code: String(error.code ?? 'UNKNOWN'),
      ...(typeof error.status === 'number' ? { status: error.status } : {}),
      ...(Number.isSafeInteger(offloadImages) && offloadImages > 0 ? { offloadImages } : {}),
    }
  }
  return { message: String(error), code: 'UNKNOWN' }
}

/**
 * 从一组候选里挑展示名：优先不带构建号后缀的，其次取最短的（最干净的写法）。
 * 例：`DeepSeek-V4.1-Flash-1017`、`DeepSeek-V4.1-Flash` → 取后者。
 * @param {any[]} candidates
 * @returns {string}
 */
function pickDisplayName(candidates) {
  let best
  let bestScore = Number.POSITIVE_INFINITY
  for (const channel of candidates) {
    const name = String(channel.modelName ?? '').trim()
    if (name === '') continue
    const score = (BUILD_TAIL.test(name) ? 1000 : 0) + name.length
    if (score < bestScore) {
      bestScore = score
      best = name
    }
  }
  return best ?? String(candidates[0]?.model ?? '')
}

/** 渠道引用 → 索引键。 */
function refKey(provider, model) {
  return `${provider}\u0000${model}`
}

/**
 * 渠道扫描 + 分组解析 + 健康状态。
 */
export class AutoRouter {
  /**
   * @param {any} ctx - 插件上下文（需要 `llm`）。
   * @param {import('./store.js').SettingsStore} settings
   * @param {{ info?: Function, warn?: Function, debug?: Function }} [logger]
   */
  constructor(ctx, settings, logger) {
    this.ctx = ctx
    this.settings = settings
    this.log = logger ?? {}
    /** 渠道扫描缓存。 */
    this.scanCache = null
    this.scanAt = 0
    /** @type {Map<string, { at: number, info: any }>} */
    this.resolveCache = new Map()
    /** @type {Map<string, { at: number, value: any }>} */
    this.mergedCache = new Map()
    /** 冷却表：scope（provider 或 provider:model）→ 冷却信息。只存在内存里。 */
    this.health = new Map()
    /** 最近一次成功服务的渠道：分组 id → { provider, model, at }。 */
    this.lastServed = new Map()
    /** 凭据状态缓存（`{ at, value }`）。 */
    this.credentialCache = undefined
  }

  /** 让扫描结果与元数据缓存全部失效（渠道拓扑、模型列表或分组变了）。 */
  invalidate() {
    this.scanCache = null
    this.scanAt = 0
    this.resolveCache.clear()
    this.mergedCache.clear()
  }

  /**
   * 扫描所有渠道（不含 auto 自己）。
   * @param {boolean} [force] - 忽略缓存重新扫描。
   * @returns {Promise<{ providers: any[], channels: any[], failures: any[], at: number }>}
   */
  async scan(force = false) {
    const now = Date.now()
    if (!force && this.scanCache !== null && now - this.scanAt < SCAN_TTL_MS) return this.scanCache

    const settings = this.settings.get()
    const disabled = new Set(settings.disabledChannels)
    const providers = []
    const failures = []
    const channels = []

    for (const provider of this.ctx.llm.listProviders()) {
      if (provider.id === PROVIDER) continue
      const providerDisabled = disabled.has(provider.id)
      let models = []
      if (!providerDisabled) {
        try {
          models = await this.ctx.llm.listModels(provider.id)
        } catch (error) {
          const failure = failureOf(error)
          failures.push({ id: provider.id, name: provider.name ?? provider.id, message: failure.message })
          providers.push({ id: provider.id, name: provider.name ?? provider.id, enabled: false, models: 0, reason: failure.message })
          continue
        }
      }
      providers.push({
        id: provider.id,
        name: provider.name ?? provider.id,
        enabled: !providerDisabled,
        models: Array.isArray(models) ? models.length : 0,
        ...(providerDisabled ? { reason: 'disabled' } : {}),
      })
      for (const model of Array.isArray(models) ? models : []) {
        const id = String(model?.id ?? '')
        if (id === '' || disabled.has(`${provider.id}:${id}`)) continue
        channels.push({
          provider: provider.id,
          providerName: provider.name ?? provider.id,
          model: id,
          modelName: String(model?.name ?? id),
          modalities: Array.isArray(model?.inputModalities) ? [...model.inputModalities] : undefined,
        })
      }
    }

    const scan = { providers, channels, failures, at: now }
    this.scanCache = scan
    this.scanAt = now
    return scan
  }

  /** 扫描结果按 `provider\0model` 建索引。 */
  #channelIndex(scan) {
    const index = new Map()
    for (const channel of scan.channels) index.set(refKey(channel.provider, channel.model), channel)
    return index
  }

  /**
   * 把一条手动分组解析成可路由的模型：找到真实渠道、标出已经失效的引用。
   * @param {{ id: string, name?: string, channels?: Array<{ provider: string, model: string }> }} group
   * @param {Map<string, any>} index
   * @returns {{ key: string, name: string, description: string, candidates: any[], missing: any[] }}
   */
  #resolveGroup(group, index) {
    const candidates = []
    const missing = []
    for (const ref of Array.isArray(group.channels) ? group.channels : []) {
      const provider = String(ref?.provider ?? '')
      const model = String(ref?.model ?? '')
      if (provider === '' || model === '') continue
      const hit = index.get(refKey(provider, model))
      if (hit === undefined) {
        missing.push({ provider, model })
        continue
      }
      candidates.push({ ...hit, key: group.id })
    }
    return {
      key: group.id,
      name: String(group.name ?? '').trim() || group.id,
      description: candidates.map(channel => channel.providerName).join(' → ')
        + (missing.length > 0 ? ` (+${missing.length} 失效)` : ''),
      candidates,
      missing,
    }
  }

  /**
   * 路由视图：只有真的能路由的分组（至少一个渠道还在）才进模型选择器。
   * @param {boolean} [force] - 忽略扫描缓存。
   * @returns {Promise<{ models: any[], providers: any[], channels: any[], failures: any[], at: number }>}
   */
  async catalog(force = false) {
    const scan = await this.scan(force)
    const index = this.#channelIndex(scan)
    const models = []
    for (const group of this.settings.get().groups) {
      const resolved = this.#resolveGroup(group, index)
      if (resolved.candidates.length === 0) continue
      models.push(resolved)
    }
    return { models, providers: scan.providers, channels: models.flatMap(model => model.candidates), failures: scan.failures, at: scan.at }
  }

  /**
   * 按模型名合并的**建议**分组。只在两种地方用：首次种子的初始值、以及界面上
   * 用户主动点「按名称生成」。运行期不会自动套用。
   * @returns {Promise<Array<{ id: string, name: string, channels: Array<{ provider: string, model: string }> }>>}
   */
  async suggest() {
    const scan = await this.scan(true)
    const aliasIndex = buildAliasIndex(this.settings.get().aliases)
    const groups = new Map()
    for (const channel of scan.channels) {
      const key = chooseModelKey(channel.model, channel.modelName, aliasIndex)
      if (key === '') continue
      const group = groups.get(key) ?? { id: key, channels: [], candidates: [] }
      if (!group.channels.some(ref => ref.provider === channel.provider && ref.model === channel.model)) {
        group.channels.push({ provider: channel.provider, model: channel.model })
        group.candidates.push(channel)
      }
      groups.set(key, group)
    }
    return [...groups.values()].map(group => ({
      id: group.id,
      name: pickDisplayName(group.candidates),
      channels: group.channels,
    }))
  }

  /**
   * 某个分组可路由的渠道，按组内顺序排好并带上健康状态。
   * 冷却中的渠道排到最后（而不是直接失败）。
   * @param {string} key
   * @param {{ wantsImages?: boolean }} [options]
   * @returns {Promise<Array<{ channel: any, cooling: any }>>}
   */
  async channelPlan(key, options = {}) {
    const catalog = await this.catalog()
    const model = catalog.models.find(entry => entry.key === key)
    if (model === undefined) return []
    let ordered = [...model.candidates]
    if (options.wantsImages === true) {
      ordered = [
        ...ordered.filter(channel => supportsImages(channel.modalities)),
        ...ordered.filter(channel => !supportsImages(channel.modalities)),
      ]
    }
    const now = Date.now()
    const healthy = []
    const cooling = []
    for (const channel of ordered) {
      const coolingInfo = this.coolingOf(channel, now)
      if (coolingInfo === null) healthy.push({ channel, cooling: null })
      else cooling.push({ channel, cooling: coolingInfo })
    }
    cooling.sort((left, right) => left.cooling.until - right.cooling.until)
    return [...healthy, ...cooling]
  }

  /** 一个渠道的冷却状态（未冷却返回 null）。 */
  coolingOf(channel, now = Date.now()) {
    const scoped = this.health.get(`${channel.provider}:${channel.model}`)
    if (scoped !== undefined && scoped.until > now) return scoped
    const provider = this.health.get(channel.provider)
    if (provider !== undefined && provider.until > now) return provider
    return null
  }

  /**
   * 记录一次成功：清掉该渠道与所属 provider 的冷却，并记下「上次是谁服务的」。
   * @param {any} channel
   * @param {string} [modelKey] - 分组 id
   */
  markOk(channel, modelKey) {
    this.health.delete(channel.provider)
    this.health.delete(`${channel.provider}:${channel.model}`)
    if (typeof modelKey === 'string' && modelKey !== '') {
      this.lastServed.set(modelKey, { provider: channel.provider, model: channel.model, at: Date.now() })
    }
  }

  /**
   * 记录一次失败：按失败类别设置冷却。
   * 配额/鉴权这类「整把 key 都废了」的问题冷却整个渠道；模型不支持/窗口不够
   * 只冷却「渠道 + 模型」这一条。
   * @param {any} channel
   * @param {{ code?: string, message?: string, status?: number }} failure
   * @returns {string} 失败类别
   */
  markFailed(channel, failure) {
    const kind = classifyFailure(failure)
    const settings = this.settings.get()
    const cooldown = Number(settings.cooldownMs?.[kind] ?? 30000)
    if (cooldown > 0) {
      const scope = kind === 'model' || kind === 'size'
        ? `${channel.provider}:${channel.model}`
        : channel.provider
      this.health.set(scope, {
        until: Date.now() + cooldown,
        kind,
        code: String(failure?.code ?? 'UNKNOWN'),
        message: String(failure?.message ?? ''),
      })
      this.log.warn?.(`[auto-router] 渠道 ${channel.provider}/${channel.model} 失败(${kind})，冷却 ${Math.round(cooldown / 1000)}s`)
    }
    return kind
  }

  /**
   * 把配置的思考档位对齐到一个渠道实际支持的档位集合上。
   * 不支持时取「不超过它」的最高档，仍然没有就取最低档；一个都不支持则返回 null。
   * @param {string | null} configured
   * @param {string[]} efforts - 该分组各渠道支持的档位并集
   * @returns {string | null}
   */
  #clampEffort(configured, efforts) {
    if (typeof configured !== 'string' || configured === '' || efforts.length === 0) return null
    if (efforts.includes(configured)) return configured
    const wanted = effortRank(configured)
    // 配的是「关闭思考」但渠道没有这个档位：干脆不下发档位（比硬塞一个
    // 会开启思考的档位更接近本意），而不是退到最低档。
    if (wanted === 0) return null
    let best = null
    for (const id of efforts) {
      const rank = effortRank(id)
      if (rank <= wanted && (best === null || rank > effortRank(best))) best = id
    }
    return best ?? efforts[0]
  }

  /** 清空所有冷却。 */
  resetHealth() {
    this.health.clear()
  }

  /**
   * 「上次由谁服务」——渠道已经被移出分组时返回 null，免得显示过期的记录。
   * @param {string} key - 分组 id
   * @param {{ candidates?: any[] } | undefined} model - 解析后的分组
   * @returns {{ provider: string, model: string, at: number } | null}
   */
  servedOf(key, model) {
    const served = this.lastServed.get(key)
    if (served === undefined) return null
    const candidates = Array.isArray(model?.candidates) ? model.candidates : []
    if (!candidates.some(channel => channel.provider === served.provider && channel.model === served.model)) return null
    return served
  }

  /**
   * 一个渠道的模型元数据（带缓存）。
   * @param {any} channel
   * @param {AbortSignal} [signal]
   * @returns {Promise<any>}
   */
  async channelInfo(channel, signal) {
    const cacheKey = refKey(channel.provider, channel.model)
    const cached = this.resolveCache.get(cacheKey)
    const now = Date.now()
    if (cached !== undefined && now - cached.at < RESOLVE_TTL_MS) return cached.info
    const info = await this.ctx.llm.resolveModelInfo(channel.provider, channel.model, signal)
    this.resolveCache.set(cacheKey, { at: now, info })
    return info
  }

  /**
   * 合并多个渠道的元数据：上下文窗口取最大、推理档位取并集。
   * @param {string} key
   * @param {AbortSignal} [signal]
   * @returns {Promise<any | null>}
   */
  async mergedInfo(key, signal) {
    const cached = this.mergedCache.get(key)
    const now = Date.now()
    if (cached !== undefined && now - cached.at < RESOLVE_TTL_MS) return cached.value

    const catalog = await this.catalog()
    const model = catalog.models.find(entry => entry.key === key)
    if (model === undefined) return null

    const infos = await Promise.all(model.candidates.map(async (channel) => {
      try {
        return await this.channelInfo(channel, signal)
      } catch {
        return null
      }
    }))

    let contextWindow
    const modalities = new Set()
    const efforts = new Set()
    for (const info of infos) {
      if (info === null) continue
      const window = Number(info?.context?.contextWindow ?? 0)
      if (Number.isFinite(window) && window > 0) contextWindow = Math.max(contextWindow ?? 0, window)
      for (const modality of Array.isArray(info?.inputModalities) ? info.inputModalities : []) modalities.add(modality)
      for (const effort of Array.isArray(info?.reasoning?.efforts) ? info.reasoning.efforts : []) {
        if (typeof effort?.id === 'string' && effort.id !== '') efforts.add(effort.id)
      }
    }
    const orderedEfforts = [...efforts].sort((left, right) => effortRank(left) - effortRank(right) || left.localeCompare(right))

    // 分组上配置的「默认思考强度」优先；配了但当前渠道都不支持时，降为不超过它的
    // 最高档（而不是让请求直接报 UNSUPPORTED_REASONING_EFFORT）。
    const group = this.settings.get().groups.find(entry => entry.id === key)
    const configured = typeof group?.effort === 'string' && group.effort !== '' ? group.effort : null
    const effective = this.#clampEffort(configured, orderedEfforts)
    const value = {
      name: model.name,
      description: model.description,
      ...(contextWindow === undefined ? {} : { contextWindow }),
      modalities: [...modalities],
      efforts: orderedEfforts,
      ...(configured === null ? {} : { effortConfigured: configured }),
      ...(configured !== null && effective !== configured ? { effortClamped: effective } : {}),
      // 没配置就不下发 defaultEffort：每个渠道用它自己的默认档位（比强行塞
      // 「第一个渠道的默认档」更符合「跟随渠道」的语义）
      ...(effective === null ? {} : { defaultEffort: effective }),
      channels: model.candidates.length,
    }
    this.mergedCache.set(key, { at: now, value })
    return value
  }

  /**
   * 给界面用的完整状态：手动分组（含失效引用）+ 全部可用渠道 + 健康状态。
   * @returns {Promise<any>}
   */
  async state() {
    const scan = await this.scan(true)
    const settings = this.settings.get()
    const index = this.#channelIndex(scan)
    const now = Date.now()
    const credentials = await this.#credentialState()

    // 每条渠道被哪些分组引用（给「可用渠道」列表做标记）
    const usedBy = new Map()
    for (const group of settings.groups) {
      for (const ref of Array.isArray(group.channels) ? group.channels : []) {
        const key = refKey(String(ref?.provider ?? ''), String(ref?.model ?? ''))
        const list = usedBy.get(key) ?? []
        if (!list.includes(group.id)) list.push(group.id)
        usedBy.set(key, list)
      }
    }

    const models = []
    for (const group of settings.groups) {
      const resolved = this.#resolveGroup(group, index)
      const merged = await this.mergedInfo(resolved.key).catch(() => null)
      models.push({
        key: resolved.key,
        name: resolved.name,
        missing: resolved.missing,
        contextWindow: merged?.contextWindow,
        efforts: merged?.efforts ?? [],
        effort: merged?.effortConfigured ?? null,
        effortEffective: merged?.defaultEffort ?? null,
        effortClamped: merged?.effortClamped ?? null,
        lastServed: this.servedOf(resolved.key, resolved),
        channels: resolved.candidates.map(channel => {
          const cooling = this.coolingOf(channel, now)
          return {
            provider: channel.provider,
            providerName: channel.providerName,
            model: channel.model,
            modelName: channel.modelName,
            supportsImages: supportsImages(channel.modalities),
            ...(cooling === null
              ? {}
              : { coolingUntil: cooling.until, coolingCode: cooling.code, coolingKind: cooling.kind, coolingMessage: cooling.message }),
          }
        }),
      })
    }

    const providerIndex = new Map(scan.providers.map((provider, index) => [provider.id, index]))
    const available = scan.channels
      .map(channel => {
        const cooling = this.coolingOf(channel, now)
        return {
          provider: channel.provider,
          providerName: channel.providerName,
          model: channel.model,
          modelName: channel.modelName,
          supportsImages: supportsImages(channel.modalities),
          usedBy: usedBy.get(refKey(channel.provider, channel.model)) ?? [],
          ...(cooling === null ? {} : { coolingUntil: cooling.until, coolingKind: cooling.kind, coolingCode: cooling.code }),
        }
      })
      .sort((left, right) => (providerIndex.get(left.provider) ?? 0) - (providerIndex.get(right.provider) ?? 0)
        || left.model.localeCompare(right.model))

    let defaultSelection = null
    try {
      const selection = this.ctx.get('agentDefaultModel')?.currentSelection?.()
      if (selection !== null && selection !== undefined) defaultSelection = { provider: selection.provider, model: selection.model }
    } catch {
      /* 没有默认模型服务就省略这一段 */
    }

    return {
      provider: PROVIDER,
      providerName: PROVIDER_NAME,
      scannedAt: scan.at,
      settings,
      default: defaultSelection,
      totals: {
        models: models.filter(model => model.channels.length > 0).length,
        channels: scan.channels.length,
        providers: scan.providers.filter(provider => provider.enabled !== false).length,
        available: available.length,
      },
      providers: scan.providers.map((provider, order) => {
        const cooling = this.health.get(provider.id)
        return {
          id: provider.id,
          name: provider.name,
          enabled: provider.enabled !== false,
          models: provider.models ?? 0,
          order,
          credential: credentials[provider.id] ?? null,
          ...(cooling !== undefined && cooling.until > now
            ? { coolingUntil: cooling.until, coolingCode: cooling.code, coolingKind: cooling.kind, coolingMessage: cooling.message }
            : {}),
        }
      }),
      models,
      available,
      failures: scan.failures,
    }
  }

  /**
   * 每个 provider 的凭据状态（能不能查到 key、配没配）。
   * 读不到就返回空表 —— 界面少一列徽标，不影响路由。
   * @returns {Promise<Record<string, { ref?: string, configured: boolean | null }>>}
   */
  async #credentialState() {
    if (this.credentialCache !== undefined && Date.now() - this.credentialCache.at < 60_000) {
      return this.credentialCache.value
    }
    const value = {}
    try {
      const configurable = this.ctx.llm.listConfigurableProviders?.() ?? []
      const settings = this.ctx.get('settings')
      const credentials = this.ctx.get('credentials')
      if (settings !== undefined && credentials !== undefined) {
        const namespaces = settings.describe({ redactSecrets: true })
        for (const entry of configurable) {
          let profile = namespaces.find(namespace => String(namespace.ns) === entry.settingsNs)?.value
          for (const key of entry.settingsPath ?? []) {
            profile = profile !== null && typeof profile === 'object' ? profile[key] : undefined
          }
          const raw = profile !== null && typeof profile === 'object' ? profile.apiKeyEnv : undefined
          const ref = typeof raw === 'string' && raw !== '' ? raw : undefined
          let configured = null
          if (ref !== undefined) {
            try {
              const described = await credentials.describe(ref)
              configured = described?.configured === true
            } catch {
              configured = null
            }
          }
          value[entry.provider] = { ref, configured }
        }
      }
    } catch {
      /* 凭据探测是锦上添花 */
    }
    this.credentialCache = { at: Date.now(), value }
    return value
  }
}
