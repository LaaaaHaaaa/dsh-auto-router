/**
 * 插件自己的设置存储。
 *
 * 为什么不写进 cordis.patch.yml 的插件 config：那份 config 由 Loader 托管，
 * 改一个非 volatile 字段会**重启插件**（路由注册被撤销、冷却状态清零）。优先级
 * 调整是高频操作，所以这里用独立的小 JSON 落在 `~/.dsh/auto-router.json`，
 * 改完立刻生效、不重启、不影响进行中的请求。
 *
 * @module src/store
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** 默认设置。任何一项都可以被文件内容覆盖。 */
export const DEFAULTS = Object.freeze({
  version: 2,
  /**
   * 手动分组：一个「Auto 模型」= 一条分组。
   * `channels` 的顺序就是路由优先级（第一个先试）。
   */
  groups: Object.freeze([]),
  /** 是否已经生成过一次初始分组（避免重启后又把自动结果套回来）。 */
  seededGroups: false,
  /** 全局渠道顺序（provider id 数组）；只影响「可用渠道」列表的排序。 */
  channelOrder: Object.freeze([]),
  /** 旧版字段（按模型名的自动合并顺序），保留以免老配置报错。 */
  modelOrder: Object.freeze({}),
  /** 停用的渠道：`provider` 或 `provider:model`，停用的不会出现在可用渠道里。 */
  disabledChannels: Object.freeze([]),
  /** 单渠道失败后重试几次才切下一个渠道（0 = 不重试，直接切）。 */
  retriesPerChannel: 3,
  /** 重试退避基数（毫秒），按 2^n 增长，最多 4 秒。 */
  backoffBaseMs: 500,
  /** 各类失败后的冷却时长（毫秒）：冷却期内该渠道排到最后。 */
  cooldownMs: Object.freeze({
    quota: 600000,
    auth: 900000,
    rate: 60000,
    transient: 30000,
    model: 300000,
    size: 120000,
  }),
  /** 手动合并规则：{ [canonical key]: [原始 model id, ...] }。 */
  aliases: Object.freeze({}),
})

const LIMITS = Object.freeze({
  retriesPerChannel: [0, 20],
  backoffBaseMs: [50, 30000],
  cooldown: [0, 86400000],
})

const COOLDOWN_KEYS = Object.freeze(['quota', 'auth', 'rate', 'transient', 'model', 'size'])

/** 默认存储路径。 */
export const STORE_PATH = join(homedir(), '.dsh', 'auto-router.json')

/**
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function clampInt(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

/**
 * 清洗字符串数组：去重、去空、保留顺序。
 * @param {unknown} value
 * @returns {string[]}
 */
function uniqueStrings(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const out = []
  for (const item of value) {
    const text = String(item ?? '').trim()
    if (text === '' || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

/**
 * 把任意输入合并到一份合法设置上（未知字段丢弃、类型错误回退默认值）。
 * @param {unknown} input
 * @param {typeof DEFAULTS} base
 * @returns {typeof DEFAULTS}
 */
export function sanitizeSettings(input, base = DEFAULTS) {
  const source = input !== null && typeof input === 'object' ? input : {}
  const cooldownSource = source.cooldownMs !== null && typeof source.cooldownMs === 'object' ? source.cooldownMs : {}

  // 手动分组：id 唯一、名字去空白、渠道引用去重且保留顺序
  const groups = []
  const seenIds = new Set()
  for (const raw of Array.isArray(source.groups) ? source.groups : []) {
    if (raw === null || typeof raw !== 'object') continue
    const id = String(raw.id ?? '').trim().slice(0, 120)
    if (id === '' || seenIds.has(id)) continue
    const channels = []
    const seenRefs = new Set()
    for (const ref of Array.isArray(raw.channels) ? raw.channels : []) {
      if (ref === null || typeof ref !== 'object') continue
      const provider = String(ref.provider ?? '').trim()
      const model = String(ref.model ?? '').trim()
      if (provider === '' || model === '') continue
      const key = `${provider}\u0000${model}`
      if (seenRefs.has(key)) continue
      seenRefs.add(key)
      channels.push({ provider, model })
    }
    seenIds.add(id)
    // 默认思考强度：空字符串/缺省 = 跟随渠道自己的默认档位
    const effort = String(raw.effort ?? '').trim().slice(0, 40)
    groups.push({
      id,
      name: String(raw.name ?? '').trim().slice(0, 160) || id,
      channels,
      ...(effort === '' ? {} : { effort }),
    })
  }

  const modelOrder = {}
  const rawOrder = source.modelOrder !== null && typeof source.modelOrder === 'object' ? source.modelOrder : {}
  for (const [key, list] of Object.entries(rawOrder)) {
    const providers = uniqueStrings(list)
    const cleanKey = String(key ?? '').trim()
    if (cleanKey !== '' && providers.length > 0) modelOrder[cleanKey] = providers
  }

  const aliases = {}
  const rawAliases = source.aliases !== null && typeof source.aliases === 'object' ? source.aliases : {}
  for (const [key, list] of Object.entries(rawAliases)) {
    const members = uniqueStrings(list)
    const cleanKey = String(key ?? '').trim()
    if (cleanKey !== '' && members.length > 0) aliases[cleanKey] = members
  }

  const cooldownMs = {}
  for (const key of COOLDOWN_KEYS) {
    const fallback = base.cooldownMs?.[key] ?? DEFAULTS.cooldownMs[key]
    const [min, max] = LIMITS.cooldown
    cooldownMs[key] = clampInt(cooldownSource[key], min, max, fallback)
  }

  return {
    version: 2,
    groups,
    seededGroups: source.seededGroups === true || base.seededGroups === true && source.seededGroups === undefined,
    channelOrder: uniqueStrings(source.channelOrder),
    modelOrder,
    disabledChannels: uniqueStrings(source.disabledChannels),
    retriesPerChannel: clampInt(source.retriesPerChannel, ...LIMITS.retriesPerChannel, base.retriesPerChannel),
    backoffBaseMs: clampInt(source.backoffBaseMs, ...LIMITS.backoffBaseMs, base.backoffBaseMs),
    cooldownMs,
    aliases,
  }
}

/**
 * 文件 + 内存两份状态的设置存储。
 */
export class SettingsStore {
  /**
   * @param {string} [path] - 存储文件路径（默认 `~/.dsh/auto-router.json`）。
   */
  constructor(path = STORE_PATH) {
    this.path = path
    this.value = this.#read()
  }

  /** 读取文件；文件缺失或损坏时回落到默认值（不让坏文件把插件打死）。 */
  #read() {
    try {
      if (!existsSync(this.path)) return sanitizeSettings({}, DEFAULTS)
      const parsed = JSON.parse(readFileSync(this.path, 'utf8'))
      return sanitizeSettings(parsed, DEFAULTS)
    } catch {
      return sanitizeSettings({}, DEFAULTS)
    }
  }

  /**
   * 当前设置（只读快照，调用方不要直接改）。
   * @returns {typeof DEFAULTS}
   */
  get() {
    return this.value
  }

  /**
   * 整份替换（界面提交的完整设置）。
   * @param {unknown} next
   * @returns {typeof DEFAULTS} 落盘后的设置
   */
  replace(next) {
    this.value = sanitizeSettings(next, DEFAULTS)
    this.#write()
    return this.value
  }

  /**
   * 局部合并（插件 config / 环境变量之类的初始化覆盖）。
   * @param {unknown} patch
   * @returns {typeof DEFAULTS}
   */
  patch(patch) {
    const merged = {
      ...this.value,
      ...(patch !== null && typeof patch === 'object' ? patch : {}),
    }
    this.value = sanitizeSettings(merged, this.value)
    return this.value
  }

  /** 原子写：先写临时文件再 rename，避免半份 JSON。 */
  #write() {
    try {
      const dir = this.path.slice(0, Math.max(0, this.path.lastIndexOf('/')))
      if (dir !== '') mkdirSync(dir, { recursive: true })
      const tmp = `${this.path}.tmp`
      writeFileSync(tmp, JSON.stringify(this.value, null, 2), { encoding: 'utf8', mode: 0o600 })
      renameSync(tmp, this.path)
      return true
    } catch {
      // 落盘失败不影响内存里的设置（本次运行仍然生效）
      return false
    }
  }
}