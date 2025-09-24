import express from "express";
import session from "express-session";
import bcrypt from "bcryptjs";
import sqlite from "better-sqlite3";
import path from "node:path";
import helmet from "helmet";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || "dev-secret";

// --- DB setup ---
const db = sqlite(path.join(__dirname, "data.sqlite"));
db.pragma("journal_mode = wal");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  name TEXT,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  venue TEXT NOT NULL,
  discipline TEXT NOT NULL,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
`);

function seedUser(username, name, password, is_admin = false) {
  const exists = db.prepare("SELECT 1 FROM users WHERE username = ?").get(username);
  if (!exists) {
    const hash = bcrypt.hashSync(password, 10);
    db.prepare("INSERT INTO users (username, name, password_hash, is_admin) VALUES (?,?,?,?)")
      .run(username, name, hash, is_admin ? 1 : 0);
    console.log("Seeded user:", username);
  }
}

// Seed admin + members
seedUser(process.env.ADMIN_USERNAME || "admin", "Administrator", process.env.ADMIN_PASSWORD || "ChangeMe123!", true);
seedUser("csmith", "Clive Smith", "ClivePass123");
seedUser("cwest", "Chris West", "ChrisPass123");
seedUser("mimyrtek", "Michael Myrtek", "Zq295set");
seedUser("jbarker", "John Barker", "JohnBPass123");
seedUser("jwoods", "John Woods", "JohnWPass123");

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());
app.use(session({
  name: "ct.sid",
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: false }
}));

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Not authenticated" });
  next();
}

app.use(express.static(path.join(__dirname, "public")));

// Auth
app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: "username and password required" });
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: "Invalid credentials" });
  req.session.user = { id: user.id, username: user.username, name: user.name, is_admin: !!user.is_admin };
  res.json({ ok: true, user: req.session.user });
});
app.post("/api/auth/logout", (req, res) => { req.session.destroy(() => res.json({ ok: true })); });
app.get("/api/me", (req, res) => res.json({ user: req.session.user || null }));

// Scores
app.get("/api/scores", requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT s.*, u.username, u.name
    FROM scores s JOIN users u ON u.id = s.user_id
    ORDER BY date(s.date) DESC, s.id DESC LIMIT 500
  `).all();
  res.json({ items: rows });
});
app.post("/api/scores", requireAuth, (req, res) => {
  const { date, venue, discipline, score, total, notes } = req.body || {};
  if (!date || !venue || !discipline || typeof score !== "number" || typeof total !== "number")
    return res.status(400).json({ error: "date, venue, discipline, score, total required" });
  if (score < 0 || score > total) return res.status(400).json({ error: "score must be between 0 and total" });
  const info = db.prepare("INSERT INTO scores (user_id, date, venue, discipline, score, total, notes) VALUES (?,?,?,?,?,?,?)")
    .run(req.session.user.id, date, venue, discipline, score, total, notes || null);
  res.json({ ok: true, id: info.lastInsertRowid });
});
app.put("/api/scores/:id", requireAuth, (req, res) => {
  const row = db.prepare("SELECT * FROM scores WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Not found" });
  if (row.user_id !== req.session.user.id) return res.status(403).json({ error: "Forbidden" });
  const { date, venue, discipline, score, total, notes } = req.body || {};
  db.prepare("UPDATE scores SET date=?, venue=?, discipline=?, score=?, total=?, notes=? WHERE id=?")
    .run(date, venue, discipline, score, total, notes, req.params.id);
  res.json({ ok: true });
});
app.delete("/api/scores/:id", requireAuth, (req, res) => {
  const row = db.prepare("SELECT * FROM scores WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Not found" });
  if (row.user_id !== req.session.user.id) return res.status(403).json({ error: "Forbidden" });
  db.prepare("DELETE FROM scores WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

// Leaderboard
app.get("/api/leaderboard", requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT u.id, u.username, u.name,
           COUNT(s.id) AS round_count,
           ROUND(AVG(CASE WHEN s.id IS NOT NULL THEN (s.score * 1.0 / s.total * 100) END), 1) AS avg_pct
    FROM users u
    LEFT JOIN scores s ON s.user_id = u.id AND date(s.date) >= date('now','-30 day')
    GROUP BY u.id
    ORDER BY (avg_pct IS NULL) ASC, avg_pct DESC, round_count DESC, u.name ASC
  `).all();
  res.json({ items: rows });
});

// Analytics (all users)
app.get("/api/analytics", requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT u.username, u.name, s.date, s.score, s.total
    FROM scores s JOIN users u ON u.id = s.user_id
    ORDER BY u.username, date(s.date), s.id
  `).all();
  res.json({ items: rows });
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => console.log("Clay Tracker running on http://localhost:" + PORT));
