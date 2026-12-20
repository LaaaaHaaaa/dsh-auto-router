/**
 * 同源 HTTP 接口 —— 设置页（client.js）靠它读状态、改优先级。
 *
 * 安全边界：
 *  - 只挂在自己的前缀下，且只接受文档化的几个路径；
 *  - 写操作要求「同源」：浏览器跨站请求带 Origin 且不匹配 Host 时直接 403，
 *    避免任何网页都能改路由顺序；
 *  - 请求体大小上限 256 KiB。
 *
 * @module src/routes
 */

import { PROVIDER } from './router.js'

/** 路由前缀。client.js 用同一个常量拼地址。 */
export const ROUTE_BASE = '/plugins/dsh-auto-router'

const MAX_BODY_BYTES = 256 * 1024

/**
 * 写 JSON 响应。
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {any} body
 */
function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

/**
 * 是否同源（没有 Origin 头的非浏览器请求视为同源）。
 * @param {import('node:http').IncomingMessage} req
 * @returns {boolean}
 */
function isSameOrigin(req) {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin === '') return true
  try {
    const parsed = new URL(origin)
    return parsed.host === req.headers.host
  } catch {
    return false
  }
}

/**
 * 读 JSON 请求体。
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<any>}
 */
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text === '') return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch (error) {
        reject(new Error(`请求体不是合法 JSON：${error?.message ?? error}`))
      }
    })
    req.on('error', reject)
  })
}

/**
 * 注册所有接口。
 * @param {any} ctx - 插件上下文
 * @param {{ router: import('./router.js').AutoRouter, store: import('./store.js').SettingsStore, live: import('./live.js').LiveTracker, logger: any }} deps
 */
export function registerRoutes(ctx, { router, store, live, logger }) {
  ctx.inject(['webServer'], (webCtx) => {
    /**
     * 统一包一层：同源校验 + 方法校验 + 错误收敛。
     * @param {string} path
     * @param {string} method
     * @param {(req: any, res: any) => Promise<any>} run
     */
    const route = (path, method, run) => {
      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact',
        path: `${ROUTE_BASE}${path}`,
        auth: 'anonymous',
        handler: async (req, res) => {
          if (req.method !== method) {
            json(res, 405, { ok: false, error: `只接受 ${method}` })
            return
          }
          if (!isSameOrigin(req)) {
            json(res, 403, { ok: false, error: '跨站请求被拒绝' })
            return
          }
          try {
            const body = await run(req, res)
            if (body !== undefined) json(res, 200, body)
          } catch (error) {
            logger.warn?.(`[auto-router] ${path} 失败：${error?.message ?? error}`)
            json(res, 500, { ok: false, error: String(error?.message ?? error) })
          }
        },
      }), `auto-router: ${path}`)
    }

    // 读状态
    route('/state', 'GET', async () => ({ ok: true, state: await router.state() }))

    // 整份替换设置（界面提交完整对象，服务端清洗后落盘）
    route('/settings', 'POST', async (req) => {
      const body = await readJson(req)
      const next = body?.settings ?? body
      const saved = store.replace(next)
      router.invalidate()
      // 渠道停用/合并规则变了 → 让模型选择器重新拉一次目录
      try {
        ctx.emit('llm/models-updated', PROVIDER)
      } catch {
        /* 通知失败不影响保存 */
      }
      return { ok: true, settings: saved, state: await router.state() }
    })

    // 胶囊轮询：某个会话此刻正在用/刚用过哪个渠道（很轻，不重扫渠道）
    route('/live', 'POST', async (req) => {
      const body = await readJson(req)
      const sessionId = String(body?.sessionId ?? '').trim()
      if (sessionId === '') throw new Error('缺少 sessionId')
      // 带上默认模型：还没选过模型的新会话要靠它判断「这条会话会不会走 Auto」
      let fallback = null
      try {
        fallback = ctx.get('agentDefaultModel')?.currentSelection?.() ?? null
      } catch {
        /* 没有默认模型服务就不带这一段 */
      }
      return {
        ok: true,
        rev: live.rev,
        live: live.get(sessionId),
        default: fallback === null ? null : { provider: fallback.provider, model: fallback.model },
      }
    })

    // 按名称合并的**建议**分组（不落盘），界面上的「按名称生成」用它
    route('/suggest', 'POST', async () => ({
      ok: true,
      groups: await router.suggest(),
      state: await router.state(),
    }))

    // 清空冷却
    route('/health', 'POST', async () => {
      router.resetHealth()
      return { ok: true, state: await router.state() }
    })

    // 强制重扫渠道
    route('/refresh', 'POST', async () => {
      router.invalidate()
      try {
        ctx.emit('llm/models-updated', PROVIDER)
      } catch {
        /* ignore */
      }
      return { ok: true, state: await router.state() }
    })

    // 把某个合并模型设为默认模型
    route('/default', 'POST', async (req) => {
      const body = await readJson(req)
      const model = String(body?.model ?? '').trim()
      if (model === '') throw new Error('缺少 model')
      const service = ctx.get('agentDefaultModel')
      if (service === undefined) throw new Error('当前 profile 没有默认模型服务，无法设为默认')
      await service.saveSelection({ provider: PROVIDER, model })
      return { ok: true, state: await router.state() }
    })

    /**
     * 真发一次最小请求，验证「这条 Auto 模型现在到底能不能通、通到哪个渠道」。
     * 走的是和会话完全相同的路径（prepareCall → adapter → 渠道），所以能真实
     * 验证路由与切换；代价是一次很小的模型调用。
     */
    route('/probe', 'POST', async (req) => {
      const body = await readJson(req)
      const model = String(body?.model ?? '').trim()
      if (model === '') throw new Error('缺少 model')
      const started = Date.now()
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(new Error('探测超时（30s）')), 30_000)
      try {
        const llm = ctx.llm
        const prepared = await llm.prepareCall(
          { provider: PROVIDER, model, maxTokens: 64 },
          controller.signal,
        )
        const request = {
          ...prepared.config,
          system: 'Reply with the single word: pong',
          messages: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
          signal: controller.signal,
        }
        let text = ''
        let failure = null
        for await (const chunk of prepared.stream(request)) {
          if (chunk?.type === 'text-delta') text += String(chunk.text ?? '')
          if (chunk?.type === 'finish'
            && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) {
            failure = chunk.reason.failure ?? { message: '未知失败', code: 'UNKNOWN' }
          }
        }
        // served 从 state 里取：那条记录已经按「渠道是否还在分组里」校验过
        const state = await router.state()
        return {
          ok: failure === null,
          ms: Date.now() - started,
          reply: text.slice(0, 200),
          served: state.models.find(entry => entry.key === model)?.lastServed ?? null,
          failure,
          state,
        }
      } finally {
        clearTimeout(timer)
      }
    })
  })
}
