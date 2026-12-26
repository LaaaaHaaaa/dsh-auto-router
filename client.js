window.__ModuleLoader__.load({
  id: '@laaaaaahaaaaa/dsh-auto-router',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    const PKG = 'dsh-auto-router'
    const NS = 'dsh-auto-router'

    // ── 主题 token（全部走宿主别名，跟随明暗切换）──────────────────────────
    const T = {
      text: 'var(--dsw-alias-label-primary, #1f2328)',
      sub: 'var(--dsw-alias-label-secondary, #59636e)',
      faint: 'var(--dsw-alias-label-tertiary, #8b949e)',
      bg: 'var(--dsw-alias-bg-layer-1, #ffffff)',
      bg2: 'var(--dsw-alias-bg-layer-2, #f6f8fa)',
      border: 'var(--dsw-alias-border-l1, #d0d7de)',
      borderStrong: 'var(--dsw-alias-border-l2, #b6c2cf)',
      brand: 'var(--dsw-alias-brand-primary, #0969da)',
      ok: 'var(--dsw-alias-state-success-primary, #1a7f37)',
      err: 'var(--dsw-alias-state-error-primary, #cf222e)',
      warn: 'var(--dsw-alias-state-warn-primary, #9a6700)',
    }

    const S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13, color: T.text },
      card: {
        background: T.bg, border: '1px solid ' + T.border, borderRadius: 12,
        padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0,
      },
      head: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
      title: { fontSize: 13.5, fontWeight: 600, color: T.text, margin: 0 },
      hint: { fontSize: 12, color: T.sub, lineHeight: 1.6, margin: 0 },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11.5, color: T.sub, wordBreak: 'break-all' },
      nw: { whiteSpace: 'nowrap', flex: '0 0 auto' },
      row: { display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderTop: '1px solid ' + T.border, minWidth: 0 },
      pill: {
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 7px',
        borderRadius: 999, fontSize: 11, lineHeight: '17px', whiteSpace: 'nowrap',
        border: '1px solid ' + T.border, color: T.sub, background: T.bg2,
      },
      dot: { width: 7, height: 7, borderRadius: 999, background: T.ok, flex: '0 0 auto' },
      btn: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
        padding: '4px 10px', borderRadius: 7, fontSize: 12, cursor: 'pointer',
        border: '1px solid ' + T.border, background: T.bg, color: T.text, lineHeight: '18px',
      },
      btnPrimary: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
        padding: '4px 12px', borderRadius: 7, fontSize: 12, cursor: 'pointer',
        border: '1px solid ' + T.brand, background: T.brand, color: '#fff', lineHeight: '18px',
      },
      btnDanger: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
        padding: '4px 10px', borderRadius: 7, fontSize: 12, cursor: 'pointer',
        border: '1px solid ' + T.border, background: T.bg, color: T.err, lineHeight: '18px',
      },
      btnIcon: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 24, height: 22, borderRadius: 6, fontSize: 11, cursor: 'pointer',
        border: '1px solid ' + T.border, background: T.bg, color: T.sub, lineHeight: 1,
      },
      input: {
        padding: '3px 8px', borderRadius: 6, border: '1px solid ' + T.border,
        background: T.bg, color: T.text, fontSize: 12, lineHeight: '18px', width: 82,
        minWidth: 0, boxSizing: 'border-box',
      },
      select: {
        padding: '3px 8px', borderRadius: 6, border: '1px solid ' + T.border,
        background: T.bg, color: T.text, fontSize: 12, lineHeight: '18px', maxWidth: 420,
      },
      sub: { paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 2 },
    }

    // ── 文案：优先走宿主 locale 服务，拿不到就按浏览器语言取内置字典 ──────
    const DICT = {
      zh: {
        nav: 'Auto 路由',
        title: 'Auto 路由',
        intro: '分组完全手动：一个分组 = 模型选择器里「Auto」下的一条模型，组内渠道从上到下依次尝试；某个渠道限额/鉴权失败或重试 3 次还不行，就自动换下一个。',
        where: '入口：输入框下方的模型选择器 → 分组「Auto」→ 选具体模型。',
        summary: '{models} 个可用模型 · {available} 个可用渠道 · 扫描于 {time}',
        refresh: '刷新',
        refreshing: '刷新中…',
        resetHealth: '清空冷却',
        loading: '加载中…',
        failed: '读取失败：{error}',
        groupsCard: '模型分组（手动）',
        groupsHint: '这些就是模型选择器里「Auto」下面的条目。点一行展开，组内渠道顺序就是优先级，可上移/下移/移除/新增。',
        newGroup: '+ 新建分组',
        generateByName: '按名称生成…',
        generateConfirm: '会按模型名自动合并出分组，并覆盖当前所有分组。继续？',
        generated: '已按名称生成 {n} 个分组，可继续手动调整',
        deleteGroup: '删除',
        confirmDeleteGroup: '删除分组「{name}」？',
        groupName: '名称',
        groupId: '模型 ID',
        groupIdHint: '模型选择器里保存的就是这个 ID；改它会让你已选它的会话需要重选。',
        idTaken: '模型 ID 与其它分组重复，未保存',
        addChannel: '添加渠道',
        pickChannel: '选择要加入的渠道…',
        add: '添加',
        remove: '移除',
        missingTitle: '{n} 个渠道引用已失效（渠道被删或模型改名），不会参与路由',
        missingRef: '{provider} / {model}',
        noGroups: '还没有分组。先「新建分组」，再往里添加渠道。',
        emptyGroup: '这个分组还没有渠道，不会出现在模型选择器里。',
        availableCard: '可用渠道',
        providersCard: '渠道与 Key',
        noChoices: '没有可加的渠道',
        availableHint: '这里列出扫描到的全部渠道模型（含未被分组使用的）。加完新渠道后点「刷新」拿最新的。',
        usedBy: '用于 {groups}',
        usedByNone: '未使用',
        disabledNote: '另有 {n} 个渠道被停用，不会出现在上面。',
        restoreAll: '全部恢复',
        tuningCard: '重试与冷却',
        tuningHint: '单个渠道失败后先重试若干次，仍失败才切换下一渠道。配额、鉴权、限流这类失败立刻切换（重试没有意义）。',
        retries: '每个渠道重试次数',
        backoff: '重试退避基数（毫秒）',
        cooldownQuota: '配额耗尽冷却（秒）',
        cooldownAuth: '鉴权失败冷却（秒）',
        cooldownRate: '限流冷却（秒）',
        cooldownTransient: '瞬时错误冷却（秒）',
        save: '保存',
        saved: '已保存',
        defaultCard: '默认模型',
        defaultHint: '把某个 Auto 模型设为新会话的默认模型，之后新建会话直接走自动路由。',
        setDefault: '设为默认',
        currentDefault: '当前默认：{provider} / {model}',
        effortLabel: '默认思考强度',
        effortFollow: '跟随渠道默认',
        effortHint: '选一个档位后，新选择这条 Auto 模型的会话默认用它；不选则跟渠道自己的默认档位。',
        effortNone: '这个分组的渠道都没有声明推理档位，无法设置。',
        effortClamped: '配置的 {want} 当前渠道都不支持，已自动降为 {got}。',
        effortPill: '思考 {id}',
        capsuleIdle: '等待发送',
        capsuleTrying: '正在用 {provider}',
        capsuleRetry: '正在用 {provider}（重试 {attempt}/{retries}）',
        capsuleServed: '{provider}',
        capsuleFailed: '全部渠道失败',
        capsuleAborted: '已取消',
        capsuleLast: '上次 {provider}',
        capsulePrev: '前 {n} 个渠道失败',
        capsuleTitle: 'Auto 路由 · 分组 {group}',
        capsuleHint: '点开查看这次请求的渠道过程',
        cooling: '冷却 {left}',
        healthy: '可用',
        modelsCount: '{n} 渠道',
        keyOn: 'Key 已配置',
        keyOff: 'Key 未配置',
        keyUnknown: 'Key 未知',
        expand: '展开',
        probe: '测一下',
        probing: '测试中…',
        probeOk: '通了 · {ms}ms · 由 {provider} 服务 · 回复「{reply}」',
        probeFail: '不通：{error}',
        failures: '以下渠道读取模型失败：{list}',
        rules: '说明：一个分组里的渠道必须是「provider + 该 provider 自己的 model id」；同一个模型名在不同渠道下的 id 可能不同，插件按你填的那条渠道原样发请求。',
      },
      en: {
        nav: 'Auto routing',
        title: 'Auto routing',
        intro: 'Groups are fully manual: one group is one "Auto" entry in the model selector, and its channels are tried top to bottom. A channel that rejects the request, runs out of quota, or fails three retries switches to the next one automatically.',
        where: 'Where: the model selector under the composer → group "Auto" → pick a model.',
        summary: '{models} usable models · {available} channels · scanned {time}',
        refresh: 'Refresh',
        refreshing: 'Refreshing…',
        resetHealth: 'Clear cooldowns',
        loading: 'Loading…',
        failed: 'Could not load: {error}',
        groupsCard: 'Model groups (manual)',
        groupsHint: 'These are the entries under "Auto" in the model selector. Expand one row to reorder, remove or add its channels; the order is the priority.',
        newGroup: '+ New group',
        generateByName: 'Generate from names…',
        generateConfirm: 'This merges channels by model name and overwrites every current group. Continue?',
        generated: 'Generated {n} groups from names; adjust them as needed',
        deleteGroup: 'Delete',
        confirmDeleteGroup: 'Delete group "{name}"?',
        groupName: 'Name',
        groupId: 'Model ID',
        groupIdHint: 'The model selector stores this ID; changing it makes sessions that already selected it need a new pick.',
        idTaken: 'Model ID is already used by another group; not saved',
        addChannel: 'Add channel',
        pickChannel: 'Pick a channel to add…',
        add: 'Add',
        remove: 'Remove',
        missingTitle: '{n} channel references are gone (provider removed or model renamed) and are skipped',
        missingRef: '{provider} / {model}',
        noGroups: 'No groups yet. Create one, then add channels to it.',
        emptyGroup: 'This group has no channels yet, so it does not appear in the model selector.',
        availableCard: 'Available channels',
        providersCard: 'Channels and keys',
        noChoices: 'No channels left to add',
        availableHint: 'Every scanned channel model, including ones no group uses. After adding a channel, hit Refresh for the latest list.',
        usedBy: 'used by {groups}',
        usedByNone: 'unused',
        disabledNote: '{n} channels are disabled and hidden here.',
        restoreAll: 'Restore all',
        tuningCard: 'Retries and cooldowns',
        tuningHint: 'A failing channel is retried a few times before switching. Quota, auth and rate-limit failures switch immediately, since retrying cannot help.',
        retries: 'Retries per channel',
        backoff: 'Retry backoff base (ms)',
        cooldownQuota: 'Quota cooldown (s)',
        cooldownAuth: 'Auth cooldown (s)',
        cooldownRate: 'Rate-limit cooldown (s)',
        cooldownTransient: 'Transient cooldown (s)',
        save: 'Save',
        saved: 'Saved',
        defaultCard: 'Default model',
        defaultHint: 'Make one Auto model the default for new sessions, so they route automatically.',
        setDefault: 'Set as default',
        currentDefault: 'Current default: {provider} / {model}',
        effortLabel: 'Default reasoning effort',
        effortFollow: 'Follow channel default',
        effortHint: 'Sessions that pick this Auto model start with this effort; leave it empty to follow each channel\'s own default.',
        effortNone: 'No channel in this group declares reasoning efforts.',
        effortClamped: 'Configured {want} is not supported by the current channels; using {got}.',
        effortPill: 'think {id}',
        capsuleIdle: 'Waiting for a request',
        capsuleTrying: 'Using {provider}',
        capsuleRetry: 'Using {provider} (retry {attempt}/{retries})',
        capsuleServed: '{provider}',
        capsuleFailed: 'Every channel failed',
        capsuleAborted: 'Cancelled',
        capsuleLast: 'Last: {provider}',
        capsulePrev: '{n} earlier channels failed',
        capsuleTitle: 'Auto routing · group {group}',
        capsuleHint: 'Click for the channel trail of this request',
        cooling: 'cooling {left}',
        healthy: 'ready',
        modelsCount: '{n} channels',
        keyOn: 'Key configured',
        keyOff: 'No key',
        keyUnknown: 'Key unknown',
        expand: 'Expand',
        probe: 'Test',
        probing: 'Testing…',
        probeOk: 'Works · {ms}ms · served by {provider} · replied "{reply}"',
        probeFail: 'Failed: {error}',
        failures: 'These channels failed to list models: {list}',
        rules: 'A channel is one provider plus that provider\'s own model id. The same model may have a different id per channel; each request uses the id you entered here verbatim.',
      },
    }

    let translate = null

    function browserLang() {
      try {
        const raw = String(navigator.language || 'en').toLowerCase()
        if (raw.startsWith('zh')) return 'zh'
        return raw.slice(0, 2)
      } catch {
        return 'en'
      }
    }

    /** 取文案：宿主 locale 服务优先，回落内置字典（en/zh）。 */
    function tr(key, params) {
      if (translate !== null) {
        try {
          const text = translate(key, params || {})
          if (typeof text === 'string' && text !== key) return text
        } catch {
          /* 服务报错就回落 */
        }
      }
      const dict = DICT[browserLang()] || DICT.en
      const text = dict[key] ?? DICT.en[key] ?? DICT.zh[key] ?? key
      if (!params) return text
      return text.replace(/\{(\w+)\}/g, (whole, name) => {
        const value = params[name]
        return value === undefined || value === null ? whole : String(value)
      })
    }

    // ── 小工具 ─────────────────────────────────────────────────────────────
    function endpoint(path) {
      try {
        return new URL('plugins/' + PKG + path, document.baseURI).toString()
      } catch {
        return '/plugins/' + PKG + path
      }
    }

    async function request(path, body) {
      const response = await fetch(endpoint(path), {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
      })
      let data = null
      try {
        data = await response.json()
      } catch {
        data = null
      }
      if (!response.ok || (data && data.ok === false)) {
        throw new Error((data && data.error) || ('HTTP ' + response.status))
      }
      return data
    }

    function fmtDuration(ms) {
      const seconds = Math.max(0, Math.ceil(Number(ms) / 1000))
      if (seconds < 60) return seconds + 's'
      const minutes = Math.floor(seconds / 60)
      return minutes + 'm' + (seconds % 60 ? ' ' + (seconds % 60) + 's' : '')
    }

    function fmtTime(ms) {
      try {
        return new Date(Number(ms)).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      } catch {
        return '—'
      }
    }

    function fmtNum(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      if (number >= 1e6) return Number((number / 1e6).toFixed(2)) + 'M'
      if (number >= 1e3) return Number((number / 1e3).toFixed(0)) + 'K'
      return String(number)
    }

    function moveItem(list, index, delta) {
      const target = index + delta
      if (target < 0 || target >= list.length) return list
      const copy = list.slice()
      const [item] = copy.splice(index, 1)
      copy.splice(target, 0, item)
      return copy
    }

    function refValue(provider, model) {
      return provider + '\u0000' + model
    }

    /** 从一个名字推一个不冲突的模型 id。 */
    function uniqueId(base, taken) {
      const start = String(base || 'model').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'model'
      if (!taken.includes(start)) return start
      for (let index = 2; index < 999; index++) {
        const candidate = start + '-' + index
        if (!taken.includes(candidate)) return candidate
      }
      return start + '-' + Date.now()
    }

    // ── 基础控件 ───────────────────────────────────────────────────────────
    function Button(props) {
      const style = props.primary ? S.btnPrimary : (props.danger ? S.btnDanger : S.btn)
      return h('button', {
        type: 'button',
        onClick: props.onClick,
        disabled: props.disabled === true,
        title: props.title || undefined,
        'aria-label': props.label || undefined,
        style: Object.assign({}, style, props.disabled ? { opacity: 0.55, cursor: 'default' } : null, props.style || null),
      }, props.children)
    }

    function IconButton(props) {
      return h('button', {
        type: 'button',
        onClick: props.onClick,
        disabled: props.disabled === true,
        title: props.title,
        'aria-label': props.title,
        style: Object.assign({}, S.btnIcon, props.disabled ? { opacity: 0.45, cursor: 'default' } : null),
      }, props.children)
    }

    function Pill(props) {
      return h('span', {
        style: Object.assign({}, S.pill, props.style || null),
        title: props.title || undefined,
      }, props.dot ? h('span', { style: Object.assign({}, S.dot, { background: props.dot }) }) : null, props.children)
    }

    /** 冷却倒计时：自己跑一秒一次的小计时器，过期后自己消失。 */
    function CoolingBadge(props) {
      const [now, setNow] = useState(() => Date.now())
      const until = Number(props.until)
      useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
      }, [])
      const left = until - now
      if (!Number.isFinite(left) || left <= 0) return null
      return h(Pill, {
        style: { color: T.warn, borderColor: T.warn },
        dot: T.warn,
        title: (props.message || '') + (props.code ? ' · ' + props.code : ''),
      }, tr('cooling', { left: fmtDuration(left) }))
    }

    function KeyPill(props) {
      const credential = props.credential
      if (!credential || credential.configured === null) return null
      return h(Pill, {
        dot: credential.configured ? T.ok : T.err,
        title: credential.ref || '',
      }, tr(credential.configured ? 'keyOn' : 'keyOff'))
    }

    /**
     * 受控感较弱的输入框：本地立刻回显，失焦/回车才提交。
     * 父组件用 key 控制重挂载，所以服务端值变了会重新渲染成新值。
     */
    function CommitInput(props) {
      const [value, setValue] = useState(String(props.value ?? ''))
      const commit = () => {
        const next = value.trim()
        if (next === '' || next === String(props.value ?? '')) {
          setValue(String(props.value ?? ''))
          return
        }
        props.onCommit(next)
      }
      return h('input', {
        type: 'text',
        value,
        placeholder: props.placeholder,
        disabled: props.disabled === true,
        'aria-label': props.placeholder,
        onChange: (event) => setValue(event.target.value),
        onBlur: commit,
        onKeyDown: (event) => {
          if (event.key === 'Enter' && !event.nativeEvent?.isComposing) {
            event.preventDefault()
            event.currentTarget.blur()
          }
          if (event.key === 'Escape') {
            setValue(String(props.value ?? ''))
            event.currentTarget.blur()
          }
        },
        style: Object.assign({}, S.input, { width: props.width === undefined ? '100%' : props.width, flex: '1 1 auto' }, props.style || null),
      })
    }

    // ── 设置页 ─────────────────────────────────────────────────────────────
    function AutoRouterPage() {
      const [state, setState] = useState(null)
      const [error, setError] = useState(null)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [expanded, setExpanded] = useState({})
      const [probes, setProbes] = useState({})
      const [pickers, setPickers] = useState({})

      const applyResponse = useCallback((data) => {
        if (data && data.state) setState(data.state)
        setError(null)
      }, [])

      const load = useCallback(async () => {
        try {
          applyResponse(await request('/state'))
        } catch (cause) {
          setError(String(cause && cause.message ? cause.message : cause))
        }
      }, [applyResponse])

      useEffect(() => { void load() }, [load])

      const run = useCallback(async (path, body, message) => {
        setBusy(true)
        setNotice(null)
        try {
          const data = await request(path, body === undefined ? {} : body)
          applyResponse(data)
          if (message) setNotice(message)
          return data
        } catch (cause) {
          setError(String(cause && cause.message ? cause.message : cause))
          return null
        } finally {
          setBusy(false)
        }
      }, [applyResponse])

      /** 刷新：重扫渠道 + 重新拉状态（渠道增删后要看到最新情况就点它）。 */
      const refresh = useCallback(async () => {
        setBusy(true)
        setNotice(null)
        try {
          const data = await request('/refresh', {})
          applyResponse(data)
          setNotice(tr('saved'))
        } catch (cause) {
          setError(String(cause && cause.message ? cause.message : cause))
        } finally {
          setBusy(false)
        }
      }, [applyResponse])

      const saveSettings = useCallback(async (patch, message) => {
        if (!state) return
        const next = Object.assign({}, state.settings, patch)
        await run('/settings', { settings: next }, message || tr('saved'))
      }, [run, state])

      const probeModel = useCallback(async (key) => {
        setProbes((current) => Object.assign({}, current, { [key]: { busy: true } }))
        try {
          const data = await request('/probe', { model: key })
          setProbes((current) => Object.assign({}, current, {
            [key]: {
              busy: false, ok: data.ok === true, ms: data.ms,
              reply: data.reply || '', served: data.served, failure: data.failure,
            },
          }))
          if (data.state) setState(data.state)
        } catch (cause) {
          setProbes((current) => Object.assign({}, current, {
            [key]: {
              busy: false, ok: false,
              failure: { message: String(cause && cause.message ? cause.message : cause) },
            },
          }))
        }
      }, [])

      if (error !== null && state === null) {
        return h('div', { style: S.wrap },
          h('div', { style: S.card },
            h('p', { style: Object.assign({}, S.hint, { color: T.err }) }, tr('failed', { error })),
            h('div', null, h(Button, { onClick: refresh }, tr('refresh')))))
      }
      if (state === null) {
        return h('div', { style: S.wrap }, h('div', { style: S.card }, h('p', { style: S.hint }, tr('loading'))))
      }

      const settings = state.settings || {}
      const groups = Array.isArray(settings.groups) ? settings.groups : []
      const models = Array.isArray(state.models) ? state.models : []
      const available = Array.isArray(state.available) ? state.available : []
      const providers = Array.isArray(state.providers) ? state.providers : []
      const disabled = Array.isArray(settings.disabledChannels) ? settings.disabledChannels : []
      const takenIds = groups.map(group => group.id)

      const saveGroups = (next, message) => saveSettings({ groups: next }, message)

      const toggleExpanded = (key) => {
        setExpanded((current) => Object.assign({}, current, { [key]: !current[key] }))
      }

      const patchGroup = (id, mutate, message) => {
        const next = groups.map((group) => {
          if (group.id !== id) return group
          const draft = {
            id: group.id,
            name: group.name,
            channels: (group.channels || []).slice(),
            ...(typeof group.effort === 'string' && group.effort !== '' ? { effort: group.effort } : {}),
          }
          mutate(draft)
          return draft
        })
        void saveGroups(next, message)
      }

      const addGroup = () => {
        const id = uniqueId('model', takenIds)
        const next = groups.concat([{ id, name: '新分组', channels: [] }])
        setExpanded((current) => Object.assign({}, current, { [id]: true }))
        void saveGroups(next)
      }

      const removeGroup = (group) => {
        const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(tr('confirmDeleteGroup', { name: group.name || group.id }))
          : true
        if (!ok) return
        void saveGroups(groups.filter(entry => entry.id !== group.id))
      }

      const renameGroup = (group, name) => {
        if (name === group.name) return
        patchGroup(group.id, (draft) => { draft.name = name })
      }

      const reidentifyGroup = (group, id) => {
        if (id === group.id) return
        if (takenIds.includes(id)) {
          setError(tr('idTaken'))
          return
        }
        patchGroup(group.id, (draft) => { draft.id = id })
      }

      const moveChannel = (group, index, delta) => {
        const next = moveItem((group.channels || []).slice(), index, delta)
        if (next === group.channels) return
        patchGroup(group.id, (draft) => { draft.channels = next })
      }

      const removeChannel = (group, index) => {
        patchGroup(group.id, (draft) => { draft.channels = draft.channels.filter((_, i) => i !== index) })
      }

      const addChannel = (group) => {
        const picked = pickers[group.id] || ''
        if (picked === '') return
        const [provider, model] = picked.split('\u0000')
        if (!provider || !model) return
        patchGroup(group.id, (draft) => {
          if (!draft.channels.some(ref => ref.provider === provider && ref.model === model)) {
            draft.channels.push({ provider, model })
          }
        })
        setPickers((current) => Object.assign({}, current, { [group.id]: '' }))
      }

      const generateByName = async () => {
        const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(tr('generateConfirm'))
          : true
        if (!ok) return
        setBusy(true)
        setNotice(null)
        try {
          const data = await request('/suggest', {})
          const suggested = Array.isArray(data.groups) ? data.groups : []
          const next = Object.assign({}, state.settings, { groups: suggested, seededGroups: true })
          const saved = await request('/settings', { settings: next })
          applyResponse(saved)
          setNotice(tr('generated', { n: suggested.length }))
        } catch (cause) {
          setError(String(cause && cause.message ? cause.message : cause))
        } finally {
          setBusy(false)
        }
      }

      // 分组行
      const groupRows = groups.map((group) => {
        const model = models.find(entry => entry.key === group.id)
        const open = expanded[group.id] === true
        const channels = Array.isArray(group.channels) ? group.channels : []
        const missing = model && Array.isArray(model.missing) ? model.missing : []
        const probe = probes[group.id]
        const served = model && model.lastServed ? model.lastServed : null
        const cooling = {}
        for (const channel of model && Array.isArray(model.channels) ? model.channels : []) {
          cooling[refValue(channel.provider, channel.model)] = channel
        }
        const used = new Set(channels.map(ref => refValue(ref.provider, ref.model)))
        const choices = available.filter(item => !used.has(refValue(item.provider, item.model)))
        const byProvider = new Map()
        for (const item of choices) {
          const list = byProvider.get(item.providerName) ?? []
          list.push(item)
          byProvider.set(item.providerName, list)
        }
        const optionGroups = [...byProvider.entries()].map(([providerName, items]) => h('optgroup', {
          key: providerName, label: providerName,
        }, items.map(item => h('option', {
          key: refValue(item.provider, item.model),
          value: refValue(item.provider, item.model),
        }, item.model))))

        // 先算好各段，再拼一层，避免深层嵌套把括号数错
        // 头部两行：第一行折叠箭头 + 名称 + 状态胶囊；第二行模型 id + 「测一下」。
        // 设置弹窗的内容列只有约 525px，挤在一行里会把按钮和 id 顶到下一行，看着乱。
        const headerRow = h('div', {
          style: Object.assign({}, S.row, {
            borderTop: 'none', cursor: 'pointer', flexDirection: 'column', alignItems: 'stretch', gap: 3,
          }),
          onClick: () => toggleExpanded(group.id),
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 } },
            h('span', { style: { color: T.faint, width: 12, flex: '0 0 auto' } }, open ? '▾' : '▸'),
            h('span', { style: { fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' } }, group.name || group.id),
            h(Pill, null, tr('modelsCount', { n: channels.length })),
            model && model.contextWindow ? h(Pill, null, fmtNum(model.contextWindow) + ' ctx') : null,
            model && model.effortEffective ? h(Pill, null, tr('effortPill', { id: model.effortEffective })) : null,
            missing.length > 0 ? h(Pill, { style: { color: T.warn, borderColor: T.warn } }, '!' + missing.length) : null,
            served ? h(Pill, { title: served.model }, tr('capsuleLast', { provider: served.provider })) : null,
            h(Button, {
              disabled: (probe !== undefined && probe.busy === true) || channels.length === 0,
              onClick: (event) => {
                if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
                void probeModel(group.id)
              },
              style: { padding: '2px 8px', whiteSpace: 'nowrap', flex: '0 0 auto', marginLeft: 'auto' },
            }, probe && probe.busy === true ? tr('probing') : tr('probe'))),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, paddingLeft: 18, minWidth: 0 } },
            h('span', { style: Object.assign({}, S.mono, { flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }) }, group.id)))

        const probeLine = probe && probe.busy !== true
          ? h('div', { style: { paddingLeft: 20, paddingBottom: 4 } },
            probe.ok
              ? h('p', { style: Object.assign({}, S.hint, { color: T.ok }) }, tr('probeOk', {
                ms: probe.ms,
                provider: probe.served ? probe.served.provider : '—',
                reply: String(probe.reply || '').trim().slice(0, 40) || '—',
              }))
              : h('p', { style: Object.assign({}, S.hint, { color: T.err }) }, tr('probeFail', {
                error: (probe.failure && (probe.failure.code || probe.failure.message)) || 'UNKNOWN',
              })))
          : null

        // 名称 / ID 两个字段：标签在上、输入框在下，窄列里各自占一半，不互相挤
        const field = (label, input) => h('label', {
          style: { display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 150px', minWidth: 0 },
        },
          h('span', { style: { color: T.sub, fontSize: 11.5 } }, label),
          input)

        const nameRow = h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap', paddingTop: 6 } },
          field(tr('groupName'), h(CommitInput, {
            key: group.id + '|name|' + group.name,
            value: group.name,
            placeholder: tr('groupName'),
            disabled: busy,
            width: '100%',
            onCommit: (name) => renameGroup(group, name),
          })),
          field(tr('groupId'), h(CommitInput, {
            key: group.id + '|id|' + group.id,
            value: group.id,
            placeholder: tr('groupId'),
            disabled: busy,
            width: '100%',
            style: S.mono,
            onCommit: (id) => reidentifyGroup(group, id),
          })),
          h(Button, {
            danger: true,
            disabled: busy,
            onClick: () => removeGroup(group),
            style: { padding: '4px 10px', whiteSpace: 'nowrap', flex: '0 0 auto' },
          }, tr('deleteGroup')))

        const idHint = h('p', { style: Object.assign({}, S.hint, { fontSize: 11.5 }) }, tr('groupIdHint'))

        // 默认思考强度：空 = 跟随渠道自己的默认档位
        const effortOptions = Array.isArray(model?.efforts) ? model.efforts : []
        const effortValue = typeof group.effort === 'string' ? group.effort : ''
        const effortRow = h('div', null,
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 4 } },
            h('span', { style: { color: T.sub, fontSize: 12, flex: '0 0 auto' } }, tr('effortLabel')),
            h('select', {
              value: effortValue,
              disabled: busy || effortOptions.length === 0,
              'aria-label': tr('effortLabel'),
              onChange: (event) => {
                const next = event.target.value
                patchGroup(group.id, (draft) => {
                  if (next === '') delete draft.effort
                  else draft.effort = next
                })
              },
              style: Object.assign({}, S.select, { flex: '0 0 auto', minWidth: 140 }),
            },
              h('option', { value: '' }, tr('effortFollow')),
              effortOptions.map(id => h('option', { key: id, value: id }, id))),
            effortValue !== ''
              ? h(Pill, { dot: T.ok }, tr('effortPill', { id: effortValue }))
              : null),
          effortOptions.length === 0
            ? h('p', { style: Object.assign({}, S.hint, { fontSize: 11.5 }) }, tr('effortNone'))
            : model && model.effortClamped
              ? h('p', { style: Object.assign({}, S.hint, { fontSize: 11.5, color: T.warn }) },
                tr('effortClamped', { want: model.effortClamped, got: model.effortEffective }))
              : h('p', { style: Object.assign({}, S.hint, { fontSize: 11.5 }) }, tr('effortHint')))

        // 每条渠道两行：第一行序号 + 渠道名 + 模型 id（可截断）；第二行状态 + 操作。
        // 这样在设置弹窗的窄列里也不会把模型 id 挤成断行、把按钮挤成方块。
        const channelRows = channels.length === 0
          ? h('p', { style: Object.assign({}, S.hint, { color: T.warn }) }, tr('emptyGroup'))
          : channels.map((ref, index) => {
            const info = cooling[refValue(ref.provider, ref.model)]
            return h('div', {
              key: refValue(ref.provider, ref.model),
              style: {
                display: 'flex', flexDirection: 'column', gap: 2,
                padding: '5px 0', borderTop: '1px solid ' + T.border, minWidth: 0,
              },
            },
              h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } },
                h('span', { style: { color: T.faint, width: 16, flex: '0 0 auto', fontSize: 11 } }, String(index + 1)),
                h('span', { style: { fontWeight: 500, flex: '0 0 auto', maxWidth: '40%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, ref.provider),
                h('span', {
                  style: Object.assign({}, S.mono, {
                    flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }),
                  title: ref.model,
                }, ref.model)),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 22, flexWrap: 'wrap' } },
                info && info.supportsImages ? h(Pill, null, 'img') : null,
                info && info.coolingUntil
                  ? h(CoolingBadge, { until: info.coolingUntil, code: info.coolingCode, message: info.coolingMessage })
                  : h(Pill, { dot: T.ok }, tr('healthy')),
                h('span', { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4, flex: '0 0 auto' } },
                  h(IconButton, {
                    title: tr('up'), disabled: busy || index === 0,
                    onClick: () => moveChannel(group, index, -1),
                  }, '↑'),
                  h(IconButton, {
                    title: tr('down'), disabled: busy || index === channels.length - 1,
                    onClick: () => moveChannel(group, index, 1),
                  }, '↓'),
                  h(Button, {
                    disabled: busy, style: { padding: '2px 8px', whiteSpace: 'nowrap' },
                    onClick: () => removeChannel(group, index),
                  }, tr('remove')))))
          })

        const missingRows = missing.length === 0
          ? null
          : h('div', { style: { paddingTop: 4 } },
            h('p', { style: Object.assign({}, S.hint, { color: T.warn }) }, tr('missingTitle', { n: missing.length })),
            missing.map(ref => h('div', {
              key: 'missing-' + refValue(ref.provider, ref.model),
              style: Object.assign({}, S.row, { borderTop: 'none', paddingLeft: 0, color: T.faint, flexWrap: 'wrap' }),
            },
              h('span', { style: { flex: '0 0 auto', maxWidth: '40%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, ref.provider),
              h('span', { style: Object.assign({}, S.mono, { flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }) }, ref.model),
              h(Button, {
                disabled: busy, style: { padding: '2px 8px', whiteSpace: 'nowrap' },
                onClick: () => patchGroup(group.id, (draft) => {
                  draft.channels = draft.channels.filter(entry => !(entry.provider === ref.provider && entry.model === ref.model))
                }),
              }, tr('remove')))))

        const addRow = h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, paddingTop: 6, flexWrap: 'wrap' } },
          h('select', {
            value: pickers[group.id] || '',
            disabled: busy || choices.length === 0,
            'aria-label': tr('addChannel'),
            onChange: (event) => {
              const value = event.target.value
              setPickers((current) => Object.assign({}, current, { [group.id]: value }))
            },
            style: S.select,
          },
            h('option', { value: '' }, choices.length === 0 ? tr('noChoices') : tr('pickChannel')),
            optionGroups),
          h(Button, {
            primary: true,
            disabled: busy || !pickers[group.id],
            onClick: () => addChannel(group),
          }, tr('add')))

        return h('div', { key: group.id, style: { borderTop: '1px solid ' + T.border } },
          headerRow,
          probeLine,
          open ? h('div', { style: Object.assign({}, S.sub, { paddingBottom: 8 }) },
            nameRow,
            idHint,
            effortRow,
            channelRows,
            missingRows,
            addRow) : null)
      })

      const providerRows = providers.map((provider, index) => h('div', {
        key: provider.id,
        style: Object.assign({}, S.row, provider.enabled === false ? { opacity: 0.6 } : null),
      },
        h('span', { style: { color: T.faint, width: 18, flex: '0 0 auto', fontSize: 11 } }, String(index + 1)),
        h('span', { style: { minWidth: 96, flex: '0 0 auto', fontWeight: 500 } }, provider.name),
        h('span', { style: Object.assign({}, S.mono, { flex: '1 1 auto' }) }, provider.id),
        h(KeyPill, { credential: provider.credential }),
        provider.coolingUntil
          ? h(CoolingBadge, { until: provider.coolingUntil, code: provider.coolingCode, message: provider.coolingMessage })
          : null,
        h('span', { style: { color: T.sub, fontSize: 11.5 } }, tr('modelsCount', { n: provider.models }))))

      const defaultModel = state.default && state.default.provider === state.provider ? state.default.model : null

      return h('div', { style: S.wrap },
        // 概览 + 刷新
        h('section', { style: S.card },
          h('div', { style: S.head },
            h('h2', { style: S.title }, tr('title')),
            h(Pill, { dot: T.ok }, tr('summary', {
              models: state.totals.models,
              available: state.totals.available,
              time: fmtTime(state.scannedAt),
            })),
            h('span', { style: { marginLeft: 'auto', display: 'flex', gap: 6 } },
              h(Button, { primary: true, onClick: refresh, disabled: busy }, busy ? tr('refreshing') : tr('refresh')),
              h(Button, { onClick: () => run('/health', {}, tr('resetHealth')), disabled: busy }, tr('resetHealth')))),
          h('p', { style: S.hint }, tr('intro')),
          h('p', { style: Object.assign({}, S.hint, { color: T.brand }) }, tr('where')),
          notice ? h('p', { style: Object.assign({}, S.hint, { color: T.ok }) }, notice) : null,
          error ? h('p', { style: Object.assign({}, S.hint, { color: T.err }) }, error) : null,
          Array.isArray(state.failures) && state.failures.length > 0
            ? h('p', { style: Object.assign({}, S.hint, { color: T.warn }) },
              tr('failures', { list: state.failures.map((failure) => failure.id + ': ' + failure.message).join('; ') }))
            : null),

        // 模型分组（手动）
        h('section', { style: S.card },
          h('div', { style: S.head },
            h('h2', { style: S.title }, tr('groupsCard')),
            h('span', { style: { marginLeft: 'auto', display: 'flex', gap: 6 } },
              h(Button, { onClick: addGroup, disabled: busy }, tr('newGroup')),
              h(Button, { onClick: generateByName, disabled: busy }, tr('generateByName')))),
          h('p', { style: S.hint }, tr('groupsHint')),
          groups.length === 0
            ? h('p', { style: Object.assign({}, S.hint, { color: T.warn }) }, tr('noGroups'))
            : h('div', null, groupRows)),

        // 可用渠道
        h('section', { style: S.card },
          h('div', { style: S.head },
            h('h2', { style: S.title }, tr('availableCard')),
            h('span', { style: { marginLeft: 'auto' } },
              h(Button, { onClick: refresh, disabled: busy }, busy ? tr('refreshing') : tr('refresh')))),
          h('p', { style: S.hint }, tr('availableHint')),
          h('div', null, available.map(item => h('div', {
            key: refValue(item.provider, item.model),
            style: {
              display: 'flex', flexDirection: 'column', gap: 2,
              padding: '6px 0', borderTop: '1px solid ' + T.border, minWidth: 0,
            },
          },
            h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 } },
              h('span', { style: { fontWeight: 500, flex: '0 0 auto', maxWidth: '42%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.providerName),
              h('span', {
                style: Object.assign({}, S.mono, { flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }),
                title: item.model,
              }, item.model)),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              item.supportsImages ? h(Pill, null, 'img') : null,
              item.coolingUntil
                ? h(CoolingBadge, { until: item.coolingUntil, code: item.coolingCode })
                : null,
              item.usedBy.length > 0
                ? h(Pill, { title: item.modelName }, tr('usedBy', { groups: item.usedBy.join(', ') }))
                : h(Pill, { style: { color: T.faint } }, tr('usedByNone')))))),
          disabled.length > 0
            ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('p', { style: S.hint }, tr('disabledNote', { n: disabled.length })),
              h(Button, {
                disabled: busy,
                onClick: () => saveSettings({ disabledChannels: [] }),
                style: { padding: '2px 8px' },
              }, tr('restoreAll')))
            : null,
          h('p', { style: Object.assign({}, S.hint, { color: T.faint }) }, tr('rules'))),

        // 重试与冷却
        h(TuningCard, { settings, busy, onSave: (patch) => saveSettings(patch) }),

        // 默认模型
        h(DefaultCard, { models, defaultModel, busy, onApply: (key) => run('/default', { model: key }, tr('saved')) }),

        // 渠道概况
        h('section', { style: S.card },
          h('div', { style: S.head }, h('h2', { style: S.title }, tr('providersCard'))),
          h('div', null, providerRows))
      )
    }

    /** 重试/冷却的数字表单：本地草稿，点保存才提交。 */
    function TuningCard(props) {
      const settings = props.settings || {}
      const cooldown = settings.cooldownMs || {}
      const [draft, setDraft] = useState({
        retriesPerChannel: Number(settings.retriesPerChannel ?? 3),
        backoffBaseMs: Number(settings.backoffBaseMs ?? 500),
        quota: Math.round(Number(cooldown.quota ?? 600000) / 1000),
        auth: Math.round(Number(cooldown.auth ?? 900000) / 1000),
        rate: Math.round(Number(cooldown.rate ?? 60000) / 1000),
        transient: Math.round(Number(cooldown.transient ?? 30000) / 1000),
      })
      const set = (key) => (event) => {
        const value = Number(event.target.value)
        setDraft((current) => Object.assign({}, current, { [key]: Number.isFinite(value) ? value : 0 }))
      }
      const field = (key, label) => h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.sub } },
        h('span', { style: { minWidth: 168 } }, label),
        h('input', {
          type: 'number', min: 0, step: 1, value: draft[key],
          onChange: set(key), style: S.input, disabled: props.busy === true,
        }))
      return h('section', { style: S.card },
        h('div', { style: S.head }, h('h2', { style: S.title }, tr('tuningCard'))),
        h('p', { style: S.hint }, tr('tuningHint')),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px 20px' } },
          field('retriesPerChannel', tr('retries')),
          field('backoffBaseMs', tr('backoff')),
          field('quota', tr('cooldownQuota')),
          field('auth', tr('cooldownAuth')),
          field('rate', tr('cooldownRate')),
          field('transient', tr('cooldownTransient'))),
        h('div', { style: { display: 'flex', gap: 8 } },
          h(Button, {
            primary: true,
            disabled: props.busy === true,
            onClick: () => props.onSave({
              retriesPerChannel: draft.retriesPerChannel,
              backoffBaseMs: draft.backoffBaseMs,
              cooldownMs: {
                quota: draft.quota * 1000,
                auth: draft.auth * 1000,
                rate: draft.rate * 1000,
                transient: draft.transient * 1000,
                model: Number(cooldown.model ?? 300000),
                size: Number(cooldown.size ?? 120000),
              },
            }),
          }, tr('save'))))
    }

    /** 默认模型卡片。 */
    function DefaultCard(props) {
      const models = (props.models || []).filter(model => model.channels.length > 0)
      const [choice, setChoice] = useState(props.defaultModel || (models[0] ? models[0].key : ''))
      const options = models.map((model) => h('option', { key: model.key, value: model.key }, model.name + ' · ' + model.channels.length + ' →'))
      return h('section', { style: S.card },
        h('div', { style: S.head }, h('h2', { style: S.title }, tr('defaultCard'))),
        h('p', { style: S.hint }, tr('defaultHint')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('select', {
            value: choice,
            onChange: (event) => setChoice(event.target.value),
            disabled: props.busy === true || models.length === 0,
            style: Object.assign({}, S.select, { minWidth: 220 }),
            'aria-label': tr('defaultCard'),
          }, options),
          h(Button, { primary: true, disabled: props.busy === true || choice === '', onClick: () => props.onApply(choice) }, tr('setDefault'))),
        h('p', { style: S.hint }, tr('currentDefault', {
          provider: props.defaultModel ? 'auto' : '—',
          model: props.defaultModel || '—',
        })))
    }

    /**
     * 兜底：React 渲染出错时槽位会整块空白（只剩控制台里一句 slot entry crashed）。
     * 包一层错误边界，至少把错误显示在页面上，方便贴出来排查。
     */
    class SectionGuard extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      render() {
        if (this.state.error !== null) {
          const message = this.state.error && this.state.error.message
            ? this.state.error.message
            : String(this.state.error)
          return h('div', { style: S.wrap },
            h('section', { style: S.card },
              h('h2', { style: S.title }, tr('nav')),
              h('p', { style: Object.assign({}, S.hint, { color: T.err }) }, message)))
        }
        return this.props.children
      }
    }

    // ── 输入框下方的「当前渠道」胶囊 ────────────────────────────────────
    /** 轮询间隔：只在会话运行中才需要快一点。 */
    const POLL_IDLE_MS = 4000
    const POLL_BUSY_MS = 900

    function statusColor(status) {
      if (status === 'served') return T.ok
      if (status === 'failed') return T.err
      if (status === 'aborted') return T.faint
      if (status === 'trying') return T.warn
      return T.faint
    }

    /** 失败原因的一句话说明（英文错误码 + 中文提示）。 */
    function reasonText(entry) {
      const code = String(entry.code || 'UNKNOWN')
      if (code === 'QUOTA' || code === 'ACCOUNT_QUOTA') return '限额用完'
      if (code === 'AUTH' || code === 'INVALID_CREDENTIAL' || code === 'MISSING_CREDENTIAL') return '鉴权失败'
      if (code === 'RATE_LIMIT') return '限流'
      if (code === 'TIMEOUT') return '超时'
      if (code === 'TRANSPORT' || code === 'STREAM_CLOSED') return '连接中断'
      if (code === 'EMPTY_RESPONSE') return '空回复'
      if (code === 'UNKNOWN_MODEL' || code === 'MODEL_UNSUPPORTED') return '模型不支持'
      if (code === 'CONTEXT_WINDOW_EXCEEDED') return '上下文超限'
      if (code === 'ABORTED') return '已取消'
      return code
    }

    /**
     * 一次请求的渠道过程（展开态）。只读 `/live` 里的快照，不做任何写操作。
     */
    function LiveTrail(props) {
      const live = props.live
      if (live === null) {
        return h('p', { style: Object.assign({}, S.hint, { fontSize: 11.5 }) }, tr('capsuleIdle'))
      }
      const rows = []
      const history = Array.isArray(live.history) ? live.history : []
      for (const entry of history) {
        rows.push(h('div', {
          key: 'h-' + entry.provider + '-' + entry.model + '-' + entry.at,
          style: { display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 11.5, color: T.sub },
        },
          h('span', { style: { color: T.err } }, '✕'),
          h('span', { style: { fontWeight: 500 } }, entry.providerName || entry.provider),
          h('span', { style: Object.assign({}, S.mono, { flex: '1 1 auto' }) }, entry.model),
          h('span', { style: { color: entry.willRetry ? T.warn : T.err } },
            reasonText(entry) + (entry.willRetry ? ' → 重试' : ''))))
      }
      const channel = live.channel
      if (channel !== null && channel !== undefined) {
        const ok = live.status === 'served'
        rows.push(h('div', {
          key: 'c-' + channel.provider + '-' + channel.model,
          style: { display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 11.5, color: T.text },
        },
          h('span', { style: { color: ok ? T.ok : T.warn } }, ok ? '✓' : '…'),
          h('span', { style: { fontWeight: 600 } }, channel.providerName || channel.provider),
          h('span', { style: Object.assign({}, S.mono, { flex: '1 1 auto' }) }, channel.model),
          live.status === 'trying' && live.attempt > 0
            ? h('span', { style: { color: T.warn } }, '第 ' + live.attempt + '/' + live.retries + ' 次重试')
            : null))
      }
      if (live.error !== null && live.error !== undefined) {
        rows.push(h('p', {
          key: 'e',
          style: Object.assign({}, S.hint, { fontSize: 11.5, color: T.err }),
        }, reasonText(live.error) + (live.error.message ? ' · ' + String(live.error.message).slice(0, 120) : '')))
      }
      if (rows.length === 0) {
        return h('p', { style: Object.assign({}, S.hint, { fontSize: 11.5 }) }, tr('capsuleIdle'))
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3 } }, rows)
    }

    /**
     * 胶囊本体：只有当前会话选的是 Auto 分组时才显示。
     * 会话级的 standard props（useProjection / sessionId）由宿主注入。
     */
    function ChannelCapsule(props) {
      const useProjection = props && props.useProjection
      const sessionId = props && props.sessionId
      // dock 里的浮层必须 portal 到 document.body，否则会被输入框容器裁掉。
      // hook 必须无条件调用（宿主没给就用恒返回 null 的兜底），否则 hooks 数量不稳定。
      const useDocumentPortal = props && typeof props.useDocumentPortal === 'function'
        ? props.useDocumentPortal
        : () => null
      const Portal = useDocumentPortal()
      const projection = typeof useProjection === 'function' ? useProjection('modelSelection') : undefined
      const fold = projection || {}
      const recorded = fold.next || fold.lastUsed || null
      const [fallback, setFallback] = useState(null)
      const [live, setLive] = useState(null)
      const [open, setOpen] = useState(false)

      const read = useCallback(async () => {
        if (typeof sessionId !== 'string' || sessionId === '') return
        try {
          const data = await request('/live', { sessionId })
          setLive(data.live ?? null)
          setFallback(data.default ?? null)
        } catch {
          /* 读不到就保持上一次的状态，不弹错打扰输入 */
        }
      }, [sessionId])

      // 会话自己选过模型就看它；还没选过（新建的空白会话）就看默认模型
      const current = recorded !== null
        ? recorded
        : (fallback !== null ? fallback : {})
      const active = current.provider === 'auto'

      useEffect(() => {
        if (!active || typeof sessionId !== 'string' || sessionId === '') {
          setLive(null)
          return undefined
        }
        let stopped = false
        let timer = null
        const tick = () => {
          if (stopped) return
          void read()
          const interval = live && live.status === 'trying' ? POLL_BUSY_MS : POLL_IDLE_MS
          timer = setTimeout(tick, interval)
        }
        tick()
        return () => {
          stopped = true
          if (timer !== null) clearTimeout(timer)
        }
        // live.status 变化会换轮询节奏；用 status 而不是整个对象避免每次都重排定时器
      }, [active, sessionId, read, live === null ? null : live.status])

      if (!active) return null

      const channel = live && live.channel ? live.channel : null
      const status = live ? live.status : 'idle'
      const history = live && Array.isArray(live.history) ? live.history : []
      const failedBefore = history.filter(entry => entry.willRetry !== true).length
      const provider = channel ? (channel.providerName || channel.provider) : null

      let label
      if (status === 'trying' && provider !== null) {
        label = live.attempt > 0
          ? tr('capsuleRetry', { provider, attempt: live.attempt, retries: live.retries })
          : tr('capsuleTrying', { provider })
      } else if (status === 'served' && provider !== null) {
        label = tr('capsuleServed', { provider })
      } else if (status === 'failed') {
        label = tr('capsuleFailed')
      } else if (status === 'aborted') {
        label = tr('capsuleAborted')
      } else {
        label = tr('capsuleIdle')
      }

      const title = [
        tr('capsuleTitle', { group: live && live.group ? live.group : String(current.model ?? '') }),
        channel ? channel.provider + ' / ' + channel.model : '',
        failedBefore > 0 ? tr('capsulePrev', { n: failedBefore }) : '',
        tr('capsuleHint'),
      ].filter(part => part !== '').join('\n')

      return h('div', { style: { display: 'flex', justifyContent: 'flex-end', padding: '2px 6px 0', position: 'relative' } },
        h('button', {
          type: 'button',
          onClick: () => setOpen(value => !value),
          title,
          'aria-label': label,
          'aria-expanded': open === true,
          style: {
            display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer',
            padding: '2px 9px', borderRadius: 9999, fontSize: 11.5, lineHeight: '18px',
            color: T.sub, background: T.bg2, border: '1px solid ' + T.border,
          },
        },
          h('span', {
            'aria-hidden': true,
            style: {
              width: 7, height: 7, borderRadius: 9999, flex: '0 0 auto',
              background: statusColor(status),
              opacity: status === 'trying' ? 0.55 : 1,
            },
          }),
          h('span', null, label),
          failedBefore > 0
            ? h('span', { style: { color: T.faint } }, '· ' + tr('capsulePrev', { n: failedBefore }))
            : null,
          h('span', { style: { color: T.faint, fontSize: 10 } }, open ? '▴' : '▾')),
        open ? h(CapsulePanel, { live, group: live && live.group ? live.group : String(current.model ?? ''), Portal, onClose: () => setOpen(false) }) : null)
    }

    /** 展开的渠道过程面板。有宿主 portal 就走 portal（不被输入框裁切），否则退回绝对定位。 */
    function CapsulePanel(props) {
      const title = tr('capsuleTitle', { group: props.group })
      const closeOnEscape = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          props.onClose()
        }
      }
      const panel = h('div', {
        role: 'dialog',
        'aria-label': title,
        style: {
          position: 'fixed', right: 16, bottom: 96, zIndex: 60,
          minWidth: 300, maxWidth: 460,
          background: T.bg, border: '1px solid ' + T.border, borderRadius: 10,
          padding: '10px 12px', boxShadow: '0 6px 24px rgba(0,0,0,0.12)',
        },
      },
        h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6, color: T.text } }, title),
        h(LiveTrail, { live: props.live }))
      if (props.Portal !== null && props.Portal !== undefined) {
        return h(props.Portal, { onKeyDown: closeOnEscape }, panel)
      }
      return h('div', {
        style: { position: 'absolute', right: 6, bottom: '100%', marginBottom: 4, zIndex: 30 },
        onKeyDown: closeOnEscape,
      }, panel)
    }

    /** 设置页入口（错误边界 + 真正的页面）。 */
    function AutoRouterSection(props) {
      return h(SectionGuard, null, h(AutoRouterPage, props))
    }

    /** 设置页导航图标。 */
    function AutoRouterIcon(props) {
      const size = Number(props && props.size ? props.size : 16)
      return h('svg', {
        viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true, focusable: 'false',
        style: { display: 'block', color: 'currentColor' },
      },
        h('path', {
          fill: 'currentColor',
          d: 'M2 3.5a1.5 1.5 0 0 1 3 0v1h5.1l-1.9-1.9 1.1-1.1L13 5l-3.7 3.4-1.1-1.1 1.9-1.9H5v6.1a1.5 1.5 0 1 1-1.5-6.1V3.5z',
        }),
        h('circle', { cx: 11.5, cy: 11.5, r: 2.2, fill: 'currentColor' }))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // 文案注册（拿不到 locale 服务就用内置字典，不影响功能）
        try {
          const locale = typeof ctx.get === 'function' ? ctx.get('locale') : undefined
          if (locale) {
            for (const lang of Object.keys(DICT)) {
              ctx.effect(() => locale.register(NS, lang, DICT[lang]), 'auto-router: locale ' + lang)
            }
            translate = locale.bind(NS)
          }
        } catch (error) {
          translate = null
        }

        // 输入框下方的「当前渠道」胶囊（会话级 slot，宿主注入 sessionId / useProjection）
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'auto-router-channel',
          order: 8,
        }, ChannelCapsule))

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'auto-router',
          order: 12,
          label: () => tr('nav'),
        }, AutoRouterSection))

        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'auto-router',
        }, AutoRouterIcon))
      },
    }
  },
})
