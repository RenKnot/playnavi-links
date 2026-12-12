// 版 8 (schema_version = 8) の見本のアンケート (TASK-20261201-003)。β のご意見の形を縮めた物。
// 全部の種類 (scale 5 点・0〜10 点・短い 1 つ選ぶ・長い 1 つ選ぶ・いくつでも・書く・確かめ)・section・show_if を含む。
export const SURVEY_V8_SLUG = "gamer-type-beta-feedback-v8-test";

export const surveyV8Questions = [
  {
    id: "agree_notice", type: "consent", required: true, section: "はじめに",
    label: "回答の扱いについて",
    detail: "いただいた回答は、正式公開までの直しにだけ使います。\nアカウントと結び付けて保存します。",
  },
  {
    id: "used_features", type: "multiple_choice", required: true,
    label: "ベータ版で使った機能を選んでください",
    detail: "使った物だけ選んでください。使っていない機能の質問は出ません。",
    options: ["ゲーマータイプ診断", "ラウンジ", "PlayStation の連携", "Xbox の連携"],
  },
  {
    id: "phone", type: "single_choice", required: true,
    label: "お使いのスマートフォン",
    options: ["iPhone", "Android"],
  },
  {
    id: "diag_ease", type: "scale", required: true, section: "診断の質問",
    show_if: { question: "used_features", any_of: ["ゲーマータイプ診断"] },
    label: "診断の質問は答えやすかったですか",
    options: ["1", "2", "3", "4", "5"], min_label: "とても答えにくい", max_label: "とても答えやすい",
  },
  {
    id: "diag_count", type: "single_choice", required: true,
    show_if: { question: "used_features", any_of: ["ゲーマータイプ診断"] },
    label: "質問の数はどうでしたか",
    options: ["少ない", "ちょうどよい", "多い"],
  },
  {
    id: "diag_result_fit", type: "single_choice", required: true, section: "診断の結果",
    show_if: { question: "used_features", any_of: ["ゲーマータイプ診断"] },
    label: "診断の結果は、自分のゲームの遊び方に合っていましたか",
    options: [
      "とても合っていた",
      "だいたい合っていた",
      "どちらとも言えない",
      "あまり合っていなかった",
      "まったく合っていなかった",
      "結果をまだよく見ていない",
    ],
  },
  {
    id: "diag_result_good", type: "multiple_choice", required: false, max_select: 3,
    show_if: { question: "diag_result_fit", any_of: ["とても合っていた", "だいたい合っていた"] },
    label: "よかった所を 3 つまで選んでください",
    options: ["タイプの名前", "イラスト", "説明の文", "似たタイプの人", "おすすめのゲーム", "4 つの軸のメーター"],
  },
  {
    id: "lounge_found", type: "multiple_choice", required: true, section: "ラウンジ",
    show_if: { question: "used_features", any_of: ["ラウンジ"] },
    label: "ラウンジで見つけたゲームをどうしましたか",
    options: ["Wishlist に入れた", "記録した", "詳しいページを見た", "何もしていない"],
  },
  {
    id: "psn_sync", type: "scale", required: true, section: "ゲーム機の連携",
    show_if: { question: "used_features", any_of: ["PlayStation の連携", "Xbox の連携"] },
    label: "連携で取り込まれたゲームの数は合っていましたか",
    options: ["1", "2", "3", "4", "5"], min_label: "まったく合っていない", max_label: "全部合っている",
  },
  {
    id: "recommend", type: "scale", required: true, section: "全体",
    label: "PlayNavi を友だちにすすめたいと思いますか",
    options: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
    min_label: "まったく思わない", max_label: "とても思う",
  },
  {
    id: "bugs", type: "short_text", required: false, max_length: 300,
    label: "不具合や、うまく動かなかった所があれば教えてください（任意）",
  },
  {
    id: "wish", type: "short_text", required: false, max_length: 500,
    label: "正式公開までに直してほしい所（任意）",
  },
];

export const surveyV8Payload = {
  status: "ok",
  survey: {
    slug: SURVEY_V8_SLUG,
    title: "ベータ版のご意見",
    description: "新しいゲーマータイプ診断・ラウンジ・PS／Xbox 連携のベータ版をお使いいただきありがとうございます。\n使った機能の質問だけが出ます。5 分ほどで終わります。",
    schema_version: 8,
    identity_mode: "identified",
    opens_at: "2026-12-10T00:00:00Z",
    closes_at: "2026-12-31T00:00:00Z",
    reward: { name_ja: "BETA PIONEER" },
    questions: surveyV8Questions,
  },
  response: null,
};
