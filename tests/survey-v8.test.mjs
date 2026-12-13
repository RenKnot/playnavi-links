// 版 8 (schema_version = 8。TASK-20261201-003 12/10) の契約と画面の試験。
// 契約の正本: playnavi-app docs/design/TASK-20261201-003/beta-v3/survey-v8-contract.md §1・§2・§4。
// 画面は本物の Chrome (393 幅) で、出し分け・横一列の点・札・見えない答えを送らないことを確かめる。
// API の答えは試験用のサーバが返す (DB の動きは playnavi-supabase の STG の試しで確かめる)。
import assert from "node:assert/strict";
import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { chromium } from "playwright-core";
import {
  isQuestionVisibleV8,
  normalizeQuestionsV8,
  pagesV8,
  parseSurveyPreview,
  parseSurveyRead,
  prepareAnswersV8,
  SurveyContractError,
  validateSurveyAnswersV8,
  visibleQuestionsV8,
} from "../assets/survey-contract.mjs";
import { validSubmission } from "../api/surveys/[surveySlug]/responses.mjs";
import { SURVEY_V8_SLUG as SLUG, surveyV8Payload, surveyV8Questions } from "./fixtures/survey-v8-payload.mjs";

const CHROME_PATH = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const clone = (value) => JSON.parse(JSON.stringify(value));
const withQuestions = (questions) => ({
  ...surveyV8Payload,
  survey: { ...surveyV8Payload.survey, questions },
});
const replaceQuestion = (id, patch) =>
  surveyV8Questions.map((question) => question.id === id ? { ...question, ...patch } : question);
const withoutKey = (id, key) =>
  surveyV8Questions.map((question) => {
    if (question.id !== id) return question;
    const copy = { ...question };
    delete copy[key];
    return copy;
  });

test("版 8 を読む: 問い・section・show_if・scale・称号・記名式", () => {
  const survey = parseSurveyRead(surveyV8Payload, SLUG);
  assert.equal(survey.schemaVersion, 8);
  assert.equal(survey.status, "ok");
  assert.equal(survey.identityMode, "identified");
  assert.equal(survey.titleName, "BETA PIONEER");
  assert.equal(survey.rewardEligible, true);
  assert.equal(survey.questions.length, 12);
  const ease = survey.questions.find((question) => question.id === "diag_ease");
  assert.deepEqual(ease.showIf, { question: "used_features", anyOf: ["ゲーマータイプ診断"] });
  assert.equal(ease.minLabel, "とても答えにくい");
  assert.equal(ease.maxLabel, "とても答えやすい");
  assert.deepEqual(ease.options.map((option) => option.value), ["1", "2", "3", "4", "5"]);
  assert.equal(survey.questions.find((question) => question.id === "diag_result_good").maxSelect, 3);
  assert.equal(survey.questions.find((question) => question.id === "bugs").maxLength, 300);
  // 称号の無いアンケート・回答済み
  const noReward = parseSurveyRead({ ...surveyV8Payload, survey: { ...surveyV8Payload.survey, reward: null } }, SLUG);
  assert.equal(noReward.titleName, null);
  assert.equal(noReward.rewardEligible, false);
  assert.equal(parseSurveyRead({ ...surveyV8Payload, response: { submitted_at: "x" } }, SLUG).status, "already_answered");
  assert.throws(() => parseSurveyRead({ ...surveyV8Payload, survey: { ...surveyV8Payload.survey, reward: { name_ja: "" } } }, SLUG), SurveyContractError);
  // 読む前の案内 (ログインの前)
  const preview = parseSurveyPreview({ status: "ok", survey: {
    slug: SLUG, title: "ベータ版のご意見", description: "説明", schema_version: 8, identity_mode: "identified",
  } }, SLUG);
  assert.equal(preview.schemaVersion, 8);
  assert.equal(preview.identityMode, "identified");
  // 版 9 はまだ読まない
  assert.throws(() => parseSurveyRead({ ...surveyV8Payload, survey: { ...surveyV8Payload.survey, schema_version: 9 } }, SLUG), SurveyContractError);
});

test("版 8 の案内 (ログインの前): STG の get_open_survey_public_v1 の形 (schema_version 無し) と、問いが付いた形のどちらも読む", () => {
  // 12/10 STG の関数の本文: slug・title・description と、記名式の時だけ identity_mode。schema_version は 5〜7 だけに付く
  const stgShape = { status: "ok", survey: { slug: SLUG, title: "ベータ版のご意見", description: "説明\n2 行目", identity_mode: "identified" } };
  assert.deepEqual(parseSurveyPreview(stgShape, SLUG), { title: "ベータ版のご意見", description: "説明\n2 行目", identityMode: "identified" });
  // 版 8 の問い・称号が一緒に来ても落ちない (問いは案内に使わない)
  const withQuestions = { status: "ok", survey: { ...stgShape.survey, questions: surveyV8Questions, reward: { name_ja: "BETA PIONEER" } } };
  assert.deepEqual(parseSurveyPreview(withQuestions, SLUG), {
    title: "ベータ版のご意見", description: "説明\n2 行目", schemaVersion: 8, identityMode: "identified",
  });
  assert.deepEqual(parseSurveyPreview({ ...withQuestions, survey: { ...withQuestions.survey, schema_version: 8 } }, SLUG).schemaVersion, 8);
  // 版 8 として読めない問い・ほかの版に問いが付いた形は、今までどおり落とす
  assert.throws(() => parseSurveyPreview({ status: "ok", survey: { ...stgShape.survey, questions: [{ id: "a" }] } }, SLUG), SurveyContractError);
  assert.throws(() => parseSurveyPreview({ status: "ok", survey: { ...withQuestions.survey, schema_version: 1 } }, SLUG), SurveyContractError);
  assert.throws(() => parseSurveyPreview({ status: "ok", survey: { ...stgShape.survey, reward: { name_ja: "x" } } }, SLUG), SurveyContractError);
});

test("版 8 の決まりに合わない問いは読まない (DB の CHECK と同じ)", () => {
  const bad = {
    "ほかの鍵": replaceQuestion("phone", { placeholder: "x" }),
    "id の形": replaceQuestion("phone", { id: "Phone" }),
    "id の重なり": [...surveyV8Questions, { ...surveyV8Questions[2] }],
    "知らない種類": replaceQuestion("phone", { type: "dropdown" }),
    "label が空": replaceQuestion("phone", { label: "" }),
    "label が 201 字": replaceQuestion("phone", { label: "あ".repeat(201) }),
    "required が真偽でない": replaceQuestion("phone", { required: "true" }),
    "consent が任意": replaceQuestion("agree_notice", { required: false }),
    "section が 41 字": replaceQuestion("phone", { section: "あ".repeat(41) }),
    "detail が 601 字": replaceQuestion("phone", { detail: "あ".repeat(601) }),
    "選択肢 1 個": replaceQuestion("phone", { options: ["iPhone"] }),
    "選択肢 21 個": replaceQuestion("phone", { options: Array.from({ length: 21 }, (_, index) => `o${index}`) }),
    "選択肢の重なり": replaceQuestion("phone", { options: ["iPhone", "iPhone"] }),
    "選択肢が 101 字": replaceQuestion("phone", { options: ["iPhone", "あ".repeat(101)] }),
    "short_text に選択肢": replaceQuestion("bugs", { options: ["a", "b"] }),
    "short_text の max_length 無し": withoutKey("bugs", "max_length"),
    "max_length 501": replaceQuestion("bugs", { max_length: 501 }),
    "choice に max_length": replaceQuestion("phone", { max_length: 10 }),
    "scale の点 12 個": replaceQuestion("recommend", { options: Array.from({ length: 12 }, (_, index) => String(index)) }),
    "scale の点が 11 字": replaceQuestion("diag_ease", { options: ["1", "あ".repeat(11)] }),
    "scale の min_label 無し": withoutKey("diag_ease", "min_label"),
    "scale の max_label 31 字": replaceQuestion("diag_ease", { max_label: "あ".repeat(31) }),
    "scale 以外に min_label": replaceQuestion("phone", { min_label: "左" }),
    "single に max_select": replaceQuestion("phone", { max_select: 1 }),
    "max_select 21": replaceQuestion("used_features", { max_select: 21 }),
    "max_select 0": replaceQuestion("used_features", { max_select: 0 }),
    "show_if が後ろを指す": replaceQuestion("phone", { show_if: { question: "diag_count", any_of: ["多い"] } }),
    "show_if が自分を指す": replaceQuestion("diag_count", { show_if: { question: "diag_count", any_of: ["多い"] } }),
    "show_if が scale の無い点を指す": replaceQuestion("diag_count", { show_if: { question: "diag_ease", any_of: ["6"] } }),
    "show_if が scale の点を数で書く": replaceQuestion("diag_count", { show_if: { question: "diag_ease", any_of: [1] } }),
    "show_if が無い id": replaceQuestion("diag_count", { show_if: { question: "nope", any_of: ["x"] } }),
    "show_if の any_of が選択肢に無い": replaceQuestion("diag_count", { show_if: { question: "used_features", any_of: ["Steam"] } }),
    "show_if の any_of が空": replaceQuestion("diag_count", { show_if: { question: "used_features", any_of: [] } }),
    "show_if にほかの鍵": replaceQuestion("diag_count", { show_if: { question: "used_features", any_of: ["ラウンジ"], all_of: [] } }),
    "問いが 0 個": [],
    "問いが 81 個": Array.from({ length: 81 }, (_, index) => ({ id: `q${index}`, type: "consent", required: true, label: "確認" })),
  };
  for (const [name, questions] of Object.entries(bad)) {
    assert.equal(normalizeQuestionsV8(questions), null, name);
    assert.throws(() => parseSurveyRead(withQuestions(questions), SLUG), SurveyContractError, name);
  }
  assert.throws(() => parseSurveyRead(withQuestions({ id: "a" }), SLUG), SurveyContractError);
});

test("ページ分け: 続いて同じ section が 1 ページ・section の無い問いは前のページ", () => {
  const pages = pagesV8(normalizeQuestionsV8(surveyV8Questions));
  assert.deepEqual(pages.map((page) => [page.section, page.questions.map((question) => question.id)]), [
    ["はじめに", ["agree_notice", "used_features", "phone"]],
    ["診断の質問", ["diag_ease", "diag_count"]],
    ["診断の結果", ["diag_result_fit", "diag_result_good"]],
    ["ラウンジ", ["lounge_found"]],
    ["ゲーム機の連携", ["psn_sync"]],
    ["全体", ["recommend", "bugs", "wish"]],
  ]);
  // 同じ section が離れて出たら別のページ
  const split = pagesV8(normalizeQuestionsV8([
    { id: "a", type: "consent", required: true, label: "a", section: "A" },
    { id: "b", type: "consent", required: true, label: "b", section: "B" },
    { id: "c", type: "consent", required: true, label: "c", section: "A" },
  ]));
  assert.equal(split.length, 3);
});

test("見えるかの決まり: 指す問いの答え・連鎖", () => {
  const questions = normalizeQuestionsV8(surveyV8Questions);
  const ids = (values) => visibleQuestionsV8(questions, values).map((question) => question.id);
  // 何も答えていない = show_if のある問いは見えない
  assert.deepEqual(ids({}), ["agree_notice", "used_features", "phone", "recommend", "bugs", "wish"]);
  // 診断を使った = 診断の問いが出る。結果に「合っていた」で、よかった所が出る (連鎖)
  assert.equal(isQuestionVisibleV8(questions, { used_features: ["ゲーマータイプ診断"] }, "diag_ease"), true);
  assert.equal(isQuestionVisibleV8(questions, { used_features: ["ゲーマータイプ診断"] }, "diag_result_good"), false);
  assert.equal(isQuestionVisibleV8(questions, {
    used_features: ["ゲーマータイプ診断"], diag_result_fit: "とても合っていた",
  }, "diag_result_good"), true);
  // 指す問いが見えなくなると、その先も見えない (下書きに古い答えが残っていても)
  assert.equal(isQuestionVisibleV8(questions, {
    used_features: ["ラウンジ"], diag_result_fit: "とても合っていた",
  }, "diag_result_good"), false);
  // any_of のどれか (PS か Xbox)
  assert.equal(isQuestionVisibleV8(questions, { used_features: ["Xbox の連携"] }, "psn_sync"), true);
  // 形の違う答え (single に配列) は合わない
  assert.equal(isQuestionVisibleV8(questions, {
    used_features: ["ゲーマータイプ診断"], diag_result_fit: ["とても合っていた"],
  }, "diag_result_good"), false);
});

test("見えるかの決まり: scale の点で出し分ける (12/13 絵の満足度が 3 以下の人だけに理由を聞く)", () => {
  const questions = normalizeQuestionsV8(replaceQuestion("diag_count", {
    show_if: { question: "diag_ease", any_of: ["1", "2", "3"] },
  }));
  assert.notEqual(questions, null);
  const visible = (values) => isQuestionVisibleV8(questions, values, "diag_count");
  const used = { used_features: ["ゲーマータイプ診断"] };
  assert.equal(visible({ ...used, diag_ease: "1" }), true);
  assert.equal(visible({ ...used, diag_ease: "3" }), true);
  assert.equal(visible({ ...used, diag_ease: "4" }), false);
  assert.equal(visible({ ...used, diag_ease: "5" }), false);
  // 点を選んでいない・数で入っている・指す問い (診断の問い) が見えない時は見えない
  assert.equal(visible(used), false);
  assert.equal(visible({ ...used, diag_ease: 2 }), false);
  assert.equal(visible({ used_features: ["ラウンジ"], diag_ease: "2" }), false);
  // 送る答え: 4 点の時は、下書きに残った理由の答えを送らない
  const result = prepareAnswersV8(questions, { agree_notice: true, ...used, phone: "iPhone", diag_ease: "4", diag_count: "多い", recommend: "7" });
  assert.equal(Object.hasOwn(result.answers, "diag_count"), false);
});

test("送る答え: 見えない問いを外し、見える必須だけを求める。DB と同じ判定で通る", () => {
  const questions = normalizeQuestionsV8(surveyV8Questions);
  const values = {
    agree_notice: true,
    used_features: ["ラウンジ"],
    phone: "iPhone",
    // 下書きに残った、今は見えない問いの答え
    diag_ease: "4",
    diag_result_fit: "とても合っていた",
    diag_result_good: ["イラスト"],
    lounge_found: ["記録した"],
    recommend: "7",
    bugs: "  ",
    wish: " 直してほしい ",
  };
  const result = prepareAnswersV8(questions, values);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.answers, {
    agree_notice: true,
    used_features: ["ラウンジ"],
    phone: "iPhone",
    lounge_found: ["記録した"],
    recommend: "7",
    wish: "直してほしい",
  });
  assert.equal(validateSurveyAnswersV8(surveyV8Questions, result.answers), null);
  assert.equal(validSubmission({ answers: result.answers, submission_token: "A".repeat(43) }), true);

  // 見える必須の抜け (診断を使ったのに診断の点が無い)・選択肢に無い値は答えていない扱い
  const missing = prepareAnswersV8(questions, {
    agree_notice: true, used_features: ["ゲーマータイプ診断"], phone: "Windows Phone", recommend: "11",
  });
  assert.deepEqual(missing.missing, ["phone", "diag_ease", "diag_count", "diag_result_fit", "recommend"]);
  // 確かめは true だけ
  assert.deepEqual(prepareAnswersV8(questions, { agree_notice: "true" }).missing.slice(0, 1), ["agree_notice"]);
  // 上限を超えた古い下書きは削らず選び直してもらう
  const over = prepareAnswersV8(questions, {
    agree_notice: true, used_features: ["ゲーマータイプ診断"], phone: "iPhone", diag_ease: "3", diag_count: "多い",
    diag_result_fit: "とても合っていた", diag_result_good: ["イラスト", "説明の文", "似たタイプの人", "タイプの名前"], recommend: "5",
  });
  assert.deepEqual(over.missing, ["diag_result_good"]);
  assert.equal(Object.hasOwn(over.answers, "diag_result_good"), false);
});

test("DB の validate_survey_answers_v8 と同じ字を返す", () => {
  const base = { agree_notice: true, used_features: ["ゲーマータイプ診断"], phone: "Android", diag_ease: "2", diag_count: "多い", diag_result_fit: "どちらとも言えない", recommend: "0" };
  assert.equal(validateSurveyAnswersV8(surveyV8Questions, base), null);
  const cases = [
    ["INVALID_ANSWERS", replaceQuestion("phone", { extra: 1 }), base],
    ["INVALID_ANSWERS", surveyV8Questions, ["x"]],
    ["UNKNOWN_QUESTION", surveyV8Questions, { ...base, nope: "x" }],
    ["HIDDEN_ANSWER", surveyV8Questions, { ...base, lounge_found: ["記録した"] }],
    ["HIDDEN_ANSWER", surveyV8Questions, { ...base, diag_result_good: ["イラスト"] }],
    ["REQUIRED_ANSWER_MISSING", surveyV8Questions, { ...base, diag_count: undefined }],
    ["REQUIRED_ANSWER_MISSING", surveyV8Questions, { agree_notice: true, used_features: [], phone: "Android", recommend: "0" }],
    ["REQUIRED_ANSWER_MISSING", surveyV8Questions, { ...base, agree_notice: false }],
    ["INVALID_SINGLE_CHOICE", surveyV8Questions, { ...base, phone: "Windows Phone" }],
    ["INVALID_SINGLE_CHOICE", surveyV8Questions, { ...base, phone: ["iPhone"] }],
    ["INVALID_SCALE", surveyV8Questions, { ...base, diag_ease: 2 }],
    ["INVALID_SCALE", surveyV8Questions, { ...base, recommend: "11" }],
    // 指す問いの答えが壊れていると、その先の問いは見えない扱い (見えない問いの判定を先にする)
    ["HIDDEN_ANSWER", surveyV8Questions, { ...base, used_features: "ゲーマータイプ診断" }],
    ["INVALID_MULTIPLE_CHOICE", surveyV8Questions, { agree_notice: true, used_features: "ラウンジ", phone: "Android", recommend: "0" }],
    ["INVALID_MULTIPLE_CHOICE", surveyV8Questions, { ...base, used_features: ["ゲーマータイプ診断", "ゲーマータイプ診断"] }],
    ["INVALID_MULTIPLE_CHOICE", surveyV8Questions, { ...base, used_features: ["ゲーマータイプ診断", "Steam"] }],
    ["INVALID_MULTIPLE_CHOICE", surveyV8Questions, {
      ...base, diag_result_fit: "とても合っていた", diag_result_good: ["イラスト", "説明の文", "似たタイプの人", "タイプの名前"],
    }],
    ["INVALID_SHORT_TEXT", surveyV8Questions, { ...base, bugs: "" }],
    ["INVALID_SHORT_TEXT", surveyV8Questions, { ...base, bugs: "あ".repeat(301) }],
    ["INVALID_SHORT_TEXT", surveyV8Questions, { ...base, bugs: 3 }],
  ];
  for (const [code, questions, answers] of cases) {
    const cleaned = Array.isArray(answers) ? answers
      : Object.fromEntries(Object.entries(answers).filter(([, value]) => value !== undefined));
    assert.equal(validateSurveyAnswersV8(questions, cleaned), code, `${code} ${JSON.stringify(cleaned)}`);
  }
  // 絵文字はコードポイントで数える (DB の char_length と同じ)
  assert.equal(validateSurveyAnswersV8(surveyV8Questions, { ...base, bugs: "🎮".repeat(300) }), null);
});

test("版 1〜7 の読み方は変えない (版 1 は今までの形)", () => {
  const v1 = parseSurveyRead({
    status: "ok",
    survey: {
      slug: "v1", title: "t", description: "", schema_version: 1,
      questions: [{ id: "a", type: "single_choice", required: true, label: "a", options: ["x", "y"] }],
    },
    response: null,
  }, "v1");
  assert.equal(v1.schemaVersion, 1);
  assert.equal(Object.hasOwn(v1.questions[0], "showIf"), false);
  // 版 1 に scale は無い
  assert.throws(() => parseSurveyRead({
    status: "ok",
    survey: { slug: "v1", title: "t", schema_version: 1, questions: [clone(surveyV8Questions[3])] },
    response: null,
  }, "v1"), SurveyContractError);
  assert.equal(parseSurveyPreview({ status: "ok", survey: { slug: "v1", title: "t", schema_version: 1 } }, "v1").schemaVersion, undefined);
});

const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"], [".html", "text/html; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"], [".png", "image/png"],
]);

async function fixtureServer(payload = surveyV8Payload, preview = null) {
  const submissions = [];
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      response.setHeader("Cache-Control", "no-store");
      if (request.method === "GET" && url.pathname === `/api/surveys/${SLUG}`) {
        response.writeHead(preview ? 401 : 200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(preview || payload));
        return;
      }
      if (request.method === "POST" && url.pathname === `/api/surveys/${SLUG}/responses`) {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        submissions.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({
          status: "ok",
          submission: { submitted_at: "2026-12-10T00:00:00Z", already_submitted: false },
          reward: { awarded: true, name_ja: "BETA PIONEER" },
        }));
        return;
      }
      const relative = url.pathname === `/surveys/${SLUG}` ? "link.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
      if (relative.includes("..") || !/^(?:link\.html|logo\.png|assets\/[a-z0-9_./-]+)$/i.test(relative)) {
        response.writeHead(404).end();
        return;
      }
      const path = join(REPO_ROOT, relative);
      response.setHeader("Content-Type", contentTypes.get(extname(path)) || "application/octet-stream");
      response.end(await readFile(path));
    } catch (error) {
      response.writeHead(500).end(error instanceof Error ? error.message : "fixture error");
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    submissions,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

test("版 8 の画面: 頭・出し分け・横一列の点・札・見えない答えを送らない (本物の Chrome 393 幅)", { timeout: 120_000 }, async () => {
  await access(CHROME_PATH, constants.X_OK).catch(() => assert.fail(`Real Chrome is required at ${CHROME_PATH}`));
  const fixture = await fixtureServer();
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
    locale: "ja-JP", reducedMotion: "reduce", colorScheme: "light",
  });
  const page = await context.newPage();
  const visiblePage = () => page.locator(".survey-step-page:not([hidden])");
  const noHorizontalOverflow = () => page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll("#survey-view *")]
      .filter((element) => element.offsetParent && element.getBoundingClientRect().width > 0)
      .filter((element) => { const rect = element.getBoundingClientRect(); return rect.right > width + 0.5 || rect.left < -0.5; })
      .map((element) => element.className || element.tagName);
  });
  try {
    await page.goto(`${fixture.origin}/surveys/${SLUG}`, { waitUntil: "networkidle" });
    await page.locator("#survey-form").waitFor({ state: "visible" });

    // 頭: 題・説明 (改行そのまま)・称号の札・記名式は小さい補足 (説明の頭に【記名式】を足さない)
    assert.equal(await page.locator("#survey-title").innerText(), "ベータ版のご意見");
    const description = await page.locator("#survey-description").innerText();
    assert.match(description, /ありがとうございます。\n使った機能の質問だけが出ます。/);
    assert.doesNotMatch(description, /記名式/);
    assert.match(await page.locator(".survey-v8-reward").innerText(), /回答で称号「BETA PIONEER」$/);
    assert.equal(await page.locator(".survey-v8-identity").innerText(), "ログインした PlayNavi アカウントで回答します");
    const fontSize = (selector) => page.locator(selector).evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    assert.ok(await fontSize(".survey-v8-identity") < await fontSize("#survey-description"));

    // 進み具合: 見えるページだけ数える。最初は診断・ラウンジ・連携のページが出ない
    assert.equal(await page.locator("#survey-step").innerText(), "1 / 2");
    assert.equal(await page.locator("#survey-progress-label").innerText(), "はじめに");
    assert.equal(await visiblePage().locator("h2").innerText(), "はじめに");

    // 短い 1 つ選ぶ問いは横に並ぶ・いくつでも選ぶ問いは札
    const pills = visiblePage().locator('[data-question-id="phone"] .v8-pill');
    assert.equal(await pills.count(), 2);
    const [firstPill, secondPill] = [await pills.nth(0).boundingBox(), await pills.nth(1).boundingBox()];
    assert.equal(Math.round(firstPill.y), Math.round(secondPill.y), "iPhone と Android が同じ行");
    assert.ok(firstPill.height >= 44);
    assert.equal(await visiblePage().locator('[data-question-id="used_features"] .v8-chip').count(), 4);

    // 必須を抜いて次へ → 止まる
    await page.locator("#survey-next").click();
    assert.equal(await page.locator("#survey-error").isVisible(), true);
    assert.equal(await page.locator('[data-question-id="agree_notice"]').getAttribute("aria-invalid"), "true");

    await page.locator('[data-question-id="agree_notice"] label').click();
    await page.locator('.v8-chip:has-text("ゲーマータイプ診断")').click();
    // 答えを変えた時点で、総ページ数がすぐ変わる
    assert.equal(await page.locator("#survey-step").innerText(), "1 / 4");
    await page.locator('.v8-pill:has-text("Android")').click();
    assert.deepEqual(await noHorizontalOverflow(), []);
    await page.locator("#survey-next").click();

    // 5 点の scale: 1 列・等幅・読み上げの名前・radiogroup
    assert.equal(await page.locator("#survey-step").innerText(), "2 / 4");
    assert.equal(await page.locator("#survey-progress-label").innerText(), "診断の質問");
    const group = visiblePage().locator('[data-question-id="diag_ease"] [role="radiogroup"]');
    assert.equal(await group.count(), 1);
    assert.equal(await page.getByRole("radio", { name: "3 / とても答えにくい〜とても答えやすい" }).count(), 1);
    const points = await visiblePage().locator('[data-question-id="diag_ease"] .v8-scale-point').evaluateAll((elements) =>
      elements.map((element) => { const rect = element.getBoundingClientRect(); return [Math.round(rect.y), Math.round(rect.width)]; }));
    assert.equal(new Set(points.map(([y]) => y)).size, 1, "5 点が 1 列");
    assert.equal(new Set(points.map(([, width]) => width)).size, 1, "5 点が等幅");
    await page.getByRole("radio", { name: "4 / とても答えにくい〜とても答えやすい" }).locator("..").click();
    await page.locator('.v8-pill:has-text("多い")').click();
    await page.locator("#survey-next").click();

    // 長い選択肢は縦。「合っていた」で次の問いがすぐ出る・3 個まで
    assert.equal(await visiblePage().locator('[data-question-id="diag_result_fit"] .v8-choice-row').count(), 6);
    assert.equal(await page.locator('[data-question-id="diag_result_good"]').isVisible(), false);
    await page.locator('.v8-choice-row:has-text("とても合っていた")').click();
    assert.equal(await page.locator('[data-question-id="diag_result_good"]').isVisible(), true);
    for (const label of ["イラスト", "説明の文", "タイプの名前"]) await page.locator(`.v8-chip:has-text("${label}")`).click();
    assert.equal(await page.locator('.v8-chip:has-text("似たタイプの人") input').isDisabled(), true);
    // 「合っていない」に変えると、よかった所は消える (下書きには残る)
    await page.locator('.v8-choice-row:has-text("どちらとも言えない")').click();
    assert.equal(await page.locator('[data-question-id="diag_result_good"]').isVisible(), false);
    await page.locator("#survey-next").click();

    // 0〜10 の 11 点が 393 幅で 1 列に入る
    assert.equal(await page.locator("#survey-step").innerText(), "4 / 4");
    const dense = await visiblePage().locator('[data-question-id="recommend"] .v8-scale-point').evaluateAll((elements) =>
      elements.map((element) => { const rect = element.getBoundingClientRect(); return [Math.round(rect.y), rect.width, rect.height]; }));
    assert.equal(dense.length, 11);
    assert.equal(new Set(dense.map(([y]) => y)).size, 1, "11 点が 1 列");
    assert.ok(dense.every(([, width, height]) => width >= 24 && height >= 44), JSON.stringify(dense));
    assert.deepEqual(await noHorizontalOverflow(), []);
    assert.equal(await page.locator("#survey-submit").isVisible(), true);
    await page.getByRole("radio", { name: "9 / まったく思わない〜とても思う" }).locator("..").click();

    // 戻ると、飛ばしたページを通らずに前の見えるページへ
    await page.locator("#survey-back").click();
    assert.equal(await page.locator("#survey-progress-label").innerText(), "診断の結果");
    await page.locator("#survey-next").click();
    await page.locator("#survey-submit").click();
    await page.locator("#survey-result").waitFor({ state: "visible" });

    assert.equal(fixture.submissions.length, 1);
    assert.deepEqual(fixture.submissions[0].answers, {
      agree_notice: true,
      used_features: ["ゲーマータイプ診断"],
      phone: "Android",
      diag_ease: "4",
      diag_count: "多い",
      diag_result_fit: "どちらとも言えない",
      recommend: "9",
    });
    assert.equal(validateSurveyAnswersV8(surveyV8Questions, fixture.submissions[0].answers), null);
    assert.equal(await page.locator(".survey-v8-meta").count(), 0, "送った後は頭の札を出さない");
  } finally {
    await context.close();
    await browser.close();
    await fixture.close();
  }
});

test("版 8 の画面: 下書きから戻すと、見えない答えは送らず、見えるページから始まる", { timeout: 60_000 }, async () => {
  const fixture = await fixtureServer();
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, locale: "ja-JP", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript((slug) => {
    sessionStorage.setItem(`pn_survey_draft:${slug}`, JSON.stringify({
      agree_notice: true, used_features: ["ラウンジ"], phone: "iPhone", diag_ease: "5", lounge_found: ["記録した"], recommend: "6",
    }));
  }, SLUG);
  try {
    await page.goto(`${fixture.origin}/surveys/${SLUG}`, { waitUntil: "networkidle" });
    await page.locator("#survey-form").waitFor({ state: "visible" });
    assert.equal(await page.locator("#survey-step").innerText(), "1 / 3");
    assert.equal(await page.locator('.v8-chip:has-text("ラウンジ") input').isChecked(), true);
    await page.locator("#survey-next").click();
    assert.equal(await page.locator("#survey-progress-label").innerText(), "ラウンジ");
    assert.equal(await page.locator('.v8-chip:has-text("記録した") input').isChecked(), true);
    await page.locator("#survey-next").click();
    await page.locator("#survey-submit").click();
    await page.locator("#survey-result").waitFor({ state: "visible" });
    assert.deepEqual(fixture.submissions[0].answers, {
      agree_notice: true, used_features: ["ラウンジ"], phone: "iPhone", lounge_found: ["記録した"], recommend: "6",
    });
  } finally {
    await context.close();
    await browser.close();
    await fixture.close();
  }
});

test("版 8 の画面: ログインの前 (STG の案内の形) でもログインの画面が出る", { timeout: 60_000 }, async () => {
  const preview = { status: "ok", survey: { slug: SLUG, title: "ベータ版のご意見", description: "説明", identity_mode: "identified" } };
  const fixture = await fixtureServer(surveyV8Payload, preview);
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, locale: "ja-JP", reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    await page.goto(`${fixture.origin}/surveys/${SLUG}`, { waitUntil: "networkidle" });
    await page.locator("#survey-login").waitFor({ state: "visible" });
    assert.equal(await page.locator("#survey-title").innerText(), "ベータ版のご意見");
    assert.equal(await page.locator("#google-login").isVisible(), true);
    assert.equal(await page.locator("#guest-login").isVisible(), false);
    assert.equal(await page.locator("#survey-retry").isVisible(), false);
  } finally {
    await context.close();
    await browser.close();
    await fixture.close();
  }
});
