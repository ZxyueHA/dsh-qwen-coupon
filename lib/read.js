/**
 * Drive one tab: navigate to the coupon page, notice whether the profile is
 * logged in, then recover the coupon from the JSON the page itself fetched
 * (and from the rendered text when no JSON matches).
 */
import { Cdp, once } from './cdp.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const COUPON_HOST = 'billing-cost.console.aliyun.com';
const LOGIN_PATTERN = /login|passport|signin|sign-in/i;

async function evaluate(cdp, sessionId, expression) {
  const result = await cdp.send(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    sessionId,
  );
  if (result?.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? 'The page expression failed.');
  }
  return result?.result?.value;
}

/** Field-name candidates, matched case-insensitively in this order. */
const FIELDS = {
  couponNo: ['couponno', 'couponid', 'couponcode', 'id'],
  remaining: [
    'remainamount',
    'remainingamount',
    'remainbalance',
    'availableamount',
    'usableamount',
    'leftamount',
    'balance',
  ],
  amount: ['certainamount', 'facevalue', 'couponamount', 'totalamount', 'amount', 'denomination'],
  status: ['status', 'couponstatus'],
  endTime: ['endtime', 'expiretime', 'expirytime', 'expirationtime', 'validendtime', 'gmtend'],
  startTime: ['starttime', 'effectivetime', 'validstarttime', 'gmtstart'],
  currency: ['currency', 'currencycode'],
  typeName: ['coupontypename', 'typename', 'type'],
};

function pick(node, names) {
  const lower = new Map();
  for (const key of Object.keys(node)) lower.set(key.toLowerCase(), key);
  for (const name of names) {
    const actual = lower.get(name);
    if (actual === undefined) continue;
    const value = node[actual];
    if (value === null || value === undefined || value === '') continue;
    return value;
  }
  return undefined;
}

function collectCouponNodes(value, out, depth = 0) {
  if (depth > 10 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectCouponNodes(item, out, depth + 1);
    return;
  }
  const hasRemaining = FIELDS.remaining.some((name) => pick(value, [name]) !== undefined);
  const hasIdentity = FIELDS.couponNo.some((name) => pick(value, [name]) !== undefined);
  if (hasRemaining && (hasIdentity || pick(value, FIELDS.amount) !== undefined)) out.push(value);
  for (const key of Object.keys(value)) collectCouponNodes(value[key], out, depth + 1);
}

function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const parsed = Number.parseFloat(value.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toIso(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number' || /^\d{10,13}$/.test(String(value))) {
    const raw = Number(value);
    const ms = String(value).length === 10 ? raw * 1000 : raw;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function summarize(node) {
  const remaining = toNumber(pick(node, FIELDS.remaining));
  const amount = toNumber(pick(node, FIELDS.amount));
  return {
    couponNo: pick(node, FIELDS.couponNo),
    status: pick(node, FIELDS.status),
    currency: pick(node, FIELDS.currency) ?? 'CNY',
    typeName: pick(node, FIELDS.typeName),
    remaining,
    amount,
    usedPercent:
      amount && amount > 0 && remaining !== undefined
        ? Math.min(100, Math.max(0, Math.round((1 - remaining / amount) * 100)))
        : undefined,
    startTime: toIso(pick(node, FIELDS.startTime)),
    endTime: toIso(pick(node, FIELDS.endTime)),
    fetchedAt: new Date().toISOString(),
  };
}

/** Best coupon object in one parsed JSON document, if any. */
function extractFromJson(text, couponNo) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  const nodes = [];
  collectCouponNodes(parsed, nodes);
  if (nodes.length === 0) return undefined;
  if (couponNo) {
    const exact = nodes.find((node) => String(pick(node, FIELDS.couponNo) ?? '') === String(couponNo));
    if (exact) return summarize(exact);
  }
  const withAmount = nodes.find((node) => toNumber(pick(node, FIELDS.amount)) !== undefined);
  return summarize(withAmount ?? nodes[0]);
}

/** Fallback: read the numbers off the rendered page. */
function extractFromText(text) {
  const grab = (pattern) => {
    const match = text.match(pattern);
    return match ? toNumber(match[1]) : undefined;
  };
  const remaining = grab(/(?:可用余额|剩余金额|剩余|余额)[^\d¥￥]{0,10}[¥￥]?\s*([\d,]+(?:\.\d+)?)/);
  if (remaining === undefined) return undefined;
  const amount = grab(/(?:面值|面额|券面|总额)[^\d¥￥]{0,10}[¥￥]?\s*([\d,]+(?:\.\d+)?)/);
  const endMatch = text.match(/(?:有效期至|到期时间|失效时间|有效期)[^\d]{0,6}(\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?)/);
  return {
    couponNo: undefined,
    status: undefined,
    currency: 'CNY',
    typeName: undefined,
    remaining,
    amount,
    usedPercent:
      amount && amount > 0 ? Math.min(100, Math.max(0, Math.round((1 - remaining / amount) * 100))) : undefined,
    startTime: undefined,
    endTime: endMatch ? toIso(endMatch[1].replace(/\//g, '-')) : undefined,
    fetchedAt: new Date().toISOString(),
  };
}


/** How long a session cookie is kept after the browser closes. */
const PERSIST_COOKIE_DAYS = 30;

/**
 * Aliyun's console ticket is a session cookie, so quitting the browser would
 * otherwise end the login. Re-write the domain's session cookies with an
 * expiry so the profile keeps the session; the values are untouched.
 * @returns {Promise<number>} how many cookies were made persistent
 */
export async function persistSessionCookies(cdp, sessionId) {
  let cookies;
  try {
    ({ cookies } = await cdp.send('Network.getAllCookies', {}, sessionId));
  } catch {
    return 0;
  }
  const expires = Math.floor(Date.now() / 1000) + PERSIST_COOKIE_DAYS * 24 * 3600;
  let changed = 0;
  for (const cookie of cookies ?? []) {
    if (cookie.expires > 0) continue;
    if (!/(^|\.)aliyun\.com$/.test(String(cookie.domain ?? ''))) continue;
    try {
      await cdp.send(
        'Network.setCookie',
        {
          name: cookie.name,
          value: cookie.value,
          domain: cookie.domain,
          path: cookie.path || '/',
          secure: cookie.secure,
          httpOnly: cookie.httpOnly,
          sameSite: cookie.sameSite,
          expires,
        },
        sessionId,
      );
      changed += 1;
    } catch {
      /* a cookie the browser refuses to re-write is not fatal */
    }
  }
  return changed;
}

/**
 * Look at the open tab without touching it: no navigation, no evaluation.
 * Used while the user signs in, where a reload would wipe their input.
 * @returns {{found: boolean, url: string, title: string, loggedIn: boolean}}
 */
export async function peekPage(cdp) {
  const { targetInfos = [] } = await cdp.send('Target.getTargets');
  const pages = targetInfos.filter((target) => target.type === 'page');
  const page =
    pages.find((target) => String(target.url).includes(COUPON_HOST)) ??
    pages.find((target) => LOGIN_PATTERN.test(String(target.url))) ??
    pages[0];
  const url = String(page?.url ?? '');
  const title = String(page?.title ?? '');
  const onLogin = LOGIN_PATTERN.test(url) || url.includes('account.aliyun.com');
  const loggedIn = page !== undefined && !onLogin && /aliyun\.com/.test(url);
  return { found: page !== undefined, url, title, loggedIn };
}

/**
 * Open the coupon page in the browser and read it.
 * @returns {{status: 'login'|'ok'|'empty', href?: string, title?: string, summary?: object, source?: string, text?: string}}
 */
export async function readCouponPage(cdp, { url, couponNo, settleMs = 3000, timeoutMs = 25000 }) {
  const { targetInfos = [] } = await cdp.send('Target.getTargets');
  const page =
    targetInfos.find((target) => target.type === 'page' && String(target.url).includes(COUPON_HOST)) ??
    targetInfos.find((target) => target.type === 'page' && !String(target.url).startsWith('devtools://'));

  let targetId = page?.targetId;
  if (!targetId) {
    const created = await cdp.send('Target.createTarget', { url: 'about:blank' });
    targetId = created.targetId;
  }

  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

  const jsonResponses = new Map();
  const off = cdp.on('Network.responseReceived', (params, eventSession) => {
    if (eventSession !== sessionId) return;
    const response = params?.response;
    if (!response) return;
    const mime = String(response.mimeType ?? '');
    if (!mime.includes('json')) return;
    jsonResponses.set(params.requestId, String(response.url ?? ''));
  });

  /** Never let one slow body read stall the whole harvest. */
  const withTimeout = (promise, ms) =>
    Promise.race([
      promise,
      new Promise((resolve) => setTimeout(() => resolve(undefined), ms)),
    ]);

  /** Coupon payloads first: the console fetches them through one fetcher. */
  const priority = (url) => {
    const text = url.toLowerCase();
    if (text.includes('describecoupon')) return 3;
    if (text.includes('coupon')) return 2;
    if (text.includes('billing-cost.console.aliyun.com')) return 1;
    return 0;
  };

  try {
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);

    const loaded = once(cdp, 'Page.loadEventFired', { sessionId, timeoutMs });
    await cdp.send('Page.navigate', { url }, sessionId).catch(() => undefined);
    await loaded.catch(() => undefined);
    await sleep(settleMs);

    const href = await evaluate(cdp, sessionId, 'location.href').catch(() => '');
    const title = await evaluate(cdp, sessionId, 'document.title').catch(() => '');
    if (LOGIN_PATTERN.test(String(href))) return { status: 'login', href, title };

    const queue = [...jsonResponses.entries()].sort((a, b) => priority(b[1]) - priority(a[1]));
    const deadline = Date.now() + 9000;
    let fetched = 0;

    for (const [requestId, responseUrl] of queue) {
      if (fetched >= 40 || Date.now() > deadline) break;
      fetched += 1;
      const body = await withTimeout(
        cdp.send('Network.getResponseBody', { requestId }, sessionId).catch(() => undefined),
        2500,
      );
      if (!body) continue;
      const text = body.base64Encoded
        ? Buffer.from(String(body.body ?? ''), 'base64').toString('utf8')
        : String(body.body ?? '');
      if (text.length === 0 || text.length > 512 * 1024) continue;
      const summary = extractFromJson(text, couponNo);
      if (summary) {
        await persistSessionCookies(cdp, sessionId);
        return { status: 'ok', href, title, summary, source: 'api', apiUrl: responseUrl };
      }
    }

    const text = await evaluate(cdp, sessionId, 'document.body ? document.body.innerText : ""').catch(() => '');
    const fromText = extractFromText(String(text ?? ''));
    if (fromText) {
      await persistSessionCookies(cdp, sessionId);
      return { status: 'ok', href, title, summary: fromText, source: 'page', text: String(text).slice(0, 1200) };
    }

    return {
      status: 'empty',
      href,
      title,
      text: String(text ?? '').slice(0, 1200),
      apiCount: fetched,
    };
  } finally {
    off();
    try {
      await cdp.send('Target.detachFromTarget', { sessionId });
    } catch {
      /* detached already */
    }
  }
}

export { Cdp };