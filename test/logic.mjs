/**
 * 本地逻辑自测（不进插件运行链，只在改动后跑一遍）。
 * 用假 ctx 覆盖：手动分组解析、失效引用、优先级、失败切换、冷却、建议分组。
 *
 *   node test/logic.mjs
 */
import { chooseModelKey, normalizeModelKey } from '../src/naming.js'
import { AutoRouter, failureOf } from '../src/router.js'
import { LiveTracker } from '../src/live.js'
import { AutoAdapter } from '../src/adapter.js'
import { SettingsStore, sanitizeSettings } from '../src/store.js'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { rmSync } from 'node:fs'

const failures = []
function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok   ${name}`)
  } else {
    failures.push(name)
    console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`)
  }
}

// ── 1. 名称归一化（只服务于「按名称生成」） ─────────────────────────────
console.log('按名称生成的关键字')
{
  const same = [
    'DeepSeek-V4.1-Flash-1017',
    'deepseek-v4.1-flash-1017',
    'cn:deepseek-v4.1-flash',
    'deepseek-ai/DeepSeek-V4.1-Flash-1214',
    'DeepSeek-V4.1-Flash',
  ]
  const keys = same.map(normalizeModelKey)
  check('同名模型收敛成同一个 key', new Set(keys).size === 1, keys)
  check('key 形状正确', keys[0] === 'deepseek-v41-flash', keys[0])
  const empty = new Map()
  check('简称并到全称：k3 → kimi-k3', chooseModelKey('k3', 'Kimi K3', empty) === 'kimi-k3')
  check('同显示名但不同模型不合并：hy4std', chooseModelKey('hy4std', 'Hy4', empty) === 'hy4std')
  check('不同模型不会合掉', normalizeModelKey('GLM-5.4') === 'glm-54' && normalizeModelKey('GLM-5.2') === 'glm-52')
}

// ── 假 llm / ctx ─────────────────────────────────────────────────────────
const CHANNEL_ERRORS = new Map() // provider -> 剩余失败次数
const CHANNEL_FAIL = new Map() // provider -> 失败码

const PROVIDERS = [
  {
    id: 'alpha', name: 'alpha', models: [
      { id: 'DeepSeek-V4.1-Flash-1017', name: 'DeepSeek-V4.1-Flash', efforts: ['high'], contextWindow: 200000 },
      { id: 'GLM-5.2', name: 'GLM-5.2', efforts: ['high'], contextWindow: 200000 },
    ],
  },
  {
    id: 'beta', name: 'beta', models: [
      { id: 'deepseek-v4.1-flash', name: 'DeepSeek-V4.1-Flash', efforts: ['low', 'max'], contextWindow: 1000000 },
    ],
  },
  {
    id: 'gamma', name: 'gamma', models: [
      { id: 'DeepSeek-V4.1-Flash', name: 'DeepSeek-V4.1-Flash', contextWindow: 100000, inputModalities: ['text'] },
    ],
  },
]

function makeCtx(providers) {
  const llm = {
    listProviders: () => providers.map(provider => ({ id: provider.id, name: provider.name })),
    listModels: async (id) => (providers.find(provider => provider.id === id)?.models ?? []).map(model => ({
      provider: id, id: model.id, name: model.name, inputModalities: model.inputModalities,
    })),
    resolveModelInfo: async (provider, model) => {
      const entry = providers.find(item => item.id === provider)?.models.find(item => item.id === model)
      if (entry === undefined) throw Object.assign(new Error('unknown model'), { code: 'UNKNOWN_MODEL' })
      return {
        provider, id: model, name: entry.name,
        context: { contextWindow: entry.contextWindow ?? 200000 },
        inputModalities: entry.inputModalities,
        reasoning: entry.efforts
          ? { efforts: entry.efforts.map(effort => ({ id: effort, name: effort })), defaultEffort: entry.efforts.at(-1) }
          : undefined,
      }
    },
    async *stream(options) {
      const provider = options.provider
      const remaining = CHANNEL_ERRORS.get(provider) ?? 0
      if (remaining > 0) {
        CHANNEL_ERRORS.set(provider, remaining - 1)
        const code = CHANNEL_FAIL.get(provider) ?? 'TRANSPORT'
        yield { type: 'finish', reason: { kind: 'error', failure: { message: `boom ${code}`, code } } }
        return
      }
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: `from:${provider}/${options.model}` }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'x' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
    listConfigurableProviders: () => [],
  }
  return { llm, get: () => undefined }
}

async function collect(iterable) {
  const chunks = []
  for await (const chunk of iterable) chunks.push(chunk)
  const last = chunks.at(-1)
  return {
    chunks,
    text: chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''),
    finish: last?.type === 'finish' ? last.reason : null,
  }
}

const storePath = join(tmpdir(), 'auto-router-test-settings.json')
rmSync(storePath, { force: true })
const GROUP_FLASH = 'ds-flash'
function baseGroups() {
  return [
    {
      id: GROUP_FLASH,
      name: 'DeepSeek-V4.1-Flash',
      channels: [
        { provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' },
        { provider: 'beta', model: 'deepseek-v4.1-flash' },
      ],
    },
    { id: 'glm', name: 'GLM-5.2', channels: [{ provider: 'alpha', model: 'GLM-5.2' }] },
  ]
}

function freshRouter(patch) {
  const store = new SettingsStore(storePath)
  store.replace({ ...store.get(), seededGroups: true, disabledChannels: [], ...patch })
  return { store, router: new AutoRouter(makeCtx(PROVIDERS), store, {}) }
}

// ── 2. 设置清洗 ──────────────────────────────────────────────────────────
console.log('设置清洗')
{
  const clean = sanitizeSettings({
    groups: [
      { id: 'a', name: 'A', channels: [{ provider: 'p', model: 'm' }, { provider: 'p', model: 'm' }, { provider: '', model: 'x' }] },
      { id: 'a' },
      { id: '', name: 'x' },
    ],
    seededGroups: true,
  })
  check('分组 id 唯一、渠道去重', clean.groups.length === 1 && clean.groups[0].channels.length === 1, clean.groups)
  check('seededGroups 保留', clean.seededGroups === true)
  check('显式 false 不会被继承覆盖', sanitizeSettings({ seededGroups: false }, clean).seededGroups === false)
}

// ── 3. 分组解析（手动） ──────────────────────────────────────────────────
console.log('手动分组')
{
  const { router } = freshRouter({ groups: baseGroups() })
  const catalog = await router.catalog(true)
  const flash = catalog.models.find(model => model.key === GROUP_FLASH)
  check('分组只包含填入的渠道', flash !== undefined && flash.candidates.length === 2, flash?.candidates.map(c => c.provider))
  check('组内顺序 = 填入顺序', flash.candidates.map(c => c.provider).join(',') === 'alpha,beta', flash.candidates.map(c => c.provider))
  check('没填进分组的渠道不参与路由', catalog.models.every(model => model.candidates.every(channel => channel.provider !== 'gamma')))
  check('空分组不进模型选择器', catalog.models.length === 2, catalog.models.map(model => model.key))
}

// ── 4. 失效引用 ──────────────────────────────────────────────────────────
console.log('失效引用')
{
  const { router } = freshRouter({
    groups: [
      {
        id: 'mixed',
        name: 'Mixed',
        channels: [
          { provider: 'alpha', model: 'GLM-5.2' },
          { provider: 'ghost', model: 'nope' },
        ],
      },
      { id: 'ghostOnly', name: 'Ghost', channels: [{ provider: 'ghost', model: 'nope' }] },
    ],
  })
  const catalog = await router.catalog(true)
  const mixed = catalog.models.find(model => model.key === 'mixed')
  check('失效引用被跳过但仍可用', mixed !== undefined && mixed.candidates.length === 1 && mixed.missing.length === 1, mixed)
  check('全是失效引用的分组不进选择器', catalog.models.every(model => model.key !== 'ghostOnly'))
  const state = await router.state()
  const ghost = state.models.find(model => model.key === 'ghostOnly')
  check('设置页仍能看到失效分组', ghost !== undefined && ghost.missing.length === 1, ghost?.missing)
  check('可用渠道里有 usedBy 标记', state.available.some(item => item.usedBy.includes('mixed')))
}

// ── 5. 失败切换 ──────────────────────────────────────────────────────────
console.log('失败切换')
{
  const { router } = freshRouter({ groups: baseGroups(), retriesPerChannel: 3 })
  const adapter = new AutoAdapter(router, {})

  CHANNEL_ERRORS.clear(); CHANNEL_FAIL.clear()
  CHANNEL_ERRORS.set('alpha', 98); CHANNEL_FAIL.set('alpha', 'QUOTA')
  const first = await collect(adapter.stream({ provider: 'auto', model: GROUP_FLASH, messages: [] }))
  check('配额失败直接换渠道', first.text === 'from:beta/deepseek-v4.1-flash', first.text)
  check('alpha 进入冷却', router.coolingOf({ provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' }) !== null)
  check('beta 正常', router.coolingOf({ provider: 'beta', model: 'deepseek-v4.1-flash' }) === null)

  let alphaCalls = 0
  const { router: router2 } = freshRouter({ groups: baseGroups(), retriesPerChannel: 3 })
  const adapter2 = new AutoAdapter(router2, {})
  const original = router2.ctx.llm.stream
  router2.ctx.llm.stream = function (options) {
    if (options.provider === 'alpha') alphaCalls += 1
    return original.call(this, options)
  }
  CHANNEL_ERRORS.set('alpha', 4); CHANNEL_FAIL.set('alpha', 'TRANSPORT')
  const second = await collect(adapter2.stream({ provider: 'auto', model: GROUP_FLASH, messages: [] }))
  check('瞬时错误重试 3 次（共 4 次尝试）后才切换', alphaCalls === 4, alphaCalls)
  check('最终由 beta 提供服务', second.text === 'from:beta/deepseek-v4.1-flash', second.text)

  const { router: router3 } = freshRouter({ groups: baseGroups(), retriesPerChannel: 3 })
  const adapter3 = new AutoAdapter(router3, {})
  CHANNEL_ERRORS.set('alpha', 2); CHANNEL_FAIL.set('alpha', 'TRANSPORT')
  const third = await collect(adapter3.stream({ provider: 'auto', model: GROUP_FLASH, messages: [] }))
  check('重试成功仍用原渠道', third.text === 'from:alpha/DeepSeek-V4.1-Flash-1017', third.text)
}

// ── 6. 吐过内容后不再切换 ────────────────────────────────────────────────
console.log('中途失败')
{
  const { router } = freshRouter({ groups: baseGroups() })
  const adapter = new AutoAdapter(router, {})
  let betaCalls = 0
  const original = router.ctx.llm.stream
  router.ctx.llm.stream = function (options) {
    if (options.provider === 'alpha') {
      return (async function* () {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'partial' }
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'stream broke', code: 'STREAM_CLOSED' } } }
      })()
    }
    betaCalls += 1
    return original.call(this, options)
  }
  const result = await collect(adapter.stream({ provider: 'auto', model: GROUP_FLASH, messages: [] }))
  check('中途失败不换渠道（避免重复内容）', betaCalls === 0, betaCalls)
  check('已经吐出的内容保留', result.text === 'partial', result.text)
  check('错误原样上报', result.finish?.kind === 'error' && result.finish.failure.code === 'STREAM_CLOSED', result.finish)
}

// ── 7. 推理档位自适应 ────────────────────────────────────────────────────
console.log('推理档位')
{
  const { router } = freshRouter({
    groups: [{
      id: 'flash-prefer-gamma',
      name: 'Flash',
      channels: [
        { provider: 'gamma', model: 'DeepSeek-V4.1-Flash' },
        { provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' },
      ],
    }],
  })
  const adapter = new AutoAdapter(router, {})
  const seen = []
  const original = router.ctx.llm.stream
  router.ctx.llm.stream = function (options) {
    seen.push({ provider: options.provider, effort: options.reasoningEffort })
    return original.call(this, options)
  }
  CHANNEL_ERRORS.clear(); CHANNEL_FAIL.clear()
  await collect(adapter.stream({ provider: 'auto', model: 'flash-prefer-gamma', messages: [], reasoningEffort: 'max' }))
  check('不支持推理的渠道去掉该字段', seen[0].provider === 'gamma' && seen[0].effort === undefined, seen[0])

  seen.length = 0
  CHANNEL_ERRORS.set('gamma', 99); CHANNEL_FAIL.set('gamma', 'QUOTA')
  const { router: router2 } = freshRouter({
    groups: [{
      id: 'flash-prefer-gamma',
      name: 'Flash',
      channels: [
        { provider: 'gamma', model: 'DeepSeek-V4.1-Flash' },
        { provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' },
      ],
    }],
  })
  const adapter2 = new AutoAdapter(router2, {})
  const original2 = router2.ctx.llm.stream
  router2.ctx.llm.stream = function (options) {
    seen.push({ provider: options.provider, effort: options.reasoningEffort })
    return original2.call(this, options)
  }
  await collect(adapter2.stream({ provider: 'auto', model: 'flash-prefer-gamma', messages: [], reasoningEffort: 'max' }))
  const alphaCall = seen.find(entry => entry.provider === 'alpha')
  check('alpha 只支持 high，要求 max 时降为 high', alphaCall?.effort === 'high', alphaCall)
}

// ── 8. 建议分组 / 部分冷却 ───────────────────────────────────────────────
console.log('建议分组与冷却')
{
  const { router } = freshRouter({ groups: baseGroups() })
  const suggested = await router.suggest()
  const flash = suggested.find(group => group.channels.length === 3)
  check('按名称生成把 alpha/beta/gamma 合到一组', flash !== undefined, suggested)
  check('建议分组的 id 按名称归一化', flash?.id === 'deepseek-v41-flash', flash?.id)
  check('建议分组有展示名', flash?.name === 'DeepSeek-V4.1-Flash', flash?.name)
  check('建议分组覆盖所有渠道', suggested.reduce((sum, group) => sum + group.channels.length, 0) === 4, suggested.map(group => group.channels.length))

  const { router: router2 } = freshRouter({
    groups: [{
      id: 'all-cooling',
      name: 'All',
      channels: [
        { provider: 'alpha', model: 'GLM-5.2' },
        { provider: 'beta', model: 'deepseek-v4.1-flash' },
        { provider: 'gamma', model: 'DeepSeek-V4.1-Flash' },
      ],
    }],
    cooldownMs: { quota: 60000, auth: 60000, rate: 60000, transient: 60000, model: 60000, size: 60000 },
  })
  for (const provider of ['alpha', 'beta', 'gamma']) router2.markFailed({ provider, model: 'x' }, { code: 'QUOTA' })
  const plan = await router2.channelPlan('all-cooling')
  check('冷却渠道排后面但仍参与', plan.length === 3, plan.map(entry => entry.channel.provider))
  CHANNEL_ERRORS.clear(); CHANNEL_FAIL.clear()
  const adapter = new AutoAdapter(router2, {})
  const result = await collect(adapter.stream({ provider: 'auto', model: 'all-cooling', messages: [] }))
  check('冷却期间依然能拿到回复', result.text.startsWith('from:'), result.text)
}

// ── 9. 默认思考强度 ──────────────────────────────────────────────────────
console.log('默认思考强度')
{
  const { router } = freshRouter({
    groups: [{
      id: 'effort-low',
      name: 'Flash',
      effort: 'low',
      channels: [
        { provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' },
        { provider: 'beta', model: 'deepseek-v4.1-flash' },
      ],
    }],
  })
  const merged = await router.mergedInfo('effort-low')
  check('配置的档位成为默认档位', merged.defaultEffort === 'low', merged.defaultEffort)
  check('生效档位原样回显', merged.effortConfigured === 'low' && merged.effortClamped === undefined, merged)
  const resolved = await new AutoAdapter(router, {}).resolveModel('auto', 'effort-low')
  check('适配器把默认档位交给内核', resolved.reasoning?.defaultEffort === 'low', resolved.reasoning)

  // 配置的档位渠道都不支持 → 降档，而不是让请求报错
  const { router: router2 } = freshRouter({
    groups: [{
      id: 'effort-max',
      name: 'Flash',
      effort: 'max',
      channels: [{ provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' }],
    }],
  })
  const clamped = await router2.mergedInfo('effort-max')
  check('不支持的档位自动降档', clamped.defaultEffort === 'high', clamped)
  check('降档会在界面上说明', clamped.effortClamped === 'high' && clamped.effortConfigured === 'max', clamped)

  // 没配 effort → 不干预，沿用渠道默认
  const { router: router3 } = freshRouter({
    groups: [{
      id: 'effort-auto',
      name: 'Flash',
      channels: [{ provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' }],
    }],
  })
  const auto = await router3.mergedInfo('effort-auto')
  check('未配置时不下发档位（真正跟随渠道）', auto.effortConfigured === undefined && auto.defaultEffort === undefined, auto)

  // 配「关闭思考」但渠道没有 off 档位：不下发档位，而不是退到最低档
  const { router: router5 } = freshRouter({
    groups: [{ id: 'effort-off', name: 'Flash', effort: 'off', channels: [{ provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' }] }],
  })
  const off = await router5.mergedInfo('effort-off')
  check('配置 off 但渠道不支持时不下发档位', off.defaultEffort === undefined, off)

  // 没有推理档位的渠道：配了也不炸，只是不生效
  const { router: router4 } = freshRouter({
    groups: [{ id: 'no-reasoning', name: 'Text', effort: 'low', channels: [{ provider: 'gamma', model: 'DeepSeek-V4.1-Flash' }] }],
  })
  const none = await router4.mergedInfo('no-reasoning')
  check('渠道不支持推理时不报错、不下发档位', none.efforts.length === 0 && none.defaultEffort === undefined, none)
}

// ── 10. 默认模型指向的分组被删掉时，报错要清楚 ───────────────────────────
console.log('分组不存在')
{
  const { router } = freshRouter({ groups: baseGroups() })
  const adapter = new AutoAdapter(router, {})
  const result = await collect(adapter.stream({ provider: 'auto', model: 'no-such-group', messages: [] }))
  check('给出明确错误码', result.finish?.kind === 'error' && result.finish.failure.code === 'UNKNOWN_MODEL', result.finish)
}

// ── 11. 实时渠道状态（胶囊数据源）──────────────────────────────────────
console.log('实时渠道状态')
{
  const live = new LiveTracker()
  check('未知会话读到 null', live.get('nope') === null)

  const { router } = freshRouter({ groups: baseGroups(), retriesPerChannel: 2 })
  const adapter = new AutoAdapter(router, { live })

  // alpha 配额耗尽 → 立刻切 beta；过程要如实记下来
  CHANNEL_ERRORS.clear(); CHANNEL_FAIL.clear()
  CHANNEL_ERRORS.set('alpha', 98); CHANNEL_FAIL.set('alpha', 'QUOTA')
  await collect(adapter.stream({
    provider: 'auto', model: GROUP_FLASH, messages: [], sessionId: 's1',
  }))
  let snap = live.get('s1')
  check('记录了最终服务的渠道', snap?.status === 'served' && snap.channel?.provider === 'beta', snap)
  check('记录了失败过的渠道', snap?.history.length === 1 && snap.history[0].provider === 'alpha', snap?.history)
  check('失败原因带着错误码', snap?.history[0].code === 'QUOTA', snap?.history[0])
  check('立刻切换的失败标记 willRetry=false', snap?.history[0].willRetry === false, snap?.history[0])
  check('快照是副本（改它不影响内部状态）', (() => {
    const before = live.get('s1').history.length
    snap.history.push({ provider: 'x', model: 'y', providerName: 'x', code: 'X', message: '', willRetry: false, at: 1 })
    return live.get('s1').history.length === before
  })())

  // 瞬时错误：同渠道重试只保留一条，且标 willRetry
  const { router: router2 } = freshRouter({ groups: baseGroups(), retriesPerChannel: 2 })
  const live2 = new LiveTracker()
  const adapter2 = new AutoAdapter(router2, { live: live2 })
  CHANNEL_ERRORS.set('alpha', 2); CHANNEL_FAIL.set('alpha', 'TIMEOUT')
  await collect(adapter2.stream({
    provider: 'auto', model: GROUP_FLASH, messages: [], sessionId: 's2',
  }))
  snap = live2.get('s2')
  check('重试成功后同一渠道只记一条', snap?.history.length === 1, snap?.history)
  check('成功收尾', snap?.status === 'served' && snap.channel?.provider === 'alpha', snap)

  // 全部失败
  const { router: router3 } = freshRouter({ groups: baseGroups(), retriesPerChannel: 0 })
  const live3 = new LiveTracker()
  const adapter3 = new AutoAdapter(router3, { live: live3 })
  CHANNEL_ERRORS.set('alpha', 9); CHANNEL_FAIL.set('alpha', 'QUOTA')
  CHANNEL_ERRORS.set('beta', 9); CHANNEL_FAIL.set('beta', 'QUOTA')
  await collect(adapter3.stream({
    provider: 'auto', model: GROUP_FLASH, messages: [], sessionId: 's3',
  }))
  snap = live3.get('s3')
  check('全部失败时状态为 failed', snap?.status === 'failed', snap)
  check('两个渠道都记进历史', snap?.history.length === 2, snap?.history.map(entry => entry.provider))
  check('带着最后一条失败原因', snap?.error?.code === 'QUOTA', snap?.error)

  // 辅助请求（带 purpose）不记录，否则压缩一次就把胶囊里的渠道改掉
  const { router: router4 } = freshRouter({ groups: baseGroups() })
  const live4 = new LiveTracker()
  const adapter4 = new AutoAdapter(router4, { live: live4 })
  CHANNEL_ERRORS.clear(); CHANNEL_FAIL.clear()
  await collect(adapter4.stream({
    provider: 'auto', model: GROUP_FLASH, messages: [], sessionId: 's4', purpose: 'session-title',
  }))
  check('辅助请求不记录', live4.get('s4') === null)

  // 丢弃会话
  live4.begin('s5', GROUP_FLASH)
  check('丢弃前能读到', live4.get('s5') !== null)
  live4.drop('s5')
  check('丢弃后读不到', live4.get('s5') === null)

  // LRU：超过上限时淘汰最久没碰的会话
  const live5 = new LiveTracker()
  for (let index = 0; index < 70; index++) live5.begin('sess-' + index, 'g')
  check('会话数受上限约束', live5.sessions.size <= 64, live5.sessions.size)
  check('最久没碰的被淘汰', live5.get('sess-0') === null)
  check('最近的还在', live5.get('sess-69') !== null)
}

// ── IMAGE_OFFLOAD_REQUIRED 是内核卸载图片握手，不是渠道故障 ──────────────
console.log('图片预算超限握手透传')
{
  check('failureOf 保留 plain 对象上的 offloadImages', failureOf({ message: 'budget', code: 'IMAGE_OFFLOAD_REQUIRED', offloadImages: 2 }).offloadImages === 2)
  check('failureOf 保留 Error 实例上的 offloadImages', failureOf(Object.assign(new Error('budget'), { code: 'IMAGE_OFFLOAD_REQUIRED', offloadImages: 4 })).offloadImages === 4)

  for (const mode of ['chunk', 'throw']) {
    const calls = []
    const baseCtx = makeCtx(PROVIDERS)
    const ctx = {
      ...baseCtx,
      llm: {
        ...baseCtx.llm,
        async *stream(options) {
          calls.push(options.provider)
          if (options.provider === 'alpha') {
            const failure = { code: 'IMAGE_OFFLOAD_REQUIRED', message: 'Request images exceed budget', offloadImages: 3 }
            if (mode === 'throw') throw Object.assign(new Error(failure.message), failure)
            yield { type: 'finish', reason: { kind: 'error', failure } }
            return
          }
          yield { type: 'text-delta', index: 0, text: 'from:beta' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      },
    }
    const store = new SettingsStore(storePath)
    store.replace({
      ...store.get(), seededGroups: true,
      groups: [{ id: 'offload-g', name: 'Offload', channels: [{ provider: 'alpha', model: 'DeepSeek-V4.1-Flash-1017' }, { provider: 'beta', model: 'deepseek-v4.1-flash' }] }],
    })
    const router = new AutoRouter(ctx, store, {})
    const adapter = new AutoAdapter(router, {})
    const result = await collect(adapter.stream({ provider: 'auto', model: 'offload-g', messages: [] }))
    check(`(${mode}) IMAGE_OFFLOAD_REQUIRED 原样交回内核且带 offloadImages`, result.finish?.kind === 'error' && result.finish.failure.code === 'IMAGE_OFFLOAD_REQUIRED' && result.finish.failure.offloadImages === 3, result.finish)
    check(`(${mode}) 不切换下一渠道`, calls.join(',') === 'alpha', calls)
    const channel = (await router.channelPlan('offload-g'))[0]?.channel
    check(`(${mode}) 不冷却当前健康渠道`, channel !== undefined && router.coolingOf(channel) === null, channel && router.coolingOf(channel))
  }
}


rmSync(storePath, { force: true })

console.log(failures.length === 0 ? '\n全部通过' : `\n${failures.length} 项失败: ${failures.join(', ')}`)
process.exit(failures.length === 0 ? 0 : 1)
