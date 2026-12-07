const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const crypto = require('crypto');
const db = require('./db');
const CE = require('./public/chess-engine.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ─── AUTH MIDDLEWARE ───
function auth(req, res, next) {
  const token = req.headers['x-token'] || req.query.token;
  const user = db.getSessionUser(token);
  if (!user) return res.status(401).json({ error: 'Chưa đăng nhập' });
  req.user = user;
  req.token = token;
  next();
}
function adminOnly(req, res, next) {
  if (!req.user.isAdmin) return res.status(403).json({ error: 'Không có quyền' });
  next();
}

// ═══════════════════════════════════════════════════════════════
//   REST API
// ═══════════════════════════════════════════════════════════════

app.post('/api/register', (req, res) => {
  const { username, pin, displayName } = req.body || {};
  if (!username || !pin) return res.json({ error: 'Thiếu thông tin' });
  const r = db.createUser(username, pin, displayName);
  if (r.error) return res.json({ error: r.error });
  const token = db.createSession(r.user.username);
  res.json({ token, user: r.user });
});

app.post('/api/login', (req, res) => {
  const { username, pin } = req.body || {};
  if (!username || !pin) return res.json({ error: 'Thiếu thông tin' });
  const r = db.verifyLogin(username, pin);
  if (r.error) return res.json({ error: r.error });
  const token = db.createSession(r.user.username);
  res.json({ token, user: r.user });
});

app.get('/api/me', auth, (req, res) => {
  res.json({ user: db.pub(req.user) });
});

app.get('/api/leaderboard', (req, res) => {
  res.json({ leaderboard: db.getLeaderboard(100) });
});

app.get('/api/friends', auth, (req, res) => {
  const u = req.user;
  const onlineList = Array.from(onlineUsers.keys());
  const friends = u.friends.map(f => {
    const fu = db.getUser(f);
    return fu ? {
      username: fu.username, displayName: fu.displayName,
      elo: fu.elo, wins: fu.wins, losses: fu.losses, draws: fu.draws,
      gamesPlayed: fu.gamesPlayed,
      online: onlineList.includes(fu.username)
    } : null;
  }).filter(Boolean);
  const pending = u.pendingFriends.map(f => {
    const fu = db.getUser(f);
    return fu ? { username: fu.username, displayName: fu.displayName, elo: fu.elo } : null;
  }).filter(Boolean);
  const sent = u.sentRequests.map(f => {
    const fu = db.getUser(f);
    return fu ? { username: fu.username, displayName: fu.displayName } : null;
  }).filter(Boolean);
  res.json({ friends, pending, sent });
});

app.post('/api/friends/request', auth, (req, res) => {
  const target = (req.body || {}).username;
  const t = db.getUser(target);
  if (!t) return res.json({ error: 'Không tìm thấy người dùng' });
  if (t.username === req.user.username) return res.json({ error: 'Không thể kết bạn với chính mình' });
  if (req.user.friends.includes(t.username)) return res.json({ error: 'Đã là bạn bè' });
  if (req.user.sentRequests.includes(t.username)) return res.json({ error: 'Đã gửi lời mời' });
  if (req.user.pendingFriends.includes(t.username)) {
    db.updateUser(req.user.username, {
      pendingFriends: req.user.pendingFriends.filter(x => x !== t.username),
      friends: [...req.user.friends, t.username]
    });
    const fresh = db.getUser(t.username);
    db.updateUser(t.username, {
      sentRequests: fresh.sentRequests.filter(x => x !== req.user.username),
      friends: [...fresh.friends, req.user.username]
    });
    const sock = onlineUsers.get(t.username);
    if (sock) io.to(sock).emit('friendAccepted', { by: req.user.username });
    return res.json({ ok: true, autoAccepted: true });
  }
  if (!t.pendingFriends.includes(req.user.username)) t.pendingFriends.push(req.user.username);
  if (!req.user.sentRequests.includes(t.username)) req.user.sentRequests.push(t.username);
  db.save();
  const sock = onlineUsers.get(t.username);
  if (sock) io.to(sock).emit('friendRequest', {
    from: req.user.username, displayName: req.user.displayName
  });
  res.json({ ok: true });
});

app.post('/api/friends/accept', auth, (req, res) => {
  const from = (req.body || {}).username;
  if (!req.user.pendingFriends.includes(from)) return res.json({ error: 'Không có lời mời' });
  db.updateUser(req.user.username, {
    pendingFriends: req.user.pendingFriends.filter(x => x !== from),
    friends: [...req.user.friends, from]
  });
  const fu = db.getUser(from);
  if (fu) {
    db.updateUser(from, {
      sentRequests: fu.sentRequests.filter(x => x !== req.user.username),
      friends: fu.friends.includes(req.user.username) ? fu.friends : [...fu.friends, req.user.username]
    });
    const sock = onlineUsers.get(from);
    if (sock) io.to(sock).emit('friendAccepted', { by: req.user.username });
  }
  res.json({ ok: true });
});

app.post('/api/friends/decline', auth, (req, res) => {
  const from = (req.body || {}).username;
  db.updateUser(req.user.username, {
    pendingFriends: req.user.pendingFriends.filter(x => x !== from)
  });
  const fu = db.getUser(from);
  if (fu) db.updateUser(from, { sentRequests: fu.sentRequests.filter(x => x !== req.user.username) });
  res.json({ ok: true });
});

app.post('/api/friends/remove', auth, (req, res) => {
  const other = (req.body || {}).username;
  db.updateUser(req.user.username, { friends: req.user.friends.filter(x => x !== other) });
  const fu = db.getUser(other);
  if (fu) db.updateUser(other, { friends: fu.friends.filter(x => x !== req.user.username) });
  res.json({ ok: true });
});

app.post('/api/rename', auth, (req, res) => {
  const name = ((req.body || {}).displayName || '').trim();
  if (name.length < 2 || name.length > 24) return res.json({ error: 'Tên phải 2-24 ký tự' });
  db.updateUser(req.user.username, { displayName: name });
  res.json({ ok: true });
});

app.post('/api/change-pin', auth, (req, res) => {
  const { oldPin, newPin } = req.body || {};
  if (!oldPin || !newPin) return res.json({ error: 'Thiếu thông tin' });
  if (newPin.length < 4) return res.json({ error: 'PIN mới phải ≥ 4 ký tự' });
  const bcrypt = require('bcryptjs');
  if (!bcrypt.compareSync(oldPin, req.user.pin)) return res.json({ error: 'PIN cũ sai' });
  db.updateUser(req.user.username, { pin: bcrypt.hashSync(newPin, 10) });
  res.json({ ok: true });
});

app.get('/api/matches/recent', auth, (req, res) => {
  const uname = req.user.username;
  const matches = (db.db.matches || [])
    .filter(m => m.white === uname || m.black === uname)
    .slice(-3)
    .reverse()
    .map(m => {
      const isWhite = m.white === uname;
      return {
        opponent: isWhite ? m.black : m.white,
        result: m.result,
        myDelta: isWhite ? m.deltaW : m.deltaB,
        myElo: isWhite ? m.whiteElo : m.blackElo,
        timestamp: m.timestamp,
        youWin: (isWhite && m.result === 'white') || (!isWhite && m.result === 'black'),
        youDraw: m.result === 'draw'
      };
    });
  res.json({ matches });
});

// ─── ADMIN ENDPOINTS ───
app.get('/api/admin/users', auth, adminOnly, (req, res) => {
  const users = Object.values(db.db.users).map(u => ({
    username: u.username, displayName: u.displayName,
    elo: u.elo, highestElo: u.highestElo,
    gamesPlayed: u.gamesPlayed, wins: u.wins, losses: u.losses, draws: u.draws,
    isAdmin: u.isAdmin, banned: u.banned, createdAt: u.createdAt
  }));
  res.json({ users });
});

app.post('/api/admin/ban', auth, adminOnly, (req, res) => {
  const { username, banned } = req.body || {};
  const u = db.getUser(username);
  if (!u || u.isAdmin) return res.json({ error: 'Không hợp lệ' });
  db.updateUser(username, { banned: !!banned });
  res.json({ ok: true });
});

app.post('/api/admin/reset-elo', auth, adminOnly, (req, res) => {
  const { username } = req.body || {};
  const u = db.getUser(username);
  if (!u) return res.json({ error: 'Không tìm thấy' });
  db.updateUser(username, { elo: 1000 });
  res.json({ ok: true });
});

app.post('/api/admin/delete-user', auth, adminOnly, (req, res) => {
  const { username } = req.body || {};
  const u = db.getUser(username);
  if (!u || u.isAdmin) return res.json({ error: 'Không hợp lệ' });
  delete db.db.users[username.toLowerCase()];
  const sid = onlineUsers.get(username.toLowerCase());
  if (sid) {
    const sock = sockets.get(sid);
    if (sock && sock.socket) sock.socket.disconnect(true);
    onlineUsers.delete(username.toLowerCase());
    sockets.delete(sid);
  }
  db.save();
  res.json({ ok: true });
});

app.get('/api/admin/matches', auth, adminOnly, (req, res) => {
  const matches = (db.db.matches || []).slice().reverse().slice(0, 100);
  res.json({ matches });
});

// ═══════════════════════════════════════════════════════════════
//   SOCKET.IO STATE
// ═══════════════════════════════════════════════════════════════
const onlineUsers = new Map();
const sockets = new Map();
const matchQueue = [];
const activeRooms = new Map();
const disconnectedPlayers = new Map(); // username → { roomId, timeoutId, disconnectedAt }
const GRACE_PERIOD_MS = 30000; // 30s
const queueTimeout = 60000;

// ═══════════════════════════════════════════════════════════════
//   HELPERS
// ═══════════════════════════════════════════════════════════════
function makeRoomId() {
  let id;
  do { id = crypto.randomBytes(3).toString('hex').toUpperCase(); } while (activeRooms.has(id));
  return id;
}

function newGameState(white, black, timeControl, rated) {
  const bd = CE.initBoard();
  const timeMs = timeControl ? timeControl * 60 * 1000 : null;
  return {
    id: makeRoomId(),
    board: bd,
    turn: 'w',
    castleW: { kside: true, qside: true },
    castleB: { kside: true, qside: true },
    enPassant: null,
    white, black, rated, timeControl,
    timeLeft: { w: timeMs, b: timeMs },
    lastMoveAt: Date.now(),
    moveHistory: [],
    gameOver: false,
    result: null,
    reason: null,
    drawOffer: null,
    paused: false,
    pausedAt: null
  };
}

function getPlayerOfRoom(room, username) {
  if (room.white === username) return 'w';
  if (room.black === username) return 'b';
  return null;
}

function broadcastRoom(room, event, data, exceptUsername) {
  const whiteSock = onlineUsers.get(room.white);
  const blackSock = onlineUsers.get(room.black);
  if (whiteSock && room.white !== exceptUsername) io.to(whiteSock).emit(event, data);
  if (blackSock && room.black !== exceptUsername) io.to(blackSock).emit(event, data);
}

function endRoom(room, result, reason) {
  if (room.gameOver) return;
  room.gameOver = true;
  room.result = result;
  room.reason = reason;
  let eloResult = null;
  if (room.rated && result !== 'draw') {
    const white = result === 'white' ? room.white : room.black;
    const black = result === 'white' ? room.black : room.white;
    eloResult = db.recordMatch(white, black, result === 'white' ? 'white' : 'black');
  } else if (room.rated && result === 'draw') {
    eloResult = db.recordMatch(room.white, room.black, 'draw');
  }
  const payload = {
    result, reason,
    whiteElo: db.getUser(room.white)?.elo,
    blackElo: db.getUser(room.black)?.elo,
    eloResult
  };
  broadcastRoom(room, 'gameEnded', payload);
  setTimeout(() => activeRooms.delete(room.id), 60000);
}

function checkGameOver(room) {
  const legal = CE.getLegalMoves(room.board, room.turn, room.enPassant, room.castleW, room.castleB);
  if (legal.length === 0) {
    const inCheck = CE.isInCheck(room.board, room.turn);
    if (inCheck) endRoom(room, room.turn === 'w' ? 'black' : 'white', 'checkmate');
    else endRoom(room, 'draw', 'stalemate');
    return true;
  }
  return false;
}

function updateTimers(room) {
  if (!room.timeControl || room.paused) return;
  const now = Date.now();
  const elapsed = now - room.lastMoveAt;
  room.timeLeft[room.turn] = Math.max(0, room.timeLeft[room.turn] - elapsed);
  room.lastMoveAt = now;
}

function checkTimeout(room) {
  if (!room.timeControl || room.gameOver || room.paused) return false;
  const now = Date.now();
  const elapsed = now - room.lastMoveAt;
  if (room.timeLeft[room.turn] - elapsed <= 0) {
    room.timeLeft[room.turn] = 0;
    endRoom(room, room.turn === 'w' ? 'black' : 'white', 'timeout');
    return true;
  }
  return false;
}

// ═══════════════════════════════════════════════════════════════
//   BACKGROUND TASKS
// ═══════════════════════════════════════════════════════════════
setInterval(() => {
  for (const room of activeRooms.values()) {
    if (!room.pending) checkTimeout(room);
  }
  tryMatchmaking();
}, 1000);

setInterval(() => {
  const now = Date.now();
  for (let i = matchQueue.length - 1; i >= 0; i--) {
    if (now - matchQueue[i].joinedAt > queueTimeout) {
      const q = matchQueue[i];
      matchQueue.splice(i, 1);
      if (q.socketId) io.to(q.socketId).emit('queueTimeout');
    }
  }
}, 5000);

setInterval(() => {
  if (db.save) db.save();
}, 30000);

function tryMatchmaking() {
  for (let i = 0; i < matchQueue.length; i++) {
    for (let j = i + 1; j < matchQueue.length; j++) {
      const a = matchQueue[i], b = matchQueue[j];
      if (Math.abs(a.elo - b.elo) <= 200) {
        matchQueue.splice(j, 1);
        matchQueue.splice(i, 1);
        const room = newGameState(a.username, b.username, 5, true);
        activeRooms.set(room.id, room);
        const sa = onlineUsers.get(a.username), sb = onlineUsers.get(b.username);
        const info = {
          roomId: room.id, timeControl: room.timeControl,
          white: a.username, black: b.username
        };
        if (sa) io.to(sa).emit('matched', { ...info, color: 'w', opponent: b.username });
        if (sb) io.to(sb).emit('matched', { ...info, color: 'b', opponent: a.username });
        return;
      }
    }
  }
}

// ═══════════════════════════════════════════════════════════════
//   SOCKET HANDLERS
// ═══════════════════════════════════════════════════════════════
io.on('connection', (socket) => {
  socket.data.username = null;

  // ═══ AUTH + RECONNECT ═══
  socket.on('auth', ({ token }) => {
    const user = db.getSessionUser(token);
    if (!user) return socket.emit('authFail');
    if (user.banned) return socket.emit('authFail');
    socket.data.username = user.username;
    onlineUsers.set(user.username, socket.id);
    sockets.set(socket.id, { username: user.username, socket });
    socket.emit('authOk', { user: db.pub(user) });

    // ═══ RECONNECT VÀO VÁN ĐANG CHƠI ═══
    const pending = disconnectedPlayers.get(user.username);
    if (pending) {
      clearTimeout(pending.timeoutId);
      disconnectedPlayers.delete(user.username);
      const room = activeRooms.get(pending.roomId);
      if (room && !room.gameOver) {
        if (room.paused) {
          const pausedMs = Date.now() - room.pausedAt;
          room.timeLeft[room.turn] += pausedMs;
          room.paused = false;
          room.pausedAt = null;
          room.lastMoveAt = Date.now();
        }
        const color = room.white === user.username ? 'w' : 'b';
        socket.emit('gameReconnect', {
          roomId: room.id, color,
          white: room.white, black: room.black
        });
        broadcastRoom(room, 'opponentReconnected', { username: user.username }, user.username);
        console.log(`[Reconnect] ${user.username} rejoined room ${room.id}`);
      }
    }

    // Notify friends
    const u = db.getUser(user.username);
    u.friends.forEach(f => {
      const fs = onlineUsers.get(f);
      if (fs) io.to(fs).emit('friendOnline', { username: user.username });
    });
  });

  // ═══ DISCONNECT + GRACE PERIOD 30s ═══
  socket.on('disconnect', () => {
    const uname = socket.data.username;
    if (!uname) return;
    onlineUsers.delete(uname);
    sockets.delete(socket.id);

    for (let i = matchQueue.length - 1; i >= 0; i--)
      if (matchQueue[i].username === uname) matchQueue.splice(i, 1);

    const u = db.getUser(uname);
    if (u) u.friends.forEach(f => {
      const fs = onlineUsers.get(f);
      if (fs) io.to(fs).emit('friendOffline', { username: uname });
    });

    // Grace period cho active rooms
    for (const room of activeRooms.values()) {
      if (room.gameOver || room.pending) continue;
      if (room.white === uname || room.black === uname) {
        room.paused = true;
        room.pausedAt = Date.now();

        broadcastRoom(room, 'opponentDisconnected', {
          username: uname,
          graceSeconds: Math.floor(GRACE_PERIOD_MS / 1000)
        }, uname);

        const roomId = room.id;
        const timeoutId = setTimeout(() => {
          const stillPending = disconnectedPlayers.get(uname);
          if (stillPending && stillPending.roomId === roomId) {
            const r = activeRooms.get(roomId);
            if (r && !r.gameOver) {
              const winner = r.white === uname ? 'black' : 'white';
              endRoom(r, winner, 'disconnect');
              console.log(`[Grace timeout] ${uname} forfeited room ${roomId}`);
            }
            disconnectedPlayers.delete(uname);
          }
        }, GRACE_PERIOD_MS);

        disconnectedPlayers.set(uname, { roomId, timeoutId, disconnectedAt: Date.now() });
        console.log(`[Disconnect] ${uname} → grace 30s room ${roomId}`);
        break;
      }
    }
  });

  // ═══ MATCHMAKING ═══
  socket.on('queue', () => {
    const uname = socket.data.username;
    if (!uname) return;
    const u = db.getUser(uname);
    if (!u) return;
    if (matchQueue.find(q => q.username === uname)) return;
    matchQueue.push({ username: uname, elo: u.elo, joinedAt: Date.now(), socketId: socket.id });
    socket.emit('queued');
    tryMatchmaking();
  });

  socket.on('cancelQueue', () => {
    const uname = socket.data.username;
    for (let i = matchQueue.length - 1; i >= 0; i--)
      if (matchQueue[i].username === uname) matchQueue.splice(i, 1);
    socket.emit('queueCancelled');
  });

  // ═══ ROOM CREATE/JOIN ═══
  socket.on('createRoom', ({ timeControl }) => {
    const uname = socket.data.username;
    if (!uname) return;
    const tc = [3, 5, 10, 15, null].includes(timeControl) ? timeControl : 5;
    const roomId = makeRoomId();
    activeRooms.set(roomId, { pending: true, host: uname, timeControl: tc, id: roomId });
    socket.emit('roomCreated', { code: roomId, timeControl: tc });
  });

  socket.on('joinRoom', ({ code }) => {
    const uname = socket.data.username;
    if (!uname) return;
    const room = activeRooms.get((code || '').toUpperCase());
    if (!room || !room.pending) return socket.emit('error', { message: 'Mã phòng không tồn tại' });
    if (room.host === uname) return socket.emit('error', { message: 'Không thể tự vào phòng mình' });
    const realRoom = newGameState(room.host, uname, room.timeControl, true);
    realRoom.id = room.id;
    activeRooms.set(room.id, realRoom);
    const hostSock = onlineUsers.get(room.host);
    if (hostSock) io.to(hostSock).emit('roomJoined', {
      roomId: realRoom.id, color: 'w', opponent: uname,
      timeControl: realRoom.timeControl,
      white: realRoom.white, black: realRoom.black
    });
    socket.emit('roomJoined', {
      roomId: realRoom.id, color: 'b', opponent: room.host,
      timeControl: realRoom.timeControl,
      white: realRoom.white, black: realRoom.black
    });
  });

  // ═══ MOVE ═══
  socket.on('move', ({ roomId, from, to, promo }) => {
    const uname = socket.data.username;
    if (!uname) return;
    const room = activeRooms.get(roomId);
    if (!room || room.pending || room.gameOver) return;
    const playerColor = getPlayerOfRoom(room, uname);
    if (!playerColor || playerColor !== room.turn) return;
    if (room.paused) return;
    if (checkTimeout(room)) return;
    const legal = CE.getLegalMoves(room.board, room.turn, room.enPassant, room.castleW, room.castleB);
    const mv = legal.find(m => m.fr === from.r && m.fc === from.c && m.tr === to.r && m.tc === to.c);
    if (!mv) return socket.emit('error', { message: 'Nước đi không hợp lệ' });
    updateTimers(room);
    CE.applyMoveBoard(room.board, mv, promo || 'Q');

    if (mv.fr === 7 && mv.fc === 4) room.castleW = { kside: false, qside: false };
    if (mv.fr === 7 && mv.fc === 7) room.castleW.kside = false;
    if (mv.fr === 7 && mv.fc === 0) room.castleW.qside = false;
    if (mv.fr === 0 && mv.fc === 4) room.castleB = { kside: false, qside: false };
    if (mv.fr === 0 && mv.fc === 7) room.castleB.kside = false;
    if (mv.fr === 0 && mv.fc === 0) room.castleB.qside = false;

    const piece = room.board[mv.tr][mv.tc];
    if (piece && piece.toLowerCase() === 'p' && Math.abs(mv.tr - mv.fr) === 2)
      room.enPassant = { r: (mv.fr + mv.tr) / 2, c: mv.tc };
    else room.enPassant = null;

    room.moveHistory.push({ from: { r: mv.fr, c: mv.fc }, to: { r: mv.tr, c: mv.tc }, promo: promo || 'Q' });
    room.turn = room.turn === 'w' ? 'b' : 'w';
    room.drawOffer = null;

    // Gửi cho cả 2 (bao gồm người gửi) - đã sửa bug
    broadcastRoom(room, 'moveMade', {
      from: { r: mv.fr, c: mv.fc },
      to: { r: mv.tr, c: mv.tc },
      promo: promo || 'Q',
      turn: room.turn,
      timeLeft: room.timeLeft
    });
    checkGameOver(room);
  });

  // ═══ RESIGN / DRAW ═══
  socket.on('resign', ({ roomId }) => {
    const uname = socket.data.username;
    const room = activeRooms.get(roomId);
    if (!room || room.gameOver) return;
    const c = getPlayerOfRoom(room, uname);
    if (!c) return;
    endRoom(room, c === 'w' ? 'black' : 'white', 'resign');
  });

  socket.on('offerDraw', ({ roomId }) => {
    const uname = socket.data.username;
    const room = activeRooms.get(roomId);
    if (!room || room.gameOver) return;
    const c = getPlayerOfRoom(room, uname);
    if (!c) return;
    room.drawOffer = uname;
    broadcastRoom(room, 'drawOffered', { from: uname }, uname);
  });

  socket.on('acceptDraw', ({ roomId }) => {
    const uname = socket.data.username;
    const room = activeRooms.get(roomId);
    if (!room || room.gameOver) return;
    if (!room.drawOffer || room.drawOffer === uname) return;
    endRoom(room, 'draw', 'agreed');
  });

  socket.on('declineDraw', ({ roomId }) => {
    const uname = socket.data.username;
    const room = activeRooms.get(roomId);
    if (!room) return;
    if (room.drawOffer && room.drawOffer !== uname) {
      room.drawOffer = null;
      broadcastRoom(room, 'drawDeclined', {}, uname);
    }
  });

  // ═══ CHALLENGE ═══
  socket.on('challenge', ({ friend, timeControl }) => {
    const uname = socket.data.username;
    if (!uname) return;
    const u = db.getUser(uname);
    if (!u.friends.includes(friend)) return socket.emit('error', { message: 'Không phải bạn bè' });
    const fSock = onlineUsers.get(friend);
    if (!fSock) return socket.emit('error', { message: 'Bạn bè không online' });
    const tc = [3, 5, 10, 15, null].includes(timeControl) ? timeControl : 5;
    io.to(fSock).emit('challengeReceived', {
      from: uname, displayName: u.displayName, timeControl: tc
    });
    socket.emit('challengeSent');
  });

  socket.on('acceptChallenge', ({ from, timeControl }) => {
    const uname = socket.data.username;
    if (!uname) return;
    const u = db.getUser(uname);
    if (!u.friends.includes(from)) return socket.emit('error', { message: 'Không hợp lệ' });
    const fromSock = onlineUsers.get(from);
    if (!fromSock) return socket.emit('error', { message: 'Người thách đấu offline' });
    const tc = [3, 5, 10, 15, null].includes(timeControl) ? timeControl : 5;
    const room = newGameState(from, uname, tc, true);
    activeRooms.set(room.id, room);
    io.to(fromSock).emit('challengeAccepted', {
      roomId: room.id, color: 'w', opponent: uname,
      timeControl: room.timeControl, white: room.white, black: room.black
    });
    socket.emit('challengeAccepted', {
      roomId: room.id, color: 'b', opponent: from,
      timeControl: room.timeControl, white: room.white, black: room.black
    });
  });

  socket.on('declineChallenge', ({ from }) => {
    const uname = socket.data.username;
    const fromSock = onlineUsers.get(from);
    if (fromSock) io.to(fromSock).emit('challengeDeclined', { by: uname });
  });

  // ═══ GET ROOM STATE (reconnect / restore) ═══
  socket.on('getRoomState', ({ roomId }) => {
    const uname = socket.data.username;
    const room = activeRooms.get(roomId);
    if (!room || room.pending) return;
    if (room.white !== uname && room.black !== uname) return;
    socket.emit('roomState', {
      roomId: room.id,
      board: room.board,
      turn: room.turn,
      white: room.white,
      black: room.black,
      timeControl: room.timeControl,
      timeLeft: room.timeLeft,
      moveHistory: room.moveHistory,
      gameOver: room.gameOver,
      result: room.result,
      reason: room.reason,
      castleW: room.castleW,
      castleB: room.castleB,
      enPassant: room.enPassant,
      paused: room.paused
    });
  });
});

// ═══════════════════════════════════════════════════════════════
//   BOOT
// ═══════════════════════════════════════════════════════════════
const PORT = process.env.PORT || 3000;
(async () => {
  await db.load();
  server.listen(PORT, () => {
    console.log(`♟ Chess Master Pro running on port ${PORT}`);
  });
})();
