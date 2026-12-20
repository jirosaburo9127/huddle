"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useMobileNavStore } from "@/stores/mobile-nav-store";
import { stripSystemEmoji } from "@/lib/system-post-icons";
import {
  BACKGROUND_STARS,
  formatEventWhen,
  formatMonthDay,
  formatTime,
  initialOf,
  layoutPlanets,
  planetSize,
  planetStage,
  shipPosition,
  type StationEvent,
  type StationMapData,
  type StationRoom,
} from "@/lib/station/map";
import { stationMono } from "@/lib/station/fonts";

import { C, STATION_MONO } from "@/lib/station/theme";
import { StationLogo, StationNav, StationGlobalStyle } from "./station-chrome";
import { RoomView, type RoomMessage } from "./room-view";
import { InviteModal } from "@/components/invite-modal";
import type { StationPerson as StationMember } from "@/lib/station/people";

const ROOM_MESSAGE_LIMIT = 30;

type MessageRow = {
  id: string;
  content: string;
  created_at: string;
  user_id: string;
  is_decision: boolean | null;
  status: string | null;
  reply_count: number | null;
  has_file: boolean | null;
  reactions: { id: string }[] | null;
  profiles: { display_name: string | null; avatar_url: string | null } | { display_name: string | null; avatar_url: string | null }[] | null;
};

type Panel = { kind: "room" } | { kind: "event"; eventId: string };

// 入室演出の起点（押した惑星の画面上の位置と大きさ。リスト表示などから入るときは画面中央）
type EntryOrigin = { x: number; y: number; size: number } | null;

function one<T>(v: T | T[] | null | undefined): T | null {
  if (Array.isArray(v)) return v[0] ?? null;
  return v ?? null;
}

export function StationView({
  data,
  currentUserId,
  hereCount,
  people,
}: {
  data: StationMapData;
  currentUserId: string;
  // 会員（アバター・在館）。部屋の画面で使う
  people: StationMember[];
  // いまビルにいる人の数（チェックイン中）
  hereCount: number;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const setSidebarOpen = useMobileNavStore((s) => s.setSidebarOpen);
  const setMessageInputFocused = useMobileNavStore((s) => s.setMessageInputFocused);

  // モバイルではステーションを前面に出す（他の集約ページと同じ扱い）
  useEffect(() => {
    setSidebarOpen(false);
  }, [setSidebarOpen]);

  const rooms = data.rooms;
  const planets = useMemo(() => rooms.filter((r) => r.role !== "team"), [rooms]);
  const positions = useMemo(() => layoutPlanets(rooms), [rooms]);
  const roomById = useMemo(() => new Map(rooms.map((r) => [r.channel_id, r])), [rooms]);

  const defaultRoomId = planets[0]?.channel_id ?? rooms[0]?.channel_id ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(defaultRoomId);
  const [view, setView] = useState<"map" | "list">("map");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>({ kind: "room" });
  const [tab, setTab] = useState<"chat" | "log">("chat");
  const [events, setEvents] = useState<StationEvent[]>(data.events);
  const [eventBusy, setEventBusy] = useState(false);
  const [joining, setJoining] = useState(false);

  useEffect(() => setEvents(data.events), [data.events]);

  const selected = selectedId ? roomById.get(selectedId) ?? null : null;

  // ---------- 入室（部屋の画面） ----------
  // 部屋に入っている間は URL に ?room=<slug> を付ける。スマホの「戻る」でステーションへ戻れる
  const searchParams = useSearchParams();
  const roomParam = searchParams.get("room");
  const openRoom = roomParam ? rooms.find((r) => r.slug === roomParam) ?? null : null;
  const roomOpen = openRoom !== null;
  const [entering, setEntering] = useState<{ room: StationRoom; origin: EntryOrigin } | null>(null);
  // この画面で pushState したか（直接 ?room= で開いたときに history.back するとサイトの外へ出てしまうため）
  const pushedRoomRef = useRef(false);

  // ?room= で直接開いた・戻る/進むで部屋が変わったときに、選択中の部屋を URL に合わせる
  useEffect(() => {
    if (!openRoom) return;
    setSelectedId(openRoom.channel_id);
    setPanel({ kind: "room" });
  }, [openRoom?.channel_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const roomUrl = (room: StationRoom) => `${window.location.pathname}?room=${encodeURIComponent(room.slug)}`;

  function enterRoom(id: string, origin: EntryOrigin) {
    const room = roomById.get(id);
    if (!room || entering) return;
    setSelectedId(id);
    setPanel({ kind: "room" });
    setTab("chat");
    if (roomOpen) {
      // 部屋の中からチームへ移るときは演出なしで切り替える
      window.history.replaceState(null, "", roomUrl(room));
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      arriveRoom(room);
      return;
    }
    setEntering({ room, origin });
  }

  function arriveRoom(room: StationRoom) {
    window.history.pushState(null, "", roomUrl(room));
    pushedRoomRef.current = true;
  }

  function leaveRoom() {
    if (pushedRoomRef.current) {
      pushedRoomRef.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }

  // 部屋の画面は Esc でも出られる
  useEffect(() => {
    if (!roomOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") leaveRoom();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [roomOpen]);

  // ---------- マップの大きさに合わせて惑星を縮める（スマホ対応） ----------
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapScale, setMapScale] = useState(1);
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      setMapScale(Math.min(1, Math.max(0.5, w / 900)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  // ---------- 選んだ部屋のメッセージ ----------
  // 開くたびにゼロから取り直して表示するだけ（蓄積マージはしない）
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const loadSeq = useRef(0);

  const loadMessages = useCallback(
    async (room: StationRoom) => {
      const seq = ++loadSeq.current;
      setMessagesLoading(true);
      setMessagesError(null);
      const { data: rows, error } = await supabase
        .from("messages")
        .select("id, content, created_at, user_id, is_decision, status, reply_count, has_file, reactions(id), profiles(display_name, avatar_url)")
        .eq("channel_id", room.channel_id)
        .is("deleted_at", null)
        .is("system_event", null)
        .order("created_at", { ascending: false })
        .limit(ROOM_MESSAGE_LIMIT);
      if (seq !== loadSeq.current) return; // 別の部屋に切り替わった後の古い応答は捨てる
      setMessagesLoading(false);
      if (error) {
        console.error("[station] load messages failed:", error);
        setMessagesError("メッセージを読み込めませんでした");
        return;
      }
      const list = ((rows || []) as MessageRow[])
        .map((m) => {
          const p = one(m.profiles);
          return {
            id: m.id,
            content: stripSystemEmoji(m.content || ""),
            createdAt: m.created_at,
            userId: m.user_id,
            name: p?.display_name || "メンバー",
            avatarUrl: p?.avatar_url || null,
            isDecision: !!m.is_decision,
            status: m.status,
            replyCount: m.reply_count ?? 0,
            reactionCount: m.reactions?.length ?? 0,
            hasFile: !!m.has_file,
          };
        })
        .reverse();
      setMessages(list);

      // 部屋を開いた = 読んだ扱い。サイドバーのバッジも同じイベントで消す
      const { data: marked, error: markError } = await supabase.rpc("mark_channel_read", {
        p_channel_id: room.channel_id,
      });
      if (markError) {
        console.error("[station] mark_channel_read failed:", markError);
      } else if (marked) {
        window.dispatchEvent(
          new CustomEvent("huddle:channelRead", {
            detail: { channelId: room.channel_id, lastReadAt: marked as unknown as string },
          })
        );
      }
    },
    [supabase]
  );

  useEffect(() => {
    if (!selected || !selected.is_member) {
      setMessages([]);
      return;
    }
    void loadMessages(selected);

    // 新しい投稿が来たら取り直す
    const sub = supabase
      .channel(`station-room-${selected.channel_id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `channel_id=eq.${selected.channel_id}` },
        () => void loadMessages(selected)
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(sub);
    };
    // selected はオブジェクトが毎回変わるので id と参加状態で判定する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.channel_id, selected?.is_member, loadMessages, supabase]);

  // チャット欄は常に最新が見えるように一番下へ。
  // scrollIntoView はページ全体まで動かしてしまうので、チャット欄の中だけをスクロールする
  const chatScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // スマホでは部屋パネルがマップの下にあるので、惑星を選んだらそこまでスクロールする
  const asideRef = useRef<HTMLElement>(null);
  const scrollToPanelOnMobile = () => {
    if (typeof window === "undefined" || window.innerWidth >= 1024) return;
    requestAnimationFrame(() => asideRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  // ---------- 送信 ----------
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  async function send() {
    const text = draft.trim();
    if (!text || sending || !selected) return;
    setSending(true);
    try {
      const { error } = await supabase.from("messages").insert({
        channel_id: selected.channel_id,
        user_id: currentUserId,
        content: text,
      });
      if (error) {
        alert("送信に失敗しました: " + error.message);
        return;
      }
      setDraft("");
      await loadMessages(selected);
      router.refresh(); // 惑星の最新投稿・人数を更新
    } finally {
      setSending(false);
    }
  }

  async function join(room: StationRoom) {
    if (joining) return;
    setJoining(true);
    try {
      const { error } = await supabase.rpc("join_station_room", { p_channel_id: room.channel_id });
      if (error) {
        alert("参加できませんでした: " + error.message);
        return;
      }
      router.refresh();
    } finally {
      setJoining(false);
    }
  }

  async function toggleGoing(ev: StationEvent) {
    if (eventBusy) return;
    setEventBusy(true);
    try {
      const { data: going, error } = await supabase.rpc("toggle_event_attendance", { p_event_id: ev.id });
      if (error) {
        alert("参加の変更に失敗しました: " + error.message);
        return;
      }
      const nowGoing = !!going;
      setEvents((prev) =>
        prev.map((e) =>
          e.id === ev.id
            ? { ...e, i_am_going: nowGoing, going_count: e.going_count + (nowGoing ? 1 : -1) }
            : e
        )
      );
    } finally {
      setEventBusy(false);
    }
  }

  // 部屋を選ぶ = 入室演出のあと部屋の画面へ
  function pickRoom(id: string, origin: EntryOrigin = null) {
    enterRoom(id, origin);
  }

  function openEvent(id: string) {
    setPanel({ kind: "event", eventId: id });
    scrollToPanelOnMobile();
  }

  const roomName = (id: string) => roomById.get(id)?.name ?? "";
  const teamsOf = (labId: string) => rooms.filter((r) => r.role === "team" && r.parent_channel_id === labId);
  const selectedEvent = panel.kind === "event" ? events.find((e) => e.id === panel.eventId) ?? null : null;
  const roomIdeas = selected ? data.ideas.filter((i) => i.channel_id === selected.channel_id) : [];
  const roomDecisions = selected ? data.decisions.filter((d) => d.channel_id === selected.channel_id) : [];
  const missionLog = data.decisions.slice(0, 5);

  return (
    <div
      className={`${stationMono.variable} h-full overflow-y-auto`}
      style={{ background: C.bg, color: C.text }}
    >
      <style>{`
        .st-planet:hover .st-orb{transform:scale(1.06)}
        .st-orb{transition:transform .25s ease,width .6s ease,height .6s ease}
        @keyframes stPulse{from{box-shadow:0 0 0 0 rgba(111,231,160,.55)}to{box-shadow:0 0 0 7px rgba(111,231,160,0)}}
        .st-live{animation:stPulse 1.8s ease-out infinite}
        .st-scroll::-webkit-scrollbar{width:6px}.st-scroll::-webkit-scrollbar-thumb{background:${C.lineStrong};border-radius:3px}
        @keyframes stRoomIn{from{opacity:0;transform:scale(.985)}to{opacity:1;transform:none}}
        .st-room-open{animation:stRoomIn .35s ease-out;padding-bottom:calc(56px + env(safe-area-inset-bottom))}
        @media (min-width:1024px){.st-room-open{padding-bottom:env(safe-area-inset-bottom)}}
        @media (prefers-reduced-motion: reduce){.st-live{animation:none}.st-orb{transition:none}.st-room-open{animation:none}}
      `}</style>
      <StationGlobalStyle />
      {roomOpen && selected && (
        <RoomView
          key={selected.channel_id}
          workspace={data.workspace}
          room={selected}
          rooms={rooms}
          people={people}
          currentUserId={currentUserId}
          messages={messages}
          messagesLoading={messagesLoading}
          messagesError={messagesError}
          chatScrollRef={chatScrollRef}
          draft={draft}
          onDraftChange={setDraft}
          onInputFocus={setMessageInputFocused}
          sending={sending}
          onSend={() => void send()}
          joining={joining}
          onJoin={() => void join(selected)}
          ideas={roomIdeas}
          decisions={roomDecisions}
          events={events.filter((e) => e.channel_id === selected.channel_id)}
          eventBusy={eventBusy}
          onToggleGoing={(ev) => void toggleGoing(ev)}
          onLeave={leaveRoom}
          onEnterRoom={(id) => enterRoom(id, null)}
          teamForm={
            selected.role === "lab" ? (
              <CreateTeamForm
                key={selected.channel_id}
                labChannelId={selected.channel_id}
                onCreated={(slug) => router.push(`/${data.workspace.slug}/station/team/${slug}`)}
              />
            ) : null
          }
        />
      )}
      {entering && (
        <RoomEntry
          key={entering.room.channel_id}
          room={entering.room}
          origin={entering.origin}
          onArrive={() => arriveRoom(entering.room)}
          onDone={() => setEntering(null)}
        />
      )}

      <div style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
        {/* ---------- ヘッダー ---------- */}
        <header
          style={{
            display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12,
            padding: "14px 20px", borderBottom: `1px solid ${C.line}`,
          }}
        >
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden"
            aria-label="チャンネル一覧を開く"
            style={{ ...ghostBtn, padding: "0 10px" }}
          >
            ←
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <StationLogo />
            <span style={{ fontWeight: 700, fontSize: 18, letterSpacing: "0.02em", fontFamily: STATION_MONO }}>Huddle</span>
            <span style={{ color: "#7A86B0" }}>/</span>
            <span style={{ fontWeight: 700, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {data.workspace.name}
            </span>
          </div>
          <div style={{ flexGrow: 1 }} />
          <Link
            href={`/${data.workspace.slug}/station/community`}
            aria-label={`いまビルにいる人 ${hereCount}人`}
            style={{
              display: "inline-flex", alignItems: "center", gap: 8, minHeight: 36, padding: "0 12px", borderRadius: 999,
              border: `1px solid ${C.lineStrong}`, color: C.sub, fontSize: 14, textDecoration: "none", whiteSpace: "nowrap",
            }}
          >
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: hereCount > 0 ? C.here : C.faint }} />
            ビルに {hereCount}人
          </Link>
          {/* 招待: ステーション画面では PC のサイドバーを出さないので、ここに入口を置く */}
          <button type="button" onClick={() => setInviteOpen(true)} style={{ ...ghostBtn, whiteSpace: "nowrap" }}>
            メンバーを招待
          </button>
          <StationNav workspaceSlug={data.workspace.slug} isAdmin={data.is_admin} />
          <div
            role="group"
            aria-label="表示の切り替え"
            style={{ display: "flex", background: "#111830", border: `1px solid ${C.lineStrong}`, borderRadius: 999, padding: 3 }}
          >
            <button type="button" onClick={() => setView("map")} style={pill(view === "map")}>ステーション表示</button>
            <button type="button" onClick={() => setView("list")} style={pill(view === "list")}>チャット表示</button>
          </div>
        </header>
        {inviteOpen && <InviteModal workspaceId={data.workspace.id} onClose={() => setInviteOpen(false)} />}

        <div style={{ display: "flex", flexWrap: "wrap", flexGrow: 1, minHeight: 0 }}>
          {/* ---------- 左: マップ / 一覧 + ミッションログ ---------- */}
          <main style={{ flex: "999 1 640px", minWidth: 0, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 16 }}>
            {view === "map" ? (
              <div
                ref={mapRef}
                className="aspect-[4/5] sm:aspect-[16/10.5]"
                style={{ position: "relative", width: "100%", borderRadius: 24, background: C.map, border: `1px solid ${C.line}`, overflow: "hidden" }}
              >
                {BACKGROUND_STARS.map((s, i) => (
                  <span
                    key={i}
                    aria-hidden="true"
                    style={{ position: "absolute", left: `${s.x}%`, top: `${s.y}%`, width: s.size, height: s.size, borderRadius: "50%", background: "#FFFFFF", opacity: s.opacity }}
                  />
                ))}
                <Moon />

                {planets.length === 0 && (
                  <p style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, fontSize: 14 }}>
                    まだ部屋がありません
                  </p>
                )}

                {planets.map((r) => {
                  const pos = positions.get(r.channel_id);
                  if (!pos) return null;
                  return (
                    <PlanetButton
                      key={r.channel_id}
                      room={r}
                      x={pos.x}
                      y={pos.y}
                      size={Math.round(planetSize(r, pos.isCenter) * mapScale)}
                      selected={r.channel_id === selectedId && panel.kind === "room"}
                      compact={mapScale < 0.75}
                      onPick={(origin) => pickRoom(r.channel_id, origin)}
                    />
                  );
                })}

                {events.slice(0, 4).map((ev, i) => {
                  const pos = shipPosition(i);
                  const active = panel.kind === "event" && panel.eventId === ev.id;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => openEvent(ev.id)}
                      aria-label={`${formatMonthDay(ev.start_at)} ${ev.title}の詳細を開く`}
                      style={{
                        position: "absolute", left: `${pos.x}%`, top: `${pos.y}%`, transform: "translate(-50%, -50%)",
                        display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 4,
                        cursor: "pointer", fontFamily: "inherit",
                      }}
                    >
                      <Rocket />
                      <span
                        className="hidden sm:inline"
                        style={{
                          padding: "4px 10px", borderRadius: 999, fontSize: 13, whiteSpace: "nowrap", color: C.text,
                          background: "rgba(7, 11, 24, 0.85)", border: `1px solid ${active ? C.accent : C.lineStrong}`,
                          maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis",
                        }}
                      >
                        <span style={{ color: C.accentText }}>{formatMonthDay(ev.start_at)}</span> {ev.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ borderRadius: 20, background: C.map, border: `1px solid ${C.line}`, overflow: "hidden" }}>
                <div style={{ padding: "14px 18px", fontSize: 14, color: C.muted, borderBottom: `1px solid ${C.line}` }}>
                  いつものHuddleのチャンネル一覧（中身は同じです）
                </div>
                {rooms.map((r) => {
                  const on = r.channel_id === selectedId && panel.kind === "room";
                  return (
                    <button
                      key={r.channel_id}
                      type="button"
                      onClick={() => pickRoom(r.channel_id)}
                      style={{
                        width: "100%", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
                        padding: "14px 18px", minHeight: 52, border: "none", borderBottom: `1px solid ${C.line}`,
                        color: C.text, fontSize: 14, fontFamily: "inherit", textAlign: "left", cursor: "pointer",
                        background: on ? C.cardSoft : "transparent",
                      }}
                    >
                      <span style={{ width: 10, height: 10, borderRadius: "50%", background: r.color, flexShrink: 0 }} />
                      <span style={{ fontWeight: 700, minWidth: 170, paddingLeft: r.role === "team" ? 16 : 0 }}>
                        # {r.name}
                      </span>
                      <span style={{ color: C.muted, flex: "1 1 200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {r.is_member ? stripSystemEmoji(r.last_message?.content ?? "") || "まだ投稿がありません" : "参加すると会話が見られます"}
                      </span>
                      {r.unread_count > 0 && <UnreadBadge count={r.unread_count} />}
                      <span style={{ color: C.faint, fontSize: 13 }}>{r.member_count}人</span>
                    </button>
                  );
                })}
              </div>
            )}

            <section
              aria-label="ミッションログ"
              style={{ borderRadius: 20, background: C.card, border: `1px solid ${C.lineStrong}`, padding: "16px 20px", display: "flex", flexDirection: "column", gap: 10 }}
            >
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>ミッションログ</h2>
                <span style={{ fontSize: 13, color: C.muted }}>最新の決定事項</span>
                <Link href={`/${data.workspace.slug}/dashboard`} style={{ marginLeft: "auto", fontSize: 14, color: C.accentText, textDecoration: "none" }}>
                  決定事項をすべて見る →
                </Link>
              </div>
              {missionLog.length === 0 ? (
                <p style={{ margin: 0, fontSize: 14, color: C.muted }}>
                  まだ決定事項はありません。チャットで決まったことに「決定」を付けると、ここに記録されます。
                </p>
              ) : (
                missionLog.map((m) => (
                  <div key={m.id} style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap", fontSize: 14 }}>
                    <span style={{ color: C.accentText, fontSize: 13, minWidth: 56 }}>{formatMonthDay(m.at)}</span>
                    <span style={{ color: C.muted, fontSize: 13, minWidth: 140 }}>{roomName(m.channel_id)}</span>
                    <span style={{ flex: "1 1 260px", lineHeight: 1.6 }}>{stripSystemEmoji(m.content)}</span>
                  </div>
                ))
              )}
            </section>
          </main>

          {/* ---------- 右: 部屋のチャット / 予定の詳細 ---------- */}
          <aside
            ref={asideRef}
            aria-label="部屋のチャット"
            style={{
              flex: "1 1 380px", maxWidth: "100%", minWidth: 0, boxSizing: "border-box",
              borderLeft: `1px solid ${C.line}`, background: C.panel, display: "flex", flexDirection: "column",
              minHeight: 520,
            }}
          >
            {/* 入室中は部屋の画面（RoomView）が全面に出るので、ここは描かない（チャット欄の ref を取り合わないため） */}
            {roomOpen ? null : panel.kind === "event" && selectedEvent ? (
              <EventPanel
                event={selectedEvent}
                roomName={roomName(selectedEvent.channel_id)}
                busy={eventBusy}
                onBack={() => setPanel({ kind: "room" })}
                onToggle={() => void toggleGoing(selectedEvent)}
                onOpenChat={() => pickRoom(selectedEvent.channel_id)}
              />
            ) : selected ? (
              <>
                <div style={{ padding: "20px 20px 14px", display: "flex", flexDirection: "column", gap: 8, borderBottom: `1px solid ${C.line}` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ width: 14, height: 14, borderRadius: "50%", background: selected.color, flexShrink: 0 }} />
                    <h1 style={{ margin: 0, fontSize: 19, fontWeight: 700, lineHeight: 1.4 }}>{selected.name}</h1>
                  </div>
                  {selected.description && <p style={{ margin: 0, fontSize: 14, color: C.muted, lineHeight: 1.6 }}>{selected.description}</p>}
                  <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 2, fontSize: 14, color: C.sub }}>
                    {selected.role === "lab" && <span>{planetStage(selected.team_count)}・チーム{selected.team_count}つ</span>}
                    <span>{selected.member_count}人</span>
                    {selected.is_member && (
                      <Link
                        href={`/${data.workspace.slug}/${selected.slug}`}
                        style={{ marginLeft: "auto", color: C.accentText, textDecoration: "none" }}
                      >
                        チャンネルを開く →
                      </Link>
                    )}
                  </div>
                  {selected.role === "lab" && teamsOf(selected.channel_id).length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                      {teamsOf(selected.channel_id).map((t) => (
                        <button key={t.channel_id} type="button" onClick={() => pickRoom(t.channel_id)} style={tag(false, t.color)}>
                          {t.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {selected.role === "team" && (
                    <Link
                      href={`/${data.workspace.slug}/station/team/${selected.slug}`}
                      style={{ alignSelf: "flex-start", marginTop: 4, fontSize: 14, color: C.accentText, textDecoration: "none" }}
                    >
                      チームのページ（ミッションボード）を開く →
                    </Link>
                  )}
                  {selected.role === "lab" && selected.is_member && (
                    <CreateTeamForm
                      key={selected.channel_id}
                      labChannelId={selected.channel_id}
                      onCreated={(slug) => router.push(`/${data.workspace.slug}/station/team/${slug}`)}
                    />
                  )}
                  {selected.is_member && (
                    <div role="tablist" style={{ display: "flex", gap: 6, marginTop: 6 }}>
                      <button type="button" role="tab" aria-selected={tab === "chat"} onClick={() => setTab("chat")} style={tabStyle(tab === "chat")}>
                        チャット
                      </button>
                      <button type="button" role="tab" aria-selected={tab === "log"} onClick={() => setTab("log")} style={tabStyle(tab === "log")}>
                        集約ページ
                      </button>
                    </div>
                  )}
                </div>

                {!selected.is_member ? (
                  <div style={{ flexGrow: 1, padding: 20, display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
                    <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: C.sub }}>
                      この部屋にはまだ参加していません。参加すると、会話を読んだり話しかけたりできます。
                    </p>
                    <button type="button" onClick={() => void join(selected)} disabled={joining} style={primaryBtn(joining)}>
                      {joining ? "参加しています…" : "この部屋に参加する"}
                    </button>
                  </div>
                ) : tab === "chat" ? (
                  <>
                    <div ref={chatScrollRef} className="st-scroll" style={{ flexGrow: 1, minHeight: 0, padding: "16px 20px", display: "flex", flexDirection: "column", gap: 16, overflowY: "auto", maxHeight: "60vh" }}>
                      {messagesLoading && messages.length === 0 && <p style={{ margin: 0, color: C.muted, fontSize: 14 }}>読み込み中…</p>}
                      {messagesError && <p role="alert" style={{ margin: 0, color: "#FF9B9B", fontSize: 14 }}>{messagesError}</p>}
                      {!messagesLoading && !messagesError && messages.length === 0 && (
                        <p style={{ margin: 0, color: C.muted, fontSize: 14, lineHeight: 1.7 }}>
                          まだ投稿がありません。最初のひとことを話しかけてみましょう。
                        </p>
                      )}
                      {messages.map((m) => (
                        <div key={m.id} style={{ display: "flex", gap: 10 }}>
                          <Avatar name={m.name} url={m.avatarUrl} color={selected.color} />
                          <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                            <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                              <span style={{ fontWeight: 700, fontSize: 14 }}>{m.name}</span>
                              <span style={{ fontSize: 13, color: C.faint }}>{formatTime(m.createdAt)}</span>
                            </div>
                            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "#DCE3F5", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                              {m.content}
                            </p>
                            {(m.isDecision || m.status === "in_progress") && (
                              <span
                                style={{
                                  alignSelf: "flex-start", padding: "2px 10px", borderRadius: 999, fontSize: 13, fontWeight: 700,
                                  color: "#0B1020", background: m.isDecision ? C.done : C.idea,
                                }}
                              >
                                {m.isDecision ? "決定事項" : "進行中"}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send();
                      }}
                      // PC では右下に「みかん」ボタンが浮いているので、その分だけ右を空ける
                      className="pr-5 lg:pr-24"
                      style={{ paddingTop: 14, paddingLeft: 20, paddingBottom: 20, borderTop: `1px solid ${C.line}`, display: "flex", gap: 8 }}
                    >
                      <label htmlFor="station-msg" className="sr-only">メッセージ</label>
                      <input
                        id="station-msg"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onFocus={() => setMessageInputFocused(true)}
                        onBlur={() => setMessageInputFocused(false)}
                        placeholder="この部屋に話しかける…"
                        maxLength={4000}
                        style={{
                          flex: "1 1 auto", minWidth: 0, height: 44, boxSizing: "border-box", borderRadius: 12,
                          border: `1px solid ${C.lineStrong}`, background: "#111830", color: C.text,
                          padding: "0 14px", fontSize: 16, fontFamily: "inherit",
                        }}
                      />
                      <button type="submit" disabled={sending || !draft.trim()} style={primaryBtn(sending || !draft.trim())}>
                        送信
                      </button>
                    </form>
                  </>
                ) : (
                  <div className="st-scroll" style={{ flexGrow: 1, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 18, overflowY: "auto" }}>
                    <LogList title="アイデア（進行中）" color={C.idea} items={roomIdeas.map((i) => i.content)} variant="idea" />
                    <LogList title="チームの歩み（決定事項）" color={C.done} items={roomDecisions.map((d) => d.content)} variant="done" />
                  </div>
                )}
              </>
            ) : (
              <p style={{ padding: 20, color: C.muted, fontSize: 14 }}>部屋を選んでください</p>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

// ---------------- 部品 ----------------

/**
 * 入室演出（約1.2秒）: 押した惑星が画面いっぱいに広がる → 「入室します」とドッキングのバー → 部屋の画面へ
 * 文字は暗い幕の上に出す（惑星の色の上に直接文字を置くと読みにくいため）
 */
function RoomEntry({
  room, origin, onArrive, onDone,
}: {
  room: StationRoom; origin: EntryOrigin; onArrive: () => void; onDone: () => void;
}) {
  const [phase, setPhase] = useState<"zoom" | "dock" | "out">("zoom");
  // タイマーは最初の1回だけ張る。コールバックは最新を ref で持つ
  const cb = useRef({ onArrive, onDone });
  useEffect(() => {
    cb.current = { onArrive, onDone };
  });
  useEffect(() => {
    const t1 = window.setTimeout(() => setPhase("dock"), 420);
    const t2 = window.setTimeout(() => {
      cb.current.onArrive();
      setPhase("out");
    }, 1250);
    const t3 = window.setTimeout(() => cb.current.onDone(), 1550);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, []);

  const vw = typeof window === "undefined" ? 1440 : window.innerWidth;
  const vh = typeof window === "undefined" ? 900 : window.innerHeight;
  const o = origin ?? { x: vw / 2, y: vh / 2, size: 80 };
  const size = Math.max(24, o.size);
  // 円が画面の四隅まで届く倍率
  const far = Math.max(Math.hypot(o.x, o.y), Math.hypot(vw - o.x, o.y), Math.hypot(o.x, vh - o.y), Math.hypot(vw - o.x, vh - o.y));
  const scale = Math.ceil((far * 2) / size) + 1;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed", inset: 0, zIndex: 70, overflow: "hidden", pointerEvents: "auto",
        opacity: phase === "out" ? 0 : 1, transition: "opacity .3s ease",
      }}
    >
      <style>{`
        @keyframes stEntryZoom{from{transform:scale(1)}to{transform:scale(${scale})}}
        @keyframes stEntryDock{from{width:0}to{width:100%}}
        @keyframes stEntryFade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
        @keyframes stEntrySpin{to{transform:rotate(360deg)}}
      `}</style>
      {/* 押した惑星が広がる */}
      <span
        aria-hidden="true"
        style={{
          position: "absolute", left: o.x - size / 2, top: o.y - size / 2, width: size, height: size, borderRadius: "50%",
          background: room.color, animation: "stEntryZoom .5s cubic-bezier(.55,0,.35,1) forwards",
        }}
      />
      {/* 暗い幕＋文字 */}
      <div
        style={{
          position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14,
          background: "rgba(7, 11, 24, 0.78)", opacity: phase === "zoom" ? 0 : 1, transition: "opacity .25s ease",
          padding: 24, textAlign: "center",
        }}
      >
        {phase !== "zoom" && (
          <>
            <span aria-hidden="true" style={{ position: "relative", width: 72, height: 72, animation: "stEntryFade .3s ease-out" }}>
              <span style={{ position: "absolute", inset: 14, borderRadius: "50%", background: room.color, boxShadow: `0 0 28px ${room.color}` }} />
              <span style={{ position: "absolute", inset: 0, borderRadius: "50%", border: `2px dashed ${C.faint}`, animation: "stEntrySpin 2.4s linear infinite" }} />
            </span>
            <span style={{ fontFamily: STATION_MONO, fontSize: 13, letterSpacing: "0.2em", color: C.accentText, animation: "stEntryFade .3s ease-out" }}>
              DOCKING
            </span>
            <span style={{ fontSize: 22, fontWeight: 700, color: C.text, lineHeight: 1.4, maxWidth: 520, animation: "stEntryFade .35s ease-out" }}>
              {room.name}
            </span>
            <span style={{ fontSize: 15, color: C.sub, animation: "stEntryFade .4s ease-out" }}>に入室します</span>
            <span aria-hidden="true" style={{ width: 220, height: 6, borderRadius: 3, background: C.line, overflow: "hidden", marginTop: 4 }}>
              <span style={{ display: "block", height: "100%", borderRadius: 3, background: room.color, animation: "stEntryDock .75s linear forwards" }} />
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function PlanetButton({
  room, x, y, size, selected, compact, onPick,
}: {
  room: StationRoom; x: number; y: number; size: number; selected: boolean; compact: boolean; onPick: (origin: EntryOrigin) => void;
}) {
  const teams = room.role === "lab" ? room.team_count : 0;
  const hasRing = teams >= 2;
  return (
    <button
      type="button"
      className="st-planet"
      onClick={(e) => {
        const orb = e.currentTarget.querySelector(".st-orb")?.getBoundingClientRect();
        onPick(orb ? { x: orb.left + orb.width / 2, y: orb.top + orb.height / 2, size: orb.width } : null);
      }}
      aria-label={`${room.name}（${room.member_count}人）を開く`}
      aria-pressed={selected}
      style={{
        position: "absolute", left: `${x}%`, top: `${y}%`, transform: "translate(-50%, -50%)",
        display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
        background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit",
      }}
    >
      <span style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: size + 40, height: size + 24 }}>
        {/* 惑星本体: 単色＋左上の光（グラデーションは使わない） */}
        <span
          className="st-orb"
          style={{
            position: "relative", width: size, height: size, borderRadius: "50%", background: room.color,
            opacity: room.is_member ? 1 : 0.55,
            boxShadow: selected
              ? `0 0 0 3px ${C.map}, 0 0 0 6px ${room.color}, 0 0 40px ${room.color}66`
              : `0 0 24px ${room.color}33`,
            overflow: "hidden",
          }}
        >
          <span
            aria-hidden="true"
            style={{ position: "absolute", left: "18%", top: "16%", width: "30%", height: "30%", borderRadius: "50%", background: "#FFFFFF40" }}
          />
          <span
            aria-hidden="true"
            style={{ position: "absolute", right: "-8%", bottom: "-8%", width: "55%", height: "55%", borderRadius: "50%", background: "#0B112433" }}
          />
        </span>
        {hasRing && (
          <span
            aria-hidden="true"
            style={{
              position: "absolute", left: "50%", top: "50%", width: Math.round(size * 1.55), height: Math.round(size * 0.42),
              border: `2px solid ${room.color}AA`, borderRadius: "50%", transform: "translate(-50%, -50%) rotate(-16deg)", pointerEvents: "none",
            }}
          />
        )}
        {/* チーム1つにつき衛星1つ */}
        {Array.from({ length: Math.min(teams, 5) }, (_, k) => {
          const a = ([-35, 145, 55, 235, 10][k] * Math.PI) / 180;
          const rr = size / 2 + 14;
          return (
            <span
              key={k}
              aria-hidden="true"
              style={{
                position: "absolute", left: `calc(50% + ${Math.round(Math.cos(a) * rr)}px - 5px)`, top: `calc(50% + ${Math.round(Math.sin(a) * rr)}px - 5px)`,
                width: 10, height: 10, borderRadius: "50%", background: "#E8ECF8", boxShadow: "0 0 8px #FFFFFF99",
              }}
            />
          );
        })}
      </span>
      <span
        style={{
          display: "flex", flexDirection: "column", alignItems: "center", gap: 2, borderRadius: 12, background: "rgba(7, 11, 24, 0.78)",
          padding: compact ? "4px 8px" : "5px 12px", maxWidth: compact ? 112 : undefined,
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {/* スマホ幅では長い部屋名が端で切れないよう折り返す */}
          <span
            style={{
              fontSize: compact ? 12 : 13, fontWeight: 700, color: C.text, lineHeight: 1.35, textAlign: "center",
              whiteSpace: compact ? "normal" : "nowrap", wordBreak: "break-all",
            }}
          >
            {room.name}
          </span>
          {room.unread_count > 0 && <UnreadBadge count={room.unread_count} />}
        </span>
        <span style={{ fontSize: 13, color: C.sub, whiteSpace: "nowrap" }}>{room.member_count}人</span>
      </span>
    </button>
  );
}

function EventPanel({
  event, roomName, busy, onBack, onToggle, onOpenChat,
}: {
  event: StationEvent; roomName: string; busy: boolean; onBack: () => void; onToggle: () => void; onOpenChat: () => void;
}) {
  const going = event.i_am_going;
  return (
    <div style={{ flexGrow: 1, padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
      <button type="button" onClick={onBack} style={{ ...ghostBtn, alignSelf: "flex-start" }}>← 部屋のチャットに戻る</button>
      <span style={{ color: C.accentText, fontSize: 14, letterSpacing: "0.1em" }}>着陸予定のイベント</span>
      <h1 style={{ margin: 0, fontSize: 22, lineHeight: 1.4 }}>{event.title}</h1>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, color: "#DCE3F5" }}>
        <span>日時：{formatEventWhen(event.start_at)}</span>
        {event.location && <span>場所：{event.location}</span>}
        <span>参加予定：{event.going_count}人</span>
        <span>部屋：{roomName}</span>
      </div>
      <button
        type="button"
        onClick={onToggle}
        disabled={busy}
        style={{
          minHeight: 48, borderRadius: 12, fontSize: 15, fontWeight: 700, fontFamily: "inherit", cursor: busy ? "default" : "pointer",
          ...(going
            ? { background: "transparent", color: C.accentText, border: `1px solid ${C.accent}` }
            : { background: C.accent, color: C.accentInk, border: "none" }),
          opacity: busy ? 0.6 : 1,
        }}
      >
        {going ? "参加をやめる" : "参加する"}
      </button>
      {going && (
        <div role="status" style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRadius: 12, background: C.doneBg, border: `1px solid ${C.doneLine}` }}>
          <span style={{ fontSize: 14, lineHeight: 1.7, color: C.done }}>参加予定に入れました。この予定のやりとりは「{roomName}」でできます。</span>
          <button
            type="button"
            onClick={onOpenChat}
            style={{ alignSelf: "flex-start", minHeight: 36, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.done}`, background: "transparent", color: C.done, fontSize: 14, fontFamily: "inherit", cursor: "pointer" }}
          >
            そのチャットを開く
          </button>
        </div>
      )}
    </div>
  );
}

function LogList({ title, color, items, variant }: { title: string; color: string; items: string[]; variant: "idea" | "done" }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: 14, color }}>{title}</h2>
      {items.length === 0 ? (
        <p style={{ margin: 0, fontSize: 14, color: C.muted }}>まだありません</p>
      ) : (
        items.map((text, i) => (
          <div
            key={i}
            style={{
              padding: "12px 14px", borderRadius: 12, fontSize: 14, lineHeight: 1.6,
              background: variant === "done" ? C.doneBg : C.cardSoft,
              border: `1px solid ${variant === "done" ? C.doneLine : "#2A3566"}`,
              whiteSpace: "pre-wrap", wordBreak: "break-word",
            }}
          >
            {stripSystemEmoji(text)}
          </div>
        ))
      )}
    </div>
  );
}

function Avatar({ name, url, color }: { name: string; url: string | null; color: string }) {
  const style: CSSProperties = {
    flex: "0 0 auto", width: 36, height: 36, borderRadius: "50%", background: C.cardSoft, border: `2px solid ${color}`,
    display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, overflow: "hidden",
  };
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" style={{ ...style, objectFit: "cover" }} />;
  }
  return <span style={style}>{initialOf(name)}</span>;
}

function UnreadBadge({ count }: { count: number }) {
  return (
    <span
      aria-label={`未読${count}件`}
      style={{ minWidth: 18, height: 18, padding: "0 5px", borderRadius: 999, background: C.accent, color: C.accentInk, fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

// 背景の月（単色＋クレーター。グラデーションは使わない）
function Moon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 200"
      style={{ position: "absolute", left: "66%", top: "56%", width: "78%", transform: "translate(-50%, -50%)", overflow: "visible", pointerEvents: "none" }}
    >
      <circle cx="100" cy="100" r="96" fill="#B9B8C2" fillOpacity="0.16" />
      <g fill="#8E8D9C" fillOpacity="0.14">
        <circle cx="128" cy="62" r="14" />
        <circle cx="96" cy="44" r="7" />
        <circle cx="150" cy="104" r="9" />
        <circle cx="112" cy="122" r="18" />
        <circle cx="70" cy="92" r="11" />
        <circle cx="138" cy="150" r="8" />
      </g>
    </svg>
  );
}

function Rocket() {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: "rotate(45deg)", flexShrink: 0 }}>
      <path d="M12 2c3 2.5 4.5 6 4.5 10.5L12 16l-4.5-3.5C7.5 8 9 4.5 12 2z" fill="#EEF2FF" stroke={C.accent} strokeWidth="1.2" />
      <circle cx="12" cy="9" r="1.8" fill={C.accent} />
      <path d="M9 15l-1.5 5L12 17.5 16.5 20 15 15" fill={C.accentText} />
    </svg>
  );
}

const ghostBtn: CSSProperties = {
  minHeight: 36, padding: "0 12px", borderRadius: 999, border: `1px solid ${C.lineStrong}`, background: "transparent",
  color: C.sub, fontSize: 14, fontFamily: "inherit", cursor: "pointer",
};

function pill(on: boolean): CSSProperties {
  return {
    minHeight: 34, padding: "0 14px", borderRadius: 999, border: "none", fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer",
    background: on ? C.accent : "transparent", color: on ? C.accentInk : C.muted,
  };
}

function tabStyle(on: boolean): CSSProperties {
  return {
    minHeight: 36, padding: "0 14px", borderRadius: 10, fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer",
    background: on ? "#1C2547" : "transparent", color: on ? C.text : C.muted, border: `1px solid ${on ? "#3A4680" : "transparent"}`,
  };
}

function tag(on: boolean, color: string): CSSProperties {
  return {
    minHeight: 28, padding: "0 10px", borderRadius: 999, fontSize: 13, fontFamily: "inherit", cursor: "pointer",
    background: on ? color : "transparent", color: on ? "#0B1020" : C.sub, border: `1px solid ${on ? color : "#2A3566"}`,
    fontWeight: on ? 700 : 400,
  };
}

function primaryBtn(disabled: boolean): CSSProperties {
  return {
    height: 44, padding: "0 18px", borderRadius: 12, border: "none", background: C.accent, color: C.accentInk,
    fontWeight: 700, fontSize: 14, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1,
    flexShrink: 0,
  };
}

// ラボの中にチームをつくる（つくった人がまず参加。惑星の成長に反映される）
function CreateTeamForm({ labChannelId, onCreated }: { labChannelId: string; onCreated: (slug: string) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={{ ...ghostBtn, alignSelf: "flex-start", marginTop: 4 }}>
        ＋ このラボにチームをつくる
      </button>
    );
  }

  async function submit() {
    const n = name.trim();
    if (busy || n.length < 2) return;
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("create_station_team", { p_lab_channel_id: labChannelId, p_name: n, p_description: "" });
    if (e || typeof data !== "string") {
      setError(`チームをつくれませんでした（${e?.message ?? "不明なエラー"}）`);
      setBusy(false);
      return;
    }
    onCreated(data);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
      <label htmlFor={`team-${labChannelId}`} style={{ fontSize: 13, color: C.sub }}>チームの名前（2〜30文字）</label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          id={`team-${labChannelId}`} className="st-input" value={name} maxLength={30} autoFocus placeholder="例：みえの宇宙食"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void submit(); }}
          style={{ flex: "1 1 160px", minWidth: 0, height: 40, borderRadius: 10, border: `1px solid ${C.lineStrong}`, background: "#111830", color: C.text, padding: "0 12px", fontSize: 14, fontFamily: "inherit" }}
        />
        <button type="button" onClick={() => void submit()} disabled={busy || name.trim().length < 2} style={primaryBtn(busy || name.trim().length < 2)}>
          {busy ? "つくっています…" : "つくる"}
        </button>
        <button type="button" onClick={() => setOpen(false)} style={ghostBtn}>やめる</button>
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.danger }}>{error}</p>}
    </div>
  );
}
