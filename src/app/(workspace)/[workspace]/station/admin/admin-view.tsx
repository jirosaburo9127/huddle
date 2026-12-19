"use client";

import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { displayNameOf, passportNo, type StationPerson } from "@/lib/station/people";
import { C, MEMBER_TYPES, memberTypeOf } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";

type Room = { channel_id: string; role: "hub" | "lab" | "team"; color: string; description: string | null; parent_channel_id: string | null; name: string; slug: string };

export type AdminData = {
  workspace: { id: string; slug: string; name: string };
  currentUserId: string;
  station: {
    title: string;
    building_name: string;
    operator_name: string | null;
    launch_goal: number;
    areas: string[];
    public_enabled: boolean;
    public_intro: string | null;
    contact_email: string | null;
  };
  rooms: Room[];
  people: StationPerson[];
  sponsors: { id: string; name: string; plan: "satellite" | "ship" | "moon"; channel_id: string | null; active: boolean; sort: number }[];
  stories: { id: string; channel_id: string; episode_no: number; title: string; status: "planned" | "scheduled" | "published"; status_note: string | null; video_url: string | null }[];
  kidsQueue: { id: string; grade_label: string | null; question: string; status: string; answer: string | null; answer_status: string; created_at: string; answered_at: string | null }[];
};

const PLAN_LABEL = { satellite: "衛星（ラボを応援）", ship: "宇宙船（イベントを応援）", moon: "月（ステーション全体）" } as const;
const STORY_LABEL = { planned: "これから", scheduled: "撮影予定", published: "公開中" } as const;
const ROLE_LABEL = { hub: "ひろば・拠点", lab: "ラボ", team: "チーム" } as const;

// 画面の操作を1つずつ実行し、失敗を表示する小さな仕組み
function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  async function run(key: string, label: string, fn: () => Promise<{ error: { message: string } | null }>) {
    if (busy) return false;
    setBusy(key);
    setError(null);
    setDone(null);
    const { error: e } = await fn();
    setBusy(null);
    if (e) {
      setError(`${label}できませんでした（${e.message}）`);
      return false;
    }
    setDone(`${label}しました`);
    router.refresh();
    return true;
  }
  return { busy, error, done, run };
}

export function AdminView({ data }: { data: AdminData }) {
  return (
    <StationFrame workspaceSlug={data.workspace.slug} workspaceName={data.workspace.name} isAdmin>
      <div className="p-5 sm:p-10" style={{ width: "100%", maxWidth: 1000, margin: "0 auto", display: "flex", flexDirection: "column", gap: 28, boxSizing: "border-box" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 26 }}>運営管理</h1>
          <p style={{ margin: 0, fontSize: 14, color: C.sub, lineHeight: 1.7 }}>このページはワークスペースの管理者だけが開けます。ここでの変更はすぐにステーションに反映されます。</p>
        </div>
        <SettingsSection data={data} />
        <KidsSection data={data} />
        <MembersSection data={data} />
        <RoomsSection data={data} />
        <SponsorsSection data={data} />
        <StoriesSection data={data} />
        <OtherSection data={data} />
      </div>
    </StationFrame>
  );
}

// ---------- 1. 基本設定 ----------
function SettingsSection({ data }: { data: AdminData }) {
  const supabase = useMemo(() => createClient(), []);
  const { busy, error, done, run } = useAction();
  const s = data.station;
  const [title, setTitle] = useState(s.title);
  const [building, setBuilding] = useState(s.building_name);
  const [operator, setOperator] = useState(s.operator_name ?? "");
  const [goal, setGoal] = useState(String(s.launch_goal));
  const [areas, setAreas] = useState(s.areas.join("\n"));
  const [pub, setPub] = useState(s.public_enabled);
  const [intro, setIntro] = useState(s.public_intro ?? "");
  const [email, setEmail] = useState(s.contact_email ?? "");

  const save = () =>
    run("settings", "保存", async () => {
      const g = Number(goal);
      if (!Number.isInteger(g) || g < 2 || g > 100) return { error: { message: "打ち上げの人数は 2〜100 で入れてください" } };
      const areaList = areas.split("\n").map((a) => a.trim()).filter(Boolean).slice(0, 12);
      const { error } = await supabase
        .from("stations")
        .update({
          title: title.trim() || "宇宙ステーション",
          building_name: building.trim() || "拠点ビル",
          operator_name: operator.trim() || null,
          launch_goal: g,
          areas: areaList,
          public_enabled: pub,
          public_intro: intro.trim() || null,
          contact_email: email.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", data.workspace.id);
      return { error };
    });

  return (
    <Section id="settings" title="基本設定">
      <Grid>
        <Field label="ステーションの名前（英字の飾り見出し）"><input className="st-input" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} style={input} /></Field>
        <Field label="拠点ビルの名前"><input className="st-input" value={building} maxLength={30} onChange={(e) => setBuilding(e.target.value)} style={input} /></Field>
        <Field label="運営者（公開ページの下に出ます）"><input className="st-input" value={operator} maxLength={60} onChange={(e) => setOperator(e.target.value)} style={input} /></Field>
        <Field label="打ち上げに必要な賛同の人数（2〜100）"><input className="st-input" type="number" min={2} max={100} value={goal} onChange={(e) => setGoal(e.target.value)} style={input} /></Field>
      </Grid>
      <Field label="チェックインで選ぶエリア（1行に1つ）">
        <textarea className="st-input" rows={3} value={areas} onChange={(e) => setAreas(e.target.value)} style={textarea} />
      </Field>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRadius: 14, background: C.map, border: `1px solid ${C.line}` }}>
        <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, cursor: "pointer" }}>
          <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} style={{ width: 18, height: 18 }} />
          公開ページを出す（Huddle にログインした人なら、会員でなくても見える）
        </label>
        <span style={{ fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
          公開ページに出るのは、紹介文・ラボとチームの数・会員の数・惑星・協賛企業名だけです。チャットの中身や会員の名前は出ません。
          {s.public_enabled && (
            <> URL：<Link href={`/p/${data.workspace.slug}`} target="_blank" style={{ color: C.accentText }}>/p/{data.workspace.slug}</Link></>
          )}
        </span>
        <Field label="公開ページの紹介文（400文字まで）"><textarea className="st-input" rows={3} maxLength={400} value={intro} onChange={(e) => setIntro(e.target.value)} style={textarea} /></Field>
        <Field label="協賛の問い合わせ先メールアドレス（空なら問い合わせボタンを出しません）"><input className="st-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} style={input} /></Field>
      </div>
      <Actions>
        <button type="button" onClick={save} disabled={busy !== null} style={primary(busy !== null)}>{busy ? "保存しています…" : "保存する"}</button>
        <Status error={error} done={done} />
      </Actions>
    </Section>
  );
}

// ---------- 2. キッズの見まもり ----------
function KidsSection({ data }: { data: AdminData }) {
  const supabase = useMemo(() => createClient(), []);
  const { busy, error, done, run } = useAction();
  // 答えの承認は、いま画面に出ている答え（の時刻）と一致したときだけ通る（承認直前のすり替え対策）
  const review = (id: string, target: "question" | "answer", approve: boolean, answeredAt: string | null = null) =>
    run(`${id}-${target}`, approve ? "承認" : target === "question" ? "非公開に" : "差し戻し", async () => {
      const { error } = await supabase.rpc("review_kids_question", { p_id: id, p_target: target, p_approve: approve, p_expected_answered_at: answeredAt });
      if (error?.message.includes("answer changed")) return { error: { message: "答えが書き換えられました。ページを読み込み直して確認してください" } };
      return { error };
    });

  return (
    <Section id="kids" title={`キッズの見まもり（確認待ち ${data.kidsQueue.length}）`}>
      <p style={note}>子どもの質問も、大人の答えも、ここで承認するまで公開されません。キッズ会員は DM を使えません（DB で止めています）。</p>
      {data.kidsQueue.length === 0 && <p style={{ ...note, color: C.faint }}>いま確認待ちはありません。</p>}
      {data.kidsQueue.map((q) => (
        <div key={q.id} style={{ display: "flex", flexDirection: "column", gap: 8, padding: 14, borderRadius: 14, background: C.card, border: `1px solid ${C.lineStrong}` }}>
          <span style={{ fontSize: 13, color: C.idea }}>{q.grade_label || "キッズ会員"}の質問{q.status === "pending" ? "（確認待ち）" : ""}</span>
          <span style={{ fontSize: 15, lineHeight: 1.6, overflowWrap: "anywhere" }}>{q.question}</span>
          {q.status === "pending" ? (
            <Actions>
              <button type="button" onClick={() => review(q.id, "question", true)} disabled={busy !== null} style={small(true)}>質問を公開する</button>
              <button type="button" onClick={() => review(q.id, "question", false)} disabled={busy !== null} style={small(false)}>公開しない</button>
            </Actions>
          ) : (
            <>
              <div style={{ padding: "10px 12px", borderRadius: 12, background: C.cardSoft, fontSize: 14, lineHeight: 1.7, overflowWrap: "anywhere" }}>答え（確認待ち）：{q.answer}</div>
              <Actions>
                <button type="button" onClick={() => review(q.id, "answer", true, q.answered_at)} disabled={busy !== null} style={small(true)}>答えを届ける</button>
                <button type="button" onClick={() => review(q.id, "answer", false, q.answered_at)} disabled={busy !== null} style={small(false)}>差し戻す（別の人がまた答えられる）</button>
              </Actions>
            </>
          )}
        </div>
      ))}
      <Status error={error} done={done} />
    </Section>
  );
}

// ---------- 3. 会員の種類 ----------
function MembersSection({ data }: { data: AdminData }) {
  const supabase = useMemo(() => createClient(), []);
  const { busy, error, done, run } = useAction();
  const setType = (userId: string, type: string) =>
    run(userId, "会員の種類を変更", async () => {
      const { error } = await supabase.rpc("admin_set_member_type", { p_workspace_id: data.workspace.id, p_user_id: userId, p_member_type: type });
      if (error?.message.includes("direct messages")) return { error: { message: "この人は DM に入っています。キッズにする前に DM から外してください" } };
      return { error };
    });

  return (
    <Section id="members" title={`会員の種類（${data.people.length}人）`}>
      <p style={note}>会員の種類は、本人は発行時にしか選べません（キッズは選べません）。子どもの会員はここでキッズにしてください。パスポートが無い人もここで種類を決めると発行されます。</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {data.people.map((p) => {
          const t = memberTypeOf(p.passport?.member_type);
          return (
            <div key={p.user_id} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "8px 12px", borderRadius: 12, background: C.card, border: `1px solid ${C.line}` }}>
              <span style={{ flex: "1 1 200px", minWidth: 0, fontSize: 14 }}>
                {displayNameOf(p)}
                <span style={{ color: C.muted, fontSize: 13 }}>　{p.passport ? `No. ${passportNo(p.passport.member_no)}` : "パスポート未発行"}{p.user_id === data.currentUserId ? "（あなた）" : ""}</span>
              </span>
              <select
                aria-label={`${displayNameOf(p)}の会員の種類`}
                value={t?.key ?? ""}
                disabled={busy !== null}
                onChange={(e) => e.target.value && void setType(p.user_id, e.target.value)}
                style={{ ...input, width: 160, height: 38 }}
              >
                {!t && <option value="">（未設定）</option>}
                {MEMBER_TYPES.map((m) => <option key={m.key} value={m.key}>{m.label}会員</option>)}
              </select>
            </div>
          );
        })}
      </div>
      <Status error={error} done={done} />
    </Section>
  );
}

// ---------- 4. 部屋（惑星） ----------
function RoomsSection({ data }: { data: AdminData }) {
  const supabase = useMemo(() => createClient(), []);
  const { busy, error, done, run } = useAction();
  const [edits, setEdits] = useState<Record<string, { color: string; description: string }>>({});
  const valueOf = (r: Room) => edits[r.channel_id] ?? { color: r.color, description: r.description ?? "" };

  const save = (r: Room) =>
    run(r.channel_id, "部屋を保存", async () => {
      const v = valueOf(r);
      if (!/^#[0-9A-Fa-f]{6}$/.test(v.color)) return { error: { message: "色は #FF8A3D のような形で入れてください" } };
      const { error } = await supabase
        .from("station_rooms")
        .update({ color: v.color.toUpperCase(), description: v.description.trim().slice(0, 200) || null })
        .eq("channel_id", r.channel_id);
      if (!error) setEdits((e) => { const n = { ...e }; delete n[r.channel_id]; return n; });
      return { error };
    });

  return (
    <Section id="rooms" title="部屋（惑星）の色と説明">
      <p style={note}>ラボはステーションの「打ち上げ」から、チームはラボの中から生まれます。ここでは色と説明だけを変えられます。</p>
      {data.rooms.map((r) => {
        const v = valueOf(r);
        return (
          <div key={r.channel_id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 12px", borderRadius: 12, background: C.card, border: `1px solid ${C.line}` }}>
            <input
              type="color" aria-label={`${r.name}の色`} value={v.color}
              onChange={(e) => setEdits((x) => ({ ...x, [r.channel_id]: { ...v, color: e.target.value.toUpperCase() } }))}
              style={{ width: 40, height: 36, border: "none", background: "transparent", padding: 0, cursor: "pointer" }}
            />
            <span style={{ flex: "0 1 220px", minWidth: 0, fontSize: 14 }}>
              {r.name}
              <span style={{ color: C.muted, fontSize: 12 }}>　{ROLE_LABEL[r.role]}</span>
            </span>
            <input
              className="st-input" aria-label={`${r.name}の説明`} value={v.description} maxLength={200} placeholder="部屋の説明（マップに出ます）"
              onChange={(e) => setEdits((x) => ({ ...x, [r.channel_id]: { ...v, description: e.target.value } }))}
              style={{ ...input, flex: "1 1 260px", height: 38 }}
            />
            {edits[r.channel_id] && (
              <button type="button" onClick={() => save(r)} disabled={busy !== null} style={small(true)}>{busy === r.channel_id ? "保存中…" : "保存"}</button>
            )}
          </div>
        );
      })}
      <Status error={error} done={done} />
    </Section>
  );
}

// ---------- 5. 協賛企業 ----------
function SponsorsSection({ data }: { data: AdminData }) {
  const supabase = useMemo(() => createClient(), []);
  const { busy, error, done, run } = useAction();
  const labs = data.rooms.filter((r) => r.role === "lab");
  const [name, setName] = useState("");
  const [plan, setPlan] = useState<"satellite" | "ship" | "moon">("satellite");
  const [labId, setLabId] = useState(labs[0]?.channel_id ?? "");
  const roomName = new Map(data.rooms.map((r) => [r.channel_id, r.name]));

  const add = () =>
    run("add", "協賛企業を追加", async () => {
      const n = name.trim();
      if (!n) return { error: { message: "企業名を入れてください" } };
      if (plan === "satellite" && !labId) return { error: { message: "衛星プランは応援するラボを選んでください" } };
      const { error } = await supabase.from("station_sponsors").insert({
        workspace_id: data.workspace.id, name: n.slice(0, 40), plan, channel_id: plan === "satellite" ? labId : null,
        sort: data.sponsors.length * 10,
      });
      if (!error) setName("");
      return { error };
    });

  return (
    <Section id="sponsors" title="協賛企業">
      <p style={note}>衛星はラボの惑星のまわりに、ほかは公開ページの「応援してくださっている企業」に名前が出ます。</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input className="st-input" aria-label="企業名" placeholder="企業名" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} style={{ ...input, flex: "1 1 200px" }} />
        <select aria-label="プラン" value={plan} onChange={(e) => setPlan(e.target.value as typeof plan)} style={{ ...input, flex: "0 1 220px" }}>
          {(Object.keys(PLAN_LABEL) as (keyof typeof PLAN_LABEL)[]).map((k) => <option key={k} value={k}>{PLAN_LABEL[k]}</option>)}
        </select>
        {plan === "satellite" && (
          <select aria-label="応援するラボ" value={labId} onChange={(e) => setLabId(e.target.value)} style={{ ...input, flex: "0 1 220px" }}>
            {labs.map((l) => <option key={l.channel_id} value={l.channel_id}>{l.name}</option>)}
          </select>
        )}
        <button type="button" onClick={add} disabled={busy !== null} style={primary(busy !== null)}>追加する</button>
      </div>
      {data.sponsors.map((s) => (
        <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "8px 12px", borderRadius: 12, background: C.card, border: `1px solid ${C.line}`, opacity: s.active ? 1 : 0.5 }}>
          <span style={{ flex: "1 1 240px", fontSize: 14 }}>
            {s.name}
            <span style={{ color: C.muted, fontSize: 13 }}>　{PLAN_LABEL[s.plan]}{s.channel_id ? `・${roomName.get(s.channel_id) ?? ""}` : ""}{s.active ? "" : "（非表示）"}</span>
          </span>
          <button type="button" disabled={busy !== null} style={small(false)}
            onClick={() => run(s.id, s.active ? "非表示に" : "表示に", async () => ({ error: (await supabase.from("station_sponsors").update({ active: !s.active }).eq("id", s.id)).error }))}>
            {s.active ? "非表示にする" : "表示する"}
          </button>
          <button type="button" disabled={busy !== null} style={small(false)}
            onClick={() => run(s.id, "削除", async () => ({ error: (await supabase.from("station_sponsors").delete().eq("id", s.id)).error }))}>
            削除
          </button>
        </div>
      ))}
      <Status error={error} done={done} />
    </Section>
  );
}

// ---------- 6. チームの物語 ----------
function StoriesSection({ data }: { data: AdminData }) {
  const supabase = useMemo(() => createClient(), []);
  const { busy, error, done, run } = useAction();
  const teams = data.rooms.filter((r) => r.role === "team");
  const [teamId, setTeamId] = useState(teams[0]?.channel_id ?? "");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<"planned" | "scheduled" | "published">("planned");
  const [noteText, setNoteText] = useState("");
  const [url, setUrl] = useState("");
  const storiesOf = (id: string) => data.stories.filter((s) => s.channel_id === id);

  const add = () =>
    run("add-story", "物語を追加", async () => {
      if (!teamId) return { error: { message: "チームを選んでください" } };
      const t = title.trim();
      if (!t) return { error: { message: "タイトルを入れてください" } };
      const u = url.trim();
      if (u && !/^https:\/\//.test(u)) return { error: { message: "動画の URL は https:// で始まるものにしてください" } };
      const next = Math.max(0, ...storiesOf(teamId).map((s) => s.episode_no)) + 1;
      const { error } = await supabase.from("team_stories").insert({
        channel_id: teamId, episode_no: next, title: t.slice(0, 60), status, status_note: noteText.trim().slice(0, 30) || null, video_url: u || null,
      });
      if (!error) { setTitle(""); setNoteText(""); setUrl(""); }
      return { error };
    });

  return (
    <Section id="stories" title="チームの物語（紹介動画）">
      {teams.length === 0 ? (
        <p style={{ ...note, color: C.faint }}>まだチームがありません。ラボの中でチームが生まれると、ここで物語を登録できます。</p>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select aria-label="チーム" value={teamId} onChange={(e) => setTeamId(e.target.value)} style={{ ...input, flex: "0 1 220px" }}>
              {teams.map((t) => <option key={t.channel_id} value={t.channel_id}>{t.name}</option>)}
            </select>
            <input className="st-input" aria-label="タイトル" placeholder="例：チーム結成、伊勢茶との出会い" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} style={{ ...input, flex: "1 1 240px" }} />
            <select aria-label="状態" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} style={{ ...input, flex: "0 1 140px" }}>
              {(Object.keys(STORY_LABEL) as (keyof typeof STORY_LABEL)[]).map((k) => <option key={k} value={k}>{STORY_LABEL[k]}</option>)}
            </select>
            <input className="st-input" aria-label="ひとこと" placeholder="例：1/11 撮影予定（任意）" value={noteText} maxLength={30} onChange={(e) => setNoteText(e.target.value)} style={{ ...input, flex: "0 1 200px" }} />
            <input className="st-input" aria-label="動画のURL" placeholder="動画の URL（https://…・任意）" value={url} onChange={(e) => setUrl(e.target.value)} style={{ ...input, flex: "1 1 240px" }} />
            <button type="button" onClick={add} disabled={busy !== null} style={primary(busy !== null)}>追加する</button>
          </div>
          {teams.filter((t) => storiesOf(t.channel_id).length > 0).map((t) => (
            <div key={t.channel_id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 14, color: C.sub }}>{t.name}</span>
              {storiesOf(t.channel_id).map((s) => (
                <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "8px 12px", borderRadius: 12, background: C.card, border: `1px solid ${C.line}` }}>
                  <span style={{ flex: "1 1 260px", fontSize: 14 }}>第{s.episode_no}話　{s.title}<span style={{ color: C.muted, fontSize: 13 }}>　{s.status_note || STORY_LABEL[s.status]}</span></span>
                  <select aria-label="状態" value={s.status} disabled={busy !== null}
                    onChange={(e) => run(s.id, "状態を変更", async () => ({ error: (await supabase.from("team_stories").update({ status: e.target.value }).eq("id", s.id)).error }))}
                    style={{ ...input, width: 130, height: 36 }}>
                    {(Object.keys(STORY_LABEL) as (keyof typeof STORY_LABEL)[]).map((k) => <option key={k} value={k}>{STORY_LABEL[k]}</option>)}
                  </select>
                  <button type="button" disabled={busy !== null} style={small(false)}
                    onClick={() => run(s.id, "削除", async () => ({ error: (await supabase.from("team_stories").delete().eq("id", s.id)).error }))}>
                    削除
                  </button>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
      <Status error={error} done={done} />
    </Section>
  );
}

// ---------- 7. 通信・入口QR ----------
function OtherSection({ data }: { data: AdminData }) {
  const supabase = useMemo(() => createClient(), []);
  const { busy, error, done, run } = useAction();
  const [confirming, setConfirming] = useState(false);
  return (
    <Section id="other" title="ステーション通信・入口のQRコード">
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Link href={`/${data.workspace.slug}/station/newsletter`} style={linkBtn}>ステーション通信の下書きを確認・配信する →</Link>
        <Link href={`/${data.workspace.slug}/station/checkin/qr`} style={linkBtn}>入口に貼るQRコードを表示する →</Link>
      </div>
      <p style={note}>通信の下書きは毎週金曜 9:00 に自動でつくられます（ひろばへの投稿は、確認して「配信する」を押したときだけ）。</p>
      {!confirming ? (
        <button type="button" onClick={() => setConfirming(true)} style={{ ...small(false), alignSelf: "flex-start" }}>QRコードを作り直す</button>
      ) : (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: 12, borderRadius: 12, background: C.accentSoft, border: `1px solid ${C.accent}` }}>
          <span style={{ fontSize: 14, color: C.accentPale }}>作り直すと、いま貼ってあるQRコードは使えなくなります。印刷し直してください。</span>
          <button type="button" disabled={busy !== null} style={small(true)}
            onClick={async () => { const ok = await run("rotate", "QRコードを作り直", async () => ({ error: (await supabase.rpc("rotate_station_checkin_token", { p_workspace_id: data.workspace.id })).error })); if (ok) setConfirming(false); }}>
            作り直す
          </button>
          <button type="button" onClick={() => setConfirming(false)} style={small(false)}>やめる</button>
        </div>
      )}
      <Status error={error} done={done} />
    </Section>
  );
}

// ---------- 共通の部品 ----------
function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} style={{ display: "flex", flexDirection: "column", gap: 14, padding: 22, borderRadius: 20, background: C.passport, border: `1px solid ${C.lineStrong}`, scrollMarginTop: 16 }}>
      <h2 style={{ margin: 0, fontSize: 18 }}>{title}</h2>
      {children}
    </section>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: 12 }}>{children}</div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, color: C.sub }}>
      {label}
      {children}
    </label>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>{children}</div>;
}

function Status({ error, done }: { error: string | null; done: string | null }) {
  if (error) return <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>;
  if (done) return <p role="status" style={{ margin: 0, fontSize: 14, color: C.done }}>{done}</p>;
  return null;
}

const note: CSSProperties = { margin: 0, fontSize: 14, lineHeight: 1.7, color: C.sub };

const input: CSSProperties = {
  height: 42, boxSizing: "border-box", borderRadius: 10, border: `1px solid ${C.lineStrong}`, background: C.input,
  color: C.text, padding: "0 12px", fontSize: 14, fontFamily: "inherit", minWidth: 0,
};

const textarea: CSSProperties = { ...input, height: "auto", padding: "10px 12px", lineHeight: 1.6, resize: "vertical" };

const linkBtn: CSSProperties = {
  display: "inline-flex", alignItems: "center", minHeight: 42, padding: "0 16px", borderRadius: 999, border: `1px solid ${C.accent}`,
  color: C.accentText, textDecoration: "none", fontSize: 14,
};

function primary(disabled: boolean): CSSProperties {
  return {
    minHeight: 42, padding: "0 20px", borderRadius: 12, border: "none", background: C.accent, color: C.accentInk,
    fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
  };
}

function small(strong: boolean): CSSProperties {
  return {
    minHeight: 36, padding: "0 14px", borderRadius: 999, fontSize: 13, fontFamily: "inherit", cursor: "pointer",
    ...(strong ? { border: "none", background: C.done, color: C.ink, fontWeight: 700 } : { border: `1px solid ${C.lineBright}`, background: "transparent", color: C.text }),
  };
}
