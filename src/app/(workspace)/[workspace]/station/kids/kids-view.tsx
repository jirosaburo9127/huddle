"use client";

import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { C } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";

export type KidsBoard = {
  workspace: { id: string; slug: string; name: string };
  is_kid: boolean;
  is_admin: boolean;
  stamps: number;
  read_ids: string[];
  questions: {
    id: string;
    mine: boolean;
    grade_label: string | null;
    question: string;
    status: "pending" | "approved" | "rejected";
    answer: string | null;
    answered_by: string | null;
    answer_pending: boolean;
    answered_by_me: boolean;
  }[];
};

const STAMP_GOAL = 8;
const KID_YELLOW = "#FFD27A";

export function KidsView({ board }: { board: KidsBoard }) {
  return (
    <StationFrame workspaceSlug={board.workspace.slug} workspaceName={board.workspace.name} isAdmin={board.is_admin}>
      {board.is_kid ? <KidMode board={board} /> : <AdultMode board={board} />}
    </StationFrame>
  );
}

// ---------- キッズ: たんけんモード ----------
function KidMode({ board }: { board: KidsBoard }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [draft, setDraft] = useState("");
  const [grade, setGrade] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = new Set(board.read_ids);
  const stamps = Math.min(STAMP_GOAL, board.stamps);

  async function post() {
    const q = draft.trim();
    if (busy || q.length < 2) return;
    setBusy("post");
    setError(null);
    const { error: e } = await supabase.rpc("ask_kids_question", { p_workspace_id: board.workspace.id, p_question: q, p_grade_label: grade });
    setBusy(null);
    if (e) {
      setError(e.message.includes("too many") ? "きょうはもう5こしつもんしたよ。またあしたね。" : "うまくおくれなかったよ。もういちどためしてね。");
      return;
    }
    setDraft("");
    router.refresh();
  }

  async function collect(id: string) {
    if (busy) return;
    setBusy(id);
    setError(null);
    const { error: e } = await supabase.rpc("collect_kids_read_stamp", { p_id: id });
    setBusy(null);
    if (e) {
      setError("スタンプをもらえなかったよ。もういちどためしてね。");
      return;
    }
    router.refresh();
  }

  return (
    <div style={{ width: "100%", maxWidth: 480, margin: "0 auto", padding: "20px 20px 40px", display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ fontSize: 20, fontWeight: 700 }}>キッズたんけんモード</span>
        <span style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 999, background: C.doneBg, color: C.done, fontSize: 13 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={C.done} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
          スタッフがみまもっています
        </span>
      </div>

      <section aria-label="スタンプカード" style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16, borderRadius: 18, background: C.passport, border: `1px solid ${C.lineBright}` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={{ fontSize: 16 }}>スタンプカード</span>
          <span style={{ fontSize: 14, color: KID_YELLOW }}>{stamps} / {STAMP_GOAL}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
          {Array.from({ length: STAMP_GOAL }, (_, k) => (
            <span
              key={k}
              aria-label={k < stamps ? "スタンプあり" : "スタンプなし"}
              style={{
                aspectRatio: "1", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box",
                ...(k < stamps ? { background: KID_YELLOW } : { border: `2px dashed ${C.lineBright}` }),
              }}
            >
              {k < stamps && <StarIcon />}
            </span>
          ))}
        </div>
        <span style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
          {stamps >= STAMP_GOAL ? "おめでとう！「うちゅうたんけん隊」だよ。スタッフにみせてね。" : "しつもんをだす・こたえをよむ・ビルにチェックインするとたまるよ。8こで「うちゅうたんけん隊」！"}
        </span>
      </section>

      <section aria-label="しつもんポスト" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label htmlFor="kd-q" style={{ fontSize: 16 }}>しつもんポスト</label>
        <span style={{ fontSize: 13, lineHeight: 1.7, color: C.muted }}>うちゅうについて、ききたいことを書いてね。おとなの会員さんがこたえてくれるよ。</span>
        <textarea
          id="kd-q" className="st-input" rows={3} maxLength={200} value={draft} placeholder="れい：うちゅうひこうしは、なにをたべているの？"
          onChange={(e) => setDraft(e.target.value)}
          style={{ boxSizing: "border-box", borderRadius: 14, border: `1px solid ${C.lineStrong}`, background: C.input, color: C.text, padding: "12px 14px", fontSize: 16, lineHeight: 1.6, fontFamily: "inherit", resize: "none" }}
        />
        <input
          className="st-input" value={grade} maxLength={20} placeholder="なんねんせい？（れい：しょうがく3ねんせい）" aria-label="なんねんせい"
          onChange={(e) => setGrade(e.target.value)}
          style={{ height: 44, boxSizing: "border-box", borderRadius: 12, border: `1px solid ${C.lineStrong}`, background: C.input, color: C.text, padding: "0 14px", fontSize: 15, fontFamily: "inherit" }}
        />
        <button type="button" onClick={post} disabled={busy !== null || draft.trim().length < 2} style={kidBtn(busy !== null || draft.trim().length < 2)}>
          {busy === "post" ? "おくっています…" : "ポストにいれる"}
        </button>
        {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}
      </section>

      <section aria-label="しつもんとこたえ" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span style={{ fontSize: 16 }}>みんなのしつもん</span>
        {board.questions.length === 0 && <span style={{ fontSize: 14, color: C.faint }}>まだしつもんはないよ。さいしょのしつもんをしてみよう！</span>}
        {board.questions.map((q) => {
          const isRead = read.has(q.id);
          return (
            <article key={q.id} style={{ display: "flex", flexDirection: "column", gap: 8, padding: 14, borderRadius: 16, background: C.card, border: `1px solid ${C.lineStrong}` }}>
              <span style={{ fontSize: 13, color: KID_YELLOW }}>{q.mine ? "あなた" : q.grade_label || "キッズ会員"}</span>
              <span style={{ fontSize: 16, lineHeight: 1.6, overflowWrap: "anywhere" }}>{q.question}</span>
              {q.answer ? (
                <>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "10px 12px", borderRadius: 12, background: C.cardSoft }}>
                    <span style={{ fontSize: 13, color: C.done }}>こたえてくれた人：{q.answered_by}</span>
                    <span style={{ fontSize: 15, lineHeight: 1.7, color: "#DCE3F5", overflowWrap: "anywhere" }}>{q.answer}</span>
                  </div>
                  <button type="button" onClick={() => collect(q.id)} disabled={isRead || busy !== null} style={readBtn(isRead)}>
                    {isRead ? "スタンプをもらったよ！" : busy === q.id ? "おくっています…" : "よんだよ（スタンプをもらう）"}
                  </button>
                </>
              ) : (
                <span style={{ fontSize: 14, color: C.muted }}>
                  {q.mine && q.status === "pending" ? "スタッフがかくにんしているよ。かくにんがおわると、みんなに見えるよ。" : "こたえをまっているよ。スタッフがかくにんしてからとどくよ。"}
                </span>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}

// ---------- 大人: キッズのしつもんにこたえる ----------
function AdultMode({ board }: { board: KidsBoard }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const waiting = board.questions.filter((q) => !q.answer);
  const answered = board.questions.filter((q) => q.answer);

  async function answer(id: string) {
    const a = (drafts[id] ?? "").trim();
    if (busy || a.length < 2) return;
    setBusy(id);
    setError(null);
    const { error: e } = await supabase.rpc("answer_kids_question", { p_id: id, p_answer: a });
    setBusy(null);
    if (e) {
      setError(`こたえを送れませんでした（${e.message}）`);
      return;
    }
    setDrafts((d) => ({ ...d, [id]: "" }));
    router.refresh();
  }

  return (
    <div className="p-5 sm:p-10" style={{ width: "100%", maxWidth: 860, margin: "0 auto", display: "flex", flexDirection: "column", gap: 24, boxSizing: "border-box" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: 26 }}>キッズのしつもんにこたえる</h1>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>
          子どもたちが「しつもんポスト」に入れた宇宙の質問です（スタッフが確認したものだけが並びます）。
          答えはスタッフが確認してから子どもに届きます。ひらがな多めで、短く、やさしく書いてください。
        </p>
        {board.is_admin && (
          <Link href={`/${board.workspace.slug}/station/admin#kids`} style={{ fontSize: 14, color: C.accentText, textDecoration: "none" }}>
            運営向け：質問と答えの確認（見まもり）はこちら →
          </Link>
        )}
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}

      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>こたえを待っている質問（{waiting.length}）</h2>
        {waiting.length === 0 && <p style={{ margin: 0, fontSize: 14, color: C.faint }}>いまはありません。</p>}
        {waiting.map((q) => (
          <article key={q.id} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16, borderRadius: 16, background: C.card, border: `1px solid ${C.lineStrong}` }}>
            <span style={{ fontSize: 13, color: KID_YELLOW }}>{q.grade_label || "キッズ会員"}</span>
            <span style={{ fontSize: 16, lineHeight: 1.6, overflowWrap: "anywhere" }}>{q.question}</span>
            {q.answer_pending ? (
              <span style={{ fontSize: 14, color: C.muted }}>
                {q.answered_by_me ? "あなたのこたえをスタッフが確認しています。" : "ほかの会員さんのこたえをスタッフが確認しています。"}
              </span>
            ) : (
              <>
                <textarea
                  className="st-input" rows={3} maxLength={600} aria-label="こたえ" placeholder="例：うちゅうには空気がないから、ひかりがちらばらなくて、くらく見えるんだよ。"
                  value={drafts[q.id] ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [q.id]: e.target.value }))}
                  style={{ boxSizing: "border-box", borderRadius: 12, border: `1px solid ${C.lineStrong}`, background: C.input, color: C.text, padding: "10px 12px", fontSize: 15, lineHeight: 1.7, fontFamily: "inherit", resize: "vertical" }}
                />
                <button type="button" onClick={() => answer(q.id)} disabled={busy !== null || (drafts[q.id] ?? "").trim().length < 2} style={{ ...kidBtn(busy !== null || (drafts[q.id] ?? "").trim().length < 2), alignSelf: "flex-start", padding: "0 20px" }}>
                  {busy === q.id ? "送っています…" : "こたえる"}
                </button>
              </>
            )}
          </article>
        ))}
      </section>

      {answered.length > 0 && (
        <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>こたえが届いた質問</h2>
          {answered.map((q) => (
            <article key={q.id} style={{ display: "flex", flexDirection: "column", gap: 6, padding: 16, borderRadius: 16, background: C.card, border: `1px solid ${C.line}` }}>
              <span style={{ fontSize: 15, lineHeight: 1.6 }}>{q.question}</span>
              <span style={{ fontSize: 14, color: C.sub, lineHeight: 1.7 }}>{q.answer}</span>
              <span style={{ fontSize: 13, color: C.done }}>こたえた人：{q.answered_by}</span>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

function StarIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="#1A0E05" aria-hidden="true">
      <path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8L3.5 9.2l5.9-.9z" />
    </svg>
  );
}

function kidBtn(disabled: boolean): CSSProperties {
  return {
    minHeight: 48, borderRadius: 14, border: "none", background: KID_YELLOW, color: C.accentInk,
    fontSize: 16, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1,
  };
}

function readBtn(done: boolean): CSSProperties {
  return {
    minHeight: 42, borderRadius: 12, fontSize: 15, fontFamily: "inherit", cursor: done ? "default" : "pointer",
    ...(done ? { background: "transparent", color: KID_YELLOW, border: `1px solid ${KID_YELLOW}` } : { background: "#1C2547", color: C.text, border: `1px solid ${C.lineBright}` }),
  };
}
