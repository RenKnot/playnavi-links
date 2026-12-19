export const CANONICAL_ORIGIN = "https://links.playnavilab.com";
// Browser calls the same-origin Vercel proxy. vercel.json owns the upstream EF
// name and can change it without shipping a different browser-side origin.
export const SHORT_LINK_RESOLVER_URL = "/api/share-links";
export const AI_RETURN_ORIGIN = "https://playnavi.app";

const SHORT_CODE_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const UUID_PATTERN =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const GAME_ID_PATTERN = "[1-9][0-9]{0,18}";
const PG_BIGINT_MAX = "9223372036854775807";
// game = the app's current "back to the game page" link (playnavi-app lib/aiLaunch.ts buildAiReturnUrl).
// log / wishlist are older links already handed out. All three keep the exact five-key contract.
const AI_RETURN_ACTIONS = new Set(["game", "log", "wishlist", "moment", "review"]);
// act=moment (V5 group 7): today's session id (play_sessions.id alphabet) and the
// AI-written moment text. The app only uses them as editable initial values.
const AI_RETURN_SESSION_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;
/** The app's survey slug shape (playnavi-app lib/surveySlug.ts SURVEY_SLUG_PATTERN) */
const SURVEY_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const AI_RETURN_TEXT_MAX = 2000;
// Keys an action may add to act / g / src / at (missing = none; then i is required too).
// moment: f=1 only together with s (the app's buildAiMomentReturnUrl sets f only when s is set).
// review (TASK-20261020-004): only t, the AI-written review comment (buildAiReviewReturnUrl).
const AI_RETURN_OPTIONAL_KEYS = new Map([
  ["moment", ["i", "s", "f", "t"]],
  ["review", ["t"]],
]);
// t upper bound, kept at twice the app's own cut (moment 1,000 / review 2,000 in lib/aiLaunch.ts):
// the app trims the text, this page only refuses absurd lengths.
const AI_RETURN_TEXT_MAX_BY_ACTION = new Map([["review", 4000]]);
const AI_RETURN_PROVIDERS = new Set(["chatgpt", "perplexity", "claude", "gemini"]);
const AI_RETURN_INTENTS = new Set([
  "reviews_no_spoiler", "fit_for_me", "similar", "which_platform", "stuck", "series_order",
]);

const CANONICAL_PATTERNS = [
  // TASK-20261017-002 モーメント 1 件: /game/{id}?logId={log}&moment={memory}。この順だけ・他の問い合わせ文字列は受けない
  { type: "moment", pattern: new RegExp(`^/game/${GAME_ID_PATTERN}\\?logId=${UUID_PATTERN}&moment=${UUID_PATTERN}$`) },
  { type: "log", pattern: new RegExp(`^/game/${GAME_ID_PATTERN}\\?logId=${UUID_PATTERN}$`) },
  { type: "game", pattern: new RegExp(`^/game/${GAME_ID_PATTERN}$`) },
  { type: "ranking", pattern: new RegExp(`^/users/${UUID_PATTERN}/custom-rankings/${UUID_PATTERN}$`) },
  // TASK-20261011-003 Tier表: /users/{owner}/tier-lists/{list}。Web の「このお題でアプリで作る」は ?remix=1 を付ける
  // (アプリはそのまま開いて「このお題で自分も作る」へ進む)。それ以外の問い合わせ文字列は受けない
  { type: "tier_list", pattern: new RegExp(`^/users/${UUID_PATTERN}/tier-lists/${UUID_PATTERN}(?:\\?remix=1)?$`) },
  { type: "best_games", pattern: new RegExp(`^/users/${UUID_PATTERN}/best-games$`) },
  { type: "diagnosis", pattern: new RegExp(`^/users/${UUID_PATTERN}/diagnosis$`) },
  // TASK-20261106-001 プレイまとめ: /users/{owner}/recap/{期間}。期間は 2026 / 2026-h1・2026-h2 / 2026-01〜2026-12 の小文字だけ
  // (playnavi-app lib/playRecapContract.ts playRecapPath・supabase _shared/shortLinkContract.ts と同じ)。/users/{id} より先に置く
  { type: "recap", pattern: new RegExp(`^/users/${UUID_PATTERN}/recap/[0-9]{4}(?:-h[12]|-(?:0[1-9]|1[0-2]))?$`) },
  { type: "user", pattern: new RegExp(`^/users/${UUID_PATTERN}$`) },
  { type: "catalog", pattern: new RegExp(`^/catalogs/${UUID_PATTERN}$`) },
];

export class ResolveError extends Error {
  constructor(kind, message, status = null) {
    super(message);
    this.name = "ResolveError";
    this.kind = kind;
    this.status = status;
  }
}

export function isValidShortCode(code) {
  return SHORT_CODE_PATTERN.test(code);
}

export function shortCodeFromPath(pathname) {
  const match = /^\/s\/([^/]+)$/.exec(pathname);
  return match && isValidShortCode(match[1]) ? match[1] : null;
}

export function canonicalTargetFromPath(path) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
    return null;
  }

  const matched = CANONICAL_PATTERNS.find(({ pattern }) => pattern.test(path));
  if (!matched) return null;
  const gameId = /^\/game\/([1-9][0-9]{0,18})(?:\?|$)/.exec(path)?.[1];
  if (gameId && gameId.length === PG_BIGINT_MAX.length && gameId > PG_BIGINT_MAX) return null;

  return {
    type: matched.type,
    canonicalPath: path,
    canonicalUrl: `${CANONICAL_ORIGIN}${path}`,
    // `/s/{code}` must never reach this conversion. Only an allowlisted canonical
    // path returned above can become a custom-scheme URL.
    schemeUrl: `playnavi:/${path}`,
  };
}

// Empty in the deployed HTML. A separately reviewed gateway candidate may
// enable only these fixed Web destinations; API URLs are never destinations.
const WEB_ORIGINS = ["https://playnavi.app", "https://playnavi-web-v2-stg.vercel.app"];

// 2026-10-07 (TASK-20260923-002 Q1=b): a diagnosis is public like a ranking, so
// its canonical /users/{id}/diagnosis path is a Web destination too. Short links
// of every kind resolve to their canonical path and open it on the Web.
export function webTargetFromPath(path, origin) {
  if (!WEB_ORIGINS.includes(origin)) return null;
  const target = canonicalTargetFromPath(path);
  if (!target) return null;
  return `${origin}${target.canonicalPath}`;
}

// TASK-20261107-002 (Q5): the Web records where a visitor came from with one query key, `via`.
// Values used by links: `share` (this relay hands a shared link over to the Web) and `links`
// (the links home and the /help pages). Only Web destinations get it, never app / store URLs.
export const WEB_VIA_SHARE = "share";
export const WEB_VIA_LINKS = "links";

function withVia(href, via) {
  const hashAt = href.indexOf("#");
  const head = hashAt < 0 ? href : href.slice(0, hashAt);
  const hash = hashAt < 0 ? "" : href.slice(hashAt);
  return `${head}${head.includes("?") ? "&" : "?"}via=${via}${hash}`;
}

/** The URL the relay moves a shared link to (its Web page + via=share). Unknown origin = null */
export function webHandoffUrl(path, origin) {
  const href = webTargetFromPath(path, origin);
  return href ? withVia(href, WEB_VIA_SHARE) : null;
}

/** The Web top for the links home's 「PCで使う（Web版）」. Unknown origin = null */
export function webHomeUrl(origin) {
  return WEB_ORIGINS.includes(origin) ? withVia(`${origin}/`, WEB_VIA_LINKS) : null;
}

/** PC で確認箱 (= Web の下書き画面) を開く先。知らない origin なら null */
/** The survey answer page on this site (PC answers here, signing in with Apple or Google) */
export function surveyPageUrl(slug) {
  return SURVEY_SLUG_PATTERN.test(slug || "") ? `${CANONICAL_ORIGIN}/surveys/${slug}` : null;
}

export function webInboxUrl(origin) {
  return WEB_ORIGINS.includes(origin) ? `${origin}/drafts` : null;
}

export function aiReturnTargetFromPath(path) {
  // This route is a separate app-return contract, never a short-link resolver
  // target. Rebuild the URL from known values before presenting a browser link.
  if (typeof path !== "string" || !path.startsWith("/a?")) return null;
  // Links copied out of Slack and similar keep "&" as the HTML form "&amp;", which turns later keys into "amp;s".
  // Read them as "&" (playnavi-app app/+native-intent.ts and lib/aiLaunch.ts do the same; TASK-20260930-006 10/30).
  // A value's own "&" is %26 in a correctly built link, so it is untouched.
  path = path.replace(/&amp;/gi, "&");
  let url;
  try {
    url = new URL(path, AI_RETURN_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== AI_RETURN_ORIGIN || url.pathname !== "/a" || url.hash) return null;
  const params = url.searchParams;
  const action = params.get("act");
  // act=survey&s=<slug> (TASK-20260930-006): a survey link handed out on SNS (e.g. the ChatGPT beta application).
  // Exactly these two keys; the slug has the surveys.slug shape. The app opens the survey with its own sign-in handoff.
  if (action === "survey") {
    const keys = [...params.keys()];
    const slug = params.get("s");
    if (keys.length !== 2 || !keys.includes("s") || params.getAll("s").length !== 1 ||
        !SURVEY_SLUG_PATTERN.test(slug || "")) return null;
    const canonicalPath = `/a?${new URLSearchParams({ act: "survey", s: slug })}`;
    return {
      canonicalPath,
      canonicalUrl: `${AI_RETURN_ORIGIN}${canonicalPath}`,
      schemeUrl: `playnavi:/${canonicalPath}`,
      survey: slug,
    };
  }
  // act=inbox (TASK-20260930-006): the AI connection's "open the 確認箱" link. No other key is allowed.
  if (action === "inbox") {
    const keys = [...params.keys()];
    if (keys.length !== 1) return null;
    const canonicalPath = "/a?act=inbox";
    return {
      canonicalPath,
      canonicalUrl: `${AI_RETURN_ORIGIN}${canonicalPath}`,
      schemeUrl: `playnavi:/${canonicalPath}`,
      inbox: true,
    };
  }
  // log / wishlist keep the exact five-key contract. moment may omit i and may add s / t.
  // review (and f on moment) are listed in AI_RETURN_OPTIONAL_KEYS.
  const optional = AI_RETURN_OPTIONAL_KEYS.get(action) ?? [];
  const required = AI_RETURN_OPTIONAL_KEYS.has(action) ? ["act", "g", "src", "at"] : ["act", "g", "src", "i", "at"];
  const allowed = new Set([...required, ...optional]);
  const present = [...new Set(params.keys())];
  if (present.some((key) => !allowed.has(key)) ||
      required.some((key) => !params.has(key)) ||
      present.some((key) => params.getAll(key).length !== 1)) return null;
  const gameIdText = params.get("g");
  const provider = params.get("src");
  const intent = params.get("i");
  const createdAtText = params.get("at");
  if (!AI_RETURN_ACTIONS.has(action) || !/^[1-9][0-9]*$/.test(gameIdText) ||
      !Number.isSafeInteger(Number(gameIdText)) ||
      !AI_RETURN_PROVIDERS.has(provider) ||
      (intent !== null && !AI_RETURN_INTENTS.has(intent)) ||
      !/^[0-9]{13}$/.test(createdAtText)) return null;
  const session = params.get("s");
  const text = params.get("t");
  const finish = params.get("f");
  if (session !== null && !AI_RETURN_SESSION_PATTERN.test(session)) return null;
  if (finish !== null && (finish !== "1" || session === null)) return null;
  if (text !== null && Array.from(text).length > (AI_RETURN_TEXT_MAX_BY_ACTION.get(action) ?? AI_RETURN_TEXT_MAX)) return null;

  const rebuilt = new URLSearchParams({ act: action, g: gameIdText, src: provider });
  if (intent !== null) rebuilt.set("i", intent);
  rebuilt.set("at", createdAtText);
  if (session !== null) rebuilt.set("s", session);
  if (finish !== null) rebuilt.set("f", finish);
  if (text !== null) rebuilt.set("t", text);
  const canonicalPath = `/a?${rebuilt}`;
  return {
    canonicalPath,
    canonicalUrl: `${AI_RETURN_ORIGIN}${canonicalPath}`,
    schemeUrl: `playnavi:/${canonicalPath}`,
  };
}

export async function resolveShortLink(code, options = {}) {
  if (!isValidShortCode(code)) {
    throw new ResolveError("unavailable", "invalid short-link code");
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const resolverUrl = options.resolverUrl || SHORT_LINK_RESOLVER_URL;
  // TASK-20261219-002: the server (api/share-preview.mjs) calls the Edge Function itself, whose
  // contract is `?code=` (the same URL vercel.json rewrites /api/share-links/:code to)
  const url = options.queryStyle
    ? `${resolverUrl}?code=${encodeURIComponent(code)}`
    : `${resolverUrl}/${encodeURIComponent(code)}`;

  let response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "omit",
      signal: options.signal,
    });
  } catch (error) {
    throw new ResolveError("temporary", "resolver request failed");
  }

  if (response.status === 404) {
    throw new ResolveError("unavailable", "short link is unavailable", 404);
  }
  if (response.status === 429 || response.status >= 500) {
    throw new ResolveError("temporary", "resolver is temporarily unavailable", response.status);
  }
  if (!response.ok) {
    throw new ResolveError("temporary", "resolver rejected the request", response.status);
  }

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new ResolveError("temporary", "resolver returned invalid JSON", response.status);
  }

  const target = canonicalTargetFromPath(payload?.canonical_path);
  if (
    payload?.status !== "ok" ||
    payload?.code !== code ||
    !target ||
    payload?.target_type !== target.type
  ) {
    // Treat an invalid success payload as an outage. Never follow a server-provided
    // absolute URL or arbitrary scheme, even if the resolver is misconfigured.
    throw new ResolveError("temporary", "resolver returned an unsafe canonical path", response.status);
  }
  return target;
}
