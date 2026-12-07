import express from "express";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import * as db from "./db.js";
import { hashPassword, verifyPassword } from "./password.js";

const PORT = process.env.PORT || 3000;
const DIST = new URL("../dist", import.meta.url).pathname;

try {
  await db.query("select 1");
} catch (err) {
  console.error("Can't connect to the database. Check DATABASE_URL in .env, then run `npm run db:init`.");
  console.error(err.message);
  process.exit(1);
}

const app = express();
app.use(express.json({ limit: "250kb" }));

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const sessions = new Map(); // token -> { userId, expires }  (in-memory: lost on restart)

function getCookie(req, name) {
  const found = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(name + "="));
  return found ? found.slice(name.length + 1) : null;
}

function startSession(res, userId) {
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { userId, expires: Date.now() + SESSION_MS });
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`
  );
}

function currentUserId(req) {
  const token = getCookie(req, "sid");
  const s = token && sessions.get(token);
  if (!s) return null;
  if (s.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return s.userId;
}

function requireAuth(req, res, next) {
  const userId = currentUserId(req);
  if (!userId) return res.status(401).json({ error: "Not logged in" });
  req.userId = userId;
  next();
}

setInterval(() => {
  const now = Date.now();
  for (const [t, s] of sessions) if (s.expires < now) sessions.delete(t);
}, 60 * 60 * 1000).unref();

const isStr = (v) => typeof v === "string";
const UNIQUE_VIOLATION = "23505";
const INT_MAX = 2_147_483_647; // Postgres `integer` range

function toInt(v, fallback = null) {
  const n = Number(v);
  return Number.isInteger(n) && Math.abs(n) <= INT_MAX ? n : fallback;
}

const attempts = new Map();
function throttled(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || rec.reset < now) return false;
  return rec.count >= 10;
}
function noteFailure(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || rec.reset < now) attempts.set(ip, { count: 1, reset: now + 15 * 60 * 1000 });
  else rec.count++;
}

const findUserByName = (username) =>
  db.one("SELECT id, username FROM users WHERE username = $1", [String(username)]);

app.post("/api/signup", async (req, res) => {
  const { username, email, password } = req.body ?? {};
  if (!isStr(username) || !/^[\w.-]{3,30}$/.test(username))
    return res.status(400).json({ error: "Username must be 3-30 letters, numbers, . _ or -" });
  if (!isStr(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
    return res.status(400).json({ error: "Enter a valid email." });
  if (!isStr(password) || password.length < 8 || password.length > 200)
    return res.status(400).json({ error: "Password must be at least 8 characters." });

  try {
    const user = await db.one(
      "INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id",
      [username, email.trim(), hashPassword(password)]
    );
    startSession(res, user.id);
    res.status(201).json({ username });
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION)
      return res.status(409).json({ error: "That username or email is already taken." });
    throw err;
  }
});

app.post("/api/login", async (req, res) => {
  if (throttled(req.ip)) return res.status(429).json({ error: "Too many attempts. Try again later." });
  const { email, password } = req.body ?? {};
  if (!isStr(email) || !isStr(password))
    return res.status(400).json({ error: "Email and password are required." });

  const user = await db.one("SELECT id, username, password_hash FROM users WHERE email = $1", [email.trim()]);
  if (!user || !verifyPassword(password, user.password_hash)) {
    noteFailure(req.ip);
    return res.status(401).json({ error: "Invalid email or password." });
  }
  attempts.delete(req.ip);
  startSession(res, user.id);
  res.json({ username: user.username });
});

app.post("/api/logout", (req, res) => {
  sessions.delete(getCookie(req, "sid"));
  res.setHeader("Set-Cookie", "sid=; Max-Age=0; Path=/");
  res.json({ ok: true });
});

app.get("/api/me", requireAuth, async (req, res) => {
  const me = await db.one(
    `SELECT u.username, u.email, u.dob, u.bio, u.avatar_url, u.created_at,
            s.movies_completed, s.movies_dropped, s.friends_made
     FROM users u JOIN user_stats s ON s.user_id = u.id WHERE u.id = $1`,
    [req.userId]
  );
  if (!me) return res.status(401).json({ error: "Not logged in" });
  res.json(me);
});

const AVATAR_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

app.patch("/api/me", requireAuth, async (req, res) => {
  const b = req.body ?? {};
  const sets = [];
  const vals = [];
  const set = (col, val) => {
    vals.push(val);
    sets.push(`${col} = $${vals.length}`);
  };
  const bad = (msg) => res.status(400).json({ error: msg });

  if (b.username !== undefined) {
    if (!isStr(b.username) || !/^[\w.-]{3,30}$/.test(b.username))
      return bad("Username must be 3-30 letters, numbers, . _ or -");
    set("username", b.username);
  }
  if (b.bio !== undefined) {
    if (b.bio !== null && (!isStr(b.bio) || b.bio.length > 300))
      return bad("Bio can be at most 300 characters.");
    set("bio", b.bio?.trim() || null);
  }
  if (b.dob !== undefined) {
    const dob = b.dob || null;
    const today = new Date().toISOString().slice(0, 10);
    if (dob !== null && (!isStr(dob) || !validDate(dob) || dob < "1900-01-01" || dob > today))
      return bad("Enter a valid date of birth.");
    set("dob", dob);
  }
  if (b.avatar_url !== undefined) {
    const a = b.avatar_url || null;
    if (a !== null && (!isStr(a) || a.length > 150000 || !AVATAR_RE.test(a)))
      return bad("Photo must be a PNG, JPEG or WebP image.");
    set("avatar_url", a);
  }
  if (!sets.length) return bad("Nothing to update.");

  vals.push(req.userId);
  try {
    await db.query(`UPDATE users SET ${sets.join(", ")} WHERE id = $${vals.length}`, vals);
    res.json({ ok: true });
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION)
      return res.status(409).json({ error: "That username is already taken." });
    throw err;
  }
});

const STATUSES = ["planned", "watching", "completed", "dropped"];

app.get("/api/shelf", requireAuth, async (req, res) => {
  res.json(
    await db.all(
      `SELECT tmdb_id, status, liked, rating, title, poster_path, release_date
       FROM user_movies WHERE user_id = $1 ORDER BY updated_at DESC`,
      [req.userId]
    )
  );
});

app.get("/api/shelf/:tmdbId", requireAuth, async (req, res) => {
  const row = await db.one(
    `SELECT tmdb_id, status, liked, rating, title, poster_path, release_date
     FROM user_movies WHERE user_id = $1 AND tmdb_id = $2`,
    [req.userId, toInt(req.params.tmdbId, -1)]
  );
  if (!row) return res.status(404).json({ error: "Not on your shelf" });
  res.json(row);
});

app.put("/api/shelf/:tmdbId", requireAuth, async (req, res) => {
  const tmdbId = toInt(req.params.tmdbId);
  if (!tmdbId || tmdbId < 1) return res.status(400).json({ error: "Invalid movie id." });

  const b = req.body ?? {};
  if (b.status !== undefined && !STATUSES.includes(b.status))
    return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(", ")}` });
  if (b.rating != null && !(Number.isInteger(b.rating) && b.rating >= 1 && b.rating <= 10))
    return res.status(400).json({ error: "Rating must be a whole number 1-10." });
  for (const f of ["title", "poster_path", "release_date"])
    if (b[f] != null && (!isStr(b[f]) || b[f].length > 300))
      return res.status(400).json({ error: `Invalid ${f}.` });

  const old = await db.one("SELECT * FROM user_movies WHERE user_id = $1 AND tmdb_id = $2", [
    req.userId,
    tmdbId,
  ]);

  const next = {
    status: b.status ?? old?.status ?? "planned",
    liked: b.liked !== undefined ? (b.liked ? 1 : 0) : old?.liked ?? 0,
    rating: b.rating !== undefined ? b.rating : old?.rating ?? null,
    title: b.title ?? old?.title ?? null,
    poster_path: b.poster_path ?? old?.poster_path ?? null,
    release_date: b.release_date ?? old?.release_date ?? null,
  };

  await db.query(
    `INSERT INTO user_movies (user_id, tmdb_id, status, liked, rating, title, poster_path, release_date, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (user_id, tmdb_id) DO UPDATE SET
       status = excluded.status, liked = excluded.liked, rating = excluded.rating,
       title = excluded.title, poster_path = excluded.poster_path,
       release_date = excluded.release_date, updated_at = now()`,
    [req.userId, tmdbId, next.status, next.liked, next.rating, next.title, next.poster_path, next.release_date]
  );

  res.status(old ? 200 : 201).json({ tmdb_id: tmdbId, ...next });
});

app.delete("/api/shelf/:tmdbId", requireAuth, async (req, res) => {
  const r = await db.query("DELETE FROM user_movies WHERE user_id = $1 AND tmdb_id = $2", [
    req.userId,
    toInt(req.params.tmdbId, -1),
  ]);
  if (!r.rowCount) return res.status(404).json({ error: "Not on your shelf" });
  res.json({ ok: true });
});

app.get("/api/matches", requireAuth, async (req, res) => {
  res.json(
    await db.all(
      `SELECT u.username, COUNT(*) AS shared_likes,
              ROUND(100.0 * COUNT(*) /
                ((SELECT COUNT(*) FROM user_movies WHERE user_id = $1 AND liked = 1)
                 + (SELECT COUNT(*) FROM user_movies WHERE user_id = o.user_id AND liked = 1)
                 - COUNT(*)), 1) AS similarity
       FROM user_movies mine
       JOIN user_movies o ON o.tmdb_id = mine.tmdb_id AND o.liked = 1 AND o.user_id <> $1
       JOIN users u ON u.id = o.user_id
       WHERE mine.user_id = $1 AND mine.liked = 1
       GROUP BY o.user_id, u.username ORDER BY similarity DESC LIMIT 10`,
      [req.userId]
    )
  );
});

app.get("/api/discover", requireAuth, async (req, res) => {
  res.json(
    await db.all(
      `SELECT u.username, u.bio, u.avatar_url,
              s.shared AS shared_likes,
              s.movies AS shared_movies,
              COALESCE(ROUND(100.0 * s.shared / NULLIF(
                (SELECT COUNT(*) FROM user_movies WHERE user_id = $1 AND liked = 1)
                + (SELECT COUNT(*) FROM user_movies WHERE user_id = u.id AND liked = 1)
                - s.shared, 0), 1), 0) AS similarity,
              EXISTS (SELECT 1 FROM friendships f
                      WHERE f.requester_id = u.id AND f.addressee_id = $1 AND f.status = 'pending') AS likes_you
       FROM users u
       CROSS JOIN LATERAL (
         SELECT COUNT(*) AS shared,
                COALESCE(json_agg(json_build_object(
                  'tmdb_id', o.tmdb_id,
                  'title', COALESCE(o.title, mine.title),
                  'poster_path', COALESCE(o.poster_path, mine.poster_path),
                  'release_date', COALESCE(o.release_date, mine.release_date)
                ) ORDER BY o.updated_at DESC), '[]'::json) AS movies
         FROM user_movies o
         JOIN user_movies mine ON mine.tmdb_id = o.tmdb_id AND mine.user_id = $1 AND mine.liked = 1
         WHERE o.user_id = u.id AND o.liked = 1
       ) s
       WHERE u.id <> $1
         AND NOT EXISTS (
           SELECT 1 FROM friendships f
           WHERE (f.requester_id = $1 AND f.addressee_id = u.id)
              OR (f.requester_id = u.id AND f.addressee_id = $1 AND f.status IN ('accepted','declined')))
         AND NOT EXISTS (SELECT 1 FROM passes p WHERE p.user_id = $1 AND p.passed_id = u.id)
       ORDER BY similarity DESC, s.shared DESC, u.created_at DESC
       LIMIT 30`,
      [req.userId]
    )
  );
});

app.post("/api/passes/:username", requireAuth, async (req, res) => {
  const other = await findUserByName(req.params.username);
  if (!other) return res.status(404).json({ error: "User not found" });
  if (other.id === req.userId) return res.status(400).json({ error: "You can't pass on yourself." });
  await db.query(
    "INSERT INTO passes (user_id, passed_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [req.userId, other.id]
  );
  res.status(201).json({ ok: true });
});

app.get("/api/users/:username", requireAuth, async (req, res) => {
  const user = await db.one(
    `SELECT u.id, u.username, u.bio, u.avatar_url, u.created_at,
            s.movies_completed, s.movies_dropped, s.friends_made
     FROM users u JOIN user_stats s ON s.user_id = u.id WHERE u.username = $1`,
    [req.params.username]
  );
  if (!user) return res.status(404).json({ error: "User not found" });

  const liked = await db.all(
    `SELECT tmdb_id, title, poster_path, release_date FROM user_movies
     WHERE user_id = $1 AND liked = 1 ORDER BY updated_at DESC LIMIT 50`,
    [user.id]
  );
  let relationship = "none";
  if (user.id === req.userId) {
    relationship = "self";
  } else {
    const f = await db.one(
      `SELECT requester_id, status FROM friendships
       WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)`,
      [req.userId, user.id]
    );
    if (f?.status === "accepted") relationship = "friends";
    else if (f?.status === "pending") relationship = f.requester_id === req.userId ? "outgoing" : "incoming";
  }

  const { id, ...profile } = user;
  res.json({ ...profile, liked, relationship });
});

app.get("/api/friends", requireAuth, async (req, res) => {
  const rows = await db.all(
    `SELECT f.status, f.created_at,
            CASE WHEN f.requester_id = $1 THEN 'outgoing' ELSE 'incoming' END AS direction,
            u.username
     FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
     WHERE (f.requester_id = $1 OR f.addressee_id = $1) AND f.status IN ('pending','accepted')
     ORDER BY f.created_at DESC`,
    [req.userId]
  );
  res.json({
    friends: rows.filter((r) => r.status === "accepted"),
    incoming: rows.filter((r) => r.status === "pending" && r.direction === "incoming"),
    outgoing: rows.filter((r) => r.status === "pending" && r.direction === "outgoing"),
  });
});

app.post("/api/friends/:username", requireAuth, async (req, res) => {
  const other = await findUserByName(req.params.username);
  if (!other) return res.status(404).json({ error: "User not found" });
  if (other.id === req.userId) return res.status(400).json({ error: "You can't friend yourself." });

  const existing = await db.one(
    `SELECT requester_id, addressee_id, status FROM friendships
     WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)`,
    [req.userId, other.id]
  );

  if (existing) {
    if (existing.status === "accepted") return res.status(409).json({ error: "Already friends." });
    if (existing.status === "pending" && existing.requester_id === other.id) {
      await db.query(
        "UPDATE friendships SET status = 'accepted' WHERE requester_id = $1 AND addressee_id = $2",
        [other.id, req.userId]
      );
      return res.json({ status: "accepted" });
    }
    if (existing.status === "pending") return res.status(409).json({ error: "Request already sent." });
    await db.query("DELETE FROM friendships WHERE requester_id = $1 AND addressee_id = $2", [
      existing.requester_id,
      existing.addressee_id,
    ]);
  }

  await db.query("INSERT INTO friendships (requester_id, addressee_id) VALUES ($1, $2)", [
    req.userId,
    other.id,
  ]);
  res.status(201).json({ status: "pending" });
});

function answerRequest(status) {
  return async (req, res) => {
    const other = await findUserByName(req.params.username);
    if (!other) return res.status(404).json({ error: "User not found" });
    const r = await db.query(
      `UPDATE friendships SET status = $1
       WHERE requester_id = $2 AND addressee_id = $3 AND status = 'pending'`,
      [status, other.id, req.userId]
    );
    if (!r.rowCount) return res.status(404).json({ error: "No pending request from that user." });
    res.json({ status });
  };
}
app.post("/api/friends/:username/accept", requireAuth, answerRequest("accepted"));
app.post("/api/friends/:username/decline", requireAuth, answerRequest("declined"));

app.delete("/api/friends/:username", requireAuth, async (req, res) => {
  const other = await findUserByName(req.params.username);
  if (!other) return res.status(404).json({ error: "User not found" });
  const r = await db.query(
    `DELETE FROM friendships
     WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)`,
    [req.userId, other.id]
  );
  if (!r.rowCount) return res.status(404).json({ error: "No friendship found." });
  res.json({ ok: true });
});

app.get("/api/posts", async (req, res) => {
  const tmdb = req.query.tmdb_id !== undefined ? toInt(req.query.tmdb_id, -1) : null;
  const limit = Math.min(Math.max(toInt(req.query.limit, 50), 1), 100);
  const offset = Math.max(toInt(req.query.offset, 0), 0);
  res.json(
    await db.all(
      `SELECT p.id, p.tmdb_id, p.title, p.body, p.created_at, u.username,
              (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
       FROM posts p JOIN users u ON u.id = p.user_id
       WHERE ($1::int IS NULL OR p.tmdb_id = $1::int)
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT $2 OFFSET $3`,
      [tmdb, limit, offset]
    )
  );
});

app.post("/api/posts", requireAuth, async (req, res) => {
  const { title, body, tmdb_id } = req.body ?? {};
  if (!isStr(title) || !title.trim() || title.length > 120)
    return res.status(400).json({ error: "Title is required (max 120 characters)." });
  if (!isStr(body) || !body.trim() || body.length > 5000)
    return res.status(400).json({ error: "Post body is required (max 5000 characters)." });
  const tmdb = tmdb_id == null ? null : toInt(tmdb_id);
  if (tmdb_id != null && (!tmdb || tmdb < 1)) return res.status(400).json({ error: "Invalid movie id." });

  const post = await db.one(
    "INSERT INTO posts (user_id, tmdb_id, title, body) VALUES ($1, $2, $3, $4) RETURNING id",
    [req.userId, tmdb, title.trim(), body.trim()]
  );
  res.status(201).json({ id: post.id });
});

app.delete("/api/posts/:id", requireAuth, async (req, res) => {
  const r = await db.query("DELETE FROM posts WHERE id = $1 AND user_id = $2", [
    toInt(req.params.id, -1),
    req.userId,
  ]);
  if (!r.rowCount) return res.status(404).json({ error: "Post not found (or not yours)." });
  res.json({ ok: true });
});

app.get("/api/posts/:id/comments", async (req, res) => {
  res.json(
    await db.all(
      `SELECT c.id, c.body, c.created_at, u.username
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.post_id = $1 ORDER BY c.created_at ASC, c.id ASC`,
      [toInt(req.params.id, -1)]
    )
  );
});

app.post("/api/posts/:id/comments", requireAuth, async (req, res) => {
  const postId = toInt(req.params.id, -1);
  const { body } = req.body ?? {};
  if (!isStr(body) || !body.trim() || body.length > 1000)
    return res.status(400).json({ error: "Comment is required (max 1000 characters)." });
  if (!(await db.one("SELECT 1 FROM posts WHERE id = $1", [postId])))
    return res.status(404).json({ error: "Post not found." });

  const comment = await db.one(
    "INSERT INTO comments (post_id, user_id, body) VALUES ($1, $2, $3) RETURNING id",
    [postId, req.userId, body.trim()]
  );
  res.status(201).json({ id: comment.id });
});

app.delete("/api/comments/:id", requireAuth, async (req, res) => {
  const r = await db.query("DELETE FROM comments WHERE id = $1 AND user_id = $2", [
    toInt(req.params.id, -1),
    req.userId,
  ]);
  if (!r.rowCount) return res.status(404).json({ error: "Comment not found (or not yours)." });
  res.json({ ok: true });
});

app.get("/api/forums/active", async (req, res) => {
  const days = req.query.days !== undefined ? toInt(req.query.days, null) : null;
  const limit = Math.min(Math.max(toInt(req.query.limit, 20), 1), 50);
  res.json(
    await db.all(
      `WITH activity AS (
         SELECT p.tmdb_id, p.created_at, 'post' AS kind
         FROM posts p WHERE p.tmdb_id IS NOT NULL
         UNION ALL
         SELECT p.tmdb_id, c.created_at, 'comment'
         FROM comments c JOIN posts p ON p.id = c.post_id
         WHERE p.tmdb_id IS NOT NULL
       ),
       top AS (
         SELECT tmdb_id,
                COUNT(*) FILTER (WHERE kind = 'post')    AS post_count,
                COUNT(*) FILTER (WHERE kind = 'comment') AS comment_count,
                MAX(created_at)                          AS last_activity
         FROM activity
         WHERE ($1::int IS NULL OR created_at > now() - make_interval(days => $1::int))
         GROUP BY tmdb_id
         ORDER BY COUNT(*) DESC, MAX(created_at) DESC
         LIMIT $2
       )
       SELECT t.*, lp.title AS latest_title, lp.username AS latest_author
       FROM top t
       LEFT JOIN LATERAL (
         SELECT p.title, u.username
         FROM posts p JOIN users u ON u.id = p.user_id
         WHERE p.tmdb_id = t.tmdb_id
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT 1
       ) lp ON true
       ORDER BY (t.post_count + t.comment_count) DESC, t.last_activity DESC`,
      [days && days > 0 ? days : null, limit]
    )
  );
});

app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

if (existsSync(DIST)) app.use(express.static(DIST));

app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON." });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "That request is too large." });
  console.error(err);
  res.status(500).json({ error: "Server error" });
});

app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));