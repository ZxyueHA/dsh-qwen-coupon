/**
 * Browser half: a sidebar entry plus the panel page it opens.
 *
 * The panel only reads the Host's own route; the Aliyun session lives in the
 * private browser profile on the Host side.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-qwen-coupon',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const STATE = '/api/qwen-coupon/state';
    const LOGIN = '/api/qwen-coupon/login';
    const REFRESH = '/api/qwen-coupon/refresh';

    const zh = (navigator.language || '').toLowerCase().startsWith('zh');
    const T = zh
      ? {
          title: '千问卡券',
          sub: '阿里云费用与成本 · 卡券余额',
          login: '登录阿里云',
          relogin: '重新登录',
          refresh: '刷新',
          reading: '正在读取…',
          needLogin: '还没登录。点「登录阿里云」会打开一个独立浏览器窗口，在那里登录后，余额会自动读出来。',
          loginPending: '已打开浏览器窗口，请在其中完成登录（含滑块验证）。登录成功后这里会自动更新。',
          idle: '首次使用：需要先登录阿里云。登录用的浏览器窗口与本插件绑定，登录状态会保存在本机，下次不用再登。',
          noBrowser: '没找到 Chrome / Edge / Chromium 浏览器。装一个，或在配置里用 chromePath 指定可执行文件。',
          empty: '页面打开了，但没读到卡券数据。可能这张券不在当前账号下，或页面结构变了。',
          closed: '你关掉了登录窗口（或它的标签页），登录已停止，不会再自动打开。需要时点「登录阿里云」重新开始。',
          closedWithValue: '浏览器窗口已关闭，上面是上次读到的结果；点「刷新」可立即重新读取。',
          unconfigured: '还没配置券号。在插件目录的 cordis.patch.yml 里填 couponNo，或新建 coupon.local.json（该文件不进仓库）写 {"couponNo":"你的券号"}，然后重载插件。',
          balance: '可用余额',
          amount: '面额',
          used: '已用',
          expire: '到期',
          couponNo: '券号',
          updated: '更新于',
          details: '查看页面原文',
          cached: '上次结果',
          hint: '登录状态保存在本机，不会上传任何地方。',
        }
      : {
          title: 'Qwen coupon',
          sub: 'Aliyun billing · coupon balance',
          login: 'Sign in to Aliyun',
          relogin: 'Sign in again',
          refresh: 'Refresh',
          reading: 'Reading…',
          needLogin:
            'Not signed in yet. “Sign in to Aliyun” opens a separate browser window; once you sign in there, the balance is read automatically.',
          loginPending:
            'The browser window is open. Finish signing in there (including any slider check); this panel updates by itself.',
          idle: 'First run: sign in to Aliyun. The window this plugin opens keeps its own profile, so the session stays on this machine and you sign in once.',
          noBrowser: 'No Chrome / Edge / Chromium found. Install one, or set chromePath in the plugin config.',
          empty: 'The page opened but no coupon data was found. The coupon may not belong to this account, or the page changed.',
          closed: 'You closed the sign-in window, so the attempt stopped. Nothing reopens it until you click sign in again.',
          closedWithValue: 'The browser window is closed; the value above is the last reading. Refresh reopens it and reads the current balance.',
          unconfigured: 'No coupon number yet. Set couponNo in this plugin\'s cordis.patch.yml, or add {"couponNo":"YOURS"} to coupon.local.json (never committed), then reload the plugin.',
          balance: 'Balance',
          amount: 'Face value',
          used: 'Used',
          expire: 'Expires',
          couponNo: 'Coupon',
          updated: 'Updated',
          details: 'Show page text',
          cached: 'cached',
          hint: 'The session stays on this machine; nothing is uploaded.',
        };

    const money = (value, currency) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
      try {
        return new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US', {
          style: 'currency',
          currency: currency || 'CNY',
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(value);
      } catch {
        return `¥${value.toFixed(2)}`;
      }
    };

    const day = (iso) => {
      if (!iso) return '—';
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return String(iso);
      return new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    };

    const clock = (iso) => {
      if (!iso) return '—';
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return String(iso);
      return new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(date);
    };

    const masked = (value) => {
      const text = String(value ?? '');
      return text.length < 8 ? text : `${text.slice(0, 4)}****${text.slice(-3)}`;
    };

    async function call(url, method) {
      const response = await fetch(url, {
        method: method || 'GET',
        headers: { accept: 'application/json' },
        cache: 'no-store',
        credentials: 'same-origin',
      });
      return response.json().catch(() => ({}));
    }

    function TicketIcon({ size = 18, active }) {
      return h(
        'svg',
        { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true },
        h('path', {
          d: 'M3 6.5A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5v3a2.6 2.6 0 0 0 0 5v3A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-3a2.6 2.6 0 0 0 0-5z',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinejoin: 'round',
          opacity: active ? 1 : 0.9,
        }),
        h('path', {
          d: 'M9.5 9.2h5M9.5 11.6h5M12 9.2v6.4M10.2 13.6l1.8 2.2 1.8-2.2',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      );
    }

    const styles = {
      page: {
        height: '100%',
        overflow: 'auto',
        padding: '28px 32px 40px',
        boxSizing: 'border-box',
        color: 'var(--dsw-alias-label-primary, inherit)',
      },
      wrap: { maxWidth: '680px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' },
      head: { display: 'flex', alignItems: 'center', gap: '10px' },
      title: { fontSize: '17px', fontWeight: 650, margin: 0 },
      sub: { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, inherit)' },
      card: {
        border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.28))',
        borderRadius: '12px',
        padding: '18px 20px',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      },
      big: { fontSize: '34px', fontWeight: 650, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '14px' },
      label: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, inherit)', marginBottom: '3px' },
      value: { fontSize: '14px', fontVariantNumeric: 'tabular-nums' },
      bar: {
        height: '6px',
        borderRadius: '3px',
        background: 'var(--dsw-alias-border-l2, rgba(127,127,127,.25))',
        overflow: 'hidden',
      },
      barFill: (percent) => ({
        width: `${Math.max(0, Math.min(100, percent))}%`,
        height: '100%',
        background: 'var(--dsw-alias-brand-primary, #4d6bfe)',
      }),
      row: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      button: {
        padding: '7px 14px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))',
        background: 'var(--dsw-alias-button-elevated-fill, transparent)',
        color: 'inherit',
        fontSize: '13px',
        cursor: 'pointer',
      },
      primary: {
        padding: '7px 14px',
        borderRadius: '8px',
        border: '1px solid transparent',
        background: 'var(--dsw-alias-button-primary-fill, #4d6bfe)',
        color: 'var(--dsw-alias-label-inverted, #fff)',
        fontSize: '13px',
        fontWeight: 600,
        cursor: 'pointer',
      },
      note: {
        fontSize: '12.5px',
        lineHeight: '20px',
        color: 'var(--dsw-alias-label-secondary, inherit)',
      },
      pill: (tone) => ({
        fontSize: '11px',
        padding: '2px 8px',
        borderRadius: '999px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))',
        color:
          tone === 'ok'
            ? 'var(--dsw-alias-label-primary, inherit)'
            : 'var(--dsw-alias-label-tertiary, inherit)',
        marginLeft: 'auto',
      }),
      pre: {
        margin: 0,
        padding: '10px 12px',
        borderRadius: '8px',
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08))',
        fontSize: '11.5px',
        lineHeight: '17px',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        maxHeight: '220px',
        overflow: 'auto',
        color: 'var(--dsw-alias-label-secondary, inherit)',
      },
    };

    function CouponPanel(props) {
      const [state, setState] = React.useState({ phase: 'idle' });
      const [busy, setBusy] = React.useState(false);
      const [showRaw, setShowRaw] = React.useState(false);
      const [ready, setReady] = React.useState(false);
      const alive = React.useRef(true);
      // The interval reads this ref, not a captured state value: a closure
      // created on mount would otherwise keep seeing the first phase forever.
      const phaseRef = React.useRef('idle');
      const valueRef = React.useRef(false);

      // The main column's current panel id, handed to every occupant. Its
      // changes are how "opened this page again" is observable.
      const usePanelInfo = props && typeof props.usePanelInfo === 'function' ? props.usePanelInfo : undefined;
      const activePanelId = usePanelInfo
        ? usePanelInfo((info) => (info ? info.activePanelId : undefined))
        : undefined;

      const apply = React.useCallback((payload) => {
        if (!alive.current || !payload || payload.ok === false) return;
        phaseRef.current = payload.phase || 'idle';
        valueRef.current = Boolean(payload.summary);
        setState(payload);
      }, []);

      const loadState = React.useCallback(async () => {
        try {
          apply(await call(STATE));
        } catch {
          /* the Host may be restarting; the next poll recovers */
        }
      }, [apply]);

      const refresh = React.useCallback(async () => {
        setBusy(true);
        try {
          apply(await call(REFRESH, 'POST'));
        } catch {
          /* reported on the next state read */
        } finally {
          if (alive.current) setBusy(false);
        }
      }, [apply]);

      const login = React.useCallback(async () => {
        setBusy(true);
        try {
          const payload = await call(LOGIN, 'POST');
          if (payload && payload.ok === false) {
            phaseRef.current = payload.phase || 'error';
            setState(payload);
          } else {
            apply(payload);
          }
        } finally {
          if (alive.current) setBusy(false);
        }
      }, [apply]);

      /** Re-read from the already running tab; never opens a browser. */
      const autoRefresh = React.useCallback(async () => {
        setBusy(true);
        try {
          apply(await call(`${REFRESH}?auto=1`, 'POST'));
        } catch {
          /* keep the last value; the timestamp says how old it is */
        } finally {
          if (alive.current) setBusy(false);
        }
      }, [apply]);

      React.useEffect(() => {
        alive.current = true;
        (async () => {
          const first = await call(STATE).catch(() => undefined);
          if (first) apply(first);
          if (alive.current) setReady(true);
        })();
        const timer = setInterval(() => {
          const phase = phaseRef.current;
          if (phase === 'needs-login' || phase === 'reading') loadState();
        }, 3000);
        return () => {
          alive.current = false;
          clearInterval(timer);
        };
      }, [apply, loadState]);

      // Refresh every time this page becomes the visible panel, and once on
      // first mount when it already is.
      React.useEffect(() => {
        if (!ready) return;
        if (activePanelId !== undefined && activePanelId !== 'qwen-coupon') return;
        const phase = phaseRef.current;
        // 'idle' means this process has not read yet, not that the user is
        // signed out: try the stored session before asking for a sign-in.
        if (phase === 'ok' || phase === 'error' || phase === 'idle') autoRefresh();
        else if (phase === 'closed' && valueRef.current) refresh();
      }, [ready, activePanelId, autoRefresh]);

      const summary = state.summary;
      const phase = state.phase || 'idle';
      const percentUsed = typeof summary?.usedPercent === 'number' ? summary.usedPercent : undefined;

      const pillTone = phase === 'ok' ? 'ok' : 'dim';
      const pillText = {
        ok: zh ? '已读取' : 'Read',
        'needs-login': zh ? '未登录' : 'Not signed in',
        reading: T.reading,
        'no-browser': zh ? '缺浏览器' : 'No browser',
        closed: zh ? '已停止' : 'Stopped',
        unconfigured: zh ? '未配置' : 'Not configured',
        error: zh ? '出错' : 'Error',
        idle: T.loading,
      }[phase] ?? phase;

      const note =
        phase === 'idle'
          ? T.loading
          : phase === 'needs-login'
            ? (state.loginWindow ? T.loginPending : T.needLogin)
            : phase === 'unconfigured'
              ? T.unconfigured
              : phase === 'closed'
                ? (valueRef.current ? T.closedWithValue : T.closed)
              : phase === 'no-browser'
                ? T.noBrowser
                : phase === 'error'
                  ? state.message || T.empty
                  : undefined;

      return h(
        'div',
        { style: styles.page },
        h(
          'div',
          { style: styles.wrap },
          h(
            'div',
            { style: styles.head },
            h(TicketIcon, { size: 22 }),
            h('div', null, h('h1', { style: styles.title }, T.title), h('div', { style: styles.sub }, T.sub)),
            h('span', { style: styles.pill(pillTone) }, pillText),
          ),

          h(
            'div',
            { style: styles.card },
            h(
              'div',
              { style: styles.label },
              T.balance,
            ),
            h('div', { style: styles.big }, money(summary?.remaining, summary?.currency)),
            typeof percentUsed === 'number'
              ? h(
                  'div',
                  { style: styles.bar },
                  h('div', { style: styles.barFill(100 - percentUsed) }),
                )
              : null,
            h(
              'div',
              { style: styles.grid },
              h('div', null, h('div', { style: styles.label }, T.amount), h('div', { style: styles.value }, money(summary?.amount, summary?.currency))),
              h('div', null, h('div', { style: styles.label }, T.used), h('div', { style: styles.value }, typeof percentUsed === 'number' ? `${percentUsed}%` : '—')),
              h('div', null, h('div', { style: styles.label }, T.expire), h('div', { style: styles.value }, day(summary?.endTime))),
              h('div', null, h('div', { style: styles.label }, T.couponNo), h('div', { style: styles.value }, masked(summary?.couponNo ?? state.couponNo))),
            ),
            h(
              'div',
              { style: styles.row },
              phase === 'unconfigured'
                ? null
                : h(
                    'button',
                    {
                      type: 'button',
                      style: styles.primary,
                      onClick: phase === 'ok' ? refresh : login,
                      disabled: busy || phase === 'reading',
                    },
                    phase === 'ok' ? (busy ? T.reading : T.refresh) : phase === 'needs-login' ? T.relogin : T.login,
                  ),
              phase === 'ok'
                ? h(
                    'button',
                    { type: 'button', style: styles.button, onClick: refresh, disabled: busy },
                    busy ? T.reading : T.refresh,
                  )
                : null,
              h(
                'span',
                { style: { ...styles.label, marginLeft: 'auto' } },
                `${T.updated} ${clock(state.updatedAt)}${state.browser ? ` · ${state.browser}` : ''}${state.stale ? ` · ${T.cached}` : ''}`,
              ),
            ),
          ),

          note ? h('div', { style: styles.note }, note) : null,

          state.excerpt && (phase === 'error' || phase === 'ok')
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h(
                  'button',
                  {
                    type: 'button',
                    style: { ...styles.button, alignSelf: 'flex-start' },
                    onClick: () => setShowRaw((value) => !value),
                  },
                  T.details,
                ),
                showRaw ? h('pre', { style: styles.pre }, state.excerpt) : null,
              )
            : null,

          h('div', { style: { ...styles.label, marginTop: '4px' } }, T.hint),
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'qwen-coupon',
              order: 100,
              label: () => T.title,
            },
            ({ size, active }) => h(TicketIcon, { size, active }),
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: 'qwen-coupon' }, CouponPanel),
        );
      },
    };
  },
});