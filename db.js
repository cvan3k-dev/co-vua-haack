const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost')
    ? { rejectUnauthorized: false } : false
});

const db = { users: {}, sessions: {}, matches: [] };
let ready = false;
let saveTimer = null;

async function load() {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY, data JSONB NOT NULL)`);
    const res = await pool.query('SELECT data FROM app_state WHERE id = 1');
    if (res.rows.length > 0) {
      const d = res.rows[0].data || {};
      db.users = d.users || {};
      db.sessions = d.sessions || {};
      db.matches = d.matches || [];
    }
    ready = true;
    console.log('✅ DB loaded from Postgres (' + Object.keys(db.users).length + ' users)');
  } catch (e) {
    console.error('❌ DB load error:', e.message);
    ready = true;
  }

  if (!db.users['admin']) {
    db.users['admin'] = {
      username: 'admin', displayName: 'Admin',
      pin: bcrypt.hashSync('admin123', 10),
      elo: 1000, highestElo: 1000,
      wins: 0, losses: 0, draws: 0, gamesPlayed: 0,
      friends: [], pendingFriends: [], sentRequests: [],
      isAdmin: true, banned: false, createdAt: Date.now()
    };
    await saveNow();
    console.log('✅ Admin created: admin / admin123');
  }
}

function save() {
  if (!ready) return;
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    await saveNow();
  }, 500);
}

async function saveNow() {
  try {
    const data = JSON.stringify(db);
    await pool.query(
      `INSERT INTO app_state (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data = $1`,
      [data]
    );
  } catch (e) {
    console.error('DB save error:', e.message);
  }
}

function pub(u) {
  if (!u) return null;
  return {
    username: u.username, displayName: u.displayName,
    elo: u.elo, highestElo: u.highestElo,
    wins: u.wins, losses: u.losses, draws: u.draws, gamesPlayed: u.gamesPlayed,
    isAdmin: u.isAdmin, friends: u.friends,
    pendingFriends: u.pendingFriends, sentRequests: u.sentRequests,
    createdAt: u.createdAt
  };
}

function getUser(username) {
  if (!username) return null;
  return db.users[username.toLowerCase()] || null;
}

function createUser(username, pin, displayName) {
  const key = username.toLowerCase();
  if (db.users[key]) return { error: 'Tên đã tồn tại' };
  if (key.length < 2) return { error: 'Tên quá ngắn' };
  if (key === 'admin') return { error: 'Tên đã tồn tại' };
  if (!pin || pin.length < 4) return { error: 'PIN phải ≥ 4 ký tự' };
  const user = {
    username: key, displayName: displayName || username,
    pin: bcrypt.hashSync(pin, 10),
    elo: 1000, highestElo: 1000,
    wins: 0, losses: 0, draws: 0, gamesPlayed: 0,
    friends: [], pendingFriends: [], sentRequests: [],
    isAdmin: false, banned: false, createdAt: Date.now()
  };
  db.users[key] = user;
  save();
  return { user: pub(user) };
}

function verifyLogin(username, pin) {
  const u = getUser(username);
  if (!u) return { error: 'Tên hoặc PIN không đúng' };
  if (u.banned) return { error: 'Tài khoản đã bị khóa' };
  if (!bcrypt.compareSync(pin, u.pin)) return { error: 'Tên hoặc PIN không đúng' };
  return { user: pub(u) };
}

function createSession(username) {
  const token = require('crypto').randomBytes(24).toString('hex');
  db.sessions[token] = { username: username.toLowerCase(), createdAt: Date.now() };
  save();
  return token;
}

function getSessionUser(token) {
  if (!token) return null;
  const s = db.sessions[token];
  if (!s) return null;
  if (Date.now() - s.createdAt > 30 * 24 * 3600 * 1000) {
    delete db.sessions[token];
    save();
    return null;
  }
  return getUser(s.username);
}

function updateUser(username, updates) {
  const u = getUser(username);
  if (!u) return null;
  Object.assign(u, updates);
  save();
  return u;
}

function recordMatch(white, black, result) {
  const w = getUser(white), b = getUser(black);
  if (!w || !b) return null;
  const K = u => (u.gamesPlayed < 30 ? 32 : 16);
  const expectedW = 1 / (1 + Math.pow(10, (b.elo - w.elo) / 400));
  const expectedB = 1 - expectedW;
  let scoreW, scoreB;
  if (result === 'white') { scoreW = 1; scoreB = 0; }
  else if (result === 'black') { scoreW = 0; scoreB = 1; }
  else { scoreW = 0.5; scoreB = 0.5; }
  const deltaW = Math.round(K(w) * (scoreW - expectedW));
  const deltaB = Math.round(K(b) * (scoreB - expectedB));
  w.elo = Math.max(100, w.elo + deltaW);
  b.elo = Math.max(100, b.elo + deltaB);
  w.highestElo = Math.max(w.highestElo, w.elo);
  b.highestElo = Math.max(b.highestElo, b.elo);
  w.gamesPlayed++; b.gamesPlayed++;
  if (result === 'white') { w.wins++; b.losses++; }
  else if (result === 'black') { w.losses++; b.wins++; }
  else { w.draws++; b.draws++; }
  db.matches.push({
    white, black, result, deltaW, deltaB,
    whiteElo: w.elo, blackElo: b.elo, timestamp: Date.now()
  });
  if (db.matches.length > 5000) db.matches = db.matches.slice(-5000);
  save();
  return { deltaW, deltaB, newEloW: w.elo, newEloB: b.elo };
}

function getLeaderboard(limit = 100) {
  return Object.values(db.users)
    .filter(u => !u.isAdmin && !u.banned)
    .sort((a, b) => b.elo - a.elo)
    .slice(0, limit)
    .map((u, i) => ({
      rank: i + 1,
      username: u.username, displayName: u.displayName,
      elo: u.elo, highestElo: u.highestElo,
      gamesPlayed: u.gamesPlayed,
      wins: u.wins, losses: u.losses, draws: u.draws
    }));
}

module.exports = {
  load, save, db, pub, getUser, createUser, verifyLogin,
  createSession, getSessionUser, updateUser, recordMatch, getLeaderboard
};
