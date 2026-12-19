"use client";

import { useState, type CSSProperties } from "react";
import { PLANET_STAGES, planetStage } from "@/lib/station/map";
import type { TimelineData, TimelineRoom } from "@/lib/station/labs";
import { C, STATION_MONO } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";

// 成長の表に並べる月の数（直近）
const GRID_MONTHS = 6;
// 段階ごとの惑星の大きさ（px）
const STAGE_SIZE = [12, 22, 32, 44];

type Ev = { at: string; planetId: string; text: string; badge: string; kind: "open" | "lab" | "team" | "decision" };

// 日本時間の「YYYY-MM」
function monthKey(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 3600000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function addMonths(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
}

export function TimelineView({ data }: { data: TimelineData }) {
  const [filter, setFilter] = useState<string>("all");
  const [nowKey] = useState(() => monthKey(new Date().toISOString()));

  // 惑星（ひろば・ラボ）。チームは親ラボにまとめる
  const planets = data.rooms.filter((r) => r.role !== "team");
  const roomById = new Map(data.rooms.map((r) => [r.channel_id, r]));
  const planetOf = (channelId: string): TimelineRoom | null => {
    const r = roomById.get(channelId);
    if (!r) return null;
    return r.role === "team" && r.parent_channel_id ? roomById.get(r.parent_channel_id) ?? r : r;
  };
  const teams = data.rooms.filter((r) => r.role === "team");
  const teamsOf = (labId: string) => teams.filter((t) => t.parent_channel_id === labId);
  const launchedIds = new Set(data.launches.map((l) => l.channel_id).filter((x): x is string => !!x));
  const firstHub = planets.find((p) => p.role === "hub") ?? planets[0] ?? null;

  // ---------- できごと ----------
  const events: Ev[] = [];
  if (firstHub) events.push({ at: data.station.created_at, planetId: firstHub.channel_id, text: `${data.station.title} 開設`, badge: "開設", kind: "open" });
  for (const r of planets) {
    if (r.role !== "lab") continue;
    events.push({ at: r.created_at, planetId: r.channel_id, text: launchedIds.has(r.channel_id) ? `打ち上げ成功！「${r.name}」誕生` : `「${r.name}」誕生`, badge: PLANET_STAGES[0], kind: "lab" });
  }
  for (const lab of planets) {
    teamsOf(lab.channel_id)
      .slice()
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .forEach((t, i) => {
        events.push({ at: t.created_at, planetId: lab.channel_id, text: `${i === 0 ? "" : `${i + 1}つ目の`}チーム「${t.name.replace(/^チーム\s*[｜|]\s*/, "")}」誕生`, badge: `${planetStage(i + 1)}に成長`, kind: "team" });
      });
  }
  for (const d of data.decisions) {
    const p = planetOf(d.channel_id);
    if (p) events.push({ at: d.at, planetId: p.channel_id, text: d.content, badge: "決定事項", kind: "decision" });
  }
  events.sort((a, b) => a.at.localeCompare(b.at));
  const shown = events.filter((e) => filter === "all" || e.planetId === filter);
  const groups: { key: string; items: Ev[] }[] = [];
  for (const e of shown) {
    const k = monthKey(e.at);
    const g = groups[groups.length - 1];
    if (g && g.key === k) g.items.push(e);
    else groups.push({ key: k, items: [e] });
  }

  // ---------- 数字 ----------
  const openKey = monthKey(data.station.created_at);
  const monthsOpen = Math.max(0, monthsBetween(openKey, nowKey));
  const labs = planets.filter((p) => p.role === "lab");
  const ringCount = labs.filter((l) => teamsOf(l.channel_id).length >= 2).length;
  const bigCount = labs.filter((l) => teamsOf(l.channel_id).length >= 3).length;

  // ---------- 成長の表（直近 GRID_MONTHS か月。開設月より前は出さない） ----------
  const span = Math.min(GRID_MONTHS, monthsOpen + 1);
  const months = Array.from({ length: span }, (_, i) => addMonths(nowKey, i - span + 1));
  const teamsAt = (labId: string, key: string) => teamsOf(labId).filter((t) => monthKey(t.created_at) <= key).length;

  const chipRooms = [{ channel_id: "all", name: "すべて", color: C.text }, ...planets];

  return (
    <StationFrame workspaceSlug={data.workspace.slug} workspaceName={data.workspace.name}>
      <style>{`@media print{.tl-noprint{display:none!important}}`}</style>
      <section className="px-5 sm:px-10" style={{ position: "relative", overflow: "hidden", paddingTop: 40, paddingBottom: 32, borderBottom: `1px solid ${C.line}` }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 480px", display: "flex", flexDirection: "column", gap: 10, maxWidth: 760 }}>
            <span style={{ fontFamily: STATION_MONO, color: C.accentText, fontSize: 14, letterSpacing: "0.12em" }}>STATION HISTORY</span>
            <h1 style={{ margin: 0, fontSize: 34, fontWeight: 700, lineHeight: 1.3 }}>ステーション年表</h1>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>
              ラボやチームの誕生と「決定事項」を月ごとに並べ、惑星が育ってきた道のりを振り返ります。協賛企業や県への報告には「印刷する」からそのまま使えます。
            </p>
          </div>
          <button type="button" className="tl-noprint" onClick={() => window.print()} style={ghost}>印刷する</button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 24 }}>
          {[
            { value: `${monthsOpen + 1}か月目`, label: "ステーション開設から", color: C.text },
            { value: teams.length, label: "誕生したチーム", color: C.done },
            { value: ringCount, label: "リングの惑星", color: C.idea },
            { value: bigCount, label: "大きな惑星", color: C.accentText },
          ].map((s) => (
            <div key={s.label} style={{ minWidth: 160, padding: "16px 20px", borderRadius: 16, background: C.card, border: `1px solid ${C.lineStrong}`, display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontFamily: STATION_MONO, fontSize: 30, fontWeight: 700, color: s.color }}>{s.value}</span>
              <span style={{ fontSize: 14, color: C.sub }}>{s.label}</span>
            </div>
          ))}
        </div>
      </section>

      <main className="px-5 sm:px-10" style={{ paddingTop: 28, paddingBottom: 48, display: "flex", flexDirection: "column", gap: 32 }}>
        <div role="group" aria-label="部屋で絞り込む" className="tl-noprint" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {chipRooms.map((r) => (
            <button key={r.channel_id} type="button" aria-pressed={filter === r.channel_id} onClick={() => setFilter(r.channel_id)} style={chip(filter === r.channel_id)}>
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: r.color }} />
              {r.name}
            </button>
          ))}
        </div>

        {labs.length > 0 && (
          <section aria-label="惑星の成長" style={{ borderRadius: 20, background: C.map, border: `1px solid ${C.line}`, padding: "20px 24px", overflowX: "auto" }}>
            <h2 style={{ margin: "0 0 14px", fontSize: 16, fontWeight: 700 }}>惑星の成長（ラボごとのチームの数）</h2>
            <div style={{ minWidth: 200 + months.length * 110, display: "flex", flexDirection: "column" }}>
              <div style={{ display: "grid", gridTemplateColumns: `200px repeat(${months.length}, minmax(0, 1fr))`, paddingBottom: 8, borderBottom: `1px solid ${C.line}` }}>
                <span />
                {months.map((m) => (
                  <span key={m} style={{ textAlign: "center", fontSize: 14, color: C.muted }}>{Number(m.slice(5))}月</span>
                ))}
              </div>
              {labs.map((lab) => {
                const dim = filter !== "all" && filter !== lab.channel_id;
                const bornKey = monthKey(lab.created_at);
                return (
                  <div key={lab.channel_id} style={{ display: "grid", gridTemplateColumns: `200px repeat(${months.length}, minmax(0, 1fr))`, alignItems: "center", padding: "12px 0", borderBottom: `1px solid ${C.cardSoft}`, opacity: dim ? 0.3 : 1 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, fontWeight: 700 }}>
                      <span style={{ width: 10, height: 10, borderRadius: "50%", background: lab.color, flex: "0 0 auto" }} />
                      {lab.name}
                    </span>
                    {months.map((m, k) => {
                      if (m < bornKey) return <span key={m} />;
                      const t = teamsAt(lab.channel_id, m);
                      const st = Math.min(t, 3);
                      const prev = k > 0 && months[k - 1] >= bornKey ? Math.min(teamsAt(lab.channel_id, months[k - 1]), 3) : -1;
                      const grew = st !== prev;
                      const s = STAGE_SIZE[st];
                      return (
                        <span key={m} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                          <span style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 72, height: 52 }}>
                            <span style={{ width: s, height: s, borderRadius: "50%", background: lab.color, opacity: t === 0 ? 0.6 : 1, boxShadow: `0 0 ${grew ? 18 : 8}px ${lab.color}${grew ? "99" : "33"}` }} />
                            {st >= 2 && (
                              <span aria-hidden="true" style={{ position: "absolute", left: "50%", top: "50%", width: Math.round(s * 1.6), height: Math.round(s * 0.45), border: `2px solid ${lab.color}AA`, borderRadius: "50%", transform: "translate(-50%, -50%) rotate(-16deg)" }} />
                            )}
                          </span>
                          <span style={{ minHeight: 16, fontSize: 12, fontWeight: 700, color: lab.color }}>{grew ? PLANET_STAGES[st] : ""}</span>
                        </span>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section aria-label="できごと" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>できごと</h2>
          {groups.length === 0 && <p style={{ margin: 0, color: C.muted, fontSize: 14 }}>この部屋のできごとは、まだありません。</p>}
          {groups.map((g) => (
            <div key={g.key} style={{ display: "flex", flexWrap: "wrap", gap: "16px 28px" }}>
              <div style={{ flex: "0 0 120px", display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 22, fontWeight: 700, color: C.accentText }}>{Number(g.key.slice(5))}月</span>
                <span style={{ fontSize: 13, color: C.faint }}>{g.key.slice(0, 4)}年</span>
              </div>
              <div style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10, paddingLeft: 20, borderLeft: `2px solid ${C.lineStrong}` }}>
                {g.items.map((e, i) => {
                  const p = roomById.get(e.planetId);
                  const color = p?.color ?? C.accent;
                  return (
                    <article key={`${e.at}-${i}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, padding: "14px 18px", borderRadius: 14, background: C.card, border: `1px solid ${C.lineStrong}` }}>
                      <span style={{ flex: "0 0 auto", width: 14, height: 14, borderRadius: "50%", background: color }} />
                      <div style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                        <span style={{ fontSize: 13, color: C.muted }}>{p?.name}</span>
                        <span style={{ fontSize: 15, fontWeight: e.kind === "decision" ? 400 : 700, lineHeight: 1.6, overflowWrap: "anywhere" }}>{e.text}</span>
                      </div>
                      <span
                        style={{
                          flex: "0 0 auto", padding: "4px 12px", borderRadius: 999, fontSize: 13, fontWeight: 700,
                          ...(e.kind === "decision" ? { background: C.doneBg, color: C.done } : { background: color, color: C.ink }),
                        }}
                      >
                        {e.badge}
                      </span>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      </main>
    </StationFrame>
  );
}

function chip(on: boolean): CSSProperties {
  return {
    display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 16px", borderRadius: 999, fontSize: 14, fontWeight: 700,
    fontFamily: "inherit", cursor: "pointer",
    ...(on ? { background: "#1C2547", color: C.text, border: `1px solid ${C.accent}` } : { background: "transparent", color: C.sub, border: `1px solid ${C.lineStrong}` }),
  };
}

const ghost: CSSProperties = {
  minHeight: 40, padding: "0 18px", borderRadius: 999, border: `1px solid ${C.lineBright}`, background: "transparent",
  color: C.text, fontSize: 14, fontFamily: "inherit", cursor: "pointer",
};
