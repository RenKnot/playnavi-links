import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { webTargetFromPath } from "../assets/link-routing.mjs";

// TASK-20260923-002 一般公開: playnavi.app は予約の住所以外を新しい Web (Vercel の playnavi-web) へ中継する。
// 10/2 の候補の生成 (scripts/prepare-web-gateway.mjs) と同じ形を、実際の vercel.json / link.html に入れた。
// links の配備ごとの住所 (Vercel のログインか共有リンクが要る) だけは、同じ形で STG の新しい Web へ中継し、公開の前と後の確かめに使う。
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const config = JSON.parse(await read("vercel.json"));
const UUID = "00000000-0000-0000-0000-000000000001";
const PRODUCTION_WEB = "https://playnavi-web.vercel.app";
const STAGING_WEB = "https://playnavi-web-v2-stg.vercel.app";
const PREVIEW_HOST = { re: "^playnavi-links-(?:[a-z0-9]+|git-bridge-[a-z0-9-]+)-masanobu-iwasakis-projects\\.vercel\\.app$" };
const relays = config.rewrites.filter(({ destination }) => /^https:\/\/playnavi-web(-v2-stg)?\.vercel\.app\//.test(destination));
const relayFor = (host) => config.rewrites.find(({ source, has }) => source.startsWith("/:path((?!") && JSON.stringify(has) === JSON.stringify([{ type: "host", value: host }]));
const GATEWAY_SOURCE = relayFor("playnavi.app").source;
const matcher = new RegExp(`^/${GATEWAY_SOURCE.slice("/:path(".length, -1)}$`);
const index = (pred) => config.rewrites.findIndex(pred);

test("Web landing reuses strict canonical paths and only fixed Web origins", () => {
  // 2026-10-07: the diagnosis is public like a ranking, so its canonical path is a Web destination too.
  for (const path of ["/game/42", `/game/42?logId=${UUID}`, `/users/${UUID}`, `/users/${UUID}/best-games`, `/users/${UUID}/custom-rankings/${UUID}`, `/users/${UUID}/tier-lists/${UUID}`, `/users/${UUID}/diagnosis`, `/catalogs/${UUID}`]) {
    assert.equal(webTargetFromPath(path, "https://playnavi.app"), `https://playnavi.app${path}`);
  }
  for (const path of ["/a", "/s/AbCdEf012345_-xy", "//evil.example/game/42", "https://evil.example/game/42", "/game/42?next=https://evil.example", "/game/42#x", "/game/9223372036854775808"]) assert.equal(webTargetFromPath(path, "https://playnavi.app"), null);
  for (const origin of ["", "http://playnavi.app", "https://playnavi.app/", "https://links.playnavilab.com", "https://playnavi-links.vercel.app", "https://evil.example", "https://playnavi.app@evil.example"]) assert.equal(webTargetFromPath("/game/42", origin), null);
});

test("the entry page is link.html so that / reaches the Web (static files win over rewrites on Vercel)", async () => {
  await assert.rejects(read("index.html"), { code: "ENOENT" });
  const html = await read("link.html");
  assert.match(html, /<meta name="pn-web-origin" content="https:\/\/playnavi\.app">/);
  assert.match(html, /<a id="web-btn" class="button secondary hidden" href="#">Webで見る<\/a>/);
  assert.equal(config.functions["api/share-preview.mjs"].includeFiles, "link.html");
  assert.match(await read("api/share-preview.mjs"), /join\(process\.cwd\(\), "link\.html"\)/);
  assert.equal(config.rewrites.some(({ destination }) => destination === "/index.html"), false);
  assert.deepEqual(config.rewrites.at(-1), { source: "/(.*)", destination: "/link.html" });
});

test("only playnavi.app relays to the production Web, only links deployment URLs relay to the STG Web", () => {
  assert.equal(relays.length, 4, JSON.stringify(relays));
  assert.equal(relayFor("playnavi.app").destination, `${PRODUCTION_WEB}/:path*`);
  assert.equal(relayFor(PREVIEW_HOST).destination, `${STAGING_WEB}/:path*`);
  assert.equal(relayFor(PREVIEW_HOST).source, GATEWAY_SOURCE);
  const home = (host) => config.rewrites.find(({ source, has }) => source === "/index.html" && JSON.stringify(has) === JSON.stringify([{ type: "host", value: host }]));
  assert.equal(home("playnavi.app").destination, `${PRODUCTION_WEB}/`);
  assert.equal(home(PREVIEW_HOST).destination, `${STAGING_WEB}/`);
  for (const relay of relays) assert.equal(relay.has?.length, 1, "every relay is host-bound");
  // 確認用の決まりは、公開の住所 (playnavi.app・旧共有・links の固定の住所) と枝の別名には当たらない
  const preview = new RegExp(PREVIEW_HOST.re);
  // 配備ごとの住所と、bridge/ の枝の住所 (Vercel の共有リンクはこちらに付く。10/30 Emiya の共有リンク)
  for (const host of ["playnavi-links-iemuwz581-masanobu-iwasakis-projects.vercel.app", "playnavi-links-6xvd1u1fp-masanobu-iwasakis-projects.vercel.app", "playnavi-links-git-bridge-tas-178c9e-masanobu-iwasakis-projects.vercel.app"]) assert.ok(preview.test(host), host);
  for (const host of ["playnavi.app", "links.playnavilab.com", "playnavi-links.vercel.app", "playnavi-links-git-main-masanobu-iwasakis-projects.vercel.app", "evil.example", "playnavi-links-x-masanobu-iwasakis-projects.vercel.app.evil.example"]) assert.ok(!preview.test(host), host);
});

test("reserved paths stay on links; Web pages go through the relay", () => {
  for (const path of ["/", "/game/42", "/login", "/auth/callback", "/oauth/consent", "/ai/return", "/app", "/search", "/share-image/log/1/2", "/csp-report", "/_next/static/chunk.js", "/users/uuid", "/users/uuid/best-games", "/users/uuid/diagnosis", "/catalogs/uuid", "/settings/ai-connections", "/library-import/steam"]) assert.equal(matcher.test(path), true, path);
  for (const path of ["/api", "/api/auth/start", "/api/auth/callback", "/api/survey/session/guest", "/api/unknown", "/assets/site.css", "/.well-known/apple-app-site-association", "/a", "/a/extra", "/s/code", "/surveys/slug", "/survey-login-error", "/auth/steam/callback", "/logo.png", "/og-fallback.png", "/robots.txt", "/link.html"]) assert.equal(matcher.test(path), false, path);
  // 先に決まる予約の住所: AI 連携・アプリの戻り・短縮リンク・アンケート・プライバシーポリシー・Claude の手順
  const relay = index(({ source, has }) => source === GATEWAY_SOURCE && has[0].value === "playnavi.app");
  for (const [source, host] of [["/mcp/gemini/v1", "playnavi.app"], ["/mcp/gemini/v1/:path*", "playnavi.app"], ["/help/ai-data"], ["/mcp", "playnavi.app"], ["/mcp/:path*", "playnavi.app"], ["/ai-auth", "playnavi.app"], ["/ai-auth/:path*", "playnavi.app"], ["/api/share-links/:code", "playnavi.app"], ["/oauth-client-metadata.json", "playnavi.app"], ["/bluesky-auth/jwks.json", "playnavi.app"], ["/bluesky-auth/callback", "playnavi.app"], ["/xbox-auth/callback", "playnavi.app"], ["/xbox-auth/:path*"], ["/a"], ["/s/:code"], ["/surveys/:surveySlug"], ["/privacy"], ["/terms"], ["/legal"], ["/help/claude"], ["/help/chatgpt"], ["/auth/steam/callback"]]) {
    const at = index((entry) => entry.source === source && (host ? entry.has?.[0]?.value === host : !entry.has));
    assert.ok(at >= 0 && at < relay, `${source} is decided before the relay`);
  }
});

// TASK-20261231-003: links が貯めてよいのは、Web に同梱した絵の置き場 (playnavi-app web/src/lib/http/staticArt.ts の LONG_LIVED_ART と同じ) と、
// 画面を動かす部品 (/_next/static/ の js・css・書体。中身が変わると名前も変わる) だけ。前は全部、中継と本体の 2 回に数わっていた (Vercel の料金は回数で決まる)。
const ART_FOLDERS = ["brand", "diagnosis-v6", "dna", "gamer-type-v6", "lp", "rank-badges", "top", "top-a"];
const sourceRegExp = (source) => new RegExp(`^${source.replace(/^\/:path\((.*)\)$/, "/$1")}$`);
// この設定で使う条件 (host の一致・要求の見出しの正規表現) だけを読む
const meets = (cond, req) => {
  const actual = cond.type === "host" ? req.host : req.headers[cond.key];
  if (actual === undefined) return false;
  return typeof cond.value === "string" ? cond.value === actual : new RegExp(cond.value.re).test(actual);
};
const cachingHeadersFor = (req) => config.headers
  .filter((rule) => rule.headers.some(({ key }) => key === "x-vercel-enable-rewrite-caching"))
  .filter((rule) => sourceRegExp(rule.source).test(req.path) && (rule.has ?? []).every((c) => meets(c, req)) && !(rule.missing ?? []).some((c) => meets(c, req)))
  .map((rule) => Object.fromEntries(rule.headers.map(({ key, value }) => [key, value])));

test("relayed pages are never cached by links (the Web has per-user pages); only the bundled art and the page scripts are", () => {
  const off = { "x-vercel-enable-rewrite-caching": "0", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" };
  // ⛔ 絵には時間 (Vercel-CDN-Cache-Control・CDN-Cache-Control) を書かない。links の指定は本体の「貯めるな」(private, no-store) より強く、
  // 絵の置き場の無い住所では、本体が開いた人向けに作る「見つかりません」の画面 (頭に本人の番号とアイコン) まで貯めて、次の人へ返していた
  // (2027-01-03 に本番環境で再現。#84 から)。書かなければ本体の指定に従う: 絵は public, max-age=30 日・無い住所は private, no-store
  const art = { "x-vercel-enable-rewrite-caching": "1", Vary: "Accept-Encoding" };
  // 部品は 10 分と書く: 無い部品の答えは本人の中身の無い字だけの 404 で、「1 年残してよい」が付く。配備の瞬間に拾っても長く残さない
  const script = { ...art, "Vercel-CDN-Cache-Control": "max-age=600" };
  const BROWSERS = ["gzip, deflate, br, zstd", "gzip, deflate, br", "br", "zstd, br;q=0.5", "br;q=1.0, gzip;q=0.8"];
  // 2027-01-03 本番環境: 貯めた 1 つは、圧縮の違う相手にもそのまま返っていた (br を読めない相手に br の svg)。だから br を読める相手にだけ貯めた物を返す
  const WITHOUT_BR = [undefined, "gzip", "identity", "gzip, deflate", "zstd", "brotli", "*"];
  const pages = [
    "/", "/game/42", "/login", "/auth/callback", "/me", "/users/uuid", "/users/uuid/logs/1", "/settings", "/topics", "/top-ab", "/brands", "/media/sign/a/b", "/news/a.webp", "/csp-report",
    "/_next/image", "/_next/staticx/a.js", "/_next/data/a.json", "/_next/static/none", "/_next/static/a.json", "/_next/static/a.js/x", "/_next/static",
    ...ART_FOLDERS.map((folder) => `/${folder}`),
  ];
  const arts = ART_FOLDERS.flatMap((folder) => [`/${folder}/a.webp`, `/${folder}/r8/b-480.avif`, `/${folder}/none`]);
  const scripts = ["/_next/static/immutable/chunks/a.js", "/_next/static/chunks/a.css", "/_next/static/media/a.woff2"];
  for (const host of ["playnavi.app", "playnavi-links-git-bridge-task-20261231-003-masanobu-iwasakis-projects.vercel.app"]) {
    // 中継する住所は、どの頼み方でも、必ずどれか 1 つだけに当たる
    for (const encoding of [...BROWSERS, ...WITHOUT_BR]) {
      const headers = encoding === undefined ? {} : { "accept-encoding": encoding };
      for (const [paths, on] of [[pages, off], [arts, art], [scripts, script]]) {
        for (const path of paths) {
          assert.equal(matcher.test(path), true, path);
          assert.deepEqual(cachingHeadersFor({ host, path, headers }), [BROWSERS.includes(encoding) ? on : off], `${path} ${encoding}`);
        }
      }
    }
  }
  assert.deepEqual(cachingHeadersFor({ host: "links.playnavilab.com", path: "/_next/static/a.js", headers: { "accept-encoding": "br" } }), []);
});

test("AI connection (MCP) on playnavi.app goes to the mcp function before the Web relay and the fallback (V5 group 6)", () => {
  const rewrites = config.rewrites;
  const mcp = index(({ source: s, has }) => s === "/mcp" && has?.[0]?.value === "playnavi.app");
  const mcpSub = index(({ source: s, has }) => s === "/mcp/:path*" && has?.[0]?.value === "playnavi.app");
  assert.ok(mcp >= 0 && mcpSub >= 0, "playnavi.app /mcp rules exist");
  // 11/6 から本番。道の先頭に playnavi.app から来た印 /site/playnavi.app (tests/ai-gateway.test.mjs)
  assert.match(rewrites[mcp].destination, /^https:\/\/[a-z]+\.supabase\.co\/functions\/v1\/mcp\/site\/playnavi\.app$/);
  assert.match(rewrites[mcpSub].destination, /^https:\/\/[a-z]+\.supabase\.co\/functions\/v1\/mcp\/site\/playnavi\.app\/:path\*$/);
  // 他のホストでは止める (Web やリンクの画面に落とさない)
  for (const s of ["/mcp", "/mcp/:path*"]) {
    const other = index(({ source: x, has }) => x === s && !has);
    assert.equal(rewrites[other].destination, "/api/legacy-route-disabled", s);
    assert.ok(other > Math.max(mcp, mcpSub), "host rule wins first");
  }
  for (const later of [index(({ source: s }) => s === GATEWAY_SOURCE), index(({ source: s }) => s === "/(.*)")]) assert.ok(later > mcpSub, "MCP routes come before the Web relay and the fallback");
  assert.ok(config.headers.some(({ source: s, headers }) => s === "/mcp(.*)" && headers.some(({ key, value }) => key === "Cache-Control" && value === "no-store")));
});
