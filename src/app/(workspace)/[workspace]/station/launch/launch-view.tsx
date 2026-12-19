"use client";

import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { LabProposal, LaunchPageData } from "@/lib/station/labs";
import { C, STATION_MONO } from "@/lib/station/theme";
import { StationFrame } from "../station-chrome";

// 打ち上げ成功のお知らせを出しておく期間
const BORN_BANNER_DAYS = 14;

export function LaunchView({ data }: { data: LaunchPageData }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [theme, setTheme] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [votingId, setVotingId] = useState<string | null>(null);
  const [voteError, setVoteError] = useState<string | null>(null);

  const open = data.proposals.filter((p) => p.status === "open");
  const launched = data.proposals.filter((p) => p.status === "launched");
  const [now] = useState(() => Date.now());
  const recentlyBorn = launched.filter((p) => p.launchedAt && now - new Date(p.launchedAt).getTime() < BORN_BANNER_DAYS * 86400000);

  async function submit() {
    const t = theme.trim();
    if (busy || t.length < 2) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("create_lab_proposal", { p_workspace_id: data.workspace.id, p_theme: t, p_description: desc });
    setBusy(false);
    if (e) {
      setError(e.message.includes("too many open proposals") ? "申請中の提案は1人3つまでです。どれかが打ち上がるまで待ってください。" : `申請できませんでした（${e.message}）`);
      return;
    }
    setTheme("");
    setDesc("");
    router.refresh();
  }

  async function vote(p: LabProposal) {
    if (votingId) return;
    setVotingId(p.id);
    setVoteError(null);
    const { error: e } = await supabase.rpc("toggle_lab_support", { p_proposal_id: p.id });
    setVotingId(null);
    if (e) {
      setVoteError(e.message.includes("already launched") ? "この提案はもう打ち上がりました。" : `賛同できませんでした（${e.message}）`);
    }
    router.refresh();
  }

  return (
    <StationFrame workspaceSlug={data.workspace.slug} workspaceName={data.workspace.name}>
      <div className="p-5 sm:p-10" style={{ display: "flex", flexDirection: "column", gap: 32, maxWidth: 1200, width: "100%", boxSizing: "border-box", margin: "0 auto" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 32, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 420px", display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ color: C.accentText, fontSize: 14, letterSpacing: "0.12em", fontFamily: STATION_MONO }}>LAUNCH PAD</span>
            <h1 style={{ margin: 0, fontSize: 30, lineHeight: 1.3 }}>新しいラボの打ち上げ申請</h1>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: C.sub }}>
              「このテーマで部屋をつくりたい」を誰でも提案できます。賛同が{data.goal}人集まると打ち上げ成功。ステーションに新しい惑星が誕生し、賛同した人はそのままラボのメンバーになります。
            </p>
          </div>
          <div style={{ flex: "1 1 420px", display: "flex", flexDirection: "column", gap: 10, padding: 18, borderRadius: 18, background: C.card, border: `1px solid ${C.lineStrong}` }}>
            <label htmlFor="ln-theme" style={{ fontSize: 14, color: C.sub }}>つくりたいラボのテーマ（2〜30文字）</label>
            <input
              id="ln-theme" className="st-input" value={theme} maxLength={30} placeholder="例：宇宙×音楽"
              onChange={(e) => setTheme(e.target.value)} style={input}
            />
            <label htmlFor="ln-desc" style={{ fontSize: 14, color: C.sub }}>どんなことをしたいか（なくても大丈夫）</label>
            <textarea
              id="ln-desc" className="st-input" value={desc} maxLength={200} rows={2} placeholder="例：星の観測データを音にして、曲をつくりたい"
              onChange={(e) => setDesc(e.target.value)} style={{ ...input, height: "auto", padding: "10px 14px", lineHeight: 1.6, resize: "vertical" }}
            />
            <button type="button" onClick={submit} disabled={busy || theme.trim().length < 2} style={primary(busy || theme.trim().length < 2)}>
              {busy ? "申請しています…" : "申請する"}
            </button>
            {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{error}</p>}
          </div>
        </div>

        {recentlyBorn.map((p) => (
          <section
            key={p.id}
            aria-label="誕生した惑星"
            style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 24, padding: "22px 26px", borderRadius: 20, background: C.accentSoft, border: `1px solid ${C.accent}` }}
          >
            <BornPlanet />
            <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontSize: 14, color: C.accentPale }}>打ち上げ成功！ステーションに新しい惑星が誕生しました</span>
              <span style={{ fontSize: 22 }}>ラボ｜{p.theme}</span>
            </div>
            <Link
              href={`/${data.workspace.slug}/station`}
              style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 18px", borderRadius: 999, background: C.accent, color: C.accentInk, textDecoration: "none", fontSize: 14, fontWeight: 700 }}
            >
              ステーションで見る
            </Link>
          </section>
        ))}

        <section aria-label="申請中のラボ" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>発射台で待っているラボ（{open.length}）</h2>
          {voteError && <p role="alert" style={{ margin: 0, fontSize: 14, color: C.danger }}>{voteError}</p>}
          {open.length === 0 && (
            <p style={{ margin: 0, fontSize: 14, color: C.faint, lineHeight: 1.7 }}>いま申請中のラボはありません。最初の提案をしてみましょう。</p>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(320px, 100%), 1fr))", gap: 16 }}>
            {open.map((p) => {
              const left = Math.max(0, data.goal - p.supportCount);
              const pct = Math.min(100, Math.round((p.supportCount / data.goal) * 100));
              const busyThis = votingId === p.id;
              return (
                <article key={p.id} style={{ display: "flex", flexDirection: "column", gap: 12, padding: 20, borderRadius: 18, background: C.card, border: `1px solid ${C.lineStrong}` }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
                    <h3 style={{ margin: 0, fontSize: 19, lineHeight: 1.4, overflowWrap: "anywhere" }}>{p.theme}</h3>
                    <span style={{ flex: "0 0 auto", padding: "3px 10px", borderRadius: 999, fontSize: 13, background: "#1C2547", color: C.sub }}>あと{left}人で打ち上げ</span>
                  </div>
                  {p.description && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: C.sub, overflowWrap: "anywhere" }}>{p.description}</p>}
                  <span style={{ fontSize: 13, color: C.muted }}>提案：{p.proposedBy.name}</span>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div role="progressbar" aria-valuemin={0} aria-valuemax={data.goal} aria-valuenow={p.supportCount} aria-label="賛同の数" style={{ height: 10, borderRadius: 999, background: C.line, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${pct}%`, borderRadius: 999, background: C.accentText }} />
                    </div>
                    <span style={{ fontSize: 14, color: C.sub }}>賛同 {p.supportCount} / {data.goal}人</span>
                  </div>
                  <button type="button" onClick={() => vote(p)} disabled={votingId !== null} style={voteBtn(p.supportedByMe, votingId !== null)}>
                    {busyThis ? "送っています…" : p.supportedByMe ? "賛同しました（取り消す）" : "賛同する"}
                  </button>
                </article>
              );
            })}
          </div>
        </section>

        {launched.length > 0 && (
          <section aria-label="打ち上げに成功したラボ" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>打ち上げに成功したラボ</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              {launched.map((p) => (
                <Link
                  key={p.id}
                  href={p.launchedChannelSlug ? `/${data.workspace.slug}/${p.launchedChannelSlug}` : `/${data.workspace.slug}/station`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 16px", borderRadius: 999, border: `1px solid ${C.accent}`, color: C.text, textDecoration: "none", fontSize: 14 }}
                >
                  <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: C.accent }} />
                  ラボ｜{p.theme}
                  <span style={{ color: C.muted, fontSize: 13 }}>賛同 {p.supportCount}人</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </StationFrame>
  );
}

// 誕生した惑星（単色＋輪。グラデーションは使わない）
function BornPlanet() {
  return (
    <span aria-hidden="true" style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 96, height: 70 }}>
      <span style={{ width: 56, height: 56, borderRadius: "50%", background: C.accent, boxShadow: `0 0 30px ${C.accent}88` }} />
      <span style={{ position: "absolute", left: "50%", top: "50%", width: 92, height: 24, border: `2px solid ${C.accentPale}AA`, borderRadius: "50%", transform: "translate(-50%, -50%) rotate(-16deg)" }} />
    </span>
  );
}

const input: CSSProperties = {
  height: 46, boxSizing: "border-box", borderRadius: 12, border: `1px solid ${C.lineStrong}`, background: C.input,
  color: C.text, padding: "0 14px", fontSize: 15, fontFamily: "inherit", width: "100%",
};

function primary(disabled: boolean): CSSProperties {
  return {
    alignSelf: "flex-start", minHeight: 46, padding: "0 22px", borderRadius: 12, border: "none", background: C.accent, color: C.accentInk,
    fontSize: 15, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1,
  };
}

function voteBtn(on: boolean, disabled: boolean): CSSProperties {
  return {
    minHeight: 44, borderRadius: 12, fontSize: 14, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.7 : 1,
    ...(on ? { background: "transparent", color: C.accentText, border: `1px solid ${C.accent}` } : { background: "#1C2547", color: C.text, border: `1px solid ${C.lineBright}` }),
  };
}
