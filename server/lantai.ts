import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

const DAY = 86400000;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
/** "theme" 不是一宫：它是六宫轻重那一段解读，和六宫报告存在同一张表里。 */
const PALACES = ["benming", "ming", "health", "career", "wealth", "spouse", "child", "theme"] as const;
const MESSAGE_WINDOW = 100;

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Account = { id: string; login_name: string };

export function createLantai(file = process.env.LANTAI_DB || resolve(".data/lantai.sqlite")) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY,
      login_name TEXT NOT NULL UNIQUE,
      passphrase_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions(
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS natals(
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      gender TEXT NOT NULL,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      day INTEGER NOT NULL,
      hour INTEGER,
      minute INTEGER NOT NULL DEFAULT 0,
      hour_unknown INTEGER NOT NULL DEFAULT 0,
      place_name TEXT NOT NULL,
      longitude REAL NOT NULL,
      latitude REAL NOT NULL,
      timezone REAL NOT NULL DEFAULT 8,
      mbti TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS palace_readings(
      id TEXT PRIMARY KEY,
      natal_id TEXT NOT NULL REFERENCES natals(id),
      palace TEXT NOT NULL,
      body TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      prompt_rev TEXT NOT NULL DEFAULT '',
      generated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages(
      id TEXT PRIMARY KEY,
      natal_id TEXT NOT NULL REFERENCES natals(id),
      palace TEXT NOT NULL,
      seq INTEGER NOT NULL,
      role TEXT NOT NULL,
      body TEXT NOT NULL,
      at INTEGER NOT NULL,
      UNIQUE(natal_id, palace, seq)
    );
    CREATE INDEX IF NOT EXISTS natals_user ON natals(user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS readings_natal ON palace_readings(natal_id, palace, generated_at DESC);
    CREATE INDEX IF NOT EXISTS messages_natal ON messages(natal_id, palace, seq);
  `);

  const rates = new Map<string, { count: number; until: number }>();
  function limited(key: string, max: number, window = 60000) {
    const at = Date.now();
    if (rates.size > 5000) for (const [k, v] of rates) if (v.until < at) rates.delete(k);
    let row = rates.get(key);
    if (!row || row.until < at) {
      row = { count: 0, until: at + window };
      rates.set(key, row);
    }
    if (++row.count > max) throw new ApiError(429, "慢一点，再试一次。");
  }

  function current(req: IncomingMessage): Account | undefined {
    const token = /(?:^|;\s*)lantai_session=([^;]+)/.exec(req.headers.cookie || "")?.[1];
    if (!token) return;
    return db
      .prepare(
        "SELECT u.id, u.login_name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?",
      )
      .get(sha(token), Date.now()) as Account | undefined;
  }

  function required(req: IncomingMessage) {
    const user = current(req);
    if (!user) throw new ApiError(401, "请先留下用户名和暗号。");
    return user;
  }

  function cookie(res: ServerResponse, token: string, age = 365 * 86400) {
    res.setHeader(
      "set-cookie",
      `lantai_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${process.env.COOKIE_SECURE === "1" ? "; Secure" : ""}`,
    );
  }

  function openSession(res: ServerResponse, userId: string) {
    const now = Date.now();
    const token = randomBytes(32).toString("base64url");
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(sha(token), userId, now + 365 * DAY);
    db.prepare("UPDATE users SET last_seen_at=? WHERE id=?").run(now, userId);
    cookie(res, token);
  }

  function natalPublic(row: Record<string, unknown>) {
    return {
      id: row.id,
      name: row.name,
      gender: row.gender,
      year: row.year,
      month: row.month,
      day: row.day,
      hour: row.hour,
      minute: row.minute,
      hourUnknown: Boolean(row.hour_unknown),
      place: {
        name: row.place_name,
        longitude: row.longitude,
        latitude: row.latitude,
        timezone: row.timezone,
      },
      mbti: row.mbti || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function listNatals(userId: string) {
    return db
      .prepare("SELECT * FROM natals WHERE user_id=? ORDER BY updated_at DESC")
      .all(userId)
      .map((row) => natalPublic(row as Record<string, unknown>));
  }

  function ownedNatal(userId: string, natalId: string) {
    const row = db.prepare("SELECT * FROM natals WHERE id=? AND user_id=?").get(natalId, userId) as
      | Record<string, unknown>
      | undefined;
    if (!row) throw new ApiError(404, "这份生辰找不到了。");
    return row;
  }

  function readNatal(body: Record<string, unknown>) {
    const name = clean(body.name, 20);
    const gender = body.gender === "female" || body.gender === "male" ? body.gender : "";
    if (!gender) throw new ApiError(400, "请选择性别。");
    const year = numberIn(body.year, 1900, 2100);
    const month = numberIn(body.month, 1, 12);
    const day = numberIn(body.day, 1, 31);
    const hourUnknown = body.hourUnknown === true || body.hour == null;
    const hour = hourUnknown ? null : numberIn(body.hour, 0, 23);
    const minute = hourUnknown ? 0 : numberIn(body.minute ?? 0, 0, 59);
    const place = body.place as Record<string, unknown> | undefined;
    const placeName = clean(place?.name, 40);
    const longitude = typeof place?.longitude === "number" ? place.longitude : Number(place?.longitude);
    const latitude = typeof place?.latitude === "number" ? place.latitude : Number(place?.latitude);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) throw new ApiError(400, "请选择出生的城市。");
    const timezone = typeof place?.timezone === "number" ? place.timezone : 8;
    const mbti = typeof body.mbti === "string" ? body.mbti.trim().toUpperCase() : "";
    if (!/^(E|I)(N|S)(T|F)(J|P)$/.test(mbti)) throw new ApiError(400, "请选择 MBTI。");
    return { name, gender, year, month, day, hour, minute, hourUnknown, placeName, longitude, latitude, timezone, mbti };
  }

  async function handle(req: IncomingMessage, res: ServerResponse, next?: () => void) {
    const url = new URL(req.url || "/", "http://local");
    const method = req.method || "GET";
    let path = url.pathname;
    if (path === "/api/lantai" || path.startsWith("/api/lantai/")) path = path.slice("/api/lantai".length) || "/";
    if (!["GET", "POST"].includes(method)) {
      res.statusCode = 405;
      res.end();
      return;
    }
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    const send = (data: unknown) => res.end(JSON.stringify(data));
    try {
      if (method !== "GET") {
        const origin = req.headers.origin;
        const allowed = (process.env.APP_ORIGIN || `http://${req.headers.host}`)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (origin && !allowed.includes(origin)) throw new ApiError(403, "请从这片星空重新进入。");
        if (!req.headers["content-type"]?.startsWith("application/json")) throw new ApiError(415, "请求格式不正确。");
      }
      limited(`all:${clientAddress(req)}`, 240);

      if (path === "/session" && method === "GET") {
        const user = current(req);
        send({
          user: user ? { id: user.id, loginName: user.login_name } : null,
          natals: user ? listNatals(user.id) : [],
        });
        return;
      }

      if (path === "/login" && method === "POST") {
        limited(`login:${clientAddress(req)}`, 10, 15 * 60000);
        const body = await readJson(req);
        const loginName = clean(body.name, 24);
        const secret = typeof body.secret === "string" ? body.secret : "";
        if (secret.length < 4 || secret.length > 64) throw new ApiError(400, "暗号再写长一点。");
        const now = Date.now();
        if (body.intent === "open") {
          const taken = db.prepare("SELECT id FROM users WHERE login_name=?").get(loginName);
          if (taken) throw new ApiError(409, "这个名字已经留下过了。");
          const id = randomUUID();
          db.prepare("INSERT INTO users (id, login_name, passphrase_hash, created_at, last_seen_at) VALUES(?,?,?,?,?)").run(
            id,
            loginName,
            hashPassword(secret),
            now,
            now,
          );
          openSession(res, id);
          send({ user: { id, loginName }, natals: [] });
          return;
        }
        if (body.intent === "return") {
          const row = db.prepare("SELECT * FROM users WHERE login_name=?").get(loginName) as
            | { id: string; passphrase_hash: string; login_name: string }
            | undefined;
          if (!row || !checkPassword(secret, row.passphrase_hash)) throw new ApiError(404, "对不上这颗星。");
          openSession(res, row.id);
          send({ user: { id: row.id, loginName: row.login_name }, natals: listNatals(row.id) });
          return;
        }
        throw new ApiError(400, "没听懂。");
      }

      if (path === "/logout" && method === "POST") {
        const token = /(?:^|;\s*)lantai_session=([^;]+)/.exec(req.headers.cookie || "")?.[1];
        if (token) db.prepare("DELETE FROM sessions WHERE token=?").run(sha(token));
        cookie(res, "", 0);
        send({ ok: true });
        return;
      }

      if (path === "/natals" && method === "GET") {
        const user = required(req);
        send({ natals: listNatals(user.id) });
        return;
      }

      if (path === "/natals" && method === "POST") {
        const user = required(req);
        const body = await readJson(req, 8000);
        const natal = readNatal(body);
        const now = Date.now();
        const id = randomUUID();
        db.prepare(
          `INSERT INTO natals (id, user_id, name, gender, year, month, day, hour, minute, hour_unknown, place_name, longitude, latitude, timezone, mbti, created_at, updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          id,
          user.id,
          natal.name,
          natal.gender,
          natal.year,
          natal.month,
          natal.day,
          natal.hour,
          natal.minute,
          natal.hourUnknown ? 1 : 0,
          natal.placeName,
          natal.longitude,
          natal.latitude,
          natal.timezone,
          natal.mbti,
          now,
          now,
        );
        send({ natal: natalPublic(ownedNatal(user.id, id)) });
        return;
      }

      const natalGet = /^\/natals\/([^/]+)$/.exec(path);
      if (natalGet && method === "GET") {
        const user = required(req);
        send({ natal: natalPublic(ownedNatal(user.id, decodeURIComponent(natalGet[1]))) });
        return;
      }

      if (path === "/natals/mbti" && method === "POST") {
        const user = required(req);
        const body = await readJson(req);
        const natalId = typeof body.natalId === "string" ? body.natalId : "";
        ownedNatal(user.id, natalId);
        const mbti = typeof body.mbti === "string" ? body.mbti.trim().toUpperCase() : "";
        if (!/^(E|I)(N|S)(T|F)(J|P)$/.test(mbti)) throw new ApiError(400, "请选择 MBTI。");
        db.prepare("UPDATE natals SET mbti=?, updated_at=? WHERE id=?").run(mbti, Date.now(), natalId);
        send({ ok: true });
        return;
      }

      if (path === "/readings" && method === "GET") {
        const user = required(req);
        const natalId = url.searchParams.get("natalId") || "";
        const palace = url.searchParams.get("palace") || "";
        ownedNatal(user.id, natalId);
        if (palace) {
          if (!PALACES.includes(palace as (typeof PALACES)[number])) throw new ApiError(400, "没有这一宫。");
          const row = db
            .prepare(
              "SELECT palace, body, model, prompt_rev, generated_at FROM palace_readings WHERE natal_id=? AND palace=? ORDER BY generated_at DESC LIMIT 1",
            )
            .get(natalId, palace) as { palace: string; body: string } | undefined;
          send({ reading: row ? { palace: row.palace, body: row.body } : null });
          return;
        }
        const rows = db
          .prepare(
            `SELECT palace, body FROM palace_readings
             WHERE natal_id=? AND generated_at IN (
               SELECT MAX(generated_at) FROM palace_readings WHERE natal_id=? GROUP BY palace
             )`,
          )
          .all(natalId, natalId) as Array<{ palace: string; body: string }>;
        send({ readings: Object.fromEntries(rows.map((row) => [row.palace, row.body])) });
        return;
      }

      if (path === "/readings" && method === "POST") {
        const user = required(req);
        const body = await readJson(req, 24000);
        const natalId = typeof body.natalId === "string" ? body.natalId : "";
        const palace = typeof body.palace === "string" ? body.palace : "";
        const text = typeof body.body === "string" ? body.body.trim() : "";
        if (!PALACES.includes(palace as (typeof PALACES)[number])) throw new ApiError(400, "没有这一宫。");
        if (!text || text.length > 16000) throw new ApiError(400, "这篇报告太长了。");
        ownedNatal(user.id, natalId);
        const now = Date.now();
        db.prepare(
          "INSERT INTO palace_readings (id, natal_id, palace, body, model, prompt_rev, generated_at) VALUES(?,?,?,?,?,?,?)",
        ).run(
          randomUUID(),
          natalId,
          palace,
          text,
          typeof body.model === "string" ? body.model.slice(0, 80) : "",
          typeof body.promptRev === "string" ? body.promptRev.slice(0, 40) : "",
          now,
        );
        db.prepare("UPDATE natals SET updated_at=? WHERE id=?").run(now, natalId);
        send({ ok: true });
        return;
      }

      if (path === "/messages" && method === "GET") {
        const user = required(req);
        const natalId = url.searchParams.get("natalId") || "";
        const palace = url.searchParams.get("palace") || "benming";
        if (!PALACES.includes(palace as (typeof PALACES)[number])) throw new ApiError(400, "没有这一宫。");
        ownedNatal(user.id, natalId);
        const rows = db
          .prepare(
            "SELECT seq, role, body, at FROM messages WHERE natal_id=? AND palace=? ORDER BY seq DESC LIMIT ?",
          )
          .all(natalId, palace, MESSAGE_WINDOW) as Array<{ seq: number; role: string; body: string; at: number }>;
        send({
          messages: rows.reverse().map((row) => ({
            role: row.role === "guide" ? "guide" : "user",
            text: row.body,
            at: row.at,
          })),
        });
        return;
      }

      if (path === "/messages" && method === "POST") {
        const user = required(req);
        const body = await readJson(req, 8000);
        const natalId = typeof body.natalId === "string" ? body.natalId : "";
        const palace = typeof body.palace === "string" ? body.palace : "benming";
        const role = body.role === "guide" ? "guide" : body.role === "user" ? "user" : "";
        const text = typeof body.body === "string" ? body.body.trim() : "";
        if (!PALACES.includes(palace as (typeof PALACES)[number])) throw new ApiError(400, "没有这一宫。");
        if (!role) throw new ApiError(400, "这句话分不清是谁说的。");
        if (!text || text.length > 2000) throw new ApiError(400, "这句话太长了。");
        ownedNatal(user.id, natalId);
        const now = Date.now();
        const last = db
          .prepare("SELECT MAX(seq) AS seq FROM messages WHERE natal_id=? AND palace=?")
          .get(natalId, palace) as { seq: number | null };
        const seq = (last.seq || 0) + 1;
        db.prepare("INSERT INTO messages (id, natal_id, palace, seq, role, body, at) VALUES(?,?,?,?,?,?,?)").run(
          randomUUID(),
          natalId,
          palace,
          seq,
          role,
          text,
          now,
        );
        db.prepare("UPDATE natals SET updated_at=? WHERE id=?").run(now, natalId);
        send({ ok: true, seq });
        return;
      }

      if (next) {
        next();
        return;
      }
      throw new ApiError(404, "没有这个接口。");
    } catch (error) {
      const fail = error instanceof ApiError ? error : new ApiError(500, "这一步没有走通。");
      if (!(error instanceof ApiError)) console.error(error);
      res.statusCode = fail.status;
      send({ error: fail.message });
    }
  }

  return {
    handle,
    close() {
      db.close();
    },
  };
}

function hashPassword(secret: string) {
  const salt = randomBytes(16).toString("base64url");
  const hash = scryptSync(secret, salt, 32).toString("base64url");
  return `scrypt$${salt}$${hash}`;
}

function checkPassword(secret: string, stored: string) {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const next = scryptSync(secret, salt, 32);
  const prev = Buffer.from(hash, "base64url");
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

function clean(value: unknown, max: number) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max || /[\u0000-\u0008]/.test(text)) throw new ApiError(400, `请写 1–${max} 个字。`);
  return text;
}

function numberIn(value: unknown, min: number, max: number) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(400, "数字不对。");
  return n;
}

function clientAddress(req: IncomingMessage) {
  const direct = req.socket.remoteAddress || "";
  const local = direct === "127.0.0.1" || direct === "::1" || direct === "::ffff:127.0.0.1";
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const fromProxy = raw?.split(",")[0]?.trim();
  return local && fromProxy ? fromProxy : direct || "local";
}

async function readJson(req: IncomingMessage, max = 8000): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new ApiError(413, "这段内容太长了。");
    chunks.push(Buffer.from(chunk));
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw 0;
    return parsed as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "请求格式不正确。");
  }
}

export function lantaiPlugin(): Plugin {
  const attach = (server: {
    middlewares: { use: (path: string, fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void };
    httpServer?: { once: (event: string, fn: () => void) => void };
  }) => {
    const service = createLantai();
    server.middlewares.use("/api/lantai", (req, res, next) => void service.handle(req, res, next));
    server.httpServer?.once("close", service.close);
  };
  return {
    name: "lantai",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
