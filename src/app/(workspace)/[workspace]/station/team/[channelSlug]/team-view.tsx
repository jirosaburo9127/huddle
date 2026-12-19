"use client";

import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { displayNameOf } from "@/lib/station/people";
import { C, STATION_MONO } from "@/lib/station/theme";
import { StationFrame } from "../../station-chrome";
import { PersonAvatar } from "../../station-people-ui";

type MissionStatus = "todo" | "in_progress" | "done";

export type TeamPageData = {
  workspace: { id: string; slug: string; name: string };
  team: { channelId: string; name: string; slug: string; description: string | null; color: string; createdAt: string };
  lab: { name: string; slug: string } | null;
  members: { user_id: string; display_name: string | null; avatar_url: string | null }[];
  isMember: boolean;
  missions: { id: string; title: string; status: MissionStatus; fromDecision: boolean; assigneeIds: string[] }[];
  decisionsWithoutMission: { id: string; content: string; created_at: string }[];
  decisionCount: number;
  storyCandidate: boolean;
  storyCandidateThreshold: number;
  stories: { id: string; episode_no: number; title: string; status: "planned" | "scheduled" | "published"; status_note: string | null; video_url: string | null }[];
};

const COLUMNS: { key: MissionStatus; label: string; color: string }[] = [
  { key: "todo", label: "これから", color: "#A9B4D0" },
  { key: "in_progress", label: "進行中", color: C.idea },
  { key: "done", label: "達成", color: C.done },
];

// 惑星のまわりに並べる光の最大数（ミッションが多くても描き切れる数に抑える）
const MAX_LIGHTS = 12;

const STORY_STATUS: Record<TeamPageData["stories"][number]["status"], { label: string; bg: string; ink: string }> = {
  published: { label: "公開中", bg: C.done, ink: C.ink },
  scheduled: { label: "撮影予定", bg: C.idea, ink: C.ink },
  planned: { label: "これから", bg: C.lineBright, ink: C.sub },
};

function formatYearMonth(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 3600000);
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月`;
}

export function TeamView({ data, currentUserId }: { data: TeamPageData; currentUserId: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState<string>(currentUserId);
  const [joining, setJoining] = useState(false);

  const memberById = new Map(data.members.map((m) => [m.user_id, m]));
  const done = data.missions.filter((m) => m.status === "done").length;
  const total = data.missions.length;

  async function addMission(t: string, messageId: string | null, assigneeId: string | null) {
    const clean = t.trim().slice(0, 100);
    if (!clean || busyId) return;
    setBusyId(messageId ?? "new");
    setError(null);
    const id = crypto.randomUUID();
    const { error: e1 } = await supabase.from("tasks").insert({
      id, channel_id: data.team.channelId, title: clean, status: "todo", created_by: currentUserId, message_id: messageId,
    });
    if (!e1 && assigneeId) {
      const { error: e2 } = await supabase.from("task_assignees").insert({ task_id: id, user_id: assigneeId });
      if (e2) setError(`ミッションはできましたが、担当を付けられませんでした（${e2.message}）`);
    }
    setBusyId(null);
    if (e1) {
      setError(`ミッションをつくれませんでした（${e1.message}）`);
      return;
    }
    if (!messageId) setTitle("");
    router.refresh();
  }

  async function move(id: string, status: MissionStatus) {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    const { error: e } = await supabase.from("tasks").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    setBusyId(null);
    if (e) {
      setError(`ミッションを動かせませんでした（${e.message}）`);
      return;
    }
    router.refresh();
  }

  async function join() {
    if (joining) return;
    setJoining(true);
    setError(null);
    const { error: e } = await supabase.rpc("join_station_room", { p_channel_id: data.team.channelId });
    setJoining(false);
    if (e) {
      setError(`チームに参加できませんでした（${e.message}）`);
      return;
    }
    router.refresh();
  }

  return (
    <StationFrame workspaceSlug={data.workspace.slug} workspaceName={data.workspace.name}>
      <div className="p-5 sm:p-10" style={{ display: "flex", flexDirection: "column", gap: 36, maxWidth: 1280, width: "100%", boxSizing: "border-box", margin: "0 auto" }}>
        {/* ---------- チームの紹介 ---------- */}
        <section style={{ display: "flex", flexWrap: "wrap", gap: 32, alignItems: "center" }}>
          <TeamPlanet color={data.team.color} done={done} total={total} />
          <div style={{ flex: "1 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
            {data.lab && (
              <Link href={`/${data.workspace.slug}/${data.lab.slug}`} style={{ fontSize: 14, color: C.accentText, letterSpacing: "0.04em", textDecoration: "none" }}>
                {data.lab.name} のチーム
              </Link>
            )}
            <h1 style={{ margin: 0, fontSize: 30, lineHeight: 1.3, overflowWrap: "anywhere" }}>{data.team.name}</h1>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>
              {data.team.description ? `${data.team.description} ` : ""}{formatYearMonth(data.team.createdAt)}に結成。
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
              <div style={{ display: "flex" }}>
                {data.members.slice(0, 8).map((m, i) => (
                  <span key={m.user_id} title={displayNameOf(m)} style={{ marginLeft: i ? -8 : 0 }}>
                    <PersonAvatar person={m} size={36} color={data.team.color} />
                  </span>
                ))}
              </div>
              <span style={{ fontSize: 14, color: C.sub }}>メンバー{data.members.length}人</span>
              <span style={{ padding: "4px 12px", borderRadius: 999, background: "#1C2547", fontSize: 14 }}>達成したミッション {done} / {total}</span>
              <Link href={`/${data.workspace.slug}/${data.team.slug}`} style={{ fontSize: 14, color: C.accentText, textDecoration: "none" }}>チームのチャットを開く →</Link>
            </div>
            <span style={{ fontSize: 13, color: C.faint }}>ミッションを1つ達成するごとに、惑星のまわりに光が1つ灯ります</span>
          </div>
        </section>

        {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}

        {!data.isMember ? (
          <section style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start", padding: 24, borderRadius: 18, background: C.card, border: `1px solid ${C.lineStrong}` }}>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>このチームにはまだ参加していません。参加すると、ミッションボードを見たり動かしたりできます。</p>
            <button type="button" onClick={join} disabled={joining} style={primary(joining)}>{joining ? "参加しています…" : "このチームに参加する"}</button>
          </section>
        ) : (
          <>
            {/* ---------- ミッションボード ---------- */}
            <section aria-label="ミッションボード" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>ミッションボード</h2>
                <span style={{ fontSize: 14, color: C.muted }}>チームのタスクがそのままミッションになります。チャットの「決定事項」からもつくれます</span>
                <Link href={`/${data.workspace.slug}/tasks`} style={{ marginLeft: "auto", fontSize: 14, color: C.accentText, textDecoration: "none" }}>タスク画面で詳しく編集 →</Link>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: 14, borderRadius: 14, background: C.card, border: `1px solid ${C.lineStrong}` }}>
                <input
                  className="st-input" value={title} maxLength={100} placeholder="新しいミッション（例：試食会の準備）" aria-label="新しいミッション"
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void addMission(title, null, assignee || null); }}
                  style={{ ...input, flex: "1 1 260px" }}
                />
                <select aria-label="担当" value={assignee} onChange={(e) => setAssignee(e.target.value)} style={{ ...input, flex: "0 1 200px", padding: "0 10px" }}>
                  <option value="">担当なし</option>
                  {data.members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>{m.user_id === currentUserId ? "自分" : displayNameOf(m)}</option>
                  ))}
                </select>
                <button type="button" onClick={() => void addMission(title, null, assignee || null)} disabled={!title.trim() || busyId !== null} style={primary(!title.trim() || busyId !== null)}>
                  {busyId === "new" ? "追加しています…" : "追加する"}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: 16 }}>
                {COLUMNS.map((col, ci) => {
                  const items = data.missions.filter((m) => m.status === col.key);
                  return (
                    <div key={col.key} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16, borderRadius: 18, background: C.map, border: `1px solid ${C.line}`, minHeight: 200 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ width: 10, height: 10, borderRadius: "50%", background: col.color }} />
                        <span style={{ fontSize: 15 }}>{col.label}</span>
                        <span style={{ fontSize: 14, color: C.faint }}>{items.length}</span>
                      </div>
                      {items.length === 0 && <span style={{ fontSize: 13, color: C.faint }}>まだありません</span>}
                      {items.map((m) => {
                        const who = m.assigneeIds.map((id) => memberById.get(id)).filter((x) => !!x).map((x) => displayNameOf(x));
                        const isDone = col.key === "done";
                        return (
                          <article
                            key={m.id}
                            style={{ display: "flex", flexDirection: "column", gap: 8, padding: 14, borderRadius: 14, background: isDone ? C.doneBg : C.input, border: `1px solid ${isDone ? C.doneLine : C.lineStrong}` }}
                          >
                            <span style={{ fontSize: 15, lineHeight: 1.6, overflowWrap: "anywhere" }}>{m.title}</span>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, color: C.muted }}>
                              <span>担当：{who.length ? who.join("・") : "なし"}</span>
                              {m.fromDecision && <span style={{ padding: "2px 8px", borderRadius: 999, background: C.doneBg, color: C.done }}>決定事項から</span>}
                            </div>
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              {ci < 2 && (
                                <button type="button" onClick={() => void move(m.id, COLUMNS[ci + 1].key)} disabled={busyId !== null} style={smallBtn}>
                                  {ci === 0 ? "はじめる →" : "達成した！"}
                                </button>
                              )}
                              {ci > 0 && (
                                <button type="button" onClick={() => void move(m.id, COLUMNS[ci - 1].key)} disabled={busyId !== null} style={{ ...smallBtn, color: C.muted, borderColor: C.lineStrong }}>
                                  戻す
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              {data.decisionsWithoutMission.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 15 }}>決定事項から次のミッションをつくる</h3>
                  {data.decisionsWithoutMission.map((d) => (
                    <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "10px 14px", borderRadius: 12, background: C.card, border: `1px solid ${C.lineStrong}` }}>
                      <span style={{ flex: "1 1 280px", minWidth: 0, fontSize: 14, lineHeight: 1.6, overflowWrap: "anywhere" }}>{d.content}</span>
                      <button type="button" onClick={() => void addMission(d.content, d.id, null)} disabled={busyId !== null} style={smallBtn}>
                        {busyId === d.id ? "つくっています…" : "ミッションにする"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* ---------- チームの物語 ---------- */}
            <section aria-label="チームの物語" style={{ display: "flex", flexDirection: "column", gap: 14, padding: 28, borderRadius: 22, background: C.card, border: `1px solid ${C.lineStrong}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>チームの物語</h2>
                {data.storyCandidate && <span style={{ padding: "3px 12px", borderRadius: 999, background: C.accent, color: C.accentInk, fontSize: 13 }}>取材候補</span>}
              </div>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: C.sub }}>
                {data.storyCandidate
                  ? `決定事項が${data.decisionCount}つたまったので、取材候補になりました。チームの歩みを短い動画にして、ステーションや年表で紹介します。`
                  : `決定事項が${data.storyCandidateThreshold}つたまると取材候補になります（いま${data.decisionCount}つ）。チームの歩みを短い動画にして紹介します。`}
              </p>
              {data.stories.length === 0 ? (
                <span style={{ fontSize: 13, color: C.faint }}>まだ物語はありません。運営が取材を決めると、ここに各話が並びます。</span>
              ) : (
                data.stories.map((s) => {
                  const st = STORY_STATUS[s.status];
                  return (
                    <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "12px 14px", borderRadius: 12, background: C.map, border: `1px solid ${C.line}` }}>
                      <span style={{ fontSize: 14, color: C.accentText, minWidth: 44, fontFamily: STATION_MONO }}>第{s.episode_no}話</span>
                      <span style={{ flex: "1 1 200px", fontSize: 15, overflowWrap: "anywhere" }}>
                        {s.video_url && s.status === "published" ? (
                          <a href={s.video_url} target="_blank" rel="noopener noreferrer" style={{ color: C.text }}>{s.title}</a>
                        ) : (
                          s.title
                        )}
                      </span>
                      <span style={{ flex: "0 0 auto", padding: "2px 10px", borderRadius: 999, fontSize: 13, color: st.ink, background: st.bg }}>{s.status_note || st.label}</span>
                    </div>
                  );
                })
              )}
            </section>
          </>
        )}
      </div>
    </StationFrame>
  );
}

// チームの惑星とまわりの光（単色。グラデーションは使わない）
function TeamPlanet({ color, done, total }: { color: string; done: number; total: number }) {
  const n = Math.min(Math.max(total, 1), MAX_LIGHTS);
  const lit = Math.min(done, n);
  return (
    <div aria-hidden="true" style={{ position: "relative", flex: "0 0 auto", width: 200, height: 200, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <span style={{ width: 130, height: 130, borderRadius: "50%", background: color, boxShadow: `0 0 ${20 + lit * 6}px ${color}${lit > 3 ? "99" : "55"}` }} />
      <span style={{ position: "absolute", left: 61, top: 56, width: 36, height: 26, borderRadius: "50%", background: "rgba(255,255,255,0.28)" }} />
      {total > 0 &&
        Array.from({ length: n }, (_, k) => {
          const a = (k / n) * Math.PI * 2 - Math.PI / 2;
          const on = k < lit;
          return (
            <span
              key={k}
              style={{
                position: "absolute", left: `calc(50% + ${Math.round(Math.cos(a) * 88)}px - 7px)`, top: `calc(50% + ${Math.round(Math.sin(a) * 88)}px - 7px)`,
                width: 14, height: 14, borderRadius: "50%", boxSizing: "border-box",
                ...(on ? { background: "#FFF3C4", boxShadow: `0 0 14px ${C.idea}` } : { border: `2px solid ${C.lineBright}` }),
              }}
            />
          );
        })}
    </div>
  );
}

const input: CSSProperties = {
  height: 44, boxSizing: "border-box", borderRadius: 12, border: `1px solid ${C.lineStrong}`, background: C.input,
  color: C.text, padding: "0 14px", fontSize: 15, fontFamily: "inherit", minWidth: 0,
};

const smallBtn: CSSProperties = {
  alignSelf: "flex-start", minHeight: 34, padding: "0 12px", borderRadius: 999, border: `1px solid ${C.lineBright}`, background: "transparent",
  color: C.text, fontSize: 13, fontFamily: "inherit", cursor: "pointer",
};

function primary(disabled: boolean): CSSProperties {
  return {
    minHeight: 44, padding: "0 20px", borderRadius: 12, border: "none", background: C.accent, color: C.accentInk,
    fontSize: 15, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1,
  };
}
