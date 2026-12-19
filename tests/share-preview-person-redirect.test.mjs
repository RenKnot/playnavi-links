// TASK-20261219-002: 人のブラウザは中継のページを出さず、Web のその画面へすぐ移す。
// 2026-12-19 運営者 (ts 1797643870.334259)「SNSとかでリンクカードタップすると…『リンクを開いてます』的な画面で
// 結構待たされるのがだるい…遷移したらすぐ肝心の中身が開いて欲しい」。
// 直す前の版では、人もカードの EF と記録の EF を待った HTML を受け取り、ページの JS がもう一度短縮リンクの EF を聞いていた
// (この試験の「人の短縮リンク」は直す前の版で 200 の HTML になり赤)。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  isPersonBrowser,
  SHORT_LINK_RESOLVE_URL,
  SHARE_VIEW_URL,
  PREVIEW_META_URL,
  webOriginFromTemplate,
} from "../api/_lib/share-preview.mjs";
import { createSharePreviewHandler } from "../api/share-preview.mjs";
import { webHandoffUrl } from "../assets/link-routing.mjs";

const CODE = "AbC_dEf-12345678";
const LOG = "12345678-1234-1234-1234-123456789abc";
const MOMENT = "abcdefab-cdef-cdef-cdef-abcdefabcdef";
const MOMENT_PATH = `/game/42?logId=${LOG}&moment=${MOMENT}`;
const template = await readFile(new URL("../link.html", import.meta.url), "utf8");

// 人のブラウザ (アプリの中のブラウザを含む)
const PEOPLE = {
  "iPhone の X の中": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/11.20",
  "iPhone の Safari": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  "iPhone の LINE の中": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0",
  "iPhone の Instagram の中": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0 (iPhone15,3; iOS 18_1; ja_JP)",
  "Android の X の中": "Mozilla/5.0 (Linux; Android 14; SM-S911C Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36",
  "Android の Chrome": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  "PC の Chrome": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mac の Safari": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
};

// カードを作るために読む係 (今までどおり HTML)
const FETCHERS = {
  X: "Twitterbot/1.0",
  "LINE のカード": "facebookexternalhit/1.1;line-poker/1.0",
  "LINE の係": "Line/1.0 (compatible; Line-Crawler; +https://help.line.me/)",
  iMessage: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0",
  Discord: "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
  Slack: "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  Bluesky: "Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)",
  "Meta (Threads・Facebook)": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "Google (スマホ)": "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  Mastodon: "http.rb/5.2.0 (Mastodon/4.3.0; +https://mastodon.example/)",
  Misskey: "SummalyBot/5.1.0",
  "頭の無い Chrome": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
  空: "",
};

function responseRecorder() {
  const headers = new Map();
  return {
    headers,
    setHeader(name, value) { headers.set(name.toLowerCase(), value); },
    status(status) { this.statusCode = status; return this; },
    send(body) { this.body = body; return this; },
  };
}

function okResolve(path = MOMENT_PATH, type = "moment") {
  return { status: "ok", code: CODE, target_type: type, canonical_path: path, canonical_url: `https://links.playnavilab.com${path}` };
}

async function invoke({ ua, query = { code: CODE }, host = "playnavi.app", answer, readTemplate = () => template }) {
  const fetched = [];
  const response = responseRecorder();
  await createSharePreviewHandler({
    readTemplate,
    fetchImpl: async (url, options) => {
      fetched.push(String(url));
      return answer(String(url), options);
    },
  })({ method: "GET", headers: { host, ...(ua === undefined ? {} : { "user-agent": ua }) }, query }, response);
  return { response, fetched };
}

const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

test("人のブラウザと SNS のカードの係を見分ける (アプリの中のブラウザは人)", () => {
  for (const [name, ua] of Object.entries(PEOPLE)) assert.equal(isPersonBrowser(ua), true, name);
  for (const [name, ua] of Object.entries(FETCHERS)) assert.equal(isPersonBrowser(ua), false, name);
  assert.equal(isPersonBrowser(undefined), false);
});

test("Web 版の住所は link.html の pn-web-origin (ページの JS と同じ所) から読む", () => {
  assert.equal(webOriginFromTemplate(template), "https://playnavi.app");
  assert.equal(webOriginFromTemplate("<head></head>"), "");
});

test("人の短縮リンク: 短縮リンクの EF を 1 回だけ聞き、302 で Web のその画面 (ページの JS と同じ行き先) へ移す", async () => {
  const { response, fetched } = await invoke({
    ua: PEOPLE["iPhone の X の中"],
    answer: () => json(200, okResolve()),
  });
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.get("location"), webHandoffUrl(MOMENT_PATH, "https://playnavi.app"));
  assert.equal(response.headers.get("location"), `https://playnavi.app${MOMENT_PATH}&via=share`);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("vary"), "User-Agent");
  // カードの EF・記録の EF は聞かない
  assert.deepEqual(fetched, [`${SHORT_LINK_RESOLVE_URL}?code=${CODE}`]);
});

test("人の短縮リンク: どの種類のリンクも同じ行き先の決まり (レビュー・マイルーム・まとめ・Tier 表)", async () => {
  const USER = LOG;
  for (const [type, path] of [
    ["log", `/game/42?logId=${LOG}`],
    ["user", `/users/${USER}`],
    ["recap", `/users/${USER}/recap/2026`],
    ["tier_list", `/users/${USER}/tier-lists/${MOMENT}`],
  ]) {
    const { response } = await invoke({ ua: PEOPLE["Android の X の中"], answer: () => json(200, okResolve(path, type)) });
    assert.equal(response.statusCode, 302, type);
    assert.equal(response.headers.get("location"), webHandoffUrl(path, "https://playnavi.app"), type);
  }
});

test("人でも移せない時は今までの HTML (見つからない・EF の失敗・形が違う・通信の失敗)", async () => {
  for (const [name, answer] of [
    ["404", () => json(404, { status: "not_found" })],
    ["500", () => json(500, { status: "unavailable" })],
    ["形が違う", () => json(200, { status: "ok", code: CODE, target_type: "game", canonical_path: "https://evil.example/" })],
    ["通信の失敗", () => { throw new TypeError("fetch failed"); }],
  ]) {
    const { response, fetched } = await invoke({
      ua: PEOPLE["iPhone の X の中"],
      answer: (url) => (url.startsWith(SHORT_LINK_RESOLVE_URL) ? answer() : json(404, {})),
    });
    assert.equal(response.statusCode, 200, name);
    assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8", name);
    assert.equal(response.headers.has("location"), false, name);
    // 今までの HTML はカードの EF と記録の EF を聞く (ページの JS が短縮リンクを聞き直し、失敗の画面も今までどおり)
    assert.equal(fetched[0], `${SHORT_LINK_RESOLVE_URL}?code=${CODE}`, name);
    assert.equal(fetched.slice(1).some((u) => u.startsWith(PREVIEW_META_URL)), true, name);
  }
});

test("SNS のカードの係には今までどおりカードの HTML (短縮リンクの EF は聞かない)", async () => {
  for (const [name, ua] of Object.entries(FETCHERS)) {
    const { response, fetched } = await invoke({
      ua,
      answer: (url) => (url.startsWith(PREVIEW_META_URL)
        ? json(200, { status: "ok", card: { title: "T", description: "D", image_url: "https://images.example/a.png" } })
        : json(404, {})),
    });
    assert.equal(response.statusCode, 200, name);
    assert.equal(response.headers.has("location"), false, name);
    assert.equal(fetched.some((u) => u.startsWith(SHORT_LINK_RESOLVE_URL)), false, name);
    assert.equal(fetched.some((u) => u.startsWith(PREVIEW_META_URL)), true, name);
    assert.equal(fetched.some((u) => u.startsWith(SHARE_VIEW_URL)), true, name);
  }
  // user-agent の無い頼み (前からの試験の形) も今までどおり
  const { response } = await invoke({ ua: undefined, answer: () => json(404, {}) });
  assert.equal(response.statusCode, 200);
});

test("人の正規の住所 (links.playnavilab.com/game/…) は EF を聞かずに Web へ移す。余分な問い合わせ文字列は今までどおり", async () => {
  const { response, fetched } = await invoke({
    ua: PEOPLE["iPhone の Safari"],
    host: "links.playnavilab.com",
    query: { kind: "game", id: "42", logId: LOG, moment: MOMENT },
    answer: () => { throw new Error("must not fetch"); },
  });
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.get("location"), `https://playnavi.app${MOMENT_PATH}&via=share`);
  assert.deepEqual(fetched, []);

  const extra = await invoke({
    ua: PEOPLE["iPhone の Safari"],
    host: "links.playnavilab.com",
    query: { kind: "game", id: "42", utm_source: "x" },
    answer: () => json(404, {}),
  });
  assert.equal(extra.response.statusCode, 200);
});

test("Web 版の住所が無い HTML の時は、人にも今までの HTML (アプリを開きに行く流れ)", async () => {
  const noWeb = template.replace(/\s*<meta name="pn-web-origin"[^>]*>/, "");
  const { response, fetched } = await invoke({
    ua: PEOPLE["iPhone の X の中"],
    readTemplate: () => noWeb,
    answer: () => json(200, okResolve()),
  });
  assert.equal(response.statusCode, 200);
  assert.equal(fetched.some((u) => u.startsWith(SHORT_LINK_RESOLVE_URL)), false);
});

// 実物との契約 (CLAUDE.md #29): STG の本物の短縮リンクの EF に、この関数と同じ住所の形 (?code=) で聞き、
// ページの JS と同じ確かめ (resolveShortLink) を通って Web の行き先が作れること。
// 流し方: PN_STG_RESOLVE_URL=<STG>/functions/v1/short-links-resolve PN_STG_SHORT_CODE=<STG の短縮リンク> npm test
test("実物: STG の短縮リンクの EF の答えから Web の行き先を作れる", {
  skip: !(process.env.PN_STG_RESOLVE_URL && process.env.PN_STG_SHORT_CODE) && "PN_STG_RESOLVE_URL と PN_STG_SHORT_CODE が無い",
}, async () => {
  const response = responseRecorder();
  await createSharePreviewHandler({
    readTemplate: () => template,
    resolveUrl: process.env.PN_STG_RESOLVE_URL,
  })({
    method: "GET",
    headers: { host: "playnavi.app", "user-agent": PEOPLE["iPhone の X の中"] },
    query: { code: process.env.PN_STG_SHORT_CODE },
  }, response);
  assert.equal(response.statusCode, 302);
  assert.match(response.headers.get("location"), /^https:\/\/playnavi\.app\/(?:game|users|catalogs)\/[^ ]+via=share$/);
  console.log(`STG ${process.env.PN_STG_SHORT_CODE} -> ${response.headers.get("location")}`);
});
