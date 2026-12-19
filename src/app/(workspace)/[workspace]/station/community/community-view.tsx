"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { displayNameOf, shortLabName, type StationPeopleData, type StationPerson } from "@/lib/station/people";
import { C, MEMBER_TYPES, memberTypeOf } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";
import { MemberTypeBadge, PersonAvatar, useGreet } from "../station-people-ui";

// 輪の半径（マップの幅に対する割合）と、1つの輪に並べられる人数・アイコンの大きさ
const RINGS = [
  { r: 0.25, capacity: 6, size: 46 },
  { r: 0.37, capacity: 10, size: 40 },
  { r: 0.48, capacity: 14, size: 34 },
] as const;

type Filter = "all" | "here" | (typeof MEMBER_TYPES)[number]["key"];

type Placed = { person: StationPerson; ring: number; angle: number };

// 近い順に内側の輪から並べる: ① いまビルにいる人 ② 興味のあるラボが同じ人 ③ それ以外。
// 輪がいっぱいなら外側へ。3つの輪に入りきらない人は一覧だけに出す。
function placePeople(me: StationPerson | null, people: StationPerson[]): { placed: Placed[]; overflow: StationPerson[] } {
  const myLabs = new Set(me?.passport?.lab_channel_ids ?? []);
  const rank = (p: StationPerson) =>
    p.checkin ? 0 : (p.passport?.lab_channel_ids ?? []).some((id) => myLabs.has(id)) ? 1 : 2;
  const others = people.filter((p) => p.user_id !== me?.user_id).sort((a, b) => rank(a) - rank(b));

  const buckets: StationPerson[][] = RINGS.map(() => []);
  const overflow: StationPerson[] = [];
  for (const p of others) {
    let ring = rank(p);
    while (ring < RINGS.length && buckets[ring].length >= RINGS[ring].capacity) ring++;
    if (ring >= RINGS.length) overflow.push(p);
    else buckets[ring].push(p);
  }
  const placed: Placed[] = [];
  buckets.forEach((list, ring) => {
    // 輪ごとに少しずつ回して、隣の輪の人と縦に重なりにくくする
    const offset = -90 + ring * 17;
    list.forEach((person, i) => placed.push({ person, ring, angle: offset + (360 / list.length) * i }));
  });
  return { placed, overflow };
}

export function CommunityView({ data, currentUserId }: { data: StationPeopleData; currentUserId: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const me = data.people.find((p) => p.user_id === currentUserId) ?? null;
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState(false);
  const [statusDraft, setStatusDraft] = useState(me?.passport?.status_message ?? "");
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const { greet, busyId, error: greetError } = useGreet(data.workspace.id, data.workspace.slug, currentUserId);

  const { placed, overflow } = useMemo(() => placePeople(me, data.people), [me, data.people]);
  const hereCount = data.people.filter((p) => p.checkin).length;
  const labById = useMemo(() => new Map(data.labs.map((l) => [l.channel_id, l])), [data.labs]);
  const selected = selectedId ? data.people.find((p) => p.user_id === selectedId) ?? null : null;

  const matches = (p: StationPerson) =>
    filter === "all" || (filter === "here" ? !!p.checkin : p.passport?.member_type === filter);

  // マップの幅に合わせてアイコンを縮める
  const mapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(Math.min(1.15, Math.max(0.7, entry.contentRect.width / 420))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  async function saveStatus() {
    if (statusBusy) return;
    setStatusBusy(true);
    setStatusError(null);
    const { error } = await supabase.rpc("set_station_status", { p_workspace_id: data.workspace.id, p_status: statusDraft });
    setStatusBusy(false);
    if (error) {
      setStatusError(`保存できませんでした（${error.message}）`);
      return;
    }
    setEditingStatus(false);
    router.refresh();
  }

  const chips: { key: Filter; label: string }[] = [
    { key: "all", label: "すべて" },
    { key: "here", label: "ビルにいる人" },
    ...MEMBER_TYPES.map((t) => ({ key: t.key, label: t.label })),
  ];

  const detail = selected && (
    <PersonDetail
      person={selected}
      isMe={selected.user_id === currentUserId}
      // キッズ会員とは DM できない（DB でも止めている）。キッズ本人もあいさつはできない
      canGreet={!selected.is_kid && !me?.is_kid}
      labNames={(selected.passport?.lab_channel_ids ?? []).map((id) => labById.get(id)).filter((l) => !!l).map((l) => shortLabName(l.name))}
      buildingName={data.station.building_name}
      greeting={busyId === selected.user_id}
      greetDisabled={busyId !== null}
      onGreet={() => greet(selected.user_id)}
      onClose={() => setSelectedId(null)}
      passportHref={`/${data.workspace.slug}/station/passport`}
      error={greetError}
    />
  );

  return (
    <StationFrame workspaceSlug={data.workspace.slug} workspaceName={data.workspace.name} isAdmin={data.is_admin}>
      <style>{`
        .cm-tile{transition:opacity .3s ease,transform .2s ease}
        .cm-tile:active{transform:translate(-50%,-50%) scale(.94)}
        @media (prefers-reduced-motion: reduce){.cm-tile{transition:none}}
      `}</style>
      <div className="p-4 sm:p-6" style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        {/* ---------- 左: 輪のマップ ---------- */}
        <section aria-label="コミュニティのマップ" style={{ flex: "1 1 420px", minWidth: 0, maxWidth: 640, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "stretch" }}>
            <Counter value={data.people.length} label="ステーションの会員" />
            <Counter value={hereCount} label="いまビルにいる人" dot={hereCount > 0} />
          </div>
          <div role="group" aria-label="絞り込み" className="st-noscrollbar" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
            {chips.map((c) => (
              <button key={c.key} type="button" aria-pressed={filter === c.key} onClick={() => setFilter(c.key)} style={chip(filter === c.key)}>
                {c.label}
              </button>
            ))}
          </div>

          <div
            ref={mapRef}
            style={{ position: "relative", width: "100%", aspectRatio: "1 / 1", borderRadius: 24, background: "#050814", border: `1px solid ${C.line}`, overflow: "hidden" }}
          >
            {/* 背景の輪（単色を重ねる。グラデーションは使わない） */}
            {[...RINGS].reverse().map((ring, i) => (
              <span
                key={ring.r}
                aria-hidden="true"
                style={{
                  position: "absolute", left: `${50 - ring.r * 100}%`, top: `${50 - ring.r * 100}%`, width: `${ring.r * 200}%`, height: `${ring.r * 200}%`,
                  borderRadius: "50%", boxSizing: "border-box", border: "1px solid rgba(127, 140, 200, 0.18)",
                  background: ["#090E22", "#0C1230", "#10173A"][i],
                }}
              />
            ))}

            {placed.map(({ person, ring, angle }) => {
              const a = (angle * Math.PI) / 180;
              const x = 50 + Math.cos(a) * RINGS[ring].r * 100;
              const y = 50 + Math.sin(a) * RINGS[ring].r * 100;
              const t = memberTypeOf(person.passport?.member_type);
              const status = person.passport?.status_message;
              const label = status || person.passport?.org || t?.label || "パスポート未発行";
              const size = Math.round(RINGS[ring].size * scale);
              return (
                <button
                  key={person.user_id}
                  type="button"
                  className="cm-tile"
                  onClick={() => setSelectedId(person.user_id)}
                  aria-label={`${displayNameOf(person)}${person.checkin ? "（ビルにいます）" : ""}`}
                  style={{
                    position: "absolute", left: `${x}%`, top: `${y}%`, transform: "translate(-50%, -50%)",
                    display: "flex", flexDirection: "column", alignItems: "center", gap: 3, background: "none", border: "none",
                    padding: 0, cursor: "pointer", fontFamily: "inherit", opacity: matches(person) ? 1 : 0.18,
                    zIndex: selectedId === person.user_id ? 3 : 1,
                  }}
                >
                  <span style={{ position: "relative" }}>
                    <PersonAvatar person={person} size={size} color={status ? C.accent : t?.color ?? C.lineBright} rounded="tile" glow={!!status} />
                    {person.checkin && <HereDot />}
                  </span>
                  <span
                    style={{
                      maxWidth: Math.round(92 * scale), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                      padding: "2px 7px", borderRadius: 6, fontSize: 12,
                      ...(status ? { background: C.accent, color: C.accentInk } : { background: C.lineStrong, color: "#DCE3F5" }),
                    }}
                  >
                    {label}
                  </span>
                </button>
              );
            })}

            {/* 中心: 自分 */}
            {me && (
              <div
                style={{
                  position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)", zIndex: 2,
                  display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
                }}
              >
                <button
                  type="button"
                  onClick={() => (me.passport ? setEditingStatus(true) : router.push(`/${data.workspace.slug}/station/passport`))}
                  style={{
                    maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "3px 10px",
                    borderRadius: 999, border: "none", background: C.accent, color: C.accentInk, fontSize: 12, fontFamily: "inherit", cursor: "pointer",
                  }}
                >
                  {me.passport ? me.passport.status_message || "ひとことを書く" : "パスポートをつくる"}
                </button>
                <button type="button" onClick={() => setSelectedId(me.user_id)} aria-label="あなた" style={{ background: "none", border: "none", padding: 0, cursor: "pointer" }}>
                  <PersonAvatar person={me} size={Math.round(72 * scale)} color={C.accent} rounded="tile" glow />
                </button>
                {me.checkin && (
                  <span style={{ display: "flex", alignItems: "center", gap: 6, padding: "3px 10px", borderRadius: 999, background: C.text, color: C.ink, fontSize: 12 }}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: C.here }} />
                    ビルにいます
                  </span>
                )}
              </div>
            )}
          </div>

          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7, color: C.faint }}>
            内側から「いまビルにいる人」「興味のあるラボが同じ人」「そのほかの会員」の順に並んでいます。オレンジの人は「いまのひとこと」を出しています。
          </p>

          {editingStatus && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16, borderRadius: 16, background: C.passport, border: `1px solid ${C.lineBright}` }}>
              <label htmlFor="cm-status" style={{ fontSize: 14, color: C.sub }}>いまのひとこと（40文字まで）</label>
              <input
                id="cm-status" className="st-input" value={statusDraft} maxLength={40} autoFocus placeholder="例：試食会の準備中！"
                onChange={(e) => setStatusDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) saveStatus(); }}
                style={{ height: 44, borderRadius: 12, border: `1px solid ${C.lineStrong}`, background: C.input, color: C.text, padding: "0 12px", fontSize: 15, fontFamily: "inherit" }}
              />
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" onClick={saveStatus} disabled={statusBusy} style={primarySmall(statusBusy)}>{statusBusy ? "保存しています…" : "保存する"}</button>
                <button type="button" onClick={() => { setEditingStatus(false); setStatusError(null); }} style={ghost}>やめる</button>
              </div>
              {statusError && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{statusError}</p>}
            </div>
          )}
        </section>

        {/* ---------- 右: 選んだ人 / 全員の一覧 ---------- */}
        <section aria-label="会員" style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="hidden lg:block">{detail}</div>
          <h2 style={{ margin: 0, fontSize: 15 }}>
            {filter === "all" ? "全員" : chips.find((c) => c.key === filter)?.label}（{data.people.filter(matches).length}人）
            {overflow.length > 0 && <span style={{ marginLeft: 8, fontSize: 13, color: C.faint }}>マップに入りきらない{overflow.length}人もここに出ています</span>}
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {data.people.filter(matches).map((p) => {
              const t = memberTypeOf(p.passport?.member_type);
              return (
                <button
                  key={p.user_id}
                  type="button"
                  onClick={() => setSelectedId(p.user_id)}
                  style={{
                    display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 12, textAlign: "left",
                    background: selectedId === p.user_id ? "#1C2547" : C.card, border: `1px solid ${selectedId === p.user_id ? C.lineBright : C.lineStrong}`,
                    color: C.text, fontFamily: "inherit", cursor: "pointer",
                  }}
                >
                  <span style={{ position: "relative" }}>
                    <PersonAvatar person={p} size={36} color={t?.color ?? C.lineBright} />
                    {p.checkin && <HereDot />}
                  </span>
                  <span style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 14 }}>
                      {displayNameOf(p)}
                      {p.user_id === currentUserId && <span style={{ color: C.muted, fontSize: 13 }}>（あなた）</span>}
                    </span>
                    <span style={{ fontSize: 13, color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {[t ? `${t.label}会員` : "パスポート未発行", p.passport?.org, p.checkin ? p.checkin.area ?? "ビルにいます" : null].filter(Boolean).join("・")}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* スマホ: 下から出るプロフィール */}
      {selected && (
        <div className="lg:hidden" style={{ position: "fixed", inset: 0, zIndex: 60 }}>
          <button type="button" aria-label="閉じる" onClick={() => setSelectedId(null)} style={{ position: "absolute", inset: 0, background: "rgba(2, 4, 12, 0.55)", border: "none", padding: 0 }} />
          {/* 下タブ（高さ 56px＋セーフエリア）の上に出す */}
          <div style={{ position: "absolute", left: 0, right: 0, bottom: "calc(56px + env(safe-area-inset-bottom))", maxHeight: "75%", overflowY: "auto" }}>
            {detail}
          </div>
        </div>
      )}
    </StationFrame>
  );
}

function PersonDetail({
  person,
  isMe,
  canGreet,
  labNames,
  buildingName,
  greeting,
  greetDisabled,
  onGreet,
  onClose,
  passportHref,
  error,
}: {
  person: StationPerson;
  isMe: boolean;
  canGreet: boolean;
  labNames: string[];
  buildingName: string;
  greeting: boolean;
  greetDisabled: boolean;
  onGreet: () => void;
  onClose: () => void;
  passportHref: string;
  error: string | null;
}) {
  const t = memberTypeOf(person.passport?.member_type);
  const pp = person.passport;
  return (
    <section
      aria-label="プロフィール"
      className="rounded-t-[26px] lg:rounded-[20px]"
      style={{ padding: "22px 20px 26px", background: C.passport, border: `1px solid ${C.lineBright}`, display: "flex", flexDirection: "column", gap: 14, color: C.text }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <PersonAvatar person={person} size={64} color={t?.color ?? C.lineBright} rounded="tile" />
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ fontSize: 18 }}>{displayNameOf(person)}</span>
          {pp?.org && <span style={{ fontSize: 13, color: C.sub }}>{pp.org}</span>}
          {pp ? <MemberTypeBadge type={pp.member_type} size="sm" /> : <span style={{ fontSize: 13, color: C.faint }}>パスポート未発行</span>}
        </div>
      </div>
      {pp?.status_message && (
        <div style={{ padding: "12px 14px", borderRadius: 14, background: C.accentSoft, border: `1px solid ${C.accent}`, fontSize: 14, lineHeight: 1.6, color: C.accentPale, overflowWrap: "anywhere" }}>
          {pp.status_message}
        </div>
      )}
      {person.checkin && (
        <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: C.sub }}>
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: C.here }} />
          いま{person.checkin.area ?? buildingName}にいます
        </span>
      )}
      {labNames.length > 0 && <span style={{ fontSize: 14, color: C.sub }}>興味のあるラボ：{labNames.join("・")}</span>}
      {pp?.skill && <span style={{ fontSize: 14, color: C.sub, overflowWrap: "anywhere" }}>得意なこと：{pp.skill}</span>}
      {pp?.dream && <span style={{ fontSize: 14, color: C.sub, lineHeight: 1.7, overflowWrap: "anywhere" }}>宇宙でやってみたいこと：{pp.dream}</span>}
      <div style={{ display: "flex", gap: 10 }}>
        {isMe ? (
          <Link href={passportHref} style={{ ...primaryBig(false), display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>
            パスポートを編集する
          </Link>
        ) : canGreet ? (
          <button type="button" onClick={onGreet} disabled={greetDisabled} style={primaryBig(greetDisabled)}>
            {greeting ? "開いています…" : "あいさつする"}
          </button>
        ) : (
          <span style={{ flex: "1 1 auto", alignSelf: "center", fontSize: 13, color: C.muted, lineHeight: 1.6 }}>キッズ会員とのやりとりは、ひろばやキッズの質問ポストでお願いします。</span>
        )}
        <button type="button" onClick={onClose} style={{ ...ghost, minHeight: 50, borderRadius: 14 }}>閉じる</button>
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}
    </section>
  );
}

function Counter({ value, label, dot = false }: { value: number; label: string; dot?: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", padding: "6px 14px", borderRadius: 14, background: "rgba(238, 242, 255, 0.06)", border: `1px solid ${C.lineStrong}` }}>
      <span style={{ fontSize: 22, lineHeight: 1.1, display: "flex", alignItems: "center", gap: 6 }}>
        {dot && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: C.here }} />}
        {value}
        <span style={{ fontSize: 13, color: C.muted }}>人</span>
      </span>
      <span style={{ fontSize: 12, color: C.muted }}>{label}</span>
    </div>
  );
}

function HereDot() {
  return (
    <span
      aria-hidden="true"
      style={{ position: "absolute", right: -2, bottom: -2, width: 12, height: 12, borderRadius: "50%", background: C.here, border: "2px solid #050814" }}
    />
  );
}

function chip(on: boolean): CSSProperties {
  return {
    flex: "0 0 auto", minHeight: 40, padding: "0 16px", borderRadius: 999, fontSize: 14, fontFamily: "inherit", cursor: "pointer",
    ...(on ? { background: C.text, color: C.ink, border: `1px solid ${C.text}` } : { background: "rgba(238, 242, 255, 0.06)", color: "#DCE3F5", border: `1px solid ${C.lineBright}` }),
  };
}

const ghost: CSSProperties = {
  minHeight: 40, padding: "0 18px", borderRadius: 999, border: `1px solid ${C.lineBright}`, background: "transparent",
  color: C.text, fontSize: 14, fontFamily: "inherit", cursor: "pointer",
};

function primarySmall(disabled: boolean): CSSProperties {
  return {
    minHeight: 40, padding: "0 18px", borderRadius: 999, border: "none", background: C.accent, color: C.accentInk,
    fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
  };
}

function primaryBig(disabled: boolean): CSSProperties {
  return {
    flex: "1 1 auto", minHeight: 50, borderRadius: 14, border: "none", background: C.accent, color: C.accentInk,
    fontSize: 15, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
  };
}
