import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  GENERIC_CARD,
  isPersonBrowser,
  largeCardImageUrl,
  personWebDestination,
  PREVIEW_META_URL,
  previewTarget,
  renderPreviewHtml,
  SHARE_VIEW_URL,
  shareViewParam,
  SHORT_LINK_RESOLVE_URL,
  validCard,
  validShareView,
  webOriginFromTemplate,
} from "./_lib/share-preview.mjs";

const TEMPLATE_PATH = join(process.cwd(), "link.html");
// The function runs in hnd1 next to the Tokyo Supabase project (vercel.json).
// Cold Edge Function starts can exceed 1.5s, and a timed-out fetch leaves the
// generic card in SNS caches, so allow up to 5s before falling back.
// TASK-20261110-001: 3s was raised to 5s — the meta EF's cold start measured 2.38s
// on STG and a cold production card took 3.6s (11/10); the same reason as
// api/og.mjs META_TIMEOUT_MS. The page only needs its title, so no retry here.
export const UPSTREAM_TIMEOUT_MS = 5000;
const DOCUMENT_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

// 人を Web へ移す応答。人ごと・端末ごとに違うので共有の置き場に残さない。参照元は今までどおり渡さない
const REDIRECT_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  Vary: "User-Agent",
};

function single(value) {
  return typeof value === "string" ? value : null;
}

async function fetchCard(target, fetchImpl, metaUrl) {
  const url = new URL(metaUrl);
  url.searchParams.set(target.upstreamParam, target.upstreamValue);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (response.status !== 200) return null;
    return validCard(await response.json());
  } catch {
    return null;
  }
}

// TASK-20261017-002 r5: 記録のページの中身 (EF share-view)。リンクカードと同時に聞き、同じ 3 秒で打ち切る。
// 失敗 (404・5xx・時間切れ・形が違う) はすべて null = 埋め込まない (カード・応答の頭・状態は今のまま)
async function fetchShareView(param, fetchImpl, viewUrl) {
  try {
    const url = new URL(viewUrl);
    url.searchParams.set(param.name, param.value);
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (response.status !== 200) return null;
    return validShareView(await response.json(), param);
  } catch {
    return null;
  }
}

export function createSharePreviewHandler({
  fetchImpl = globalThis.fetch,
  readTemplate = () => readFile(TEMPLATE_PATH, "utf8"),
  metaUrl = PREVIEW_META_URL,
  viewUrl = SHARE_VIEW_URL,
  resolveUrl = SHORT_LINK_RESOLVE_URL,
} = {}) {
  return async function handler(request, response) {
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return response.status(405).send("Method Not Allowed");
    }

    let template;
    try {
      template = await readTemplate();
    } catch {
      return response.status(503).send("Page unavailable");
    }

    const target = previewTarget(request);
    // TASK-20261219-002: 人のブラウザは、カードと記録の EF を待たず、短縮リンクの EF だけを聞いて Web のその画面へすぐ移す。
    // 移せない時は下の今までの HTML (ページの JS が聞き直し、失敗の画面も今までどおり)
    if (isPersonBrowser(single(request.headers?.["user-agent"]))) {
      const destination = await personWebDestination(target, webOriginFromTemplate(template), {
        fetchImpl,
        resolveUrl,
        timeoutMs: UPSTREAM_TIMEOUT_MS,
      });
      if (destination) {
        for (const [name, value] of Object.entries(REDIRECT_HEADERS)) {
          response.setHeader(name, value);
        }
        response.setHeader("Location", destination);
        return response.status(302).send("");
      }
    }
    const viewParam = shareViewParam(target);
    const [card, shareView] = await Promise.all([
      target?.upstreamParam ? fetchCard(target, fetchImpl, metaUrl) : null,
      viewParam ? fetchShareView(viewParam, fetchImpl, viewUrl) : null,
    ]);
    const html = renderPreviewHtml(
      template,
      card ?? GENERIC_CARD,
      target?.url ?? "https://playnavi.app/",
      largeCardImageUrl(card, target),
      shareView,
    );
    for (const [name, value] of Object.entries(DOCUMENT_HEADERS)) {
      response.setHeader(name, value);
    }
    return response.status(200).send(html);
  };
}

export default createSharePreviewHandler();
