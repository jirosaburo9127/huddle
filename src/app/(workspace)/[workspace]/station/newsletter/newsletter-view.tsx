"use client";

import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { C, STATION_MONO, memberTypeOf } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";

export type Newsletter = {
  id: string;
  issue_no: number;
  period_start: string;
  period_end: string;
  highlight: string | null;
  status: "draft" | "sent";
  sent_at: string | null;
  body: {
    decisions: { room: string; color: string; text: string }[];
    teams: { name: string; lab: string | null }[];
    launched: { theme: string }[];
    events: { title: string; start_at: string }[];
    near_launch: { theme: string; left: number }[];
    new_members: string[];
  };
};

function md(dateStr: string): string {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${m}月${d}日`;
}

// 「12/21（土）19:00」（日本時間）
function eventWhen(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 3600000);
  const w = ["日", "月", "火", "水", "木", "金", "土"][d.getUTCDay()];
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${w}）${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export function NewsletterView({
  workspace,
  isAdmin,
  issues,
}: {
  workspace: { id: string; slug: string; name: string };
  isAdmin: boolean;
  issues: Newsletter[];
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [selectedId, setSelectedId] = useState<string | null>(issues[0]?.id ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = issues.find((i) => i.id === selectedId) ?? issues[0] ?? null;
  const [draftText, setDraftText] = useState<Record<string, string>>({});

  async function createDraft() {
    if (busy) return;
    setBusy("create");
    setError(null);
    // Edge Function が下書きをつくり、AI に「今週のハイライト」を書かせる
    const { data, error: e } = await supabase.functions.invoke("station-newsletter", { body: { workspace_id: workspace.id } });
    setBusy(null);
    if (e || (data && (data as { ok?: boolean }).ok === false)) {
      setError(`下書きをつくれませんでした（${e?.message ?? (data as { error?: string }).error ?? "不明なエラー"}）`);
      return;
    }
    const id = (data as { newsletter_id?: string } | null)?.newsletter_id;
    if (id) setSelectedId(id);
    router.refresh();
  }

  async function saveHighlight(n: Newsletter) {
    const text = draftText[n.id];
    if (text === undefined || busy) return;
    setBusy(`save-${n.id}`);
    setError(null);
    const { error: e } = await supabase.rpc("set_station_newsletter_highlight", { p_id: n.id, p_highlight: text });
    setBusy(null);
    if (e) {
      setError(`ハイライトを保存できませんでした（${e.message}）`);
      return;
    }
    setDraftText((d) => {
      const next = { ...d };
      delete next[n.id];
      return next;
    });
    router.refresh();
  }

  async function send(n: Newsletter) {
    if (busy) return;
    if (draftText[n.id] !== undefined) {
      setError("ハイライトの変更を先に保存してください。");
      return;
    }
    setBusy(`send-${n.id}`);
    setError(null);
    const { error: e } = await supabase.rpc("send_station_newsletter", { p_id: n.id });
    setBusy(null);
    if (e) {
      setError(`配信できませんでした（${e.message}）`);
      return;
    }
    router.refresh();
  }

  return (
    <StationFrame workspaceSlug={workspace.slug} workspaceName={workspace.name} isAdmin={isAdmin}>
      <div className="p-5 sm:p-10" style={{ display: "flex", flexWrap: "wrap", gap: 28, alignItems: "flex-start", maxWidth: 1200, width: "100%", boxSizing: "border-box", margin: "0 auto" }}>
        {/* ---------- 号の一覧 ---------- */}
        <aside style={{ flex: "1 1 240px", maxWidth: 320, display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 22 }}>ステーション通信</h1>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: C.sub }}>
            毎週金曜に、その週の決定事項・誕生したチーム・次のイベントをまとめて、ひろばに届けます。
          </p>
          {isAdmin && (
            <button type="button" onClick={createDraft} disabled={busy !== null} style={outline(busy !== null)}>
              {busy === "create" ? "つくっています…（AI がまとめ中）" : "今週の通信をつくる"}
            </button>
          )}
          {issues.length === 0 && <p style={{ margin: 0, fontSize: 14, color: C.faint }}>まだ配信された号はありません。</p>}
          {issues.map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => setSelectedId(i.id)}
              style={{
                display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "10px 12px", borderRadius: 12, textAlign: "left",
                background: selected?.id === i.id ? "#1C2547" : C.card, border: `1px solid ${selected?.id === i.id ? C.lineBright : C.lineStrong}`,
                color: C.text, fontFamily: "inherit", fontSize: 14, cursor: "pointer",
              }}
            >
              <span>第{i.issue_no}号　{md(i.period_start)}〜</span>
              {i.status === "draft" && <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 12, background: C.idea, color: C.ink }}>下書き</span>}
            </button>
          ))}
        </aside>

        {/* ---------- 選んだ号 ---------- */}
        <section style={{ flex: "999 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}
          {selected && selected.status === "draft" && (
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "14px 18px", borderRadius: 14, background: C.doneBg, border: `1px solid ${C.doneLine}` }}>
              <span style={{ flex: "1 1 300px", fontSize: 14, lineHeight: 1.7, color: C.done }}>
                今週の「決定事項」「チーム誕生」「イベント」から自動でまとめた下書きです。ハイライトは AI が書いています。内容を確認してから配信してください（ひろばに投稿されます）。
              </span>
              <button type="button" onClick={() => send(selected)} disabled={busy !== null} style={sendBtn(busy !== null)}>
                {busy === `send-${selected.id}` ? "配信しています…" : "確認して配信する"}
              </button>
            </div>
          )}
          {selected ? (
            <article style={{ borderRadius: 24, background: C.map, border: `1px solid ${C.lineStrong}`, overflow: "hidden", display: "flex", flexDirection: "column" }}>
              <div style={{ padding: "32px 32px 26px", borderBottom: `1px solid ${C.line}`, display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={{ color: C.accentText, fontSize: 14, letterSpacing: "0.12em", fontFamily: STATION_MONO }}>STATION NEWS / No.{selected.issue_no}</span>
                <h2 style={{ margin: 0, fontSize: 28 }}>ステーション通信 第{selected.issue_no}号</h2>
                <span style={{ fontSize: 14, color: C.sub }}>{md(selected.period_start)}〜{md(selected.period_end)}のまとめ</span>
              </div>
              <div style={{ padding: "26px 32px 32px", display: "flex", flexDirection: "column", gap: 28 }}>
                <Block title="今週のハイライト">
                  {selected.status === "draft" && isAdmin ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <textarea
                        className="st-input" rows={4} maxLength={400} aria-label="今週のハイライト"
                        value={draftText[selected.id] ?? selected.highlight ?? ""}
                        placeholder="AI が書けなかったときは、ここに書いてください"
                        onChange={(e) => setDraftText((d) => ({ ...d, [selected.id]: e.target.value }))}
                        style={{ boxSizing: "border-box", borderRadius: 12, border: `1px solid ${C.lineStrong}`, background: C.input, color: C.text, padding: "12px 14px", fontSize: 15, lineHeight: 1.8, fontFamily: "inherit", resize: "vertical" }}
                      />
                      {draftText[selected.id] !== undefined && (
                        <button type="button" onClick={() => saveHighlight(selected)} disabled={busy !== null} style={{ ...outline(busy !== null), alignSelf: "flex-start" }}>
                          {busy === `save-${selected.id}` ? "保存しています…" : "ハイライトを保存する"}
                        </button>
                      )}
                    </div>
                  ) : (
                    <p style={{ margin: 0, fontSize: 15, lineHeight: 1.9, color: "#DCE3F5" }}>{selected.highlight || "（ハイライトはありません）"}</p>
                  )}
                </Block>

                <Block title="今週の決定事項">
                  {selected.body.decisions.length === 0 ? <Empty /> : selected.body.decisions.map((d, k) => (
                    <div key={k} style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap", padding: "12px 14px", borderRadius: 12, background: C.card, border: `1px solid ${C.line}` }}>
                      <span style={{ flex: "0 0 auto", width: 10, height: 10, borderRadius: "50%", background: d.color }} />
                      <span style={{ fontSize: 13, color: C.muted, minWidth: 120 }}>{d.room}</span>
                      <span style={{ flex: "1 1 300px", fontSize: 14, lineHeight: 1.6, overflowWrap: "anywhere" }}>{d.text}</span>
                    </div>
                  ))}
                </Block>

                {(selected.body.launched.length > 0 || selected.body.teams.length > 0) && (
                  <Block title="誕生したラボとチーム">
                    {selected.body.launched.map((l, k) => <span key={`l${k}`} style={{ fontSize: 14 }}>ラボ｜{l.theme} が打ち上げに成功</span>)}
                    {selected.body.teams.map((t, k) => <span key={`t${k}`} style={{ fontSize: 14 }}>{t.name}{t.lab ? `（${t.lab}）` : ""}</span>)}
                  </Block>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: 14 }}>
                  <div style={card}>
                    <h3 style={cardTitle}>次のイベント</h3>
                    {selected.body.events.length === 0 ? <Empty /> : selected.body.events.map((e, k) => <span key={k} style={{ fontSize: 14 }}>{eventWhen(e.start_at)} {e.title}</span>)}
                    <Link href={`/${workspace.slug}/station`} style={link}>ステーションで参加する →</Link>
                  </div>
                  <div style={card}>
                    <h3 style={cardTitle}>打ち上げ間近のラボ</h3>
                    {selected.body.near_launch.length === 0 ? <Empty /> : selected.body.near_launch.map((n, k) => <span key={k} style={{ fontSize: 14 }}>{n.theme}　あと{n.left}人</span>)}
                    <Link href={`/${workspace.slug}/station/launch`} style={link}>賛同しに行く →</Link>
                  </div>
                </div>

                <Block title="新しい仲間">
                  <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: C.sub }}>
                    {selected.body.new_members.length > 0 ? `今週は${selected.body.new_members.length}人がパスポートを発行しました。ひろばで声をかけてみてください。` : "今週パスポートを発行した人はいません。"}
                  </p>
                  {selected.body.new_members.length > 0 && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {selected.body.new_members.map((t, k) => {
                        const mt = memberTypeOf(t);
                        return <span key={k} style={{ padding: "4px 12px", borderRadius: 999, fontSize: 13, color: C.ink, background: mt?.color ?? C.lineBright }}>{mt?.label ?? "会員"}会員</span>;
                      })}
                    </div>
                  )}
                </Block>
              </div>
            </article>
          ) : (
            <p style={{ margin: 0, fontSize: 14, color: C.faint }}>表示する号がありません。</p>
          )}
        </section>
      </div>
    </StationFrame>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h3 style={{ margin: 0, fontSize: 18, color: C.accentText }}>{title}</h3>
      {children}
    </section>
  );
}

function Empty() {
  return <span style={{ fontSize: 14, color: C.faint }}>今週はありません</span>;
}

const card: CSSProperties = { display: "flex", flexDirection: "column", gap: 8, padding: 16, borderRadius: 16, background: C.card, border: `1px solid ${C.line}` };
const cardTitle: CSSProperties = { margin: 0, fontSize: 16, color: C.accentText };
const link: CSSProperties = { fontSize: 14, color: C.accentText, textDecoration: "none" };

function outline(disabled: boolean): CSSProperties {
  return {
    minHeight: 42, padding: "0 16px", borderRadius: 999, border: `1px solid ${C.accent}`, background: "transparent", color: C.accentText,
    fontSize: 14, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
  };
}

function sendBtn(disabled: boolean): CSSProperties {
  return {
    minHeight: 40, padding: "0 16px", borderRadius: 999, border: "none", background: C.done, color: C.ink,
    fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
  };
}
