import { Share_Tech_Mono } from "next/font/google";

// ステーション画面の飾り用の英数字字体（「SPACE PASSPORT」や会員番号など）。
// 本文は読みやすさを優先して Huddle 標準のゴシック体を使う（ドット字体は読みにくいため 2026-12-19 にやめた）。
export const stationMono = Share_Tech_Mono({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-station-mono",
});
