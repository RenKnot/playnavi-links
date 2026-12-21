import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { route } from "./vercel-routing.mjs";

// TASK-20261221-004 (operator 2026-12-21 ts 1797840390.036159): searching "PlayNavi" on Google listed
// https://www.playnavi.app first, and opening it showed the link relay card (link.html: logo + "PlayNaviアプリを開く"
// + store buttons) instead of the Web top. www.playnavi.app is attached to this Vercel project but had no rule of its
// own, so every path fell through to the last catch-all (`/(.*)` → link.html), and robots-links.txt let Google index it
// (the snippet Google showed was the survey login text inside link.html).
// Rule: a browser that arrives from search lands on the Web top. www.playnavi.app has no pages of its own (the apps do
// not associate it: playnavi-app app.config.ts associatedDomains / intentFilters list only links.playnavilab.com,
// playnavi.app and playnavi-links.vercel.app), so every path is a 301 to the same path on playnavi.app (the query string
// is kept by Vercel: www.playnavilab.com/contact?utm_source=t → 301 https://playnavi.app/contact?utm_source=t, 12/21 curl).
// The other hosts that showed the same relay card at their root (links.playnavilab.com/ and playnavi-links.vercel.app/)
// send only "/" to the Web top; their link paths, AASA and surveys stay as they are.
// link.html itself is a relay page and never a search result (noindex), on every host.
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const config = JSON.parse(await read("vercel.json"));
const ROOT = new URL("../", import.meta.url);
const WEB = "https://playnavi.app";
const at = (host, path) => route(config, ROOT, host, path);
const moved = (result) => (result.kind === "redirect" ? `${result.status} ${result.location}` : result.kind);
const SHARE_CODE = "CzYyjja7fe3-CKq1";

test("www.playnavi.app: every path is a 301 to the same path on playnavi.app", () => {
  for (const path of [
    "/",
    `/s/${SHARE_CODE}`,
    "/a",
    "/surveys/v5",
    "/survey-login-error",
    "/game/1942",
    "/users/uuid/recap/2026",
    "/diagnosis",
    "/news/2026-12-01-launch",
    "/privacy",
    "/robots.txt",
    "/link.html",
    "/logo.png",
    "/.well-known/apple-app-site-association",
    "/.well-known/assetlinks.json",
    "/api/share-links/x",
    "/unknown/deep/path",
  ]) {
    const target = path === "/" ? `${WEB}/` : `${WEB}${path}`;
    assert.equal(moved(at("www.playnavi.app", path)), `301 ${target}`, `www.playnavi.app${path}`);
  }
});

test("links hosts: only the root goes to the Web top; link paths, AASA, surveys and robots stay", () => {
  for (const host of ["links.playnavilab.com", "playnavi-links.vercel.app"]) {
    assert.equal(moved(at(host, "/")), `301 ${WEB}/`, `${host}/`);
    assert.equal(at(host, "/a").file, "link.html", `${host}/a`);
    assert.equal(at(host, `/s/${SHARE_CODE}`).destination, `/api/share-preview?code=${SHARE_CODE}`, `${host}/s`);
    assert.equal(at(host, "/surveys/v5").file, "link.html", `${host}/surveys`);
    assert.equal(at(host, "/robots.txt").file, "robots-links.txt", `${host}/robots.txt`);
    assert.equal(at(host, "/.well-known/apple-app-site-association").kind, "file", `${host} AASA`);
    assert.equal(at(host, "/.well-known/assetlinks.json").kind, "file", `${host} assetlinks`);
  }
  // the old share links on links.playnavilab.com still open their card / hand-off
  assert.equal(at("links.playnavilab.com", "/game/42").destination, "/api/share-preview?kind=game&id=42");
});

test("playnavi.app and the check deployments are unchanged (the root is the Web top through the relay)", () => {
  assert.equal(at("playnavi.app", "/").destination, "https://playnavi-web.vercel.app/");
  assert.equal(at("playnavi.app", `/s/${SHARE_CODE}`).destination, `/api/share-preview?code=${SHARE_CODE}`);
  assert.equal(at("playnavi.app", "/robots.txt").file, "robots-playnavi-app.txt");
  const preview = "playnavi-links-git-bridge-task-20261221-004-masanobu-iwasakis-projects.vercel.app";
  assert.equal(at(preview, "/").destination, "https://playnavi-web-v2-stg.vercel.app/");
});

test("the www rule only matches www.playnavi.app and comes right after the old company-site rules", () => {
  const index = config.redirects.findIndex((rule) => rule.has?.[0]?.value?.re === "^www\\.playnavi\\.app$");
  assert.equal(index, 13);
  for (const host of ["playnavi.app", "wwwxplaynavi.app", "www.playnavi.app.evil.example", "links.playnavilab.com"]) {
    assert.notEqual(moved(at(host, "/unknown/deep/path")), "301 https://playnavi.app/unknown/deep/path", host);
  }
});

test("link.html (the relay page) is never a search result", async () => {
  const html = await read("link.html");
  const head = html.slice(0, html.indexOf("</head>"));
  assert.match(head, /<meta name="robots" content="noindex">/);
});
