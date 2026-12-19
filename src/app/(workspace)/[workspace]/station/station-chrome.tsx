"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMobileNavStore } from "@/stores/mobile-nav-store";
import { stationDot, stationMono } from "@/lib/station/fonts";
import { C, STATION_FONT_FAMILY } from "@/lib/station/theme";

// ステーション画面どうしを行き来するリンク
const NAV = [
  { key: "", label: "マップ" },
  { key: "community", label: "コミュニティ" },
  { key: "checkin", label: "チェックイン" },
  { key: "passport", label: "パスポート" },
] as const;

export function StationLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <circle cx="14" cy="14" r="9" fill={C.accent} />
      <ellipse cx="14" cy="14" rx="13" ry="4.5" fill="none" stroke={C.accentPale} strokeWidth="1.5" transform="rotate(-20 14 14)" />
    </svg>
  );
}

export function StationNav({ workspaceSlug }: { workspaceSlug: string }) {
  const pathname = usePathname();
  const current = pathname.split("/")[3] ?? "";
  return (
    <nav aria-label="ステーションのページ" className="st-noscrollbar" style={{ display: "flex", gap: 4, overflowX: "auto", maxWidth: "100%" }}>
      {NAV.map((n) => {
        const on = current === n.key;
        return (
          <Link
            key={n.key}
            href={`/${workspaceSlug}/station${n.key ? `/${n.key}` : ""}`}
            aria-current={on ? "page" : undefined}
            style={{
              flex: "0 0 auto", display: "inline-flex", alignItems: "center", minHeight: 36, padding: "0 10px",
              borderRadius: 10, fontSize: 13, textDecoration: "none", whiteSpace: "nowrap",
              color: on ? C.text : C.muted, background: on ? "#1C2547" : "transparent",
              border: `1px solid ${on ? C.lineBright : "transparent"}`,
            }}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

// マップ以外のステーション画面の外枠（字体・背景・ヘッダー）
export function StationFrame({
  workspaceSlug,
  workspaceName,
  children,
}: {
  workspaceSlug: string;
  workspaceName: string;
  children: ReactNode;
}) {
  const setSidebarOpen = useMobileNavStore((s) => s.setSidebarOpen);
  // モバイルではステーションを前面に出す（マップと同じ扱い）
  useEffect(() => {
    setSidebarOpen(false);
  }, [setSidebarOpen]);

  return (
    <div
      className={`${stationMono.variable} ${stationDot.variable} h-full overflow-y-auto`}
      style={{ background: C.bg, color: C.text, fontFamily: STATION_FONT_FAMILY }}
    >
      <StationGlobalStyle />
      <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
        <header
          style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 16px", padding: "14px 20px", borderBottom: `1px solid ${C.line}` }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <StationLogo />
            <span style={{ fontWeight: 700, fontSize: 18, letterSpacing: "0.02em" }}>Huddle</span>
            <span style={{ color: "#5A6690" }}>/</span>
            <span style={{ fontWeight: 700, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{workspaceName}</span>
          </div>
          <div style={{ flexGrow: 1 }} />
          <StationNav workspaceSlug={workspaceSlug} />
        </header>
        {children}
      </div>
    </div>
  );
}

// ステーション画面共通の小さなスタイル（入力欄のプレースホルダ色・横スクロールバー非表示）
export function StationGlobalStyle() {
  return (
    <style>{`
      .st-input::placeholder{color:#6B7699}
      .st-input:focus{outline:2px solid ${C.accent};outline-offset:1px}
      .st-noscrollbar{scrollbar-width:none}.st-noscrollbar::-webkit-scrollbar{display:none}
    `}</style>
  );
}
