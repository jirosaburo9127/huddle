"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMobileNavStore } from "@/stores/mobile-nav-store";
import { stationMono } from "@/lib/station/fonts";
import { C, STATION_MONO } from "@/lib/station/theme";

// ステーション画面どうしを行き来するリンク
const NAV = [
  { key: "", label: "マップ" },
  { key: "community", label: "コミュニティ" },
  { key: "checkin", label: "チェックイン" },
  { key: "passport", label: "パスポート" },
  { key: "launch", label: "打ち上げ" },
  { key: "ideas", label: "アイディア" },
  { key: "timeline", label: "年表" },
  { key: "newsletter", label: "通信" },
  { key: "kids", label: "キッズ" },
] as const;

export function StationLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <circle cx="14" cy="14" r="9" fill={C.accent} />
      <ellipse cx="14" cy="14" rx="13" ry="4.5" fill="none" stroke={C.accentPale} strokeWidth="1.5" transform="rotate(-20 14 14)" />
    </svg>
  );
}

export function StationNav({ workspaceSlug, isAdmin = false }: { workspaceSlug: string; isAdmin?: boolean }) {
  const pathname = usePathname();
  const current = pathname.split("/")[3] ?? "";
  // 運営管理は管理者にだけ出す（ページ側でも管理者以外は入れない）
  const items = isAdmin ? [...NAV, { key: "admin", label: "運営" } as const] : NAV;
  return (
    <nav aria-label="ステーションのページ" style={{ display: "flex", flexWrap: "wrap", gap: 4, maxWidth: "100%" }}>
      {items.map((n) => {
        const on = current === n.key;
        return (
          <Link
            key={n.key}
            href={`/${workspaceSlug}/station${n.key ? `/${n.key}` : ""}`}
            aria-current={on ? "page" : undefined}
            style={{
              flex: "0 0 auto", display: "inline-flex", alignItems: "center", minHeight: 36, padding: "0 9px",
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
  isAdmin = false,
  children,
}: {
  workspaceSlug: string;
  workspaceName: string;
  isAdmin?: boolean;
  children: ReactNode;
}) {
  const setSidebarOpen = useMobileNavStore((s) => s.setSidebarOpen);
  // モバイルではステーションを前面に出す（マップと同じ扱い）
  useEffect(() => {
    setSidebarOpen(false);
  }, [setSidebarOpen]);

  return (
    <div
      className={`${stationMono.variable} h-full overflow-y-auto`}
      style={{ background: C.bg, color: C.text }}
    >
      <StationGlobalStyle />
      <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
        <header
          style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 16px", padding: "14px 20px", borderBottom: `1px solid ${C.line}` }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <StationLogo />
            <span style={{ fontWeight: 700, fontSize: 18, letterSpacing: "0.02em", fontFamily: STATION_MONO }}>Huddle</span>
            <span style={{ color: "#7A86B0" }}>/</span>
            <span style={{ fontWeight: 700, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{workspaceName}</span>
          </div>
          <div style={{ flexGrow: 1 }} />
          <StationNav workspaceSlug={workspaceSlug} isAdmin={isAdmin} />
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
      .st-input::placeholder{color:#8C97B8}
      .st-input:focus{outline:2px solid ${C.accent};outline-offset:1px}
      .st-noscrollbar{scrollbar-width:none}.st-noscrollbar::-webkit-scrollbar{display:none}
    `}</style>
  );
}
