// server/lantai-host.ts
import http from "node:http";

// server/lantai.ts
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
var DAY = 864e5;
var sha = (text) => createHash("sha256").update(text).digest("hex");
var PALACES = ["benming", "ming", "health", "career", "wealth", "spouse", "child", "theme"];
var MESSAGE_WINDOW = 100;
var ApiError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
  status;
};
function createLantai(file = process.env.LANTAI_DB || resolve(".data/lantai.sqlite")) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 448 });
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
  const rates = /* @__PURE__ */ new Map();
  function limited(key, max, window = 6e4) {
    const at = Date.now();
    if (rates.size > 5e3) {
      for (const [k, v] of rates) if (v.until < at) rates.delete(k);
    }
    let row = rates.get(key);
    if (!row || row.until < at) {
      row = { count: 0, until: at + window };
      rates.set(key, row);
    }
    if (++row.count > max) throw new ApiError(429, "\u6162\u4E00\u70B9\uFF0C\u518D\u8BD5\u4E00\u6B21\u3002");
  }
  function current(req) {
    const token = /(?:^|;\s*)lantai_session=([^;]+)/.exec(req.headers.cookie || "")?.[1];
    if (!token) return;
    return db.prepare(
      "SELECT u.id, u.login_name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?"
    ).get(sha(token), Date.now());
  }
  function required(req) {
    const user = current(req);
    if (!user) throw new ApiError(401, "\u8BF7\u5148\u7559\u4E0B\u7528\u6237\u540D\u548C\u6697\u53F7\u3002");
    return user;
  }
  function cookie(res, token, age = 365 * 86400) {
    res.setHeader(
      "set-cookie",
      `lantai_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${process.env.COOKIE_SECURE === "1" ? "; Secure" : ""}`
    );
  }
  function openSession(res, userId) {
    const now = Date.now();
    const token = randomBytes(32).toString("base64url");
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(sha(token), userId, now + 365 * DAY);
    db.prepare("UPDATE users SET last_seen_at=? WHERE id=?").run(now, userId);
    cookie(res, token);
  }
  function natalPublic(row) {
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
        timezone: row.timezone
      },
      mbti: row.mbti || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
  function listNatals(userId) {
    return db.prepare("SELECT * FROM natals WHERE user_id=? ORDER BY updated_at DESC").all(userId).map((row) => natalPublic(row));
  }
  function ownedNatal(userId, natalId) {
    const row = db.prepare("SELECT * FROM natals WHERE id=? AND user_id=?").get(natalId, userId);
    if (!row) throw new ApiError(404, "\u8FD9\u4EFD\u751F\u8FB0\u627E\u4E0D\u5230\u4E86\u3002");
    return row;
  }
  function readNatal(body) {
    const name = clean(body.name, 20);
    const gender = body.gender === "female" || body.gender === "male" ? body.gender : "";
    if (!gender) throw new ApiError(400, "\u8BF7\u9009\u62E9\u6027\u522B\u3002");
    const year = numberIn(body.year, 1900, 2100);
    const month = numberIn(body.month, 1, 12);
    const day = numberIn(body.day, 1, 31);
    const hourUnknown = body.hourUnknown === true || body.hour == null;
    const hour = hourUnknown ? null : numberIn(body.hour, 0, 23);
    const minute = hourUnknown ? 0 : numberIn(body.minute ?? 0, 0, 59);
    const place = body.place;
    const placeName = clean(place?.name, 40);
    const longitude = typeof place?.longitude === "number" ? place.longitude : Number(place?.longitude);
    const latitude = typeof place?.latitude === "number" ? place.latitude : Number(place?.latitude);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) throw new ApiError(400, "\u8BF7\u9009\u62E9\u51FA\u751F\u7684\u57CE\u5E02\u3002");
    const timezone = typeof place?.timezone === "number" ? place.timezone : 8;
    const mbti = typeof body.mbti === "string" ? body.mbti.trim().toUpperCase() : "";
    if (!/^(E|I)(N|S)(T|F)(J|P)$/.test(mbti)) throw new ApiError(400, "\u8BF7\u9009\u62E9 MBTI\u3002");
    return { name, gender, year, month, day, hour, minute, hourUnknown, placeName, longitude, latitude, timezone, mbti };
  }
  async function handle(req, res, next) {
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
    const send = (data) => res.end(JSON.stringify(data));
    try {
      if (method !== "GET") {
        const origin = req.headers.origin;
        const allowed = (process.env.APP_ORIGIN || `http://${req.headers.host}`).split(",").map((s) => s.trim()).filter(Boolean);
        if (origin && !allowed.includes(origin)) throw new ApiError(403, "\u8BF7\u4ECE\u8FD9\u7247\u661F\u7A7A\u91CD\u65B0\u8FDB\u5165\u3002");
        if (!req.headers["content-type"]?.startsWith("application/json")) throw new ApiError(415, "\u8BF7\u6C42\u683C\u5F0F\u4E0D\u6B63\u786E\u3002");
      }
      limited(`all:${clientAddress(req)}`, 240);
      if (path === "/session" && method === "GET") {
        const user = current(req);
        send({
          user: user ? { id: user.id, loginName: user.login_name } : null,
          natals: user ? listNatals(user.id) : []
        });
        return;
      }
      if (path === "/login" && method === "POST") {
        limited(`login:${clientAddress(req)}`, 10, 15 * 6e4);
        const body = await readJson(req);
        const loginName = clean(body.name, 24);
        const secret = typeof body.secret === "string" ? body.secret : "";
        if (secret.length < 4 || secret.length > 64) throw new ApiError(400, "\u6697\u53F7\u518D\u5199\u957F\u4E00\u70B9\u3002");
        const now = Date.now();
        if (body.intent === "open") {
          const taken = db.prepare("SELECT id FROM users WHERE login_name=?").get(loginName);
          if (taken) throw new ApiError(409, "\u8FD9\u4E2A\u540D\u5B57\u5DF2\u7ECF\u7559\u4E0B\u8FC7\u4E86\u3002");
          const id = randomUUID();
          db.prepare("INSERT INTO users (id, login_name, passphrase_hash, created_at, last_seen_at) VALUES(?,?,?,?,?)").run(
            id,
            loginName,
            hashPassword(secret),
            now,
            now
          );
          openSession(res, id);
          send({ user: { id, loginName }, natals: [] });
          return;
        }
        if (body.intent === "return") {
          const row = db.prepare("SELECT * FROM users WHERE login_name=?").get(loginName);
          if (!row || !checkPassword(secret, row.passphrase_hash)) throw new ApiError(404, "\u5BF9\u4E0D\u4E0A\u8FD9\u9897\u661F\u3002");
          openSession(res, row.id);
          send({ user: { id: row.id, loginName: row.login_name }, natals: listNatals(row.id) });
          return;
        }
        throw new ApiError(400, "\u6CA1\u542C\u61C2\u3002");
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
        const body = await readJson(req, 8e3);
        const natal = readNatal(body);
        const now = Date.now();
        const id = randomUUID();
        db.prepare(
          `INSERT INTO natals (id, user_id, name, gender, year, month, day, hour, minute, hour_unknown, place_name, longitude, latitude, timezone, mbti, created_at, updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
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
          now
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
        if (!/^(E|I)(N|S)(T|F)(J|P)$/.test(mbti)) throw new ApiError(400, "\u8BF7\u9009\u62E9 MBTI\u3002");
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
          if (!PALACES.includes(palace)) throw new ApiError(400, "\u6CA1\u6709\u8FD9\u4E00\u5BAB\u3002");
          const row = db.prepare(
            "SELECT palace, body, model, prompt_rev, generated_at FROM palace_readings WHERE natal_id=? AND palace=? ORDER BY generated_at DESC LIMIT 1"
          ).get(natalId, palace);
          send({ reading: row ? { palace: row.palace, body: row.body } : null });
          return;
        }
        const rows = db.prepare(
          `SELECT palace, body FROM palace_readings
             WHERE natal_id=? AND generated_at IN (
               SELECT MAX(generated_at) FROM palace_readings WHERE natal_id=? GROUP BY palace
             )`
        ).all(natalId, natalId);
        send({ readings: Object.fromEntries(rows.map((row) => [row.palace, row.body])) });
        return;
      }
      if (path === "/readings" && method === "POST") {
        const user = required(req);
        const body = await readJson(req, 24e3);
        const natalId = typeof body.natalId === "string" ? body.natalId : "";
        const palace = typeof body.palace === "string" ? body.palace : "";
        const text = typeof body.body === "string" ? body.body.trim() : "";
        if (!PALACES.includes(palace)) throw new ApiError(400, "\u6CA1\u6709\u8FD9\u4E00\u5BAB\u3002");
        if (!text || text.length > 16e3) throw new ApiError(400, "\u8FD9\u7BC7\u62A5\u544A\u592A\u957F\u4E86\u3002");
        ownedNatal(user.id, natalId);
        const now = Date.now();
        db.prepare(
          "INSERT INTO palace_readings (id, natal_id, palace, body, model, prompt_rev, generated_at) VALUES(?,?,?,?,?,?,?)"
        ).run(
          randomUUID(),
          natalId,
          palace,
          text,
          typeof body.model === "string" ? body.model.slice(0, 80) : "",
          typeof body.promptRev === "string" ? body.promptRev.slice(0, 40) : "",
          now
        );
        db.prepare("UPDATE natals SET updated_at=? WHERE id=?").run(now, natalId);
        send({ ok: true });
        return;
      }
      if (path === "/messages" && method === "GET") {
        const user = required(req);
        const natalId = url.searchParams.get("natalId") || "";
        const palace = url.searchParams.get("palace") || "benming";
        if (!PALACES.includes(palace)) throw new ApiError(400, "\u6CA1\u6709\u8FD9\u4E00\u5BAB\u3002");
        ownedNatal(user.id, natalId);
        const rows = db.prepare(
          "SELECT seq, role, body, at FROM messages WHERE natal_id=? AND palace=? ORDER BY seq DESC LIMIT ?"
        ).all(natalId, palace, MESSAGE_WINDOW);
        send({
          messages: rows.reverse().map((row) => ({
            role: row.role === "guide" ? "guide" : "user",
            text: row.body,
            at: row.at
          }))
        });
        return;
      }
      if (path === "/messages" && method === "POST") {
        const user = required(req);
        const body = await readJson(req, 8e3);
        const natalId = typeof body.natalId === "string" ? body.natalId : "";
        const palace = typeof body.palace === "string" ? body.palace : "benming";
        const role = body.role === "guide" ? "guide" : body.role === "user" ? "user" : "";
        const text = typeof body.body === "string" ? body.body.trim() : "";
        if (!PALACES.includes(palace)) throw new ApiError(400, "\u6CA1\u6709\u8FD9\u4E00\u5BAB\u3002");
        if (!role) throw new ApiError(400, "\u8FD9\u53E5\u8BDD\u5206\u4E0D\u6E05\u662F\u8C01\u8BF4\u7684\u3002");
        if (!text || text.length > 2e3) throw new ApiError(400, "\u8FD9\u53E5\u8BDD\u592A\u957F\u4E86\u3002");
        ownedNatal(user.id, natalId);
        const now = Date.now();
        const last = db.prepare("SELECT MAX(seq) AS seq FROM messages WHERE natal_id=? AND palace=?").get(natalId, palace);
        const seq = (last.seq || 0) + 1;
        db.prepare("INSERT INTO messages (id, natal_id, palace, seq, role, body, at) VALUES(?,?,?,?,?,?,?)").run(
          randomUUID(),
          natalId,
          palace,
          seq,
          role,
          text,
          now
        );
        db.prepare("UPDATE natals SET updated_at=? WHERE id=?").run(now, natalId);
        send({ ok: true, seq });
        return;
      }
      if (next) {
        next();
        return;
      }
      throw new ApiError(404, "\u6CA1\u6709\u8FD9\u4E2A\u63A5\u53E3\u3002");
    } catch (error) {
      const fail = error instanceof ApiError ? error : new ApiError(500, "\u8FD9\u4E00\u6B65\u6CA1\u6709\u8D70\u901A\u3002");
      if (!(error instanceof ApiError)) console.error(error);
      res.statusCode = fail.status;
      send({ error: fail.message });
    }
  }
  return {
    handle,
    close() {
      db.close();
    }
  };
}
function hashPassword(secret) {
  const salt = randomBytes(16).toString("base64url");
  const hash = scryptSync(secret, salt, 32).toString("base64url");
  return `scrypt$${salt}$${hash}`;
}
function checkPassword(secret, stored) {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const next = scryptSync(secret, salt, 32);
  const prev = Buffer.from(hash, "base64url");
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}
function clean(value, max) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max || /[\u0000-\u0008]/.test(text)) throw new ApiError(400, `\u8BF7\u5199 1\u2013${max} \u4E2A\u5B57\u3002`);
  return text;
}
function numberIn(value, min, max) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(400, "\u6570\u5B57\u4E0D\u5BF9\u3002");
  return n;
}
function clientAddress(req) {
  const direct = req.socket.remoteAddress || "";
  const local = direct === "127.0.0.1" || direct === "::1" || direct === "::ffff:127.0.0.1";
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const fromProxy = raw?.split(",")[0]?.trim();
  return local && fromProxy ? fromProxy : direct || "local";
}
async function readJson(req, max = 8e3) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new ApiError(413, "\u8FD9\u6BB5\u5185\u5BB9\u592A\u957F\u4E86\u3002");
    chunks.push(Buffer.from(chunk));
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw 0;
    return parsed;
  } catch {
    throw new ApiError(400, "\u8BF7\u6C42\u683C\u5F0F\u4E0D\u6B63\u786E\u3002");
  }
}

// server/lantai-host.ts
var port = Number(process.env.PORT || 4175);
var service = createLantai(process.env.LANTAI_DB);
var server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://local");
  const prefix = "/api/lantai";
  if (url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)) {
    url.pathname = url.pathname.slice(prefix.length) || "/";
    req.url = `${url.pathname}${url.search}`;
  }
  void service.handle(req, res);
});
server.listen(port, "127.0.0.1");
