/**
 * 模型名归一化 —— 只服务于「按名称生成分组」这个**建议**功能（运行期分组是手动的）。
 *
 * 实测各渠道同一模型的叫法差异：
 *   coderts    DeepSeek-V4.1-Flash-1017
 *   pi-ai      deepseek-v4.1-flash-1017
 *   workbuddy  cn:deepseek-v4.1-flash
 *   modelscope deepseek-ai/DeepSeek-V4.1-Flash-1214
 *   tokenbank  DeepSeek-V4.1-Flash
 * 归一化后都得到 `deepseek-v41-flash`。
 *
 * 归一化只影响「建议分组怎么起名」，不改变发给渠道的 model id —— 每个渠道仍然
 * 用自己原来的 exact id 发请求（见 router.js 的 channel.model）。
 *
 * @module src/naming
 */

/** 推理档位 → 数值，用来在一个渠道支持的档位里找「不超过要求」的最高档。 */
export const EFFORT_RANK = Object.freeze({
  off: 0,
  none: 0,
  minimal: 1,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 5,
})

/** 档位 → 中文标签（只用于界面展示）。 */
export const EFFORT_LABEL = Object.freeze({
  off: '关闭',
  none: '关闭',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最高',
})

/**
 * 读一个推理档位的排序权重；未知档位按「高」处理，避免排到极端位置。
 * @param {string} id
 * @returns {number}
 */
export function effortRank(id) {
  const rank = EFFORT_RANK[String(id ?? '').toLowerCase()]
  return typeof rank === 'number' ? rank : 3
}

/** 末尾的 4 位数字通常是网关的构建号/日期戳（-1017、-1214），归一时去掉。 */
const BUILD_SUFFIX = /-(\d{4})$/

/**
 * 归一化一个模型的原始 id。
 * @param {string} raw - 渠道上真实的 model id。
 * @returns {string} 归一化 key（小写、无前缀、无构建号后缀、分隔符统一）。
 */
export function normalizeModelKey(raw) {
  let text = String(raw ?? '').trim().toLowerCase()
  if (text === '') return ''
  // 区域前缀（workbuddy 的 cn:xxx / 某些网关的 global:xxx）
  const colon = text.lastIndexOf(':')
  if (colon >= 0 && colon < text.length - 1) text = text.slice(colon + 1)
  // 组织前缀（modelscope 的 deepseek-ai/xxx）
  const slash = text.lastIndexOf('/')
  if (slash >= 0 && slash < text.length - 1) text = text.slice(slash + 1)
  // 构建号/日期戳后缀
  text = text.replace(BUILD_SUFFIX, '')
  // v4.1 → v41：各家对小数点有无写法不一致，去掉小数点才能合并
  text = text.replace(/\./g, '')
  text = text.replace(/[\s_]+/g, '-')
  text = text.replace(/-+/g, '-').replace(/^-+|-+$/g, '')
  return text
}

/**
 * 把用户配置的别名表（canonical → 原始 id 列表）编成反查表。
 * @param {unknown} aliases
 * @returns {Map<string, string>} 小写原始 id → canonical key
 */
export function buildAliasIndex(aliases) {
  const index = new Map()
  if (aliases === null || typeof aliases !== 'object' || Array.isArray(aliases)) return index
  for (const [rawKey, list] of Object.entries(aliases)) {
    const canonical = normalizeModelKey(rawKey)
    if (canonical === '') continue
    for (const member of Array.isArray(list) ? list : []) {
      const id = String(member ?? '').trim().toLowerCase()
      if (id !== '') index.set(id, canonical)
    }
  }
  return index
}

/**
 * 一个原始 model id 归到哪个 key：别名表优先，其次才是归一化规则。
 * @param {string} rawId
 * @param {Map<string, string>} aliasIndex
 * @returns {string}
 */
export function keyForModel(rawId, aliasIndex) {
  const id = String(rawId ?? '').trim()
  if (id === '') return ''
  const aliased = aliasIndex?.get(id.toLowerCase())
  if (aliased !== undefined) return aliased
  return normalizeModelKey(id) || id.toLowerCase()
}

/** key 切成 token 集合（按 `-` 切）。 */
function tokenSet(key) {
  return new Set(String(key ?? '').split('-').filter(token => token !== ''))
}

/** `left` 的 token 是否全部包含在 `right` 里。 */
function isTokenSubset(left, right) {
  if (left.size === 0) return false
  for (const token of left) if (!right.has(token)) return false
  return true
}

/**
 * 给一个渠道条目挑「按名称合并」时的 key（同时看 id 和显示名）。
 *
 * 只看 id 不够：`kimi-coding` 的 id 是 `k3`（显示名 `Kimi K3`），另一个渠道的
 * id 是 `kimi-k3` —— 这两个其实是同一个模型。规则：
 *
 *   - 两边归一化后相同 → 用这个 key；
 *   - 一边的 token 是另一边的**真子集**（`k3` ⊂ `kimi-k3`、
 *     `deepseek-flash` ⊂ `deepseek-v41-flash`）→ 用更完整的那个；
 *   - token 集合互不包含 → 保持 id 的 key，不瞎合并。
 *
 * 「互不包含」这条很重要：`hy4std` 和 `hy4dev1130b-exp4` 的显示名都叫 `Hy4`，
 * 但它们是两个不同的模型（单价差三倍），按 token 集合不会被合并。
 *
 * 注意：这只用于「建议分组」——真正用哪条渠道、归到哪个分组由用户手动决定。
 *
 * @param {string} rawId - 渠道上的真实 model id
 * @param {string} rawName - 渠道上的显示名
 * @param {Map<string, string>} aliasIndex
 * @returns {string}
 */
export function chooseModelKey(rawId, rawName, aliasIndex) {
  const idKey = keyForModel(rawId, aliasIndex)
  const nameKey = keyForModel(rawName, aliasIndex)
  if (nameKey === '' || idKey === nameKey) return idKey
  if (idKey === '') return nameKey
  const idTokens = tokenSet(idKey)
  const nameTokens = tokenSet(nameKey)
  if (nameTokens.size > idTokens.size && isTokenSubset(idTokens, nameTokens)) return nameKey
  if (idTokens.size > nameTokens.size && isTokenSubset(nameTokens, idTokens)) return idKey
  return idKey
}

/**
 * 该渠道是否声明支持图片输入（absent 视为未知，不算支持）。
 * @param {readonly string[] | undefined} modalities
 * @returns {boolean}
 */
export function supportsImages(modalities) {
  return Array.isArray(modalities) && modalities.includes('image')
}