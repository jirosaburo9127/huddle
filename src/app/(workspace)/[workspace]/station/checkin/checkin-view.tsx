"use client";

import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { displayNameOf, passportNo, type StationPeopleData } from "@/lib/station/people";
import { C, memberTypeOf } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";
import { PersonAvatar } from "../station-people-ui";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// 「12月19日（土）10:02」（日本時間）
function formatCheckinAt(iso: string): string {
  const jst = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  return `${jst.getUTCMonth() + 1}月${jst.getUTCDate()}日（${WEEKDAYS[jst.getUTCDay()]}）${String(jst.getUTCHours()).padStart(2, "0")}:${String(jst.getUTCMinutes()).padStart(2, "0")}`;
}

export function CheckinView({
  data,
  currentUserId,
  token,
}: {
  data: StationPeopleData;
  currentUserId: string;
  token: string | null;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const me = data.people.find((p) => p.user_id === currentUserId) ?? null;
  const here = data.people.filter((p) => p.checkin);
  const others = here.filter((p) => p.user_id !== currentUserId);
  const checkedIn = !!me?.checkin;

  const [area, setArea] = useState<string | null>(data.station.areas[0] ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const base = `/${data.workspace.slug}/station/checkin`;

  async function checkIn() {
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("station_check_in", { p_workspace_id: data.workspace.id, p_token: token, p_area: area });
    setBusy(false);
    if (e) {
      setError(e.message.includes("invalid checkin code") ? "このQRコードは使えません。入口のQRコードを読み取り直してください。" : `チェックインできませんでした（${e.message}）`);
      return;
    }
    // トークンを URL に残さない（履歴や共有で広まらないように）
    router.replace(base);
    router.refresh();
  }

  async function checkOut() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("station_check_out", { p_workspace_id: data.workspace.id });
    setBusy(false);
    if (e) {
      setError(`チェックアウトできませんでした（${e.message}）`);
      return;
    }
    router.refresh();
  }

  return (
    <StationFrame workspaceSlug={data.workspace.slug} workspaceName={data.workspace.name} isAdmin={data.is_admin}>
      <style>{`
        @keyframes ciScan{from{top:12%}to{top:84%}}
        .ci-line{animation:ciScan 2s ease-in-out infinite alternate}
        @media (prefers-reduced-motion: reduce){.ci-line{animation:none}}
      `}</style>
      <div style={{ width: "100%", maxWidth: 460, margin: "0 auto", padding: "28px 20px 40px", display: "flex", flexDirection: "column", gap: 20 }}>
        <h1 style={{ margin: 0, fontSize: 20 }}>{data.station.building_name}のチェックイン</h1>

        {checkedIn && me?.checkin ? (
          <>
            <div
              role="status"
              style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "22px 16px", borderRadius: 20, background: C.accentSoft, border: `1px solid ${C.accent}`, textAlign: "center" }}
            >
              <CheckIcon />
              <span style={{ fontSize: 19 }}>チェックインしています</span>
              <span style={{ fontSize: 14, color: C.accentPale }}>
                {formatCheckinAt(me.checkin.checked_in_at)}　{me.checkin.area ?? data.station.building_name}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 14, borderRadius: 16, background: C.passport, border: `1px solid ${C.lineBright}` }}>
              <PersonAvatar person={me} size={48} color={C.accent} />
              <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 15 }}>{displayNameOf(me)}</span>
                <span style={{ fontSize: 13, color: C.muted }}>
                  {me.passport ? `宇宙パスポート No. ${passportNo(me.passport.member_no)}` : (
                    <Link href={`/${data.workspace.slug}/station/passport`} style={{ color: C.accentText }}>宇宙パスポートをつくる</Link>
                  )}
                </span>
              </div>
            </div>
          </>
        ) : token ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>いまいる場所を選んで、チェックインしてください。</p>
            {data.station.areas.length > 0 && (
              <div role="group" aria-label="いまいる場所" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {data.station.areas.map((a) => (
                  <button key={a} type="button" aria-pressed={area === a} onClick={() => setArea(a)} style={chip(area === a)}>
                    {a}
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={checkIn} disabled={busy} style={primary(busy)}>
              {busy ? "チェックインしています…" : "チェックインする"}
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 22, alignItems: "center" }}>
            <p style={{ margin: 0, textAlign: "center", fontSize: 15, lineHeight: 1.8, color: C.sub }}>
              ビルの入口にあるQRコードを<br />スマホのカメラで読み取ってください
            </p>
            <ScanFrame />
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7, color: C.faint, textAlign: "center" }}>
              チェックインすると、コミュニティで「いまビルにいる人」として表示されます。帰るときはチェックアウトしてください。日付が変わると自動で外れます。
            </p>
          </div>
        )}

        {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 15 }}>いまビルにいる人（{here.length}人）</h2>
          {others.length === 0 && (
            <p style={{ margin: 0, fontSize: 14, color: C.faint }}>{checkedIn ? "ほかにはまだ誰もいません。" : "いまビルにいる人はいません。"}</p>
          )}
          {others.map((p) => {
            const t = memberTypeOf(p.passport?.member_type);
            return (
              <div key={p.user_id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 12, background: C.card, border: `1px solid ${C.lineStrong}` }}>
                <PersonAvatar person={p} size={36} color={t?.color ?? C.lineBright} />
                <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 14 }}>{displayNameOf(p)}</span>
                  <span style={{ fontSize: 13, color: C.muted }}>{p.checkin?.area ?? data.station.building_name}</span>
                </div>
              </div>
            );
          })}
        </div>

        {checkedIn && (
          <button type="button" onClick={checkOut} disabled={busy} style={outline(busy)}>
            {busy ? "チェックアウトしています…" : "チェックアウトする"}
          </button>
        )}

        {data.is_admin && (
          <Link href={`${base}/qr`} style={{ alignSelf: "center", fontSize: 14, color: C.accentText, textDecoration: "none" }}>
            運営向け：入口に貼るQRコードを表示する →
          </Link>
        )}
      </div>
    </StationFrame>
  );
}

// QRを読み取る枠（飾り。読み取りは端末のカメラで行う）
function ScanFrame() {
  const corner = (pos: CSSProperties, r: string): CSSProperties => ({
    position: "absolute", width: 44, height: 44, borderColor: C.accent, borderStyle: "solid", borderWidth: 0, borderRadius: r, ...pos,
  });
  return (
    <div aria-hidden="true" style={{ position: "relative", width: 240, height: 240, borderRadius: 24, background: C.map, border: `1px solid ${C.lineStrong}`, overflow: "hidden" }}>
      <span style={corner({ left: 20, top: 20, borderLeftWidth: 4, borderTopWidth: 4 }, "10px 0 0 0")} />
      <span style={corner({ right: 20, top: 20, borderRightWidth: 4, borderTopWidth: 4 }, "0 10px 0 0")} />
      <span style={corner({ left: 20, bottom: 20, borderLeftWidth: 4, borderBottomWidth: 4 }, "0 0 0 10px")} />
      <span style={corner({ right: 20, bottom: 20, borderRightWidth: 4, borderBottomWidth: 4 }, "0 0 10px 0")} />
      <svg viewBox="0 0 21 21" style={{ position: "absolute", left: 65, top: 65, width: 110, height: 110, opacity: 0.55 }}>
        <g fill={C.text}>
          <rect x="0" y="0" width="7" height="7" /><rect x="14" y="0" width="7" height="7" /><rect x="0" y="14" width="7" height="7" />
          <rect x="9" y="1" width="2" height="2" /><rect x="9" y="5" width="3" height="2" /><rect x="1" y="9" width="2" height="3" />
          <rect x="5" y="10" width="3" height="2" /><rect x="10" y="9" width="2" height="2" /><rect x="14" y="9" width="2" height="2" />
          <rect x="18" y="10" width="3" height="2" /><rect x="9" y="14" width="2" height="3" /><rect x="13" y="13" width="3" height="2" />
          <rect x="17" y="15" width="2" height="2" /><rect x="14" y="18" width="3" height="3" /><rect x="19" y="19" width="2" height="2" />
        </g>
        <g fill={C.map}><rect x="1.5" y="1.5" width="4" height="4" /><rect x="15.5" y="1.5" width="4" height="4" /><rect x="1.5" y="15.5" width="4" height="4" /></g>
        <g fill={C.text}><rect x="2.5" y="2.5" width="2" height="2" /><rect x="16.5" y="2.5" width="2" height="2" /><rect x="2.5" y="16.5" width="2" height="2" /></g>
      </svg>
      <span className="ci-line" style={{ position: "absolute", left: 24, right: 24, top: "48%", height: 2, background: C.accent, boxShadow: `0 0 12px ${C.accent}` }} />
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke={C.accentText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M7.5 12.5l3 3 6-6.5" />
    </svg>
  );
}

function chip(on: boolean): CSSProperties {
  return {
    minHeight: 40, padding: "0 16px", borderRadius: 999, fontSize: 14, fontFamily: "inherit", cursor: "pointer",
    ...(on ? { background: C.text, color: C.ink, border: `1px solid ${C.text}` } : { background: "transparent", color: C.sub, border: `1px solid ${C.lineStrong}` }),
  };
}

function primary(disabled: boolean): CSSProperties {
  return {
    width: "100%", minHeight: 52, borderRadius: 14, border: "none", background: C.accent, color: C.accentInk,
    fontSize: 16, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
  };
}

function outline(disabled: boolean): CSSProperties {
  return {
    width: "100%", minHeight: 48, borderRadius: 14, border: `1px solid ${C.lineStrong}`, background: "transparent",
    color: C.sub, fontSize: 15, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
  };
}
