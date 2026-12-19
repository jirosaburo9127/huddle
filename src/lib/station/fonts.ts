import { DotGothic16, Share_Tech_Mono } from "next/font/google";

// ステーション画面だけで使う宇宙っぽい字体。
// DotGothic16 は日本語のドット字体。日本語の文字は subsets に無いので preload せず、
// 使われた文字だけ unicode-range で読み込ませる。
export const stationMono = Share_Tech_Mono({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-station-mono",
});

export const stationDot = DotGothic16({
  weight: "400",
  subsets: ["latin"],
  preload: false,
  display: "swap",
  variable: "--font-station-dot",
});
