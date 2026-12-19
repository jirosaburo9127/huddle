"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { PLANET_STAGES } from "@/lib/station/map";
import { stationMono } from "@/lib/station/fonts";
import { C, STATION_MONO } from "@/lib/station/theme";

export type PublicStation = {
  name: string;
  title: string;
  operator_name: string | null;
  intro: string | null;
  contact_email: string | null;
  counts: { labs: number; teams: number; members: number };
  planets: { channel_id: string; name: string; role: "hub" | "lab"; color: string; team_count: number }[];
  sponsors: { name: string; plan: "satellite" | "ship" | "moon"; channel_id: string | null }[];
};

const PLANS = [
  { key: "satellite", kind: "ラボを応援する", name: "衛星プラン", desc: "応援したいラボの惑星のまわりに、企業名の衛星が回ります。ラボの活動報告をお届けします。" },
  { key: "ship", kind: "イベントを応援する", name: "宇宙船プラン", desc: "交流会や試食会などのイベントで、マップに近づく宇宙船に企業名が入ります。" },
  { key: "moon", kind: "ステーション全体を応援する", name: "月面プラン", desc: "ステーションの背景の月に、企業名が入ります。年表や公開ページでも紹介します。" },
] as const;

export function PublicStationView({ data }: { data: PublicStation }) {
  const [showSat, setShowSat] = useState(true);
  const satellitesOf = (channelId: string) => data.sponsors.filter((s) => s.plan === "satellite" && s.channel_id === channelId);
  const others = data.sponsors.filter((s) => s.plan !== "satellite" || !s.channel_id);

  return (
    <div className={`${stationMono.variable} h-full overflow-y-auto`} style={{ background: C.bg, color: C.text }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "14px 24px", borderBottom: `1px solid ${C.line}` }}>
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <circle cx="14" cy="14" r="9" fill={C.accent} />
          <ellipse cx="14" cy="14" rx="13" ry="4.5" fill="none" stroke={C.accentPale} strokeWidth="1.5" transform="rotate(-20 14 14)" />
        </svg>
        <span style={{ fontSize: 17, fontWeight: 700 }}>{data.name}</span>
        <div style={{ flexGrow: 1 }} />
        <a href="#sponsor" style={{ display: "inline-flex", alignItems: "center", minHeight: 40, padding: "0 12px", color: C.sub, textDecoration: "none", fontSize: 14 }}>協賛について</a>
        <Link href="/login" style={{ display: "inline-flex", alignItems: "center", minHeight: 40, padding: "0 18px", borderRadius: 999, background: C.accent, color: C.accentInk, textDecoration: "none", fontSize: 14, fontWeight: 700 }}>
          会員の方はログイン
        </Link>
      </header>

      <section className="px-6 sm:px-10" style={{ position: "relative", overflow: "hidden", paddingTop: 72, paddingBottom: 64, borderBottom: `1px solid ${C.line}` }}>
        <Moon />
        <div style={{ position: "relative", maxWidth: 640, display: "flex", flexDirection: "column", gap: 18 }}>
          <span style={{ color: C.accentText, fontSize: 14, letterSpacing: "0.14em", fontFamily: STATION_MONO }}>{data.title}</span>
          <h1 className="text-[38px] sm:text-[52px]" style={{ margin: 0, lineHeight: 1.25, fontWeight: 700 }}>{data.name.startsWith("三重") ? <>三重から、<br />宇宙へ。</> : data.name}</h1>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.9, color: "#DCE3F5" }}>
            {data.intro || "企業・大学・高校生・子どもたちが集まり、宇宙をテーマにチームをつくるプラットフォームです。拠点のビルとオンラインのステーションで、新しい挑戦が生まれています。"}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            {[
              { value: data.counts.labs, label: "ラボ（惑星）", color: C.text },
              { value: data.counts.teams, label: "誕生したチーム", color: C.done },
              { value: data.counts.members, label: "会員", color: C.accentText },
            ].map((s) => (
              <div key={s.label} style={{ minWidth: 150, padding: "14px 18px", borderRadius: 14, background: "rgba(14, 21, 48, 0.88)", border: `1px solid ${C.lineStrong}`, display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 28, color: s.color, fontFamily: STATION_MONO }}>{s.value}</span>
                <span style={{ fontSize: 14, color: C.sub }}>{s.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-6 sm:px-10" style={{ paddingTop: 48, paddingBottom: 48, display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 24 }}>ステーションの惑星たち</h2>
          {data.sponsors.some((s) => s.plan === "satellite" && s.channel_id) && (
            <button type="button" onClick={() => setShowSat(!showSat)} aria-pressed={showSat} style={ghost}>
              {showSat ? "協賛企業の衛星をかくす" : "協賛企業の衛星を見る"}
            </button>
          )}
        </div>
        <p style={{ margin: 0, fontSize: 15, color: C.sub, lineHeight: 1.8 }}>チームが生まれるたびに惑星が育ちます。まわりを回る衛星は、そのラボを応援している協賛企業です。</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(240px, 100%), 1fr))", gap: 16 }}>
          {data.planets.map((p) => {
            const st = Math.min(p.team_count, 3);
            const size = 44 + st * 16;
            const sats = showSat ? satellitesOf(p.channel_id).slice(0, 2) : [];
            return (
              <article key={p.channel_id} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "24px 16px", borderRadius: 20, background: C.map, border: `1px solid ${C.line}` }}>
                <div style={{ position: "relative", width: 180, height: 150, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ width: size, height: size, borderRadius: "50%", background: p.color, boxShadow: `0 0 24px ${p.color}55` }} />
                  {st >= 2 && (
                    <span aria-hidden="true" style={{ position: "absolute", left: "50%", top: "50%", width: Math.round(size * 1.6), height: Math.round(size * 0.44), border: `2px solid ${p.color}AA`, borderRadius: "50%", transform: "translate(-50%, -50%) rotate(-16deg)" }} />
                  )}
                  {sats.map((s, k) => (
                    <span
                      key={s.name}
                      style={{
                        position: "absolute", display: "flex", alignItems: "center", gap: 4,
                        ...(k === 0 ? { left: 0, top: 6 } : { right: 0, bottom: 6, flexDirection: "row-reverse" }),
                      }}
                    >
                      <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#E8ECF8", boxShadow: "0 0 8px #FFFFFF" }} />
                      <span style={{ fontSize: 12, color: C.text, whiteSpace: "nowrap", padding: "1px 6px", borderRadius: 6, background: "rgba(7, 11, 24, 0.85)" }}>{s.name}</span>
                    </span>
                  ))}
                </div>
                <span style={{ fontSize: 16, textAlign: "center" }}>{p.name}</span>
                <span style={{ fontSize: 14, color: C.sub }}>{p.role === "lab" ? `${PLANET_STAGES[st]}・チーム${p.team_count}つ` : "みんなが集まる場所"}</span>
              </article>
            );
          })}
        </div>
      </section>

      <section id="sponsor" className="px-6 sm:px-10" style={{ paddingTop: 48, paddingBottom: 48, borderTop: `1px solid ${C.line}`, display: "flex", flexDirection: "column", gap: 20 }}>
        <h2 style={{ margin: 0, fontSize: 24 }}>協賛のかたち</h2>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>協賛いただいた企業は、ステーションの中に「衛星」「宇宙船」「月」として名前が表示されます。</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(300px, 100%), 1fr))", gap: 16 }}>
          {PLANS.map((pl) => (
            <article key={pl.key} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 22, borderRadius: 18, background: C.card, border: `1px solid ${C.lineStrong}` }}>
              <span style={{ fontSize: 14, color: C.accentText }}>{pl.kind}</span>
              <h3 style={{ margin: 0, fontSize: 20 }}>{pl.name}</h3>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: C.sub }}>{pl.desc}</p>
              <span style={{ fontSize: 14, color: C.muted }}>金額はお問い合わせください</span>
            </article>
          ))}
        </div>
        {others.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 14, color: C.sub }}>応援してくださっている企業</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {others.map((s) => (
                <span key={`${s.plan}-${s.name}`} style={{ padding: "4px 12px", borderRadius: 999, border: `1px solid ${C.lineBright}`, fontSize: 14 }}>{s.name}</span>
              ))}
            </div>
          </div>
        )}
        {data.contact_email && (
          <a
            href={`mailto:${data.contact_email}?subject=${encodeURIComponent(`${data.name} の協賛について`)}`}
            style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", minHeight: 48, padding: "0 22px", borderRadius: 14, background: C.accent, color: C.accentInk, textDecoration: "none", fontSize: 15, fontWeight: 700 }}
          >
            協賛について問い合わせる
          </a>
        )}
      </section>

      {data.operator_name && (
        <footer className="px-6 sm:px-10" style={{ paddingTop: 28, paddingBottom: 28, borderTop: `1px solid ${C.line}`, fontSize: 14, color: C.faint }}>
          運営：{data.operator_name}
        </footer>
      )}
    </div>
  );
}

// 背景の月（単色＋クレーター。グラデーションは使わない）
function Moon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 200 200" style={{ position: "absolute", right: -80, top: -120, width: 640, opacity: 0.85 }}>
      <circle cx="100" cy="100" r="96" fill="#2A3150" />
      <g fill="#3A4366">
        <circle cx="70" cy="140" r="14" /><circle cx="110" cy="160" r="8" /><circle cx="52" cy="104" r="9" /><circle cx="120" cy="90" r="12" />
      </g>
    </svg>
  );
}

const ghost: CSSProperties = {
  minHeight: 38, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.lineStrong}`, background: "transparent",
  color: C.sub, fontSize: 14, fontFamily: "inherit", cursor: "pointer",
};
