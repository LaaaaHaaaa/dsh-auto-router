/**
 * dsh-auto-router —— 把「多个渠道各自的同名模型」合并成模型选择器里的
 * 一个「Auto」分组，并按用户设定的优先级自动挑渠道、失败自动切换。
 *
 * Host 半身职责：
 *   1. 扫描 `ctx.llm` 里所有已配置渠道的模型，按模型名合并；
 *   2. 注册一个 `auto` provider 路由，模型列表就是合并后的模型；
 *   3. 请求进来后按优先级转发给真实渠道，超时/限额/鉴权失败自动换下一个；
 *   4. 提供同源 HTTP 接口给设置页读写优先级（src/routes.js）。
 *
 * 界面在 client.js（设置 → Auto 路由）。
 *
 * @module index
 */

import { AutoAdapter } from './src/adapter.js'
import { LiveTracker } from './src/live.js'
import { AutoRouter, PROVIDER } from './src/router.js'
import { SettingsStore, STORE_PATH } from './src/store.js'
import { registerRoutes } from './src/routes.js'

export const name = 'auto-router'

/** 只声明真正离不开的服务；没有 `llm` 这个插件就没有意义。 */
export const inject = ['llm']

/**
 * @param {any} ctx
 * @param {{ settingsPath?: string, settings?: object }} [config]
 */
export function apply(ctx, config = {}) {
  const logger = ctx.logger ?? console
  const store = new SettingsStore(config?.settingsPath ?? STORE_PATH)
  if (config?.settings !== undefined && config.settings !== null && typeof config.settings === 'object') {
    store.patch(config.settings)
  }
  const router = new AutoRouter(ctx, store, logger)
  // 会话级「正在用哪个渠道」，给输入框下方的胶囊读
  const live = new LiveTracker()
  const adapter = new AutoAdapter(router, { logger, live })

  // 会话销毁时丢掉它的实时记录
  ctx.on('session/disposed', (session) => {
    const id = session?.id ?? session?.sessionId
    if (typeof id === 'string') live.drop(id)
  })

  // 注册 provider 路由；fiber 释放时自动注销
  ctx.effect(() => ctx.llm.registerAdapter([PROVIDER], adapter), 'auto-router: provider route')

  // 渠道拓扑或模型列表变化时让目录失效，下次读取重新扫描
  const invalidate = () => { router.invalidate() }
  ctx.on('llm/adapters-updated', invalidate)
  ctx.on('llm/models-updated', invalidate)

  // 首次启用：按名称合并生成一次初始分组；之后完全由用户在设置页手动维护。
  // 用 `seededGroups` 记住「已经种过了」，重启不会再自动套一遍。
  void (async () => {
    try {
      await router.catalog(true)
      const settings = store.get()
      if (settings.seededGroups || settings.groups.length > 0) {
        logger.info?.(`[auto-router] 就绪：${settings.groups.length} 个手动分组`)
        return
      }
      const groups = await router.suggest()
      store.replace({ ...store.get(), groups, seededGroups: true })
      router.invalidate()
      try {
        ctx.emit('llm/models-updated', PROVIDER)
      } catch {
        /* 通知失败不影响种子 */
      }
      logger.info?.(`[auto-router] 已按名称生成 ${groups.length} 个初始分组，请在「设置 → Auto 路由」里手动调整`)
    } catch (error) {
      logger.warn?.(`[auto-router] 初始化失败：${error?.message ?? error}`)
    }
  })()

  registerRoutes(ctx, { router, store, live, logger })
}