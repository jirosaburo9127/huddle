"use client";

// ラボ・ひろば・チームの「部屋」の画面（入室演出のあとに全面で出す）。
// 見出し → 操作盤のタブ（会話 / ミッション / チーム / 仲間）→ 中身。PC では右に「いまビルにいる仲間・次の予定・チーム」を常に出す。
// 会話タブの上には「部屋の様子」: いまビルにいる部屋のメンバー（いなければ最近話した人）が立ち、最後に話した人に吹き出しが出る。
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { formatEventWhen, formatMonthDay, formatTime, planetStage, type StationEvent, type StationLogItem, type StationRoom } from "@/lib/station/map";
import { avatarOf, displayNameOf, type StationPerson } from "@/lib/station/people";
import { stripSystemEmoji } from "@/lib/system-post-icons";
import { C, STATION_MONO } from "@/lib/station/theme";
import { AstroAvatar } from "./station-avatar";
import { useGreet } from "./station-people-ui";

export type RoomMessage = {
  id: string;
  content: string;
  createdAt: string;
  userId: string;
  name: string;
  avatarUrl: string | null;
  isDecision: boolean;
  status: string | null;
  replyCount: number;
  reactionCount: number;
  hasFile: boolean;
};

type TabId = "talk" | "mission" | "team" | "people";

// 角を斜めに切り落とした形（操作盤のボタン）
const chamfer = (n: number) =>
  `polygon(${n}px 0, 100% 0, 100% calc(100% - ${n}px), calc(100% - ${n}px) 100%, 0 100%, 0 ${n}px)`;

export function RoomView({
  workspace,
  room,
  rooms,
  people,
  currentUserId,
  messages,
  messagesLoading,
  messagesError,
  chatScrollRef,
  draft,
  onDraftChange,
  onInputFocus,
  sending,
  onSend,
  joining,
  onJoin,
  ideas,
  decisions,
  events,
  eventBusy,
  onToggleGoing,
  onLeave,
  onEnterRoom,
  teamForm,
}: {
  workspace: { id: string; slug: string; name: string };
  room: StationRoom;
  rooms: StationRoom[];
  people: StationPerson[];
  currentUserId: string;
  messages: RoomMessage[];
  messagesLoading: boolean;
  messagesError: string | null;
  chatScrollRef: RefObject<HTMLDivElement | null>;
  draft: string;
  onDraftChange: (v: string) => void;
  onInputFocus: (focused: boolean) => void;
  sending: boolean;
  onSend: () => void;
  joining: boolean;
  onJoin: () => void;
  ideas: StationLogItem[];
  decisions: StationLogItem[];
  events: StationEvent[];
  eventBusy: boolean;
  onToggleGoing: (ev: StationEvent) => void;
  onLeave: () => void;
  onEnterRoom: (channelId: string) => void;
  teamForm: ReactNode;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [tab, setTab] = useState<TabId>("talk");
  const personById = useMemo(() => new Map(people.map((p) => [p.user_id, p])), [people]);
  const teams = useMemo(
    () => (room.role === "lab" ? rooms.filter((r) => r.role === "team" && r.parent_channel_id === room.channel_id) : []),
    [rooms, room.role, room.channel_id]
  );
  const { greet, busyId, error: greetError } = useGreet(workspace.id, workspace.slug, currentUserId);

  // 会話タブに戻ったら最新が見えるよう一番下へ
  useEffect(() => {
    if (tab !== "talk") return;
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [tab, chatScrollRef]);

  // ---------- 部屋のメンバー（参加している部屋だけ読める） ----------
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [membersError, setMembersError] = useState<string | null>(null);
  useEffect(() => {
    // 部屋を移ると親が key で作り直すので、ここでは参加していない部屋を読まないだけでよい
    if (!room.is_member) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase.from("channel_members").select("user_id").eq("channel_id", room.channel_id);
      if (cancelled) return;
      if (error) {
        console.error("[station] room members failed:", error);
        setMembersError("部屋のメンバーを読み込めませんでした");
        return;
      }
      setMembersError(null);
      setMemberIds((data ?? []).map((r: { user_id: string }) => r.user_id));
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, room.channel_id, room.is_member]);

  const members = useMemo(() => {
    const list = memberIds.map((id) => personById.get(id)).filter((p): p is StationPerson => !!p);
    // いまビルにいる人を先に
    return list.sort((a, b) => Number(!!b.checkin) - Number(!!a.checkin));
  }, [memberIds, personById]);
  const online = members.filter((p) => p.checkin);

  // ---------- 部屋の様子に立つ人 ----------
  // いまビルにいるメンバー。いなければ最近話した人
  const scene = useMemo(() => {
    if (online.length > 0) return { label: `いまビルにいる人 ${online.length}人`, ids: online.slice(0, 5).map((p) => p.user_id) };
    const recent: string[] = [];
    for (let i = messages.length - 1; i >= 0 && recent.length < 5; i--) {
      if (!recent.includes(messages[i].userId)) recent.push(messages[i].userId);
    }
    return { label: recent.length ? "最近話した人" : "", ids: recent.reverse() };
  }, [online, messages]);
  const lastMsg = messages.length ? messages[messages.length - 1] : null;
  const speakerIndex = lastMsg ? scene.ids.indexOf(lastMsg.userId) : -1;

  const lookOf = (userId: string) => avatarOf(personById.get(userId) ?? null, userId);
  const nameOf = (userId: string, fallback: string) => {
    const p = personById.get(userId);
    return p ? displayNameOf(p) : fallback;
  };

  const nextEvent = events[0] ?? null;
  const tabs: { id: TabId; label: string; code: string; count?: number; badge?: number }[] = [
    { id: "talk", label: "会話", code: "01 TALK" },
    { id: "mission", label: "ミッション", code: "02 LOG", badge: ideas.length || undefined },
    ...(room.role === "lab" ? [{ id: "team" as const, label: "チーム", code: "03 CREW", count: teams.length }] : []),
    { id: "people", label: "仲間", code: room.role === "lab" ? "04 MATES" : "03 MATES", count: room.member_count },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${room.name}の部屋`}
      className="st-room-open"
      style={{
        position: "fixed", inset: 0, zIndex: 60, boxSizing: "border-box", background: C.bg, color: C.text,
        display: "flex", flexDirection: "column", paddingTop: "env(safe-area-inset-top)",
      }}
    >
      <style>{`
        .st-deck{cursor:pointer;transition:transform .12s ease,background .12s ease}
        .st-deck:hover{transform:translateY(-2px);background:#1B2550 !important}
        .st-deck:active{transform:translateY(3px);border-bottom-width:2px !important}
        .st-deck[aria-selected="true"],.st-deck[aria-selected="true"]:hover{background:${C.accent} !important;color:#0B1020 !important;border-bottom-color:#A8501C !important;border-bottom-width:2px !important;transform:translateY(3px)}
        .st-deck[aria-selected="true"] .st-deck-code{color:#3A1A06 !important}
        .st-deck:focus-visible{outline:none;box-shadow:inset 0 0 0 3px #FFFFFF}
        .st-chamfer-btn{cursor:pointer;transition:transform .12s ease}
        .st-chamfer-btn:active{transform:translateY(2px)}
        @keyframes stBob{50%{transform:translateY(-2px)}}
        .st-bob{animation:stBob 4.5s ease-in-out infinite}
        @media (prefers-reduced-motion: reduce){.st-deck,.st-chamfer-btn{transition:none}.st-bob{animation:none}}
      `}</style>

      {/* ---------- 見出し ---------- */}
      <header style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "12px 20px", borderBottom: `1px solid ${C.line}` }}>
        <button type="button" onClick={onLeave} className="st-chamfer-btn" style={backBtn}>
          ← ステーション
        </button>
        <PlanetMark room={room} />
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: "1 1 200px" }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, lineHeight: 1.35 }}>{room.name}</h1>
          <span style={{ fontSize: 13, color: C.muted }}>
            {room.role === "lab" ? `${planetStage(room.team_count)}・チーム${room.team_count}つ・` : ""}
            {room.member_count}人
          </span>
        </div>
        {room.is_member && (
          <Link href={`/${workspace.slug}/${room.slug}`} style={{ fontSize: 13, color: C.accentText, textDecoration: "none" }}>
            返信・リアクションは通常のチャットで →
          </Link>
        )}
        <span style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: STATION_MONO, fontSize: 13, letterSpacing: "0.16em", color: C.muted }}>
          IN ROOM
          <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: C.done, boxShadow: `0 0 10px ${C.done}` }} />
        </span>
      </header>

      <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex" }}>
        {/* ---------- 左: タブと中身 ---------- */}
        <div style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column" }}>
          {!room.is_member ? (
            <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16, alignItems: "flex-start", maxWidth: 640 }}>
              {room.description && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>{room.description}</p>}
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>
                この部屋にはまだ参加していません。参加すると、会話を読んだり話しかけたりできます。
              </p>
              {decisions.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 700 }}>最近の決定事項</span>
                  {decisions.slice(0, 3).map((d) => (
                    <span key={d.id} style={{ fontSize: 14, color: C.sub, lineHeight: 1.6 }}>
                      <span style={{ fontFamily: STATION_MONO, color: C.accentText, marginRight: 10 }}>{formatMonthDay(d.at)}</span>
                      {stripSystemEmoji(d.content)}
                    </span>
                  ))}
                </div>
              )}
              <button type="button" onClick={onJoin} disabled={joining} className="st-chamfer-btn" style={primaryChamfer(joining)}>
                {joining ? "参加しています…" : "この部屋に参加する"}
              </button>
            </div>
          ) : (
            <>
              <div
                role="tablist"
                aria-label="部屋の切り替え"
                style={{
                  display: "grid", gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`, gap: 8,
                  margin: "14px 16px 0", padding: "10px 10px 12px", background: C.panel, border: `1px solid ${C.line}`,
                }}
              >
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className="st-deck"
                    style={{
                      position: "relative", height: 70, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                      gap: 2, padding: 0, border: "none", borderBottom: "5px solid #070B18", background: "#141C3A", color: C.text,
                      fontFamily: "inherit", clipPath: chamfer(10),
                    }}
                  >
                    {t.badge ? (
                      <span style={{ position: "absolute", top: 6, right: 8, minWidth: 18, height: 18, padding: "0 5px", boxSizing: "border-box", borderRadius: 9, background: C.idea, color: "#0B1020", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {t.badge}
                      </span>
                    ) : null}
                    <TabIcon id={t.id} />
                    <span style={{ fontSize: 14, fontWeight: 700 }}>
                      {t.label}
                      {t.count !== undefined && <span style={{ fontFamily: STATION_MONO, fontWeight: 400, marginLeft: 6 }}>{t.count}</span>}
                    </span>
                    <span className="st-deck-code" style={{ fontFamily: STATION_MONO, fontSize: 11, color: C.faint, letterSpacing: "0.1em" }}>{t.code}</span>
                  </button>
                ))}
              </div>

              <div ref={tab === "talk" ? chatScrollRef : undefined} className="st-scroll" style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", padding: "16px 16px 12px" }}>
                <div style={{ maxWidth: 860, display: "flex", flexDirection: "column", gap: 16 }}>
                  {tab === "talk" && (
                    <>
                      {scene.ids.length > 0 && (
                        <RoomScene
                          label={scene.label}
                          ids={scene.ids}
                          speakerIndex={speakerIndex}
                          bubble={lastMsg ? stripSystemEmoji(lastMsg.content) : ""}
                          lookOf={lookOf}
                          nameOf={(id) => nameOf(id, "メンバー")}
                        />
                      )}
                      {messagesLoading && messages.length === 0 && <p style={{ margin: 0, color: C.muted, fontSize: 14 }}>読み込み中…</p>}
                      {messagesError && <p role="alert" style={{ margin: 0, color: C.danger, fontSize: 14 }}>{messagesError}</p>}
                      {!messagesLoading && !messagesError && messages.length === 0 && (
                        <p style={{ margin: 0, color: C.muted, fontSize: 14, lineHeight: 1.7 }}>まだ投稿がありません。最初のひとことを話しかけてみましょう。</p>
                      )}
                      {messages.map((m) => (
                        <ChatBubble key={m.id} m={m} mine={m.userId === currentUserId} look={lookOf(m.userId)} name={nameOf(m.userId, m.name)} />
                      ))}
                    </>
                  )}

                  {tab === "mission" && (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
                        <Stat value={ideas.length} label="進行中" color={C.idea} />
                        <Stat value={decisions.length} label="決定事項" color={C.done} />
                      </div>
                      {room.role === "team" && (
                        <Link href={`/${workspace.slug}/station/team/${room.slug}`} className="st-chamfer-btn" style={{ ...cardLink, justifyContent: "space-between" }}>
                          <span style={{ fontWeight: 700 }}>ミッションボード（タスク）を開く</span>
                          <span style={{ fontFamily: STATION_MONO, color: C.accentText }}>OPEN</span>
                        </Link>
                      )}
                      <h2 style={sectionTitle}>進行中のアイデア</h2>
                      {ideas.length === 0 && <p style={emptyText}>チャットの発言を「進行中」にすると、ここに並びます。</p>}
                      {ideas.map((i) => (
                        <div key={i.id} style={{ padding: "12px 14px", background: C.card, border: `1px solid ${C.line}`, fontSize: 14, lineHeight: 1.6, color: C.sub }}>
                          {stripSystemEmoji(i.content)}
                        </div>
                      ))}
                      <h2 style={sectionTitle}>決定事項</h2>
                      {decisions.length === 0 && <p style={emptyText}>決まったことに「決定」を付けると、ここに記録されます。</p>}
                      {decisions.map((d) => (
                        <div key={d.id} style={{ display: "flex", gap: 12, fontSize: 14, lineHeight: 1.6 }}>
                          <span style={{ fontFamily: STATION_MONO, color: C.accentText, flexShrink: 0 }}>{formatMonthDay(d.at)}</span>
                          <span style={{ color: C.sub }}>{stripSystemEmoji(d.content)}</span>
                        </div>
                      ))}
                    </>
                  )}

                  {tab === "team" && (
                    <>
                      <p style={{ margin: 0, fontSize: 14, color: C.muted, lineHeight: 1.6 }}>このラボから生まれたチーム。押すとチームの部屋に入ります。</p>
                      {teams.length === 0 && <p style={emptyText}>まだチームはありません。</p>}
                      {teams.map((t) => (
                        <button key={t.channel_id} type="button" onClick={() => onEnterRoom(t.channel_id)} className="st-chamfer-btn" style={cardLink}>
                          <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: "50%", background: "#E8ECF8", boxShadow: "0 0 8px #FFFFFF99", flexShrink: 0 }} />
                          <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0, textAlign: "left" }}>
                            <span style={{ fontWeight: 700, fontSize: 15 }}>{t.name}</span>
                            <span style={{ fontSize: 13, color: C.muted }}>{t.member_count}人</span>
                          </span>
                          <span style={{ fontFamily: STATION_MONO, fontSize: 13, color: C.accentText }}>ENTER</span>
                        </button>
                      ))}
                      {teamForm}
                    </>
                  )}

                  {tab === "people" && (
                    <>
                      <span style={{ fontSize: 13, color: C.muted }}>いまビルにいる人が上に並びます。アバターはパスポートで選べます。</span>
                      {membersError && <p role="alert" style={{ margin: 0, color: C.danger, fontSize: 14 }}>{membersError}</p>}
                      {members.map((p) => (
                        <div key={p.user_id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", background: C.card, border: `1px solid ${C.line}` }}>
                          <AstroAvatar look={avatarOf(p)} size={44} />
                          <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                            <span style={{ fontWeight: 700, fontSize: 14 }}>
                              {displayNameOf(p)}
                              {p.checkin && <span style={{ color: C.done, fontSize: 12, marginLeft: 8 }}>● ビルにいる</span>}
                            </span>
                            <span style={{ fontSize: 12, color: C.muted, overflowWrap: "anywhere" }}>
                              {[p.checkin?.area, p.passport?.org, p.passport?.skill].filter(Boolean).join("・") || "　"}
                            </span>
                          </span>
                          {p.user_id !== currentUserId && !p.is_kid && (
                            <button type="button" onClick={() => greet(p.user_id)} disabled={busyId !== null} style={ghostSmall}>
                              {busyId === p.user_id ? "開いています…" : "あいさつ"}
                            </button>
                          )}
                        </div>
                      ))}
                      {greetError && <p role="alert" style={{ margin: 0, color: C.danger, fontSize: 14 }}>{greetError}</p>}
                    </>
                  )}
                </div>
              </div>

              {tab === "talk" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSend();
                  }}
                  // PC では右下に「みかん」ボタンが浮いているので、その分だけ右を空ける
                  className="pr-4 lg:pr-24"
                  style={{ display: "flex", gap: 8, alignItems: "center", padding: "10px 16px", borderTop: `1px solid ${C.line}`, background: C.panel }}
                >
                  <label htmlFor="station-room-msg" className="sr-only">メッセージ</label>
                  <input
                    id="station-room-msg"
                    value={draft}
                    onChange={(e) => onDraftChange(e.target.value)}
                    onFocus={() => onInputFocus(true)}
                    onBlur={() => onInputFocus(false)}
                    placeholder="この部屋に話しかける…"
                    maxLength={4000}
                    style={{
                      flex: "1 1 auto", minWidth: 0, height: 46, boxSizing: "border-box", border: `1px solid ${C.lineStrong}`,
                      background: "#111830", color: C.text, padding: "0 14px", fontSize: 16, fontFamily: "inherit",
                    }}
                  />
                  <button type="submit" disabled={sending || !draft.trim()} className="st-chamfer-btn" style={primaryChamfer(sending || !draft.trim())}>
                    送信
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        {/* ---------- 右: いつも出しておく情報（PC だけ） ---------- */}
        <aside
          aria-label="部屋の様子"
          className="hidden lg:flex st-scroll"
          style={{
            flex: "1 1 320px", maxWidth: 380, minWidth: 0, boxSizing: "border-box", padding: "20px 22px", overflowY: "auto",
            borderLeft: `1px solid ${C.line}`, background: C.panel, flexDirection: "column", gap: 22,
          }}
        >
          <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={{ ...sectionTitle, display: "flex", alignItems: "baseline", gap: 10 }}>
              いまビルにいる仲間
              <span style={{ fontFamily: STATION_MONO, fontSize: 13, color: C.done, fontWeight: 400 }}>{online.length} ONLINE</span>
            </h2>
            {online.length === 0 && <p style={emptyText}>{room.is_member ? "いまビルにいるメンバーはいません。" : "参加すると見られます。"}</p>}
            {online.slice(0, 8).map((p) => (
              <div key={p.user_id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <AstroAvatar look={avatarOf(p)} size={34} />
                <span style={{ flex: 1, minWidth: 0, fontSize: 14 }}>
                  {displayNameOf(p)}
                  {p.checkin?.area && <span style={{ color: C.muted, fontSize: 13 }}>・{p.checkin.area}</span>}
                </span>
                {p.user_id !== currentUserId && !p.is_kid && (
                  <button type="button" onClick={() => greet(p.user_id)} disabled={busyId !== null} style={{ ...linkBtn }}>
                    あいさつ
                  </button>
                )}
              </div>
            ))}
          </section>

          <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={sectionTitle}>次の予定</h2>
            {nextEvent ? (
              <div style={{ padding: 14, background: C.card, border: `1px solid ${C.line}`, display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={{ fontFamily: STATION_MONO, fontSize: 14, color: C.accentText }}>{formatEventWhen(nextEvent.start_at)}</span>
                <span style={{ fontSize: 15, fontWeight: 700 }}>{nextEvent.title}</span>
                <span style={{ fontSize: 13, color: C.muted }}>
                  {nextEvent.location ? `${nextEvent.location}・` : ""}参加 {nextEvent.going_count}人
                </span>
                <button type="button" onClick={() => onToggleGoing(nextEvent)} disabled={eventBusy} className="st-chamfer-btn" style={{ ...primaryChamfer(eventBusy), alignSelf: "flex-start", height: 40 }}>
                  {nextEvent.i_am_going ? "参加をやめる" : "参加する"}
                </button>
              </div>
            ) : (
              <p style={emptyText}>この部屋の予定はまだありません。</p>
            )}
          </section>

          {room.role === "lab" && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={sectionTitle}>このラボの衛星（チーム）</h2>
              {teams.length === 0 && <p style={emptyText}>まだチームはありません。</p>}
              {teams.map((t) => (
                <button key={t.channel_id} type="button" onClick={() => onEnterRoom(t.channel_id)} className="st-chamfer-btn" style={{ ...cardLink, padding: 12 }}>
                  <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: "50%", background: "#E8ECF8", boxShadow: "0 0 8px #FFFFFF99" }} />
                  <span style={{ flex: 1, fontSize: 14, fontWeight: 700, textAlign: "left" }}>{t.name}</span>
                  <span style={{ fontFamily: STATION_MONO, fontSize: 13, color: C.accentText }}>{t.member_count}人</span>
                </button>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

// ---------------- 部品 ----------------

function PlanetMark({ room }: { room: StationRoom }) {
  const ring = room.role === "lab" && room.team_count >= 2;
  return (
    <span aria-hidden="true" style={{ position: "relative", width: 44, height: 44, flexShrink: 0 }}>
      <span style={{ position: "absolute", inset: 5, borderRadius: "50%", background: room.color }} />
      <span style={{ position: "absolute", left: 12, top: 11, width: 10, height: 10, borderRadius: "50%", background: "#FFFFFF55" }} />
      {ring && (
        <span style={{ position: "absolute", left: -3, top: 16, width: 50, height: 12, border: `2px solid ${room.color}AA`, borderRadius: "50%", transform: "rotate(-16deg)" }} />
      )}
    </span>
  );
}

function TabIcon({ id }: { id: TabId }) {
  const common = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (id === "talk") return <svg {...common}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>;
  if (id === "mission") return <svg {...common}><path d="M4 21V4" /><path d="M4 4h12l-2 4 2 4H4" /></svg>;
  if (id === "team") return <svg {...common}><circle cx="12" cy="12" r="4" /><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-20 12 12)" /></svg>;
  return (
    <svg {...common}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.5a3.5 3.5 0 0 1 0 7" />
      <path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
    </svg>
  );
}

// 部屋の様子: 床に人が立ち、最後に話した人の頭の上に吹き出し
function RoomScene({
  label, ids, speakerIndex, bubble, lookOf, nameOf,
}: {
  label: string;
  ids: string[];
  speakerIndex: number;
  bubble: string;
  lookOf: (id: string) => ReturnType<typeof avatarOf>;
  nameOf: (id: string) => string;
}) {
  const n = ids.length;
  const leftPct = (i: number) => ((i + 0.5) / n) * 100;
  const text = bubble.length > 40 ? `${bubble.slice(0, 40)}…` : bubble;
  // 端の人の吹き出しは枠からはみ出さないよう、左端/右端にそろえる
  const bubblePos = (i: number): CSSProperties =>
    n > 1 && i === 0 ? { left: 8 } : n > 1 && i === n - 1 ? { right: 8 } : { left: `${leftPct(i)}%`, transform: "translateX(-50%)" };
  return (
    <div style={{ position: "relative", height: 210, flexShrink: 0, background: C.panel, border: `1px solid ${C.line}`, overflow: "hidden" }}>
      {[[6, 30], [28, 18], [52, 40], [74, 22], [92, 34]].map(([x, y], i) => (
        <span key={i} aria-hidden="true" style={{ position: "absolute", left: `${x}%`, top: y, width: 2, height: 2, background: "#FFFFFF", opacity: 0.6 }} />
      ))}
      <span style={{ position: "absolute", left: 12, top: 8, fontFamily: STATION_MONO, fontSize: 12, letterSpacing: "0.12em", color: C.muted }}>
        ROOM VIEW ・ {label}
      </span>
      <span aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 44, background: C.card, borderTop: `2px solid ${C.lineStrong}` }} />
      {speakerIndex >= 0 && text && (
        <>
          <div
            style={{
              position: "absolute", top: 30, maxWidth: "min(260px, 70%)", padding: "8px 12px", borderRadius: 6, boxSizing: "border-box",
              background: "#1B2550", border: `1px solid ${lookOf(ids[speakerIndex]).suit}`, color: C.text, fontSize: 13, lineHeight: 1.5,
              ...bubblePos(speakerIndex),
            }}
          >
            {text}
          </div>
        </>
      )}
      {ids.map((id, i) => (
        <div
          key={id}
          className="st-bob"
          style={{
            position: "absolute", left: `${leftPct(i)}%`, bottom: 16, marginLeft: -40, width: 80,
            display: "flex", flexDirection: "column", alignItems: "center", gap: 2, animationDelay: `${-i * 0.9}s`,
          }}
        >
          <AstroAvatar look={lookOf(id)} size={56} />
          <span style={{ maxWidth: 80, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "1px 8px", background: C.bg, border: `1px solid ${lookOf(id).suit}`, fontSize: 12, fontWeight: 700 }}>
            {nameOf(id)}
          </span>
        </div>
      ))}
    </div>
  );
}

function ChatBubble({ m, mine, look, name }: { m: RoomMessage; mine: boolean; look: ReturnType<typeof avatarOf>; name: string }) {
  const chips = [
    m.reactionCount > 0 ? `リアクション ${m.reactionCount}` : null,
    m.replyCount > 0 ? `返信 ${m.replyCount}` : null,
    m.hasFile ? "ファイルあり" : null,
  ].filter(Boolean) as string[];
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-end", justifyContent: mine ? "flex-end" : "flex-start" }}>
      {!mine && <AstroAvatar look={look} size={40} />}
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0, maxWidth: "min(560px, 78%)", alignItems: mine ? "flex-end" : "flex-start" }}>
        <span style={{ fontSize: 12, color: C.muted, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {!mine && <b style={{ color: C.text }}>{name}</b>}
          {formatTime(m.createdAt)}
          {m.isDecision && <span style={{ padding: "1px 8px", background: C.done, color: "#0B1020", fontWeight: 700 }}>決定事項</span>}
          {!m.isDecision && m.status === "in_progress" && <span style={{ padding: "1px 8px", background: C.idea, color: "#0B1020", fontWeight: 700 }}>進行中</span>}
        </span>
        <div
          style={{
            padding: "10px 14px", fontSize: 14, lineHeight: 1.65, whiteSpace: "pre-wrap", wordBreak: "break-word", boxSizing: "border-box",
            borderRadius: mine ? "8px 8px 2px 8px" : "8px 8px 8px 2px",
            background: "#1B2550", color: C.text,
            border: `1px solid ${m.isDecision ? C.done : mine ? C.accent : "transparent"}`,
          }}
        >
          {m.content || "（ファイル）"}
        </div>
        {chips.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {chips.map((c) => (
              <span key={c} style={{ padding: "2px 10px", borderRadius: 4, background: "#141C3A", border: `1px solid ${C.lineStrong}`, fontSize: 12, color: C.sub }}>
                {c}
              </span>
            ))}
          </div>
        )}
      </div>
      {mine && <AstroAvatar look={look} size={40} />}
    </div>
  );
}

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <div style={{ padding: "10px 12px", background: C.card, border: `1px solid ${C.line}`, display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontFamily: STATION_MONO, fontSize: 26, color }}>{value}</span>
      <span style={{ fontSize: 13, color: C.muted }}>{label}</span>
    </div>
  );
}

const sectionTitle: CSSProperties = { margin: "4px 0 0", fontSize: 15, fontWeight: 700 };
const emptyText: CSSProperties = { margin: 0, fontSize: 14, color: C.muted, lineHeight: 1.7 };

const backBtn: CSSProperties = {
  height: 44, padding: "0 16px", border: `1px solid ${C.lineStrong}`, background: "transparent", color: C.sub,
  fontSize: 14, fontFamily: "inherit", clipPath: chamfer(8),
};

const cardLink: CSSProperties = {
  display: "flex", alignItems: "center", gap: 12, padding: 14, width: "100%", boxSizing: "border-box",
  background: C.card, border: `1px solid ${C.lineStrong}`, borderBottom: "4px solid #070B18", color: C.text,
  textDecoration: "none", fontFamily: "inherit", fontSize: 14, clipPath: chamfer(10),
};

const ghostSmall: CSSProperties = {
  height: 40, padding: "0 12px", border: `1px solid ${C.accent}`, background: "transparent", color: C.accentText,
  fontFamily: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", flexShrink: 0,
};

const linkBtn: CSSProperties = {
  background: "none", border: "none", padding: "8px 4px", color: C.accentText, fontSize: 13, fontFamily: "inherit", cursor: "pointer",
};

function primaryChamfer(disabled: boolean): CSSProperties {
  return {
    height: 46, padding: "0 20px", border: "none", borderBottom: "4px solid #A8501C", background: C.accent, color: "#0B1020",
    fontFamily: "inherit", fontSize: 15, fontWeight: 700, clipPath: chamfer(8), flexShrink: 0,
    opacity: disabled ? 0.55 : 1, cursor: disabled ? "default" : "pointer",
  };
}
