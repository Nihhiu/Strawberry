// Strawberry — bridge Instagram (experimental) sobre a API web (direct_v2).
//
// Estado: EXPERIMENTAL e não-oficial. Login por cookie de sessão importado do
// browser; a Meta pode expirar o cookie, pedir checkpoint ou mudar endpoints
// sem aviso. Por isso o cliente de rede está isolado em igFetch() — se a API
// mudar, troca-se só aqui. A cookie vive apenas em SESSION_DIR (fora da app).
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBridgeServer, BridgeError } from "../common/bridge-server.mjs";
import { PROVIDER_ID, PLATFORM_NAME, CAPABILITIES, normalizeThread, normalizeItem } from "./normalize.mjs";

const PORT = Number(process.env.PORT ?? 8793);
const API_BASE = (process.env.INSTAGRAM_API_BASE ?? "https://www.instagram.com").replace(/\/$/, "");
const SESSION_DIR =
  process.env.STRAWBERRY_SESSION_DIR ??
  process.env.INSTAGRAM_SESSION_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "session");
const COOKIE_FILE = join(SESSION_DIR, "cookie.txt");
const POLL_MS = Number(process.env.INSTAGRAM_POLL_MS ?? 60_000);

let cookie = "";
let myUserId = null;
let auth = { state: "logged_out", detail: "cookie de sessão não importado" };
const threads = new Map(); // threadId -> {title, unread, ts, preview}
const messagesByThread = new Map();
let firstSyncDone = false;
let syncing = null;

function loadCookie() {
  try {
    if (existsSync(COOKIE_FILE)) {
      cookie = readFileSync(COOKIE_FILE, "utf8").trim();
      if (cookie) auth = { state: "logged_in", detail: "sessão por cookie restaurada" };
    }
  } catch { /* sem sessão persistida */ }
}
loadCookie();

function csrfOf(cookieHeader) {
  const m = cookieHeader.match(/(?:^|;\s*)csrftoken=([^;]+)/);
  return m ? m[1] : "";
}

async function igFetch(path, { method = "GET", form } = {}) {
  const cookieHeader = cookie.includes("=") ? cookie : `sessionid=${cookie}`;
  const headers = {
    Cookie: cookieHeader,
    "X-IG-App-ID": "936619652392008",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StrawberryBridge/0.1",
    ...(method !== "GET" ? { "X-CSRFToken": csrfOf(cookieHeader) } : {}),
  };
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: form
      ? { ...headers, "Content-Type": "application/x-www-form-urlencoded" }
      : headers,
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* corpo não-JSON */ }
  if (!res.ok) {
    if (res.status === 403 || res.status === 401) {
      throw new BridgeError(
        `Instagram rejeitou a sessão (${res.status}) — cookie expirado ou checkpoint pendente; importa um cookie novo do browser`,
        502,
      );
    }
    throw new BridgeError(`Instagram API ${res.status}: ${text.slice(0, 160)}`, 502);
  }
  return json;
}

async function syncNow() {
  if (!cookie) return;
  if (syncing) return syncing;
  syncing = (async () => {
    const data = await igFetch("/api/v1/direct_v2/inbox/?limit=20");
    const list = data?.inbox?.threads ?? [];
    for (const thread of list) {
      const norm = normalizeThread(thread);
      if (!norm) continue;
      const prev = threads.get(norm.externalId);
      threads.set(norm.externalId, {
        title: norm.title,
        unread: prev && prev.ts === norm.ts ? prev.unread : norm.unread,
        ts: norm.ts,
        preview: norm.preview,
      });
      if (norm.ts > (prev?.ts ?? 0) && firstSyncDone && norm.preview) {
        const msgs = messagesByThread.get(norm.externalId) ?? [];
        if (!msgs.some((m) => m.text === norm.preview)) {
          await fetchThreadItems(norm.externalId, { broadcastNew: true });
        }
      }
    }
    firstSyncDone = true;
  })().finally(() => { syncing = null; });
  return syncing;
}

async function fetchThreadItems(threadId, { broadcastNew = false } = {}) {
  const data = await igFetch(`/api/v1/direct_v2/threads/${encodeURIComponent(threadId)}/?limit=30`);
  const items = [...(data?.thread?.items ?? [])].reverse(); // API: mais recentes primeiro
  const info = threads.get(threadId);
  const title = info?.title ?? "Instagram";
  const normalized = items
    .map((item) => normalizeItem(item, { threadId, myUserId, title }))
    .filter(Boolean);
  const existing = messagesByThread.get(threadId) ?? [];
  const existingIds = new Set(existing.map((m) => m.id));
  for (const m of normalized) {
    if (!existingIds.has(m.id)) {
      existing.push(m);
      if (broadcastNew && m.side === "in") {
        broadcast("message.created", { conversationId: m.conversationId, message: m });
      }
    }
  }
  messagesByThread.set(threadId, existing.slice(-100));
  return messagesByThread.get(threadId);
}

function requireSession() {
  if (!cookie) throw new BridgeError("Instagram não ligado — importa o cookie de sessão na extensão", 409);
}

const server = createBridgeServer({
  port: PORT,
  capabilities: CAPABILITIES,
  handlers: {
    auth: {
      async status() { return auth; },
      async qr() { throw new BridgeError("o Instagram liga-se por cookie, não por QR", 400); },
      async cookie(body) {
        const value = String(body?.value ?? "").trim();
        if (!value) throw new BridgeError("cookie vazio", 400);
        cookie = value;
        mkdirSync(SESSION_DIR, { recursive: true });
        writeFileSync(COOKIE_FILE, value, { mode: 0o600 });
        try {
          await igFetch("/api/v1/direct_v2/inbox/?limit=1");
          auth = { state: "logged_in", detail: "sessão por cookie (pode expirar; reimporta se a Meta der checkpoint)" };
        } catch (err) {
          auth = { state: "error", detail: String(err?.message ?? err) };
          throw err;
        }
        return auth;
      },
      async logout() {
        cookie = "";
        auth = { state: "logged_out", detail: "sessão terminada nesta bridge" };
        threads.clear(); messagesByThread.clear(); firstSyncDone = false;
        try { rmSync(SESSION_DIR, { recursive: true, force: true }); } catch { /* noop */ }
        return auth;
      },
    },
    async conversations() {
      if (!cookie) return [];
      await syncNow();
      const { buildConversation } = await import("../common/normalize.mjs");
      return [...threads.entries()]
        .map(([externalId, t]) =>
          buildConversation({
            providerId: PROVIDER_ID,
            externalId,
            platformId: "instagram",
            platformName: PLATFORM_NAME,
            title: t.title,
            unread: t.unread,
            ts: t.ts || Date.now(),
            preview: t.preview,
          }),
        )
        .sort((a, b) => b.sortKey - a.sortKey);
    },
    async messages(externalId) {
      requireSession();
      if (messagesByThread.has(externalId)) return messagesByThread.get(externalId);
      return fetchThreadItems(externalId);
    },
    async send(body) {
      requireSession();
      if (body.attachments?.length && !body.text) {
        throw new BridgeError("envio de mídia ainda não suportado nesta bridge (501)", 501);
      }
      const externalId = body.conversationId?.includes(":")
        ? body.conversationId.slice(body.conversationId.indexOf(":") + 1)
        : body.conversationId;
      const data = await igFetch(`/api/v1/direct_v2/threads/${encodeURIComponent(externalId)}/items/`, {
        method: "POST",
        form: { text: body.text ?? "" },
      });
      const { buildMessage } = await import("../common/normalize.mjs");
      const itemId = String(data?.id ?? data?.item?.id ?? `out-${Date.now()}`);
      const message = buildMessage({
        id: `${externalId}:${itemId}`,
        conversationId: `${PROVIDER_ID}:${externalId}`,
        side: "out",
        authorName: "Marina Silva",
        text: body.text ?? "",
        ts: Date.now(),
        platformName: PLATFORM_NAME,
        status: "delivered",
        replyTo: body.replyTo,
      });
      const list = messagesByThread.get(externalId) ?? [];
      list.push(message);
      messagesByThread.set(externalId, list.slice(-100));
      const info = threads.get(externalId);
      if (info) { info.ts = Date.now(); info.preview = body.text ?? ""; }
      return message;
    },
    async edit() { throw new BridgeError("o Instagram web não expõe edição de DM nesta API", 501); },
    async react() { throw new BridgeError("reações não suportadas nesta bridge (501)", 501); },
  },
});

const broadcast = server.broadcast;
server.listen();
if (POLL_MS > 0) {
  setInterval(() => { syncNow().catch(() => {}); }, POLL_MS).unref?.();
}
console.log(`[instagram] bridge experimental em http://127.0.0.1:${PORT} (login por cookie)`);
