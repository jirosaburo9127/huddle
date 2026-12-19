// Supabase Edge Function: Huddle の読み取り専用 MCP サーバー
//
// Claude (Claude Duet / claude.ai のカスタムコネクタ) から Huddle の
// 未読・メンション・検索・タスク・予定を読むためのエンドポイント。
//
// - 方式: MCP Streamable HTTP (POST に JSON-RPC、レスポンスは application/json)
// - 認証: Authorization: Bearer <HUDDLE_MCP_TOKEN> (claude.ai の「API key」方式)
// - 対象ユーザー: HUDDLE_MCP_USER_ID の 1 人だけ (個人利用)
// - 読み取り専用: insert/update/delete は一切しない
//
// service role で RLS をバイパスするため、すべてのクエリは
// 「対象ユーザーが channel_members に入っているチャンネル」に必ず絞る。
// (memberChannels() を経由しないデータ取得を足さないこと)
//
// 必要な secrets:
//   HUDDLE_MCP_TOKEN    … ランダムな長い文字列 (Claude 側に貼る値)
//   HUDDLE_MCP_USER_ID  … 対象ユーザーの profiles.id
// デプロイ: supabase functions deploy huddle-mcp --no-verify-jwt

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MCP_TOKEN = Deno.env.get("HUDDLE_MCP_TOKEN") ?? "";
const USER_ID = Deno.env.get("HUDDLE_MCP_USER_ID") ?? "";
const APP_URL = "https://huddle-sigma-flax.vercel.app";

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_CONTENT_CHARS = 1500; // 1 メッセージあたりの最大文字数 (長文はカット)

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ───────────────────────── 型 ─────────────────────────

type JsonRpcId = string | number | null;
type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
};

type ChannelInfo = {
  id: string;
  name: string;
  slug: string;
  is_dm: boolean;
  is_private: boolean;
  muted: boolean;
  last_read_at: string | null;
  workspace_name: string;
  workspace_slug: string;
};

type MessageRow = {
  id: string;
  channel_id: string;
  user_id: string;
  parent_id: string | null;
  content: string;
  created_at: string;
  reply_count: number;
};

class ToolError extends Error {}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ───────────────────────── 認証 ─────────────────────────

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

// タイミング攻撃対策: ハッシュ同士を定数時間で比較する
async function isAuthorized(req: Request): Promise<boolean> {
  if (MCP_TOKEN.length < 32 || !USER_ID) return false;
  const header = req.headers.get("authorization") ?? "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  const [a, b] = await Promise.all([sha256(m[1].trim()), sha256(MCP_TOKEN)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ───────────────────────── データ取得ヘルパー ─────────────────────────

// 対象ユーザーが参加しているチャンネル (アーカイブ除外)。全ツールの権限境界。
async function memberChannels(): Promise<Map<string, ChannelInfo>> {
  const { data: members, error } = await supabase
    .from("channel_members")
    .select("channel_id, last_read_at, muted")
    .eq("user_id", USER_ID);
  if (error) throw new Error(`channel_members: ${error.message}`);
  const ids = (members ?? []).map((m) => m.channel_id as string);
  const result = new Map<string, ChannelInfo>();
  if (ids.length === 0) return result;

  const { data: channels, error: chErr } = await supabase
    .from("channels")
    .select("id, name, slug, is_dm, is_private, is_archived, workspace_id")
    .in("id", ids);
  if (chErr) throw new Error(`channels: ${chErr.message}`);

  const wsIds = [...new Set((channels ?? []).map((c) => c.workspace_id as string))];
  const { data: workspaces, error: wsErr } = await supabase
    .from("workspaces")
    .select("id, name, slug")
    .in("id", wsIds);
  if (wsErr) throw new Error(`workspaces: ${wsErr.message}`);
  const wsMap = new Map((workspaces ?? []).map((w) => [w.id as string, w]));
  const memMap = new Map((members ?? []).map((m) => [m.channel_id as string, m]));

  for (const c of channels ?? []) {
    if (c.is_archived) continue;
    const ws = wsMap.get(c.workspace_id as string);
    const mem = memMap.get(c.id as string);
    result.set(c.id as string, {
      id: c.id as string,
      name: c.name as string,
      slug: c.slug as string,
      is_dm: !!c.is_dm,
      is_private: !!c.is_private,
      muted: !!mem?.muted,
      last_read_at: (mem?.last_read_at as string | null) ?? null,
      workspace_name: (ws?.name as string) ?? "",
      workspace_slug: (ws?.slug as string) ?? "",
    });
  }
  return result;
}

async function profileNames(userIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", ids);
  if (error) throw new Error(`profiles: ${error.message}`);
  return new Map((data ?? []).map((p) => [p.id as string, (p.display_name as string) ?? "(不明)"]));
}

// DM のチャンネル名は内部的な値なので、相手の名前に置き換える
async function dmPartnerNames(channels: ChannelInfo[]): Promise<Map<string, string>> {
  const dmIds = channels.filter((c) => c.is_dm).map((c) => c.id);
  if (dmIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from("channel_members")
    .select("channel_id, user_id")
    .in("channel_id", dmIds)
    .neq("user_id", USER_ID);
  if (error) throw new Error(`dm members: ${error.message}`);
  const names = await profileNames((data ?? []).map((r) => r.user_id as string));
  const out = new Map<string, string[]>();
  for (const r of data ?? []) {
    const list = out.get(r.channel_id as string) ?? [];
    list.push(names.get(r.user_id as string) ?? "(不明)");
    out.set(r.channel_id as string, list);
  }
  return new Map([...out].map(([k, v]) => [k, `DM: ${v.join(", ")}`]));
}

function channelLabel(c: ChannelInfo, dmNames: Map<string, string>): string {
  const name = c.is_dm ? dmNames.get(c.id) ?? "DM" : `#${c.name}`;
  return `${c.workspace_name} / ${name}`;
}

function channelUrl(c: ChannelInfo): string {
  return `${APP_URL}/${c.workspace_slug}/${c.slug}`;
}

function toJst(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
}

function truncate(s: string): string {
  return s.length > MAX_CONTENT_CHARS ? s.slice(0, MAX_CONTENT_CHARS) + "…(省略)" : s;
}

async function formatMessages(
  rows: MessageRow[],
  channels: Map<string, ChannelInfo>,
  dmNames: Map<string, string>,
) {
  const names = await profileNames(rows.map((r) => r.user_id));
  return rows.map((r) => {
    const c = channels.get(r.channel_id)!;
    return {
      message_id: r.id,
      channel: channelLabel(c, dmNames),
      channel_id: r.channel_id,
      author: names.get(r.user_id) ?? "(不明)",
      is_me: r.user_id === USER_ID,
      sent_at: toJst(r.created_at),
      is_thread_reply: !!r.parent_id,
      reply_count: r.reply_count ?? 0,
      content: truncate(r.content ?? ""),
      url: channelUrl(c),
    };
  });
}

// 表示対象のメッセージだけに絞る共通条件 (削除済み・システム投稿を除外)
const MESSAGE_COLUMNS = "id, channel_id, user_id, parent_id, content, created_at, reply_count";

function clampInt(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === "number" ? Math.floor(v) : def;
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : def));
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86400_000).toISOString();
}

// ───────────────────────── ツール実装 ─────────────────────────

async function toolListChannels() {
  const channels = await memberChannels();
  const list = [...channels.values()];
  const dmNames = await dmPartnerNames(list);

  // 未読件数 = 最終既読以降の他人のメッセージ (削除・システム投稿を除く)
  const counts = await Promise.all(
    list.map(async (c) => {
      let q = supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("channel_id", c.id)
        .neq("user_id", USER_ID)
        .is("deleted_at", null)
        .is("system_event", null);
      if (c.last_read_at) q = q.gt("created_at", c.last_read_at);
      const { count, error } = await q;
      if (error) throw new Error(`unread count: ${error.message}`);
      return count ?? 0;
    }),
  );

  return list
    .map((c, i) => ({
      channel_id: c.id,
      channel: channelLabel(c, dmNames),
      type: c.is_dm ? "dm" : c.is_private ? "private" : "public",
      muted: c.muted,
      unread_count: counts[i],
      url: channelUrl(c),
    }))
    .sort((a, b) => b.unread_count - a.unread_count);
}

async function toolGetUnread(args: Record<string, unknown>) {
  const limitPerChannel = clampInt(args.limit_per_channel, 20, 1, 50);
  const includeMuted = args.include_muted === true;
  const channelId = typeof args.channel_id === "string" ? args.channel_id : null;

  const channels = await memberChannels();
  if (channelId && !channels.has(channelId)) throw new ToolError("そのチャンネルには参加していません");
  const targets = [...channels.values()].filter((c) =>
    channelId ? c.id === channelId : includeMuted || !c.muted
  );
  const dmNames = await dmPartnerNames(targets);

  const perChannel = await Promise.all(
    targets.map(async (c) => {
      let q = supabase
        .from("messages")
        .select(MESSAGE_COLUMNS)
        .eq("channel_id", c.id)
        .neq("user_id", USER_ID)
        .is("deleted_at", null)
        .is("system_event", null)
        .order("created_at", { ascending: false })
        .limit(limitPerChannel);
      // 既読記録が無いチャンネルは直近 7 日に限定 (全履歴を返さない)
      q = q.gt("created_at", c.last_read_at ?? daysAgoIso(7));
      const { data, error } = await q;
      if (error) throw new Error(`unread messages: ${error.message}`);
      return ((data ?? []) as MessageRow[]).reverse();
    }),
  );

  const rows = perChannel.flat();
  const messages = await formatMessages(rows, channels, dmNames);
  return {
    note: "既読位置以降の他メンバーの投稿。チャンネルごとに古い順。",
    total: messages.length,
    messages,
  };
}

async function toolGetMentions(args: Record<string, unknown>) {
  const days = clampInt(args.days, 7, 1, 60);
  const limit = clampInt(args.limit, 30, 1, 100);
  const channels = await memberChannels();
  const channelIds = [...channels.keys()];
  if (channelIds.length === 0) return { total: 0, messages: [] };

  // 自分宛メンション + @channel 系メンション
  const { data: mentionRows, error } = await supabase
    .from("mentions")
    .select("message_id, mentioned_user_id, mention_type")
    .or(`mentioned_user_id.eq.${USER_ID},mention_type.eq.channel`);
  if (error) throw new Error(`mentions: ${error.message}`);
  const typeByMessage = new Map<string, string>();
  for (const m of mentionRows ?? []) {
    const id = m.message_id as string;
    // 個人宛を優先して記録
    if (m.mentioned_user_id === USER_ID || !typeByMessage.has(id)) {
      typeByMessage.set(id, m.mentioned_user_id === USER_ID ? "あなた宛" : "@channel");
    }
  }
  const messageIds = [...typeByMessage.keys()];
  if (messageIds.length === 0) return { total: 0, messages: [] };

  // ID 数が多い場合に URL 長制限を超えないよう分割して取得
  const rows: MessageRow[] = [];
  for (let i = 0; i < messageIds.length; i += 200) {
    const { data, error: mErr } = await supabase
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .in("id", messageIds.slice(i, i + 200))
      .in("channel_id", channelIds)
      .neq("user_id", USER_ID)
      .is("deleted_at", null)
      .gt("created_at", daysAgoIso(days));
    if (mErr) throw new Error(`mention messages: ${mErr.message}`);
    rows.push(...((data ?? []) as MessageRow[]));
  }
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const picked = rows.slice(0, limit);

  const dmNames = await dmPartnerNames([...channels.values()]);
  const formatted = await formatMessages(picked, channels, dmNames);
  return {
    note: `直近 ${days} 日のメンション (新しい順)`,
    total: formatted.length,
    messages: formatted.map((m) => ({ ...m, mention: typeByMessage.get(m.message_id) })),
  };
}

async function toolGetChannelMessages(args: Record<string, unknown>) {
  const channelId = typeof args.channel_id === "string" ? args.channel_id : "";
  const limit = clampInt(args.limit, 30, 1, 100);
  const channels = await memberChannels();
  const c = channels.get(channelId);
  if (!c) throw new ToolError("channel_id が不正か、そのチャンネルに参加していません。list_channels で確認してください");

  let q = supabase
    .from("messages")
    .select(MESSAGE_COLUMNS)
    .eq("channel_id", channelId)
    .is("deleted_at", null)
    .is("system_event", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (args.thread_id !== undefined) {
    // スレッド指定: 親メッセージ + 返信。フィルタ文字列に埋め込むので UUID 形式のみ許可
    const threadId = String(args.thread_id);
    if (!UUID_RE.test(threadId)) throw new ToolError("thread_id は message_id (UUID) を指定してください");
    q = q.or(`id.eq.${threadId},parent_id.eq.${threadId}`);
  }
  const { data, error } = await q;
  if (error) throw new Error(`channel messages: ${error.message}`);
  const dmNames = await dmPartnerNames([c]);
  const messages = await formatMessages(((data ?? []) as MessageRow[]).reverse(), channels, dmNames);
  return { channel: channelLabel(c, dmNames), url: channelUrl(c), messages };
}

async function toolSearch(args: Record<string, unknown>) {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) throw new ToolError("query を指定してください");
  const limit = clampInt(args.limit, 30, 1, 100);
  const channels = await memberChannels();
  const channelIds = [...channels.keys()];
  if (channelIds.length === 0) return { total: 0, messages: [] };

  // PostgREST の ilike パターン用にワイルドカードをエスケープ
  const escaped = query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const { data, error } = await supabase
    .from("messages")
    .select(MESSAGE_COLUMNS)
    .in("channel_id", channelIds)
    .is("deleted_at", null)
    .is("system_event", null)
    .ilike("content", `%${escaped}%`)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`search: ${error.message}`);
  const dmNames = await dmPartnerNames([...channels.values()]);
  const messages = await formatMessages((data ?? []) as MessageRow[], channels, dmNames);
  return { query, total: messages.length, messages };
}

async function toolGetMyTasks(args: Record<string, unknown>) {
  const includeDone = args.include_done === true;
  const channels = await memberChannels();
  const { data: assigned, error } = await supabase
    .from("task_assignees")
    .select("task_id")
    .eq("user_id", USER_ID);
  if (error) throw new Error(`task_assignees: ${error.message}`);
  const ids = (assigned ?? []).map((a) => a.task_id as string);
  if (ids.length === 0) return { total: 0, tasks: [] };

  let q = supabase
    .from("tasks")
    .select("id, channel_id, title, description, status, due_date, created_by, created_at")
    .in("id", ids)
    .order("due_date", { ascending: true, nullsFirst: false });
  if (!includeDone) q = q.neq("status", "done");
  const { data, error: tErr } = await q;
  if (tErr) throw new Error(`tasks: ${tErr.message}`);

  // 参加中チャンネルのタスクだけ返す (退出済みチャンネルは除外)
  const visible = (data ?? []).filter((t) => channels.has(t.channel_id as string));
  const dmNames = await dmPartnerNames([...channels.values()]);
  const creators = await profileNames(visible.map((t) => t.created_by as string));
  const statusLabel: Record<string, string> = { todo: "未着手", in_progress: "進行中", done: "完了" };
  const tasks = visible.map((t) => {
    const c = channels.get(t.channel_id as string)!;
    return {
      title: t.title,
      description: t.description ? truncate(t.description as string) : null,
      status: statusLabel[t.status as string] ?? t.status,
      due_date: t.due_date,
      channel: channelLabel(c, dmNames),
      created_by: creators.get(t.created_by as string) ?? "(不明)",
      url: `${APP_URL}/${c.workspace_slug}/tasks`,
    };
  });
  return { total: tasks.length, tasks };
}

async function toolGetEvents(args: Record<string, unknown>) {
  const days = clampInt(args.days, 14, 1, 90);
  const channels = await memberChannels();
  const channelIds = [...channels.keys()];
  if (channelIds.length === 0) return { total: 0, events: [] };
  const now = new Date();
  const until = new Date(now.getTime() + days * 86400_000);

  const { data, error } = await supabase
    .from("events")
    .select("id, channel_id, title, start_at, location, attendee_ids, created_by")
    .in("channel_id", channelIds)
    .gte("start_at", now.toISOString())
    .lte("start_at", until.toISOString())
    .order("start_at", { ascending: true })
    .limit(100);
  if (error) throw new Error(`events: ${error.message}`);
  const rows = data ?? [];
  const allIds = rows.flatMap((e) => [e.created_by as string, ...((e.attendee_ids as string[]) ?? [])]);
  const names = await profileNames(allIds);
  const dmNames = await dmPartnerNames([...channels.values()]);
  const events = rows.map((e) => {
    const c = channels.get(e.channel_id as string)!;
    const attendees = (e.attendee_ids as string[] | null) ?? [];
    return {
      title: e.title,
      start: toJst(e.start_at as string),
      location: e.location,
      channel: channelLabel(c, dmNames),
      created_by: names.get(e.created_by as string) ?? "(不明)",
      attendees: attendees.map((id) => names.get(id) ?? "(不明)"),
      i_am_attending: attendees.includes(USER_ID),
      url: `${APP_URL}/${c.workspace_slug}/calendar`,
    };
  });
  return { note: `今後 ${days} 日の予定`, total: events.length, events };
}

// ───────────────────────── ツール定義 ─────────────────────────

const TOOLS = [
  {
    name: "list_channels",
    description:
      "Huddle(社内チャット)で自分が参加しているチャンネル・DMの一覧と未読件数を返す。channel_id は他のツールで使う。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => toolListChannels(),
  },
  {
    name: "get_unread_messages",
    description:
      "Huddle の未読メッセージ(自分の既読位置より後の他メンバーの投稿)を取得する。朝のブリーフや『返事が必要なもの』の確認に使う。",
    inputSchema: {
      type: "object",
      properties: {
        channel_id: { type: "string", description: "特定チャンネルだけ見る場合に指定" },
        limit_per_channel: { type: "integer", description: "チャンネルごとの最大件数 (既定20, 最大50)" },
        include_muted: { type: "boolean", description: "ミュート中のチャンネルも含める (既定 false)" },
      },
      additionalProperties: false,
    },
    handler: (a: Record<string, unknown>) => toolGetUnread(a),
  },
  {
    name: "get_mentions",
    description: "Huddle で自分宛(@自分 / @channel)にメンションされた投稿を新しい順に取得する。",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", description: "何日前まで遡るか (既定7, 最大60)" },
        limit: { type: "integer", description: "最大件数 (既定30, 最大100)" },
      },
      additionalProperties: false,
    },
    handler: (a: Record<string, unknown>) => toolGetMentions(a),
  },
  {
    name: "get_channel_messages",
    description: "Huddle の指定チャンネルの直近メッセージを古い順で取得する。thread_id を渡すとそのスレッドだけ。",
    inputSchema: {
      type: "object",
      properties: {
        channel_id: { type: "string", description: "list_channels で得た channel_id" },
        thread_id: { type: "string", description: "スレッドの親 message_id (任意)" },
        limit: { type: "integer", description: "最大件数 (既定30, 最大100)" },
      },
      required: ["channel_id"],
      additionalProperties: false,
    },
    handler: (a: Record<string, unknown>) => toolGetChannelMessages(a),
  },
  {
    name: "search_messages",
    description: "Huddle の参加中チャンネル全体からキーワードでメッセージを検索する(部分一致・新しい順)。",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "検索キーワード" },
        limit: { type: "integer", description: "最大件数 (既定30, 最大100)" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    handler: (a: Record<string, unknown>) => toolSearch(a),
  },
  {
    name: "get_my_tasks",
    description: "Huddle で自分に割り当てられたタスクを期限順に取得する(既定は未完了のみ)。",
    inputSchema: {
      type: "object",
      properties: {
        include_done: { type: "boolean", description: "完了済みも含める (既定 false)" },
      },
      additionalProperties: false,
    },
    handler: (a: Record<string, unknown>) => toolGetMyTasks(a),
  },
  {
    name: "get_upcoming_events",
    description: "Huddle のカレンダーに登録された、参加中チャンネルの今後の予定を取得する。",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", description: "何日先まで (既定14, 最大90)" },
      },
      additionalProperties: false,
    },
    handler: (a: Record<string, unknown>) => toolGetEvents(a),
  },
] as const;

const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

// ───────────────────────── JSON-RPC ─────────────────────────

function rpcResult(id: JsonRpcId, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function handleRpc(msg: JsonRpcRequest): Promise<unknown | null> {
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined;

  switch (msg.method) {
    case "initialize": {
      const requested = String(msg.params?.protocolVersion ?? "");
      const version = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : SUPPORTED_PROTOCOL_VERSIONS[0];
      return rpcResult(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "huddle", title: "Huddle", version: "1.0.0" },
        instructions:
          "Huddle は社内チャットアプリ。このサーバーは読み取り専用で、未読・メンション・検索・タスク・予定を取得できる。まず list_channels か get_unread_messages を使う。",
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: READ_ONLY_ANNOTATIONS,
        })),
      });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${name}`);
      try {
        const result = await tool.handler(args);
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        });
      } catch (e) {
        // ツール内エラーは isError で返す (内部エラーの詳細はログにのみ出す)
        console.error(`[huddle-mcp] ${name} failed:`, e);
        const message = e instanceof ToolError ? e.message : "Huddle からの取得中にエラーが発生しました";
        return rpcResult(id, { content: [{ type: "text", text: message }], isError: true });
      }
    }
    default:
      if (isNotification) return null; // notifications/initialized 等は応答不要
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

// ───────────────────────── HTTP ─────────────────────────

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extra },
  });
}

Deno.serve(async (req) => {
  if (!(await isAuthorized(req))) {
    return json(rpcError(null, -32001, "Unauthorized"), 401, { "WWW-Authenticate": "Bearer" });
  }
  // SSE ストリームは提供しない (Streamable HTTP では GET に 405 を返してよい)
  if (req.method === "GET") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(rpcError(null, -32700, "Parse error"), 400);
  }

  const messages = Array.isArray(body) ? body : [body];
  const responses: unknown[] = [];
  for (const m of messages) {
    if (!m || typeof m !== "object" || typeof (m as JsonRpcRequest).method !== "string") {
      // クライアントからのレスポンス (method 無し) は無視
      continue;
    }
    const r = await handleRpc(m as JsonRpcRequest);
    if (r) responses.push(r);
  }

  if (responses.length === 0) return new Response(null, { status: 202 });
  return json(Array.isArray(body) ? responses : responses[0]);
});
