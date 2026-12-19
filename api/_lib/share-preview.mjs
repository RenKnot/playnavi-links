import {
  canonicalTargetFromPath,
  isValidShortCode,
  resolveShortLink,
  webHandoffUrl,
} from "../../assets/link-routing.mjs";
import { largeImageUrl, validLarge } from "./og-large.mjs";

export const PREVIEW_META_URL =
  "https://irbtguncoatqfikctreq.supabase.co/functions/v1/share-preview-meta";

// TASK-20261017-002 r5: 記録のページの中身 (EF share-view)。リンクカードの EF と同じプロジェクト
export const SHARE_VIEW_URL = PREVIEW_META_URL.replace(/\/share-preview-meta$/, "/share-view");

// ---- TASK-20261219-002: 人のブラウザは、中継のページを出さずに Web のその画面へすぐ移す ----
// 2026-12-19 運営者 (ts 1797643870.334259)「SNSとかでリンクカードタップすると…『リンクを開いてます』的な画面で
// 結構待たされるのがだるい…遷移したらすぐ肝心の中身が開いて欲しい」。
// 前の流れ (人も SNS の読み取りの係も同じ): ① この関数がカードの EF と記録の EF を待ってから HTML を返す →
// ② ページの JS を読み込む → ③ ブラウザが短縮リンクの EF を聞く → ④ Web へ移る。人は ①〜③ の間ずっと中継の画面を見ていた
// (Web 版がある時、記録の中身は描かない = assets/app.mjs start)。
// 新しい流れ (人のブラウザだけ): この関数が短縮リンクの EF だけを聞き、302 で Web のその画面へ移す
// (行き先は assets/app.mjs openShortLink・openCanonicalTarget と同じ webHandoffUrl = 同じ住所 + via=share)。
// SNS の読み取りの係には今までどおりカードの HTML を返す。見分けを誤った時も、
// 人 → 今までの中継の画面 (遅いだけ)・係 → Web の画面の OG (Web のページも og:title・og:image を持つ) で、壊れない
export const SHORT_LINK_RESOLVE_URL = PREVIEW_META_URL.replace(/\/share-preview-meta$/, "/short-links-resolve");

// リンクのカードを作るために読む係 (X・LINE・Discord・Slack・Bluesky・Meta・iMessage・検索) の目印。
// "(compatible;" は Discordbot・Bluesky Cardyb・Linespider・Line-Crawler など多くの係が使う書き方 (今の人のブラウザは使わない)
const PREVIEW_FETCHER_UA =
  /\(compatible;|bot\b|bot\/|crawl|spider|slurp|preview|facebookexternalhit|facebot|line-poker|embedly|iframely|whatsapp|telegram|skype|vkshare|cardyb|summaly|mastodon|misskey|pleroma|akkoma|hatena|validator|lighthouse|headless/i;
// 人のブラウザ (アプリの中のブラウザ = X・LINE・Instagram なども含む) の頭の形
const PERSON_BROWSER_UA = /^Mozilla\/5\.0 \((?:iPhone|iPad|iPod|Linux|Android|Windows NT|Macintosh|X11|CrOS)\b/;

export function isPersonBrowser(userAgent) {
  return typeof userAgent === "string" &&
    PERSON_BROWSER_UA.test(userAgent) &&
    !PREVIEW_FETCHER_UA.test(userAgent);
}

// Web 版の住所は link.html の <meta name="pn-web-origin"> だけを正にする (assets/app.mjs が読む物と同じ)
export function webOriginFromTemplate(template) {
  return /<meta name="pn-web-origin" content="([^"]*)">/.exec(template)?.[1] ?? "";
}

// 人を移す先の Web の住所。移せない時 (Web 版が無い・短縮リンクが見つからない・EF が答えない) は null = 今までの HTML
export async function personWebDestination(target, webOrigin, { fetchImpl, resolveUrl, timeoutMs }) {
  if (!target?.upstreamParam || !webOrigin) return null;
  if (target.upstreamParam === "path") return webHandoffUrl(target.upstreamValue, webOrigin);
  if (target.upstreamParam !== "code") return null;
  try {
    const resolved = await resolveShortLink(target.upstreamValue, {
      fetchImpl,
      resolverUrl: resolveUrl,
      queryStyle: true,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return webHandoffUrl(resolved.canonicalPath, webOrigin);
  } catch {
    return null;
  }
}

// 小さいカード (summary) の絵の決まり (TASK-20261023-003 10/30「アップしてすぐシェアしたら…謎のカードしか出なかった」の類件):
// X の小さいカードの絵は 144×144 以上が要る。前の代わりの絵 logo.png は 200×35 で、X は灰色の仮のカードにしていた。
// 代わりの絵は 1200×630 の og-fallback.png (api/og.mjs の失敗時と同じ) にし、EF share-preview-meta が返す logo.png
// (表紙の無いゲーム・18 歳以上の題を伏せる時。supabase _shared/sharePreviewMeta.ts SHARE_PREVIEW_FALLBACK_IMAGE) もここで差し替える
export const CARD_FALLBACK_IMAGE = "https://playnavi.app/og-fallback.png";
const TOO_SMALL_CARD_IMAGES = new Set(["https://playnavi.app/logo.png"]);

export const GENERIC_CARD = Object.freeze({
  title: "PlayNavi",
  description: "PlayNaviでゲームの記録をチェック",
  image_url: CARD_FALLBACK_IMAGE,
});

const ALLOWED_HOSTS = new Set([
  "playnavi.app",
  "links.playnavilab.com",
  "playnavi-links.vercel.app",
]);

const ESCAPES = Object.freeze({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
});

export function escapeHtmlAttribute(value) {
  return String(value).replace(/[&<>"']/g, (character) => ESCAPES[character]);
}

function single(value) {
  return typeof value === "string" ? value : null;
}

function withExtraQuery(baseUrl, query, excludedKeys) {
  const url = new URL(baseUrl);
  for (const [key, raw] of Object.entries(query)) {
    if (excludedKeys.has(key)) continue;
    const values = Array.isArray(raw) ? raw : [raw];
    if (values.some((value) => typeof value !== "string")) return null;
    for (const value of values) url.searchParams.append(key, value);
  }
  return url.href.length <= 2048 ? url.href : null;
}

export function previewTarget(request) {
  const host = single(request.headers?.host)?.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return null;

  const query = request.query ?? {};
  const keys = Object.keys(query).sort();
  const code = single(query.code);
  if (code !== null) {
    if (!isValidShortCode(code)) return null;
    const url = withExtraQuery(`https://${host}/s/${code}`, query, new Set(["code"]));
    if (!url) return null;
    return {
      url,
      upstreamParam: "code",
      upstreamValue: code,
    };
  }

  // Canonical pages are served by links.playnavilab.com only. Keep the
  // playnavi.app paths available for the separate web application.
  if (host !== "links.playnavilab.com") return null;
  const kind = single(query.kind);
  const id = single(query.id);
  const ownerId = single(query.ownerId);
  const rankingId = single(query.rankingId);
  const listId = single(query.listId);
  const logId = single(query.logId);
  // TASK-20261106-001: /users/{id}/recap/{period}
  const period = single(query.period);
  // TASK-20261017-002: /game/{id}?logId={log}&moment={memory} (Vercel passes the
  // original query through the /game/:id rewrite). moment needs logId.
  const moment = logId === null ? null : single(query.moment);
  let path;
  switch (kind) {
    case "game":
      path = `/game/${id}${logId === null ? "" : `?logId=${logId}`}${moment === null ? "" : `&moment=${moment}`}`;
      break;
    case "user":
      path = `/users/${id}`;
      break;
    case "best_games":
      path = `/users/${id}/best-games`;
      break;
    case "diagnosis":
      path = `/users/${id}/diagnosis`;
      break;
    case "recap":
      path = `/users/${id}/recap/${period}`;
      break;
    case "ranking":
      path = `/users/${ownerId}/custom-rankings/${rankingId}`;
      break;
    case "tier_list":
      path = `/users/${ownerId}/tier-lists/${listId}`;
      break;
    case "catalog":
      path = `/catalogs/${id}`;
      break;
    default:
      return null;
  }
  if (!canonicalTargetFromPath(path)) return null;
  const requiredKeys = {
    game: logId === null
      ? ["id", "kind"]
      : moment === null
      ? ["id", "kind", "logId"]
      : ["id", "kind", "logId", "moment"],
    user: ["id", "kind"],
    best_games: ["id", "kind"],
    diagnosis: ["id", "kind"],
    recap: ["id", "kind", "period"],
    ranking: ["kind", "ownerId", "rankingId"],
    tier_list: ["kind", "listId", "ownerId"],
    catalog: ["id", "kind"],
  }[kind];
  // Vercel adds the matched `has: { type: "host" }` value to the rewritten
  // function query. It is routing metadata, not part of the shared URL.
  if (query.host !== undefined && query.host !== host) return null;
  const internalKeys = new Set(requiredKeys);
  if (query.host === host) internalKeys.add("host");
  const url = withExtraQuery(
    `https://${host}${path}`,
    query,
    internalKeys,
  );
  if (!url) return null;
  const hasExtraQuery = keys.some((key) => !internalKeys.has(key));
  return {
    url,
    // The canonical resolver accepts only exact paths. Preserve the requested
    // URL but use a generic card when it carries unsupported query keys.
    upstreamParam: hasExtraQuery ? null : "path",
    upstreamValue: hasExtraQuery ? null : path,
  };
}

export function validCard(payload) {
  if (payload?.status !== "ok" || !payload.card || typeof payload.card !== "object") {
    return null;
  }
  const { title, description, image_url: imageUrl } = payload.card;
  if (
    typeof title !== "string" || !title.trim() ||
    typeof description !== "string" || !description.trim() ||
    typeof imageUrl !== "string"
  ) return null;
  try {
    const parsed = new URL(imageUrl);
    if (parsed.protocol !== "https:") return null;
  } catch {
    return null;
  }
  const large = validLarge(payload.card.large);
  const image = TOO_SMALL_CARD_IMAGES.has(imageUrl) ? CARD_FALLBACK_IMAGE : imageUrl;
  return large
    ? { title, description, image_url: image, large }
    : { title, description, image_url: image };
}

// The large card image URL for a validated card, or null for the small card.
// TASK-20261106-001: layout "image" (プレイまとめ) は絵を描かず、EF が渡した Web のリンクカードの住所をそのまま使う
export function largeCardImageUrl(card, target) {
  if (!card?.large || !target?.upstreamParam) return null;
  if (card.large.layout === "image") return card.large.image_url;
  return largeImageUrl(target.upstreamParam, target.upstreamValue, card.large);
}

// ---- TASK-20261017-002 r5: 記録のページの中身を HTML に埋め込む ----
// 見る人がリンクカードをタップした先 (/s/<code> と /game/<id>?logId=…(&moment=…)) で、アプリもログインも無しに
// 記録の中身を 1 回の読み込みで見せる (SNS のアプリ内ブラウザでも速い)。中身は EF share-view (C2) の 200 の本文。

// モーメント・レビューになりうるリンクだけ share-view を聞く: 短縮リンク (種類はサーバでしか分からない) と
// 正規の /game/<id>?logId=… (そのまま share-view の path へ)。ほかの種類は聞かない
export function shareViewParam(target) {
  if (target?.upstreamParam === "code") return { name: "code", value: target.upstreamValue };
  if (target?.upstreamParam === "path") {
    const type = canonicalTargetFromPath(target.upstreamValue)?.type;
    if (type === "moment" || type === "log") return { name: "path", value: target.upstreamValue };
  }
  return null;
}

// EF share-view の 200 の本文を確かめる。形が違えば null (= 埋め込まない = 今の HTML のまま)。
// 中身の細かい確かめ (https の絵だけ等) は描く側 (assets/share-view.mjs shareModel) が行う
export function validShareView(payload, param) {
  if (payload?.status !== "ok" || !payload.view || typeof payload.view !== "object" || Array.isArray(payload.view)) {
    return null;
  }
  const view = payload.view;
  if (view.kind !== "moment" && view.kind !== "review") return null;
  if (typeof view.canonical_path !== "string") return null;
  const canonical = canonicalTargetFromPath(view.canonical_path);
  if (!canonical || canonical.type !== (view.kind === "moment" ? "moment" : "log")) return null;
  if (view.app_url !== canonical.canonicalUrl) return null;
  // 正規の住所で聞いた時は、その住所の中身だけ
  if (param?.name === "path" && view.canonical_path !== param.value) return null;
  return { status: "ok", view };
}

// <script type="application/json"> の中に置ける JSON (</script> で抜けない・JavaScript の改行の 2 文字も逃がす)
export function jsonForScript(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) =>
    `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`
  );
}

function shareViewTags(shareView) {
  if (!shareView) return [];
  // r7 P3 (overview §11.2): iPhone の Safari のアプリの帯 (apple-itunes-app) は出さない (主役は本人の投稿。
  // アプリを入れた人がアプリで開く流れは assets/app.mjs のまま)
  return [
    // 描く部品を app.mjs と同時に読み始める (app.mjs は中身がある時だけ share-view.mjs を読み込む)
    `    <link rel="modulepreload" href="/assets/share-view.mjs">`,
    // r6 (Q2): 記録のページだけ書体を Noto Sans JP に (Web 版と同じ)。読めない時は端末の書体のまま (display=swap)
    `    <link rel="preconnect" href="https://fonts.googleapis.com">`,
    `    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`,
    `    <link rel="stylesheet" href="${escapeHtmlAttribute(RECORD_FONT_CSS)}">`,
    `    <script id="pn-share-view" type="application/json">${jsonForScript(shareView)}</script>`,
  ];
}

// r6: 記録のページの <html> に印を付け、色・書体・並びを部品が描く前から当てる (読み込み中に別の画面がちらつかない)。
// 部品が描けなかった時は assets/app.mjs が印を外す (= 今までの画面)
export const RECORD_PAGE_CLASS = "pn-rec-page";
export const RECORD_FONT_CSS = "https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&display=swap";

function markRecordPage(template) {
  return template.replace(/<html\b([^>]*)>/, (whole, attributes) =>
    /\bclass=/.test(attributes) ? whole : `<html${attributes} class="${RECORD_PAGE_CLASS}">`
  );
}

export function renderPreviewHtml(template, card, url, largeImage = null, shareView = null) {
  if (shareView) template = markRecordPage(template);
  const headClose = template.indexOf("</head>");
  if (headClose < 0) throw new Error("link.html has no closing head tag");
  const insertion = template.lastIndexOf("\n", headClose) + 1;
  const tags = (largeImage
    ? [
        ["property", "og:site_name", "PlayNavi"],
        ["property", "og:type", "website"],
        ["property", "og:title", card.title],
        ["property", "og:description", card.description],
        ["property", "og:image", largeImage],
        ["property", "og:image:width", "1200"],
        ["property", "og:image:height", "630"],
        ["property", "og:url", url],
        ["name", "twitter:card", "summary_large_image"],
        ["name", "twitter:image", largeImage],
      ]
    : [
        ["property", "og:site_name", "PlayNavi"],
        ["property", "og:type", "website"],
        ["property", "og:title", card.title],
        ["property", "og:description", card.description],
        ["property", "og:image", card.image_url],
        ["property", "og:url", url],
        ["name", "twitter:card", "summary"],
      ]).map(([attribute, name, value]) =>
    `    <meta ${attribute}="${name}" content="${escapeHtmlAttribute(value)}">`
  ).concat(shareViewTags(shareView)).join("\n");
  return `${template.slice(0, insertion)}${tags}\n${template.slice(insertion)}`;
}
