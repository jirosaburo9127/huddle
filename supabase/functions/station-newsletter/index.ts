// Supabase Edge Function: ステーション通信の下書きづくり
//
// 2つの呼ばれ方がある:
//   1. pg_cron（毎週金曜 9:00 JST）… X-Mikan-Secret ヘッダーで認証。stations の全 WS について下書きをつくる
//   2. 運営管理画面 … ユーザーの JWT で認証。{ workspace_id } の WS の管理者だけが実行できる
//
// どちらも build_station_newsletter（DB 関数）でデータから下書きをつくり、
// まだハイライトが無ければ Claude Haiku に「今週のハイライト」2〜3文だけ書かせて保存する。
// ひろばへの投稿はしない（運営が画面で確認してから send_station_newsletter で配信する）。
// AI が失敗してもハイライトが空の下書きは残る（運営が手で書ける）。

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
// cron 用の共有シークレット（みかんの定期実行と同じ vault の値を使う）
const CRON_SECRET = Deno.env.get("MIKAN_WEBHOOK_SECRET");
if (!CRON_SECRET) {
  throw new Error("MIKAN_WEBHOOK_SECRET env is required");
}

const MODEL = "claude-haiku-5-5";
const MAX_HIGHLIGHT_CHARS = 400;

const SYSTEM_PROMPT = `あなたは「三重 宇宙プラットフォーム」のような、宇宙をテーマにした地域コミュニティの週刊ニュースレター「ステーション通信」の編集者です。
渡される今週のデータ（決定事項・誕生したチーム・打ち上げたラボ・次のイベント・打ち上げ間近の提案・新しい会員の数）から、冒頭に載せる「今週のハイライト」を書いてください。

# 書き方
- 日本語で2〜3文、合計150文字前後。
- データに書いてあることだけを書く。数字や名前を足したり、推測で盛ったりしない。
- いちばん大きな出来事から書き、最後に読んだ人が次に動ける一言（イベントへの参加、賛同など）を添える。
- やわらかい「です・ます」調。絵文字・記号の装飾・見出し・箇条書きは使わない。
- 個人を名指しで評価しない。
- データがほとんど無い週は、静かな週だったことを短く伝え、ひろばで話してみることを促す。

本文だけを返してください。前置きや説明は不要です。`;

type Json = Record<string, unknown>;

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

function json(body: Json, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// 定数時間で文字列を比べる（シークレットの照合用）
function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

async function writeHighlight(body: unknown, wsName: string): Promise<string | null> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 2000,
      // 短い文章なので考える量は少なくてよい
      output_config: { effort: "low" },
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `コミュニティ名: ${wsName}\n今週のデータ(JSON):\n${JSON.stringify(body)}`,
        },
      ],
    }),
  });
  if (!res.ok) {
    console.error("[station-newsletter] anthropic api failed:", res.status, await res.text());
    return null;
  }
  const data = (await res.json()) as { stop_reason?: string; content: Array<{ type: string; text?: string }> };
  if (data.stop_reason === "refusal") {
    console.error("[station-newsletter] model refused");
    return null;
  }
  const text = data.content
    .filter((c) => c.type === "text" && c.text)
    .map((c) => c.text!)
    .join("")
    .trim();
  return text ? text.slice(0, MAX_HIGHLIGHT_CHARS) : null;
}

// 下書き1件あたり AI にハイライトを書かせてよい回数（空に戻して何度も呼ばれても課金が膨らまないように）
const MAX_AI_RUNS_PER_DRAFT = 3;

// 1つの WS の下書きをつくり、ハイライトが空なら AI に書かせる。
// 呼び出し元には決まった文言だけ返し、詳しいエラーはログにだけ出す。
async function buildFor(workspaceId: string): Promise<Json> {
  const { data: id, error } = await admin.rpc("build_station_newsletter", { p_workspace_id: workspaceId });
  if (error || !id) {
    console.error("[station-newsletter] build failed:", workspaceId, error?.message);
    return { workspace_id: workspaceId, ok: false, error: "下書きをつくれませんでした" };
  }
  const { data: row, error: rowErr } = await admin
    .from("station_newsletters")
    .select("id, body, highlight, ai_runs")
    .eq("id", id as string)
    .single();
  if (rowErr || !row) {
    console.error("[station-newsletter] draft read failed:", workspaceId, rowErr?.message);
    return { workspace_id: workspaceId, ok: false, error: "下書きを読み込めませんでした" };
  }
  if (row.highlight) {
    return { workspace_id: workspaceId, ok: true, newsletter_id: row.id, highlight: "kept" };
  }
  if ((row.ai_runs as number) >= MAX_AI_RUNS_PER_DRAFT) {
    return { workspace_id: workspaceId, ok: true, newsletter_id: row.id, highlight: "limit" };
  }
  // 先に回数を数えてから AI を呼ぶ（同時に何度押されても上限を超えない）
  const { data: counted, error: cntErr } = await admin
    .from("station_newsletters")
    .update({ ai_runs: (row.ai_runs as number) + 1 })
    .eq("id", row.id)
    .eq("ai_runs", row.ai_runs as number)
    .eq("status", "draft")
    .select("id");
  if (cntErr || !counted || counted.length === 0) {
    if (cntErr) console.error("[station-newsletter] ai_runs update failed:", cntErr.message);
    return { workspace_id: workspaceId, ok: true, newsletter_id: row.id, highlight: "busy" };
  }
  const { data: ws } = await admin.from("workspaces").select("name").eq("id", workspaceId).maybeSingle();
  const wsName = (ws?.name as string | undefined) ?? "ステーション";
  const highlight = await writeHighlight(row.body, wsName);
  if (highlight) {
    const { error: upErr } = await admin.from("station_newsletters").update({ highlight }).eq("id", row.id).eq("status", "draft");
    if (upErr) {
      console.error("[station-newsletter] highlight save failed:", upErr.message);
      return { workspace_id: workspaceId, ok: false, newsletter_id: row.id, error: "ハイライトを保存できませんでした" };
    }
  }
  return { workspace_id: workspaceId, ok: true, newsletter_id: row.id, highlight: highlight ? "written" : "failed" };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  // ---------- 1. cron ----------
  const secret = req.headers.get("X-Mikan-Secret");
  if (secret) {
    if (!safeEqual(secret, CRON_SECRET)) return json({ error: "unauthorized" }, 401);
    const { data: stations, error } = await admin.from("stations").select("workspace_id");
    if (error) {
      console.error("[station-newsletter] stations read failed:", error.message);
      return json({ error: "internal error" }, 500);
    }
    const results = [];
    for (const s of stations ?? []) results.push(await buildFor(s.workspace_id as string));
    return json({ results });
  }

  // ---------- 2. 運営管理画面（管理者の JWT） ----------
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: auth } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData.user) return json({ error: "unauthorized" }, 401);

  let workspaceId: string | null = null;
  try {
    const body = (await req.json()) as { workspace_id?: unknown };
    workspaceId = typeof body.workspace_id === "string" ? body.workspace_id : null;
  } catch {
    return json({ error: "invalid body" }, 400);
  }
  if (!workspaceId || !/^[0-9a-f-]{36}$/i.test(workspaceId)) return json({ error: "workspace_id required" }, 400);

  const { data: isAdmin, error: adminErr } = await admin.rpc("is_workspace_admin", {
    p_workspace_id: workspaceId,
    p_user_id: userData.user.id,
  });
  if (adminErr) {
    console.error("[station-newsletter] admin check failed:", adminErr.message);
    return json({ error: "internal error" }, 500);
  }
  if (!isAdmin) return json({ error: "admin only" }, 403);

  return json(await buildFor(workspaceId));
});
