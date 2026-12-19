// ステーション画面の配色（Huddle のテーマとは独立した宇宙用の配色）
export const C = {
  bg: "#070B18",
  map: "#0B1124",
  panel: "#0A0F20",
  card: "#0E1530",
  cardSoft: "#141B36",
  passport: "#101733",
  line: "#1C2440",
  lineStrong: "#26305A",
  lineBright: "#3A4680",
  input: "#111830",
  text: "#EEF2FF",
  sub: "#DCE2F2",
  muted: "#C3CBE2",
  faint: "#A9B4D0",
  accent: "#FF8A3D",
  accentInk: "#1A0E05",
  accentText: "#FFB07A",
  accentSoft: "#2A1A0C",
  accentPale: "#FFD2B0",
  idea: "#FFD27A",
  done: "#8FE6B2",
  doneBg: "#10241D",
  doneLine: "#245241",
  live: "#6FE7A0",
  here: "#3FB66B",
  ink: "#0B1020",
  danger: "#FF9C9C",
} as const;

// 飾りの英数字だけに使う字体（本文は Huddle 標準のゴシック体）
export const STATION_MONO = "var(--font-station-mono), ui-monospace, monospace";

// 会員の種類。kids は本人が選べない（運営が設定する）
export const MEMBER_TYPES = [
  { key: "corp", label: "企業", color: "#FF8A3D", selfSelectable: true },
  { key: "acad", label: "アカデミア", color: "#7FD4FF", selfSelectable: true },
  { key: "youth", label: "ユース", color: "#8BE28B", selfSelectable: true },
  { key: "kids", label: "キッズ", color: "#FFD27A", selfSelectable: false },
  { key: "support", label: "サポーター", color: "#C9A7FF", selfSelectable: true },
] as const;

export type MemberType = (typeof MEMBER_TYPES)[number]["key"];

export function memberTypeOf(key: string | null | undefined) {
  return MEMBER_TYPES.find((t) => t.key === key) ?? null;
}

// 宇宙ワークスペースでは、Huddle 共通の部品（チャット・サイドバー・タスク等）の色変数をまるごと宇宙の配色に差し替える。
// 部品のコードは触らず、変数だけを上書きするので、ほかの WS は何も変わらない。
// html:root は [data-theme="..."]（ライト/ダーク切替）より詳細度が高いので、どのテーマ設定でも宇宙の配色になる。
// チャット画面などの土台に敷く星（SVG の点。グラデーションは使わない）
const STAR_TILE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='320'%3E%3Ccircle cx='157' cy='179' r='1.3' fill='white' fill-opacity='0.37'/%3E%3Ccircle cx='142' cy='162' r='1.3' fill='white' fill-opacity='0.69'/%3E%3Ccircle cx='189' cy='131' r='0.8' fill='white' fill-opacity='0.64'/%3E%3Ccircle cx='210' cy='25' r='0.8' fill='white' fill-opacity='0.37'/%3E%3Ccircle cx='215' cy='51' r='0.8' fill='white' fill-opacity='0.49'/%3E%3Ccircle cx='56' cy='16' r='0.8' fill='white' fill-opacity='0.73'/%3E%3Ccircle cx='39' cy='142' r='0.8' fill='white' fill-opacity='0.34'/%3E%3Ccircle cx='134' cy='176' r='0.8' fill='white' fill-opacity='0.39'/%3E%3Ccircle cx='55' cy='315' r='0.8' fill='white' fill-opacity='0.37'/%3E%3Ccircle cx='175' cy='106' r='1.3' fill='white' fill-opacity='0.64'/%3E%3Ccircle cx='113' cy='112' r='1.3' fill='white' fill-opacity='0.71'/%3E%3Ccircle cx='76' cy='283' r='0.8' fill='white' fill-opacity='0.37'/%3E%3Ccircle cx='193' cy='129' r='0.8' fill='white' fill-opacity='0.58'/%3E%3Ccircle cx='44' cy='72' r='0.8' fill='white' fill-opacity='0.30'/%3E%3Ccircle cx='15' cy='132' r='0.8' fill='white' fill-opacity='0.57'/%3E%3Ccircle cx='306' cy='104' r='0.8' fill='white' fill-opacity='0.50'/%3E%3Ccircle cx='140' cy='268' r='0.8' fill='white' fill-opacity='0.47'/%3E%3Ccircle cx='84' cy='76' r='0.8' fill='white' fill-opacity='0.32'/%3E%3Ccircle cx='87' cy='245' r='0.8' fill='white' fill-opacity='0.73'/%3E%3Ccircle cx='297' cy='275' r='0.8' fill='white' fill-opacity='0.57'/%3E%3Ccircle cx='177' cy='8' r='0.8' fill='white' fill-opacity='0.43'/%3E%3Ccircle cx='69' cy='126' r='0.8' fill='white' fill-opacity='0.62'/%3E%3C/svg%3E";

export const STATION_THEME_CSS = `
html:root {
  color-scheme: dark;
  --color-background: ${C.bg};
  --color-background-soft: ${C.map};
  --color-surface: ${C.card};
  --color-sidebar: ${C.panel};
  --color-sidebar-hover: #141B36;
  --color-sidebar-active: #1C2547;
  --color-header: ${C.bg};
  --color-input-bg: ${C.input};
  --color-border: ${C.lineStrong};
  --color-border-subtle: ${C.line};
  --color-foreground: ${C.text};
  --color-muted: ${C.muted};
  --color-accent: ${C.accent};
  --color-accent-hover: #FFA05E;
  --color-accent-soft: rgba(255, 138, 61, 0.16);
  --color-sky: #7FD4FF;
  --color-sky-hover: #A5E2FF;
  --color-sky-soft: rgba(127, 212, 255, 0.14);
  --color-online: ${C.here};
  --color-mention: #FF7A7A;
  --home-band: ${C.bg};
  --home-accent: ${C.accent};
  --home-on-accent: ${C.accentInk};
  --home-accent-ink: ${C.accentText};
  --home-accent-soft: rgba(255, 138, 61, 0.16);
  --home-accent-line: rgba(255, 138, 61, 0.35);
}
html:root .bg-background,
html:root .bg-\\[var\\(--home-band\\)\\] {
  background-image: url("${STAR_TILE}");
}
`;
