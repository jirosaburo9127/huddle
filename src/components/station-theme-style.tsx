import { STATION_THEME_CSS } from "@/lib/station/theme";

// 宇宙ワークスペース（stations に行がある WS）を開いている間だけ、宇宙の配色を当てる。
// サーバーで <style> を出すので、開いた瞬間から宇宙の色になる（ちらつかない）。別の WS に移ると外れる。
export function StationThemeStyle() {
  return <style data-station-theme="">{STATION_THEME_CSS}</style>;
}
