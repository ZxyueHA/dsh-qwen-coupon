/**
 * Host half: owns a private browser profile and reads the Aliyun coupon page.
 *
 * Reading happens in a headless browser that exits as soon as the number is
 * read, so the panel never opens a window. Only the first sign-in — and a
 * re-sign-in after the stored session expires — shows a visible window, and
 * that window closes itself once the login has been captured.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { findBrowser, launchBrowser } from './lib/browser.js';
import { Cdp, CdpError } from './lib/cdp.js';
import { peekPage, readCouponPage } from './lib/read.js';

/** The route needs the web server; nothing else is required. */
export const inject = ['webServer'];

const BASE = '/api/qwen-coupon';
/** Personal values (the coupon number) live here so they are never committed. */
const LOCAL_CONFIG = 'coupon.local.json';
const COUPON_PAGE = 'https://billing-cost.console.aliyun.com/coupons/coupon';

function couponPageUrl(couponNo) {
  return `${COUPON_PAGE}?couponNo=${encodeURIComponent(couponNo)}&status=AVAILABLE`;
}

/** Read `coupon.local.json` beside this module; missing or broken means "none". */
function readLocalConfig() {
  try {
    const file = path.join(path.dirname(fileURLToPath(import.meta.url)), LOCAL_CONFIG);
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      couponNo: typeof parsed.couponNo === 'string' ? parsed.couponNo.trim() : undefined,
      couponUrl: typeof parsed.couponUrl === 'string' ? parsed.couponUrl.trim() : undefined,
    };
  } catch {
    return {};
  }
}
const LOGIN_POLL_MS = 4000;
const LOGIN_WAIT_MS = 10 * 60 * 1000;

const MESSAGE = {
  noBrowser: 'No Chromium-family browser (Chrome, Edge, Chromium, Brave) was found.',
  closed: 'The browser window or its tab was closed, so the sign-in attempt stopped. Open it again when you want to retry.',
  timeout: 'The browser did not answer in time.',
  empty: 'The coupon page opened but no coupon data was found.',
};

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function isLoopback(req) {
  if (req.headers['x-forwarded-for'] || req.headers['x-real-ip']) return false;
  const address = req.socket?.remoteAddress ?? '';
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

export function apply(ctx, config = {}) {
  const personal = readLocalConfig();
  const couponNo = String(config.couponNo || personal.couponNo || '').trim();
  const couponUrl = String(config.couponUrl || personal.couponUrl || (couponNo ? couponPageUrl(couponNo) : ''));
  const chromePath = config.chromePath ? String(config.chromePath) : undefined;
  const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
  const profileDir = String(
    config.profileDir ?? path.join(home, 'qwen-coupon', 'chrome-profile'),
  );
  const cacheTtlMs = Number(config.cacheTtlMs ?? 60000);
  const cacheFile = path.join(home, 'qwen-coupon', 'last.json');
  /** Config escape hatch: false keeps a visible window instead of headless. */
  const headlessReads = config.headless !== false;

  let state = { phase: 'idle' };
  let client;
  let clientMode;
  let clientOwned = false;
  let reading;
  let cache;
  let poller;
  let pollStarted = 0;
  let loginPending = false;

  /** The last reading survives a restart, so the panel never starts blank. */
  function loadCache() {
    try {
      const stored = JSON.parse(readFileSync(cacheFile, 'utf8'));
      if (!stored || typeof stored !== 'object' || !stored.summary) return;
      cache = { at: Number(stored.at) || 0, summary: stored.summary };
      state = {
        phase: 'ok',
        summary: stored.summary,
        updatedAt: stored.summary.fetchedAt || new Date(cache.at).toISOString(),
      };
    } catch {
      /* no usable cache: start from idle */
    }
  }

  function saveCache() {
    if (!cache) return;
    try {
      mkdirSync(path.dirname(cacheFile), { recursive: true });
      const temporary = `${cacheFile}.tmp`;
      writeFileSync(temporary, JSON.stringify({ at: cache.at, summary: cache.summary }), { mode: 0o600 });
      renameSync(temporary, cacheFile);
    } catch {
      /* a cache that cannot be written must not fail the read */
    }
  }

  // A cached reading belongs to the coupon it was read for; without a coupon
  // number there is nothing it could describe.
  if (couponNo !== '') loadCache();
  else state = { phase: 'unconfigured' };

  function snapshot() {
    return {
      ok: true,
      phase: state.phase,
      summary: state.summary,
      message: state.message,
      excerpt: state.excerpt,
      href: state.href,
      browser: state.browser,
      updatedAt: state.updatedAt,
      couponNo,
      configured: couponNo !== '',
      // Whether a visible sign-in window is being watched right now.
      loginWindow: Boolean(poller),
      stale: !cache || Date.now() - cache.at > cacheTtlMs,
    };
  }

  async function ensureBrowser({ headless }) {
    if (client && !client.closed) return client;
    const found = findBrowser(chromePath);
    if (!found) {
      const error = new Error(MESSAGE.noBrowser);
      error.code = 'no-browser';
      throw error;
    }
    const info = await launchBrowser({
      executable: found.executable,
      userDataDir: profileDir,
      url: couponUrl,
      headless,
    });
    client = await Cdp.connect(`ws://127.0.0.1:${info.port}${info.wsPath}`);
    clientMode = headless ? 'headless' : 'visible';
    clientOwned = info.adopted !== true;
    state = { ...state, browser: found.name };
    return client;
  }

  /** Close the browser we started; a window the user owned is left alone. */
  async function shutdown() {
    const current = client;
    const owned = clientOwned;
    client = undefined;
    clientMode = undefined;
    clientOwned = false;
    if (!current) return;
    try {
      if (owned && !current.closed) await current.send('Browser.close');
    } catch {
      /* the browser may have exited already */
    }
    current.close();
  }

  function stopPolling() {
    if (poller) {
      clearInterval(poller);
      poller = undefined;
    }
  }

  function describeError(error) {
    const code = error?.code;
    if (code === 'no-browser') return { phase: 'no-browser', message: MESSAGE.noBrowser };
    if (code === 'closed') return { phase: 'closed', message: MESSAGE.closed };
    if (code === 'timeout') return { phase: 'error', message: MESSAGE.timeout };
    return { phase: 'error', message: error?.message ?? String(error) };
  }

  /**
   * Read the coupon page.
   * @param force bypass the cache
   * @param headless launch a windowless browser when none is running
   */
  async function read(force, { headless = true } = {}) {
    if (!force && cache && Date.now() - cache.at < cacheTtlMs) return snapshot();
    if (reading) return reading;

    if (couponNo === '') {
      state = {
        phase: 'unconfigured',
        message: `No coupon number is configured. Set couponNo in this plugin's cordis.patch.yml, or create ${LOCAL_CONFIG} beside it.`,
        updatedAt: new Date().toISOString(),
      };
      return snapshot();
    }

    reading = (async () => {
      state = { ...state, phase: 'reading', message: undefined };
      try {
        const needsLaunch = !client || client.closed;
        const browser = needsLaunch ? await ensureBrowser({ headless }) : client;
        const result = await readCouponPage(browser, { url: couponUrl, couponNo });
        if (result.status === 'login') {
          state = { ...state, phase: 'needs-login', href: result.href, excerpt: undefined };
        } else if (result.status === 'ok') {
          cache = { at: Date.now(), summary: result.summary };
          saveCache();
          state = {
            ...state,
            phase: 'ok',
            summary: result.summary,
            href: result.href,
            excerpt: result.source === 'page' ? result.text : undefined,
            message: undefined,
          };
          stopPolling();
        } else {
          state = {
            ...state,
            phase: 'error',
            href: result.href,
            message: MESSAGE.empty,
            excerpt: result.text,
          };
        }
      } catch (error) {
        const described = describeError(error);
        if (described.phase === 'closed' || described.phase === 'no-browser') stopPolling();
        state = { ...state, ...described };
      } finally {
        state = { ...state, updatedAt: new Date().toISOString() };
        reading = undefined;
        // A hidden browser is a means to one read, not a resident process.
        if (clientOwned && clientMode === 'headless') await shutdown();
        // The sign-in window has done its job once the login was captured.
        else if (clientOwned && loginPending && state.phase !== 'needs-login') {
          loginPending = false;
          await shutdown();
        }
      }
      return snapshot();
    })();

    return reading;
  }

  /** One observation tick while the user signs in. Never navigates. */
  async function poll() {
    if (!poller) return;
    if (state.phase === 'reading') return;

    if (!client || client.closed) {
      stopPolling();
      loginPending = false;
      state = { ...state, phase: 'closed', message: MESSAGE.closed, updatedAt: new Date().toISOString() };
      return;
    }

    let peek;
    try {
      peek = await peekPage(client);
    } catch (error) {
      stopPolling();
      loginPending = false;
      const described = describeError(error);
      state = { ...state, ...described, updatedAt: new Date().toISOString() };
      return;
    }

    if (!peek.found) {
      // The window or its only tab is gone: stop instead of reloading it.
      stopPolling();
      loginPending = false;
      state = { ...state, phase: 'closed', message: MESSAGE.closed, updatedAt: new Date().toISOString() };
      return;
    }

    if (Date.now() - pollStarted > LOGIN_WAIT_MS) {
      stopPolling();
      loginPending = false;
      state = { ...state, phase: 'needs-login', href: peek.url || state.href };
      return;
    }

    if (!peek.loggedIn) {
      state = {
        ...state,
        phase: 'needs-login',
        href: peek.url || state.href,
        updatedAt: new Date().toISOString(),
      };
      return;
    }

    // The tab left the login page: it is safe to load the coupon page once.
    stopPolling();
    await read(true, { headless: false });
    if (state.phase === 'needs-login') startPolling();
  }

  function startPolling() {
    if (poller) return;
    pollStarted = Date.now();
    poller = setInterval(() => {
      poll().catch(() => undefined);
    }, LOGIN_POLL_MS);
  }

  async function handle(req, res, pathname) {
    if (!isLoopback(req)) {
      json(res, 403, { ok: false, code: 'forbidden', message: 'Loopback access only.' });
      return;
    }

    if (pathname === `${BASE}/state`) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' });
        res.end();
        return;
      }
      json(res, 200, snapshot());
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' });
      res.end();
      return;
    }

    if (pathname === `${BASE}/login`) {
      try {
        loginPending = true;
        await ensureBrowser({ headless: false });
        state = { ...state, phase: 'needs-login', message: undefined };
        // Load the coupon page once, at the start, so the user lands on the
        // page they care about after signing in.
        read(true, { headless: false }).catch(() => undefined);
        startPolling();
        json(res, 200, snapshot());
      } catch (error) {
        loginPending = false;
        const described = describeError(error);
        state = { ...state, ...described };
        json(res, described.phase === 'no-browser' ? 424 : 502, {
          ...snapshot(),
          ok: false,
          code: described.phase,
        });
      }
      return;
    }

    if (pathname === `${BASE}/refresh`) {
      // Reading never opens a window unless a sign-in window is already open.
      const result = await read(true, { headless: headlessReads });
      json(res, 200, result);
      return;
    }

    json(res, 404, { ok: false, code: 'not-found' });
  }

  for (const name of ['state', 'login', 'refresh']) {
    ctx.effect(
      () =>
        ctx.webServer.register({
          kind: 'exact',
          path: `${BASE}/${name}`,
          handler: (req, res) => {
            handle(req, res, `${BASE}/${name}`).catch((error) => {
              json(res, 500, { ok: false, code: 'failed', message: error?.message ?? String(error) });
            });
          },
        }),
      `qwen-coupon: ${name} route`,
    );
  }

  ctx.effect(
    () => () => {
      stopPolling();
      shutdown().catch(() => undefined);
    },
    'qwen-coupon: browser connection',
  );
}

export { Cdp, CdpError };