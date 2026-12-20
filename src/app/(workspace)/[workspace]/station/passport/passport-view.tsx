"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  AVATAR_GEARS,
  AVATAR_SUITS,
  avatarOf,
  displayNameOf,
  passportNo,
  shortLabName,
  suggestMates,
  type AvatarGear,
  type StationPeopleData,
} from "@/lib/station/people";
import { C, MEMBER_TYPES, STATION_MONO, memberTypeOf, type MemberType } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";
import { MemberTypeBadge, PersonAvatar, useGreet } from "../station-people-ui";
import { AstroAvatar } from "../station-avatar";

const MAX = { org: 60, skill: 100, dream: 200, status: 40 } as const;

export function PassportView({ data, currentUserId }: { data: StationPeopleData; currentUserId: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const me = data.people.find((p) => p.user_id === currentUserId) ?? null;
  const passport = me?.passport ?? null;
  const issued = !!passport;

  const [org, setOrg] = useState(passport?.org ?? "");
  const [type, setType] = useState<MemberType>((memberTypeOf(passport?.member_type)?.key as MemberType) ?? "corp");
  const [skill, setSkill] = useState(passport?.skill ?? "");
  const [dream, setDream] = useState(passport?.dream ?? "");
  const [status, setStatus] = useState(passport?.status_message ?? "");
  const [labIds, setLabIds] = useState<string[]>(passport?.lab_channel_ids ?? []);
  const initialLook = avatarOf(me, currentUserId);
  const [suit, setSuit] = useState<string>(initialLook.suit);
  const [gear, setGear] = useState<AvatarGear>(initialLook.gear);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const { greet, busyId, error: greetError } = useGreet(data.workspace.id, data.workspace.slug, currentUserId);

  const name = me ? displayNameOf(me) : "あなた";
  const typeInfo = memberTypeOf(issued ? passport.member_type : type);
  const myLabs = data.labs.filter((l) => labIds.includes(l.channel_id));
  const labColor = new Map(data.labs.map((l) => [l.channel_id, l.color]));
  const mates = suggestMates(me, data.people, 3);

  const markDirty = () => setSavedMsg(null);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    const { error: e1 } = await supabase.rpc("save_station_passport", {
      p_workspace_id: data.workspace.id,
      p_org: org,
      p_member_type: type,
      p_skill: skill,
      p_dream: dream,
      p_lab_channel_ids: labIds,
    });
    if (e1) {
      setError(`保存できませんでした（${e1.message}）`);
      setSaving(false);
      return;
    }
    // アバターは発行したあとにだけ保存できる（発行と同時なら、発行の直後に保存する）
    if (!issued || passport.avatar_suit !== suit || passport.avatar_gear !== gear) {
      const { error: e3 } = await supabase.rpc("set_station_avatar", { p_workspace_id: data.workspace.id, p_suit: suit, p_gear: gear });
      if (e3) {
        setError(`アバターを保存できませんでした（${e3.message}）`);
        setSaving(false);
        return;
      }
    }
    if ((passport?.status_message ?? "") !== status) {
      const { error: e2 } = await supabase.rpc("set_station_status", { p_workspace_id: data.workspace.id, p_status: status });
      if (e2) {
        setError(`ひとことを保存できませんでした（${e2.message}）`);
        setSaving(false);
        return;
      }
    }
    setSaving(false);
    setSavedMsg(issued ? "保存しました" : "発行しました");
    router.refresh();
  }

  return (
    <StationFrame workspaceSlug={data.workspace.slug} workspaceName={data.workspace.name} isAdmin={data.is_admin}>
      <div className="p-5 sm:p-10" style={{ display: "flex", flexWrap: "wrap", gap: 40, alignItems: "flex-start" }}>
        {/* ---------- 左: 入力 ---------- */}
        <section aria-label="パスポートの登録" style={{ flex: "1 1 440px", minWidth: 0, display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ color: C.accentText, fontSize: 14, letterSpacing: "0.12em", fontFamily: STATION_MONO }}>SPACE PASSPORT</span>
            <h1 style={{ margin: 0, fontSize: 30, lineHeight: 1.3 }}>{issued ? "宇宙パスポート" : "宇宙パスポートをつくる"}</h1>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: C.sub }}>
              あなたのことを教えてください。入力した内容がそのままパスポートになり、ラボやチームの仲間探しに使われます。
              名前と写真は Huddle のプロフィールのものを使います。
            </p>
          </div>

          <Field label="所属" htmlFor="pp-org" count={org.length} max={MAX.org}>
            <input
              id="pp-org" className="st-input" value={org} maxLength={MAX.org} placeholder="会社名・学校名など"
              onChange={(e) => { setOrg(e.target.value); markDirty(); }} style={inputStyle}
            />
          </Field>

          <div role="group" aria-label="会員の種類" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={labelStyle}>会員の種類</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {MEMBER_TYPES.map((t) => {
                const on = (issued ? passport.member_type : type) === t.key;
                const disabled = issued || !t.selfSelectable;
                return (
                  <button
                    key={t.key} type="button" aria-pressed={on} disabled={disabled}
                    onClick={() => { setType(t.key); markDirty(); }}
                    style={{ ...choice(on, t.color), opacity: disabled && !on ? 0.4 : 1, cursor: disabled ? "default" : "pointer" }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
            <span style={{ fontSize: 13, color: C.faint, lineHeight: 1.6 }}>
              {issued ? "会員の種類を変えたいときは運営に伝えてください。" : "キッズ会員は運営が登録します。会員の種類は発行したあとは運営だけが変えられます。"}
            </span>
          </div>

          <Field label="得意なこと" htmlFor="pp-skill" count={skill.length} max={MAX.skill}>
            <input
              id="pp-skill" className="st-input" value={skill} maxLength={MAX.skill} placeholder="例：動画づくり、食品の加工、プログラミング"
              onChange={(e) => { setSkill(e.target.value); markDirty(); }} style={inputStyle}
            />
          </Field>

          <Field label="宇宙でやってみたいこと" htmlFor="pp-dream" count={dream.length} max={MAX.dream}>
            <textarea
              id="pp-dream" className="st-input" value={dream} maxLength={MAX.dream} rows={3} placeholder="例：三重の食材で宇宙食をつくりたい"
              onChange={(e) => { setDream(e.target.value); markDirty(); }}
              style={{ ...inputStyle, height: "auto", padding: "12px 14px", lineHeight: 1.6, resize: "vertical" }}
            />
          </Field>

          <div role="group" aria-label="興味のあるラボ" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={labelStyle}>興味のあるラボ（いくつでも）</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {data.labs.map((l) => {
                const on = labIds.includes(l.channel_id);
                return (
                  <button
                    key={l.channel_id} type="button" aria-pressed={on}
                    onClick={() => { setLabIds(on ? labIds.filter((x) => x !== l.channel_id) : [...labIds, l.channel_id]); markDirty(); }}
                    style={choice(on, l.color)}
                  >
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: on ? C.ink : l.color }} />
                    {shortLabName(l.name)}
                  </button>
                );
              })}
              {data.labs.length === 0 && <span style={{ fontSize: 14, color: C.faint }}>まだラボがありません</span>}
            </div>
          </div>

          <div role="group" aria-label="アバター" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <span style={labelStyle}>アバター（ラボの部屋や会話で、あなたの代わりに出ます）</span>
            <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
              <AstroAvatar look={{ suit, gear, code: initialLook.code }} size={72} />
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {AVATAR_SUITS.map((c, i) => (
                    <button
                      key={c} type="button" aria-pressed={suit === c} aria-label={`宇宙服の色 ${i + 1}`}
                      onClick={() => { setSuit(c); markDirty(); }}
                      style={{
                        width: 40, height: 40, borderRadius: "50%", background: c, cursor: "pointer",
                        border: suit === c ? `3px solid ${C.text}` : `3px solid transparent`, boxShadow: suit === c ? `0 0 0 2px ${c}` : "none",
                      }}
                    />
                  ))}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {AVATAR_GEARS.map((g) => (
                    <button key={g.key} type="button" aria-pressed={gear === g.key} onClick={() => { setGear(g.key); markDirty(); }} style={choice(gear === g.key, C.accent)}>
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <span style={{ fontSize: 13, color: C.faint, lineHeight: 1.6 }}>胸の番号は会員番号です。</span>
          </div>

          <Field label="いまのひとこと（コミュニティに表示されます）" htmlFor="pp-status" count={status.length} max={MAX.status}>
            <input
              id="pp-status" className="st-input" value={status} maxLength={MAX.status} placeholder="例：試作仲間募集中！"
              onChange={(e) => { setStatus(e.target.value); markDirty(); }} style={inputStyle}
            />
          </Field>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 }}>
            <button type="button" onClick={save} disabled={saving} style={primary(saving)}>
              {saving ? "保存しています…" : issued ? "パスポートを更新する" : "パスポートを発行する"}
            </button>
            {savedMsg && !error && <span role="status" style={{ fontSize: 14, color: C.done }}>{savedMsg}</span>}
          </div>
          {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}
        </section>

        {/* ---------- 右: できあがるパスポート ---------- */}
        <section aria-label="パスポート" style={{ flex: "1 1 480px", minWidth: 0, display: "flex", flexDirection: "column", gap: 24 }}>
          <div
            style={{
              position: "relative", borderRadius: 24, background: C.passport, border: `1px solid ${C.lineBright}`,
              padding: 28, display: "flex", flexDirection: "column", gap: 22, overflow: "hidden",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ color: C.accentText, fontSize: 13, letterSpacing: "0.16em", fontFamily: STATION_MONO }}>{data.station.title}</span>
                <span style={{ fontSize: 22 }}>宇宙パスポート</span>
              </div>
              <span style={{ fontSize: 14, color: C.muted, fontFamily: STATION_MONO }}>{issued ? `No. ${passportNo(passport.member_no)}` : "No. ――――"}</span>
            </div>
            <div style={{ display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap" }}>
              <AstroAvatar look={{ suit, gear, code: initialLook.code }} size={90} title="あなたのアバター" />
              <div style={{ flex: "1 1 220px", minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 26, lineHeight: 1.3, overflowWrap: "anywhere" }}>{name}</span>
                <span style={{ fontSize: 14, color: C.sub, overflowWrap: "anywhere" }}>{org.trim() || "所属"}</span>
                {typeInfo && <MemberTypeBadge type={typeInfo.key} />}
              </div>
            </div>
            <div
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16, paddingTop: 18, borderTop: `1px dashed ${C.lineBright}` }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ fontSize: 13, color: C.muted }}>得意なこと</span>
                <span style={{ fontSize: 15, lineHeight: 1.6, overflowWrap: "anywhere" }}>{skill.trim() || "―"}</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 13, color: C.muted }}>興味のあるラボ</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {myLabs.length ? (
                    myLabs.map((l) => (
                      <span key={l.channel_id} style={{ padding: "3px 10px", borderRadius: 999, fontSize: 13, color: C.ink, background: l.color }}>
                        {shortLabName(l.name)}
                      </span>
                    ))
                  ) : (
                    <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 13, color: C.text, background: C.lineBright }}>まだ選んでいません</span>
                  )}
                </div>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontSize: 13, color: C.muted }}>宇宙でやってみたいこと</span>
              <span style={{ fontSize: 16, lineHeight: 1.7, overflowWrap: "anywhere" }}>{dream.trim() || "ここに、宇宙でやってみたいことが入ります"}</span>
            </div>
            {issued && (
              <span
                aria-label="発行済み"
                style={{
                  position: "absolute", right: 28, bottom: 26, transform: "rotate(-12deg)", padding: "6px 16px",
                  border: `3px solid ${C.accent}`, borderRadius: 12, color: C.accent, fontSize: 20, letterSpacing: "0.1em", pointerEvents: "none",
                }}
              >
                発行済み
              </span>
            )}
          </div>

          {issued && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>あなたに合いそうな仲間</h2>
              {mates.length === 0 && (
                <p style={{ margin: 0, fontSize: 14, color: C.faint, lineHeight: 1.7 }}>
                  興味のあるラボが同じ人がパスポートをつくると、ここに出てきます。
                </p>
              )}
              {mates.map((p) => {
                const shared = (p.passport?.lab_channel_ids ?? []).find((id) => labIds.includes(id));
                const why = p.passport?.dream || p.passport?.skill || "同じラボに興味があります";
                return (
                  <div
                    key={p.user_id}
                    style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "14px 16px", borderRadius: 14, background: C.card, border: `1px solid ${C.lineStrong}` }}
                  >
                    <PersonAvatar person={p} size={42} color={(shared && labColor.get(shared)) || C.lineBright} />
                    <div style={{ flex: "1 1 200px", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 15 }}>
                        {displayNameOf(p)}
                        {p.passport?.org && <span style={{ color: C.muted, fontSize: 14 }}>　{p.passport.org}</span>}
                      </span>
                      <span style={{ fontSize: 14, color: C.sub, overflowWrap: "anywhere" }}>{why}</span>
                    </div>
                    <button type="button" onClick={() => greet(p.user_id)} disabled={busyId !== null} style={ghost}>
                      {busyId === p.user_id ? "開いています…" : "あいさつする"}
                    </button>
                  </div>
                );
              })}
              {greetError && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{greetError}</p>}
            </div>
          )}
        </section>
      </div>
    </StationFrame>
  );
}

function Field({ label, htmlFor, count, max, children }: { label: string; htmlFor: string; count: number; max: number; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <label htmlFor={htmlFor} style={labelStyle}>{label}</label>
        <span style={{ fontSize: 12, color: count >= max ? C.accentText : C.faint }}>{count}/{max}</span>
      </div>
      {children}
    </div>
  );
}

const labelStyle: CSSProperties = { fontSize: 14, color: C.sub };

const inputStyle: CSSProperties = {
  height: 46, boxSizing: "border-box", borderRadius: 12, border: `1px solid ${C.lineStrong}`, background: C.input,
  color: C.text, padding: "0 14px", fontSize: 15, fontFamily: "inherit", width: "100%",
};

const ghost: CSSProperties = {
  minHeight: 40, padding: "0 16px", borderRadius: 999, border: `1px solid ${C.lineStrong}`, background: "transparent",
  color: C.text, fontSize: 14, fontFamily: "inherit", cursor: "pointer",
};

function choice(on: boolean, color: string): CSSProperties {
  return {
    display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 16px", borderRadius: 999, fontSize: 14,
    fontFamily: "inherit", cursor: "pointer",
    ...(on ? { background: color, color: C.ink, border: `1px solid ${color}` } : { background: "transparent", color: C.sub, border: `1px solid ${C.lineStrong}` }),
  };
}

function primary(disabled: boolean): CSSProperties {
  return {
    minHeight: 50, padding: "0 28px", borderRadius: 14, border: "none", background: C.accent, color: C.accentInk,
    fontSize: 16, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
  };
}
