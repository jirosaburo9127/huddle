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
  sub: "#C3CBE2",
  muted: "#A9B4D0",
  faint: "#8C97B8",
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

export const STATION_FONT_FAMILY = "var(--font-station-mono), var(--font-station-dot), monospace";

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
