"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ideaNo, type Idea, type IdeaMarketData } from "@/lib/station/ideas";
import { AVATAR_SUITS, type AvatarGear, type AvatarLook } from "@/lib/station/people";
import { openOrCreateDm } from "@/lib/station/open-dm";
import { C, STATION_MONO } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";
import { AstroAvatar } from "../station-avatar";

type SortKey = "hot" | "value" | "offer" | "new";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "hot", label: "伸びている" },
  { key: "value", label: "価値が高い" },
  { key: "offer", label: "声掛けあり" },
  { key: "new", label: "新着" },
];

const GIVE_STEPS = [5, 10, 30] as const;

// 角を斜めに切り落とした形（押したくなる操作盤のボタン）
const chamfer = (n: number) =>
  `polygon(${n}px 0, 100% 0, 100% calc(100% - ${n}px), calc(100% - ${n}px) 100%, 0 100%, 0 ${n}px)`;

// RPC のエラーを、画面に出す日本語にする
function errorText(message: string): string {
  if (message.includes("not enough points")) return "今月の持ち点が足りません。来月1日にまた100pt配られます。";
  if (message.includes("cannot value own idea")) return "自分のアイディアには価値を付けられません。";
  if (message.includes("kids cannot post")) return "キッズ会員はアイディアを出せません。キッズページの質問ポストを使ってください。";
  if (message.includes("too many ideas today")) return "アイディアを出せるのは1日5件までです。";
  if (message.includes("title must be")) return "ひとことは2〜60文字で書いてください。";
  if (message.includes("only corporate members")) return "声を掛けられるのは企業会員（パスポートの会員種別が「企業」）の人だけです。";
  if (message.includes("already offered today")) return "このアイディアには今日すでに声を掛けています。";
  if (message.includes("message must be")) return "メッセージは2〜300文字で書いてください。";
  return `うまくいきませんでした（${message}）`;
}

function lookOf(idea: Idea): AvatarLook {
  const a = idea.author;
  let h = 0;
  for (let i = 0; i < a.id.length; i++) h = (h * 31 + a.id.charCodeAt(i)) >>> 0;
  const suit = a.avatar_suit && (AVATAR_SUITS as readonly string[]).includes(a.avatar_suit) ? a.avatar_suit : AVATAR_SUITS[h % AVATAR_SUITS.length];
  const gear: AvatarGear = a.avatar_gear === "fin" || a.avatar_gear === "none" ? a.avatar_gear : "antenna";
  const code = a.member_no != null ? String(a.member_no).padStart(3, "0") : "---";
  return { suit, gear, code };
}

const jstDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "long", day: "numeric" });
const jstDateTime = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function IdeasView({
  workspace,
  data,
  currentUserId,
}: {
  workspace: { id: string; slug: string; name: string };
  data: IdeaMarketData;
  currentUserId: string;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [sort, setSort] = useState<SortKey>("hot");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // スマホでは一覧と詳細を切り替える（PC は横並びで両方見える）
  const [mobileDetail, setMobileDetail] = useState(false);
  const [posting, setPosting] = useState(false);

  const ideas = useMemo(() => {
    const list = [...data.ideas];
    const by: Record<SortKey, (a: Idea, b: Idea) => number> = {
      hot: (a, b) => b.week - a.week || b.value - a.value,
      value: (a, b) => b.value - a.value,
      offer: (a, b) => b.offers.length - a.offers.length || b.value - a.value,
      new: (a, b) => b.created_at.localeCompare(a.created_at),
    };
    return list.sort(by[sort]);
  }, [data.ideas, sort]);

  const selected = data.ideas.find((i) => i.id === selectedId) ?? ideas[0] ?? null;

  function pick(id: string) {
    setSelectedId(id);
    setMobileDetail(true);
    setPosting(false);
  }

  return (
    <StationFrame workspaceSlug={workspace.slug} workspaceName={workspace.name} isAdmin={data.is_admin}>
      <style>{`
        .st-press{cursor:pointer;transition:transform .12s ease}
        .st-press:active{transform:translateY(3px);border-bottom-width:2px !important}
        .st-press:focus-visible,.st-idea-card:focus-visible{outline:3px solid #FFFFFF;outline-offset:2px}
        .st-idea-card{cursor:pointer;transition:border-color .12s ease}
        .st-idea-card:hover{border-color:${C.lineBright} !important}
        @media (prefers-reduced-motion: reduce){.st-press,.st-idea-card{transition:none}}
      `}</style>
      <div className="p-4 sm:p-8" style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 1360, width: "100%", boxSizing: "border-box", margin: "0 auto" }}>
        {/* 見出し */}
        <div className={mobileDetail ? "hidden lg:flex" : "flex"} style={{ flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 16 }}>
          <div style={{ flex: "1 1 420px", display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ color: C.accentText, fontSize: 14, letterSpacing: "0.12em", fontFamily: STATION_MONO }}>IDEA MARKET</span>
            <h1 style={{ margin: 0, fontSize: 30, lineHeight: 1.3 }}>アイディア市場</h1>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>
              思いついたら書く。いいと思ったら価値を付ける。価値が集まったアイディアには、企業から「うちで実現しませんか？」と声が掛かります。
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, padding: "0 16px", borderRadius: 999, border: `1px solid ${C.lineStrong}`, fontSize: 14, color: C.muted }}>
              今月の持ち点
              <span style={{ fontFamily: STATION_MONO, fontSize: 20, color: C.text }}>{data.remaining}</span>
              / {data.monthly_points}pt
            </span>
            {data.can_post && (
              <button type="button" onClick={() => setPosting((v) => !v)} className="st-press" style={primaryBtn(false)} aria-expanded={posting}>
                {posting ? "閉じる" : "＋ アイディアを出す"}
              </button>
            )}
          </div>
        </div>

        {posting && (
          <PostForm
            workspaceId={workspace.id}
            labs={data.labs}
            onDone={(id) => {
              setPosting(false);
              setSort("new");
              if (id) setSelectedId(id);
              router.refresh();
            }}
          />
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          {/* 一覧 */}
          <section aria-label="アイディアの一覧" className={mobileDetail ? "hidden lg:flex" : "flex"} style={{ flex: "999 1 520px", minWidth: 0, flexDirection: "column", gap: 14 }}>
            <div role="tablist" aria-label="並べ方" className="grid grid-cols-4 sm:flex sm:flex-wrap" style={{ gap: 8 }}>
              {SORTS.map((s) => {
                const on = sort === s.key;
                return (
                  <button
                    key={s.key} type="button" role="tab" aria-selected={on} onClick={() => setSort(s.key)} className="st-press"
                    style={{
                      minHeight: 46, padding: "0 8px", fontFamily: "inherit", fontSize: 14, fontWeight: 700, clipPath: chamfer(9), whiteSpace: "nowrap",
                      border: `1px solid ${on ? C.accent : C.lineBright}`, borderBottom: `5px solid ${on ? "#A8501C" : C.lineStrong}`,
                      background: on ? C.accent : "#141C3A", color: on ? C.accentInk : C.muted,
                    }}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
            {ideas.length === 0 && (
              <p style={{ margin: 0, padding: "24px 0", fontSize: 15, lineHeight: 1.8, color: C.faint }}>
                まだアイディアはありません。{data.can_post ? "「＋ アイディアを出す」から、最初のひとつを出してみましょう。" : ""}
              </p>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(300px, 100%), 1fr))", gap: 14 }}>
              {ideas.map((idea) => (
                <IdeaCard key={idea.id} idea={idea} selected={selected?.id === idea.id} onPick={() => pick(idea.id)} />
              ))}
            </div>
          </section>

          {/* 詳細 */}
          {selected && (
            <div className={mobileDetail ? "flex" : "hidden lg:flex"} style={{ flex: "1 1 420px", minWidth: 0, flexDirection: "column", gap: 12 }}>
              <button type="button" onClick={() => setMobileDetail(false)} className="st-press lg:hidden" style={{ ...subBtn, alignSelf: "flex-start" }}>
                ← 一覧にもどる
              </button>
              <IdeaDetail
                key={selected.id}
                idea={selected}
                data={data}
                currentUserId={currentUserId}
                onChanged={() => router.refresh()}
                onOpenDm={async (otherId) => {
                  const slug = await openOrCreateDm(supabase, { workspaceId: workspace.id, currentUserId, targetUserId: otherId });
                  router.push(`/${workspace.slug}/${slug}`);
                }}
              />
            </div>
          )}
        </div>
      </div>
    </StationFrame>
  );
}

function IdeaCard({ idea, selected, onPick }: { idea: Idea; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      className="st-idea-card"
      aria-current={selected ? "true" : undefined}
      style={{
        textAlign: "left", fontFamily: "inherit", color: C.text, background: C.card, borderRadius: 16, padding: 16,
        border: selected ? `2px solid ${C.accent}` : `1px solid ${C.lineStrong}`, display: "flex", flexDirection: "column", gap: 12,
      }}
    >
      <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {idea.lab_name && <span style={tag}>{idea.lab_name}</span>}
        {idea.offers.length > 0 && (
          <span style={{ ...tag, background: C.accent, color: C.accentInk }}>企業から声掛け {idea.offers.length}件</span>
        )}
        {idea.status === "hidden" && <span style={{ ...tag, background: "#3A1C24", color: C.danger }}>非表示中（運営だけに見えています）</span>}
      </span>
      <span style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.45, overflowWrap: "anywhere" }}>{idea.title}</span>
      <span style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 10 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <AstroAvatar look={lookOf(idea)} size={30} />
          <span style={{ fontSize: 13, color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {idea.author.name}・応援 {idea.fans}人
          </span>
        </span>
        <span style={{ textAlign: "right", flexShrink: 0 }}>
          <span style={{ display: "block", fontSize: 12, color: C.faint }}>価値</span>
          <span style={{ fontFamily: STATION_MONO, fontSize: 26, lineHeight: 1 }}>
            {idea.value.toLocaleString("ja-JP")}
            <span style={{ fontSize: 13, color: C.accentText }}> pt</span>
          </span>
        </span>
      </span>
    </button>
  );
}

function IdeaDetail({
  idea,
  data,
  currentUserId,
  onChanged,
  onOpenDm,
}: {
  idea: Idea;
  data: IdeaMarketData;
  currentUserId: string;
  onChanged: () => void;
  onOpenDm: (otherUserId: string) => Promise<void>;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [offerText, setOfferText] = useState("");
  const [offerOpen, setOfferOpen] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);

  const mine = idea.author.id === currentUserId;
  const maxHist = Math.max(1, ...idea.hist);

  async function give(points: number) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const { error } = await supabase.rpc("give_idea_value", { p_idea_id: idea.id, p_points: points });
    setBusy(false);
    if (error) {
      setNotice({ ok: false, text: errorText(error.message) });
      return;
    }
    setNotice({ ok: true, text: `${points}pt 付けました。応援ありがとうございます。` });
    onChanged();
  }

  async function offer() {
    const msg = offerText.trim();
    if (busy || msg.length < 2) return;
    setBusy(true);
    setNotice(null);
    const { error } = await supabase.rpc("offer_station_idea", { p_idea_id: idea.id, p_message: msg });
    setBusy(false);
    if (error) {
      setNotice({ ok: false, text: errorText(error.message) });
      return;
    }
    setOfferText("");
    setOfferOpen(false);
    setNotice({ ok: true, text: "声を掛けました。アイディアを出した人に届きます。" });
    onChanged();
  }

  async function toggleHidden() {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("hide_station_idea", { p_idea_id: idea.id, p_hidden: idea.status === "open" });
    setBusy(false);
    if (error) {
      setNotice({ ok: false, text: errorText(error.message) });
      return;
    }
    onChanged();
  }

  async function talk(otherId: string) {
    setDmError(null);
    try {
      await onOpenDm(otherId);
    } catch (e) {
      setDmError(`話す画面を開けませんでした（${e instanceof Error ? e.message : String(e)}）`);
    }
  }

  return (
    <article
      aria-label={`アイディア ${idea.title}`}
      style={{ background: C.panel, border: `1px solid ${C.lineStrong}`, borderRadius: 20, padding: 22, display: "flex", flexDirection: "column", gap: 18 }}
    >
      {(idea.lab_name || idea.status === "hidden") && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {idea.lab_name && <span style={tag}>{idea.lab_name}</span>}
          {idea.status === "hidden" && <span style={{ ...tag, background: "#3A1C24", color: C.danger }}>非表示中</span>}
        </div>
      )}
      <h2 style={{ margin: 0, fontSize: 24, lineHeight: 1.45, overflowWrap: "anywhere" }}>{idea.title}</h2>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <AstroAvatar look={lookOf(idea)} size={44} />
        <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.6 }}>
          {idea.author.name}
          {mine && <span style={{ color: C.accentText }}>（あなた）</span>}
          <br />
          <span style={{ fontSize: 13, color: C.faint }}>{jstDate(idea.created_at)}に出したアイディア</span>
        </div>
      </div>
      {idea.body && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.9, color: C.sub, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{idea.body}</p>}

      {/* 価値 */}
      <section aria-label="価値" style={{ background: C.card, border: `1px solid ${C.lineStrong}`, borderRadius: 16, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 13, color: C.faint }}>いまの価値</div>
            <div style={{ fontFamily: STATION_MONO, fontSize: 44, lineHeight: 1 }}>
              {idea.value.toLocaleString("ja-JP")}
              <span style={{ fontSize: 16, color: C.accentText }}> pt</span>
            </div>
          </div>
          <div
            role="img"
            aria-label={`この7日間に付いた価値: ${idea.hist.join("、")}pt`}
            style={{ flex: "1 1 140px", maxWidth: 200, display: "flex", alignItems: "flex-end", gap: 5, height: 52 }}
          >
            {idea.hist.map((h, i) => (
              <span
                key={i}
                style={{ flex: 1, height: Math.max(3, Math.round((h / maxHist) * 52)), borderRadius: 3, background: i === idea.hist.length - 1 ? C.accent : C.lineBright }}
              />
            ))}
          </div>
        </div>
        <div style={{ fontSize: 14, color: C.muted }}>
          応援 {idea.fans}人・この1週間 +{idea.week}pt{idea.given_by_me > 0 ? `・あなたは ${idea.given_by_me}pt 付けています` : ""}
        </div>
        {mine ? (
          <p style={{ margin: 0, fontSize: 14, color: C.faint }}>自分のアイディアには価値を付けられません。仲間に見てもらいましょう。</p>
        ) : (
          <>
            <div style={{ fontSize: 14, color: C.sub }}>価値を付ける（今月の残り {data.remaining}pt）</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              {GIVE_STEPS.map((pt) => {
                const disabled = busy || idea.status !== "open" || pt > data.remaining;
                return (
                  <button
                    key={pt} type="button" onClick={() => give(pt)} disabled={disabled} className="st-press"
                    aria-label={`${pt}ポイント付ける`}
                    style={{
                      minHeight: 54, fontFamily: STATION_MONO, fontSize: 22, clipPath: chamfer(9),
                      border: `1px solid ${C.accent}`, borderBottom: "5px solid #A8501C", background: C.accentSoft, color: C.accentText,
                      opacity: disabled ? 0.45 : 1, cursor: disabled ? "default" : "pointer",
                    }}
                  >
                    +{pt}
                  </button>
                );
              })}
            </div>
          </>
        )}
        {notice && (
          <p role={notice.ok ? "status" : "alert"} style={{ margin: 0, fontSize: 14, fontWeight: 700, color: notice.ok ? C.done : C.danger }}>
            {notice.text}
          </p>
        )}
      </section>

      {/* 企業からの声掛け */}
      <section aria-label="企業からの声掛け" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>企業からの声掛け</h3>
        {idea.offers.length === 0 && (
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: C.faint }}>まだ声掛けはありません。価値が集まると企業の目に留まりやすくなります。</p>
        )}
        {idea.offers.map((o) => {
          // 話せるのは、アイディアを出した人と声を掛けた人の2人
          const other = mine ? o.offered_by : o.offered_by === currentUserId ? idea.author.id : null;
          return (
            <div key={o.id} style={{ background: C.cardSoft, border: `1px solid ${C.lineBright}`, borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
                <span style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{o.org}</span>
                <span style={{ color: C.faint, flexShrink: 0 }}>{jstDate(o.created_at)}</span>
              </div>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, color: C.sub, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{o.message}</p>
              {other && (
                <button type="button" onClick={() => talk(other)} className="st-press" style={{ ...subBtn, alignSelf: "flex-start" }}>
                  {mine ? "この企業と話してみる" : "アイディアを出した人と話す"}
                </button>
              )}
            </div>
          );
        })}
        {dmError && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{dmError}</p>}
        {data.can_offer && !mine && idea.status === "open" && (
          offerOpen ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label htmlFor={`offer-${idea.id}`} style={{ fontSize: 14, color: C.sub }}>アイディアを出した人へのメッセージ（2〜300文字）</label>
              <textarea
                id={`offer-${idea.id}`} className="st-input" rows={3} maxLength={300} value={offerText}
                placeholder="例：試作の材料と工場を出せます。うちで実現しませんか？"
                onChange={(e) => setOfferText(e.target.value)}
                style={{ ...inputStyle, height: "auto", padding: "10px 14px", lineHeight: 1.6, resize: "vertical" }}
              />
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" onClick={offer} disabled={busy || offerText.trim().length < 2} className="st-press" style={primaryBtn(busy || offerText.trim().length < 2)}>
                  声を掛ける
                </button>
                <button type="button" onClick={() => setOfferOpen(false)} className="st-press" style={subBtn}>やめる</button>
              </div>
            </div>
          ) : (
            <button
              type="button" onClick={() => setOfferOpen(true)} className="st-press"
              style={{ ...subBtn, minHeight: 50, border: "1px solid #5B8DEF", borderBottom: "4px solid #3A64B8", color: "#CFE0FF" }}
            >
              企業として「うちで実現しませんか？」と声を掛ける
            </button>
          )
        )}
      </section>

      {/* 記録証 */}
      <section aria-label="アイディア記録証" style={{ border: `1px dashed ${C.lineBright}`, borderRadius: 14, padding: 14, display: "flex", gap: 12, alignItems: "flex-start" }}>
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="1.8" aria-hidden="true" style={{ flexShrink: 0 }}>
          <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            アイディア記録証 <span style={{ fontFamily: STATION_MONO, color: C.accentText }}>{ideaNo(idea.idea_no)}</span>
          </div>
          <div style={{ fontSize: 14, lineHeight: 1.7, color: C.muted }}>
            {jstDateTime(idea.created_at)} に {idea.author.name} さんが最初に出したことを記録しています。あとから書き換えはできません。
          </div>
          <div style={{ fontSize: 12, color: C.faint, overflowWrap: "anywhere" }}>
            本文の指紋 <span style={{ fontFamily: STATION_MONO }}>{idea.content_hash.slice(0, 16)}…</span>
          </div>
        </div>
      </section>

      {data.is_admin && (
        <button type="button" onClick={toggleHidden} disabled={busy} className="st-press" style={{ ...subBtn, alignSelf: "flex-start", color: C.danger }}>
          {idea.status === "open" ? "運営：このアイディアを非表示にする" : "運営：表示に戻す"}
        </button>
      )}
    </article>
  );
}

function PostForm({
  workspaceId,
  labs,
  onDone,
}: {
  workspaceId: string;
  labs: IdeaMarketData["labs"];
  onDone: (newId: string | null) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [lab, setLab] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = title.trim().length >= 2;

  async function submit() {
    if (busy || !ok) return;
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("create_station_idea", {
      p_workspace_id: workspaceId, p_title: title, p_body: body, p_lab_channel_id: lab,
    });
    setBusy(false);
    if (e) {
      setError(errorText(e.message));
      return;
    }
    onDone((data as { id: string } | null)?.id ?? null);
  }

  return (
    <section aria-label="アイディアを出す" style={{ background: C.card, border: `1px solid ${C.lineStrong}`, borderRadius: 18, padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
      <label htmlFor="idea-title" style={{ fontSize: 14, color: C.sub }}>ひとことで言うと（2〜60文字）</label>
      <input
        id="idea-title" className="st-input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)}
        placeholder="例：宇宙でチョコレートを作ったらどうなる？" style={inputStyle}
      />
      <label htmlFor="idea-body" style={{ fontSize: 14, color: C.sub }}>くわしく（どうなったら面白いか。なくても大丈夫）</label>
      <textarea
        id="idea-body" className="st-input" rows={4} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)}
        placeholder="思いついたきっかけ、だれが喜びそうか、など。まとまっていなくて大丈夫です。"
        style={{ ...inputStyle, height: "auto", padding: "10px 14px", lineHeight: 1.6, resize: "vertical" }}
      />
      {labs.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span id="idea-lab-label" style={{ fontSize: 14, color: C.sub }}>近いラボ（選ばなくても大丈夫）</span>
          <div role="group" aria-labelledby="idea-lab-label" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {labs.map((l) => {
              const on = lab === l.channel_id;
              return (
                <button
                  key={l.channel_id} type="button" aria-pressed={on} onClick={() => setLab(on ? null : l.channel_id)} className="st-press"
                  style={{
                    minHeight: 44, padding: "0 14px", fontFamily: "inherit", fontSize: 14, fontWeight: 700, clipPath: chamfer(8),
                    border: `1px solid ${on ? C.accent : C.lineBright}`, borderBottom: `4px solid ${on ? "#A8501C" : C.lineStrong}`,
                    background: on ? C.accent : "#141C3A", color: on ? C.accentInk : C.muted,
                  }}
                >
                  {l.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <p style={{ margin: 0, padding: "10px 14px", border: `1px dashed ${C.lineBright}`, borderRadius: 12, fontSize: 14, lineHeight: 1.7, color: C.muted }}>
        出したときに記録番号と日時、本文の指紋を残します。「最初に考えたのはあなた」という記録になります。出したあとは書き換えられません。
      </p>
      <div>
        <button type="button" onClick={submit} disabled={busy || !ok} className="st-press" style={primaryBtn(busy || !ok)}>
          {busy ? "記録しています…" : "記録して出す"}
        </button>
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}
    </section>
  );
}

const tag: CSSProperties = {
  fontSize: 12, fontWeight: 700, padding: "3px 8px", borderRadius: 6, background: "#1A2348", color: C.muted,
};

const inputStyle: CSSProperties = {
  height: 46, boxSizing: "border-box", borderRadius: 12, border: `1px solid ${C.lineStrong}`, background: C.input,
  color: C.text, padding: "0 14px", fontSize: 15, fontFamily: "inherit", width: "100%",
};

const subBtn: CSSProperties = {
  minHeight: 44, padding: "0 16px", fontFamily: "inherit", fontSize: 14, fontWeight: 700, clipPath: chamfer(8),
  background: "#141C3A", color: C.text, border: `1px solid ${C.lineBright}`, borderBottom: `4px solid ${C.lineStrong}`,
};

function primaryBtn(disabled: boolean): CSSProperties {
  return {
    minHeight: 50, padding: "0 22px", fontFamily: "inherit", fontSize: 15, fontWeight: 900, clipPath: chamfer(9),
    border: "none", borderBottom: "5px solid #A8501C", background: C.accent, color: C.accentInk,
    opacity: disabled ? 0.5 : 1, cursor: disabled ? "default" : "pointer",
  };
}
