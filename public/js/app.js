'use strict';

const App = {
  user: null,
  friendsTab: 'all',
  friendsData: { friends: [], pending: [], sent: [] },
  top5: [],
  queueTimer: null,
  queueStart: null,
  onlineFriends: new Set(),
  pendingChallengeFrom: null,

  async init() {
    if (!Auth.token) { location.href = '/'; return; }
    const ok = await Auth.verify();
    if (!ok) { location.href = '/'; return; }
    this.user = Auth.user;
    this.renderUserUI();
    this.bindSocket();
    Sock.connect();
    this.loadHome();
    this.loadLeaderboard();
    this.bindGlobal();
  },

  renderUserUI() {
    if (!this.user) return;
    const initials = (this.user.displayName || this.user.username).slice(0, 2).toUpperCase();
    const el = id => document.getElementById(id);
    if (el('sideAvatar')) el('sideAvatar').textContent = initials;
    if (el('sideName')) el('sideName').textContent = this.user.displayName;
    if (el('sideElo')) el('sideElo').textContent = this.user.elo + ' ELO';
    if (el('homeEloBig')) el('homeEloBig').textContent = this.user.elo;
    if (el('homeHighestElo')) el('homeHighestElo').textContent = this.user.highestElo;
    if (el('homeGames')) el('homeGames').textContent = this.user.gamesPlayed;
    if (el('homeWins')) el('homeWins').textContent = this.user.wins;
    if (el('homeLosses')) el('homeLosses').textContent = this.user.losses;
    if (el('setUsername')) el('setUsername').textContent = this.user.username;
    if (el('setDisplayName')) el('setDisplayName').textContent = this.user.displayName;
    if (el('setElo')) el('setElo').textContent = this.user.elo;
    if (el('setHigh')) el('setHigh').textContent = this.user.highestElo;
    if (el('setGames')) el('setGames').textContent = this.user.gamesPlayed;
    const adminNav = document.getElementById('navAdmin');
    if (adminNav) adminNav.style.display = this.user.isAdmin ? 'flex' : 'none';
    this.updatePendingBadge(this.user.pendingFriends?.length || 0);
  },

  async refreshUser() {
    try {
      const r = await Auth.api('/api/me');
      if (r.user) {
        this.user = r.user;
        Auth.user = r.user;
        localStorage.setItem('user', JSON.stringify(r.user));
        this.renderUserUI();
      }
    } catch (e) {}
  },

  bindSocket() {
    Sock.on('ready', () => { this.loadFriends(); });
    Sock.on('friendRequest', (d) => {
      this.toast(`👋 ${d.displayName} đã gửi lời mời kết bạn`, 'info');
      this.loadFriends();
    });
    Sock.on('friendAccepted', (d) => {
      this.toast(`✅ ${d.by} đã chấp nhận kết bạn`, 'success');
      this.loadFriends();
    });
    Sock.on('friendOnline', (d) => {
      this.onlineFriends.add(d.username);
      this.renderOnlineFriends();
      this.loadFriends();
    });
    Sock.on('friendOffline', (d) => {
      this.onlineFriends.delete(d.username);
      this.renderOnlineFriends();
      this.loadFriends();
    });
    Sock.on('matched', (d) => this.handleMatched(d));
    Sock.on('queueTimeout', () => this.handleQueueTimeout());
    Sock.on('queued', () => {});
    Sock.on('queueCancelled', () => { this.stopQueueTimer(); this.closeModal(); });
    Sock.on('roomCreated', (d) => this.handleRoomCreated(d));
    Sock.on('roomJoined', (d) => this.handleRoomJoined(d));
    Sock.on('moveMade', (d) => { if (Game.state) Game.handleMoveMade(d); });
    Sock.on('roomState', (d) => { Game.setupFromState(d); });
    Sock.on('gameEnded', (d) => {
      Game.handleGameEnded(d);
      this.loadFriends();
      this.loadRecentMatches();
      this.refreshUser();
    });
    Sock.on('drawOffered', (d) => { if (Game.state) Game.handleDrawOffered(d); });
    Sock.on('drawDeclined', () => { if (Game.state) Game.handleDrawDeclined(); });
    Sock.on('challengeReceived', (d) => this.handleChallengeReceived(d));
    Sock.on('challengeSent', () => this.toast('Đã gửi lời thách đấu, chờ đối thủ...', 'info'));
    Sock.on('challengeAccepted', (d) => this.handleChallengeAccepted(d));
    Sock.on('challengeDeclined', (d) => this.toast(`${d.by} đã từ chối thách đấu`, 'error'));
    Sock.on('error', (d) => this.toast('❌ ' + (d.message || 'Có lỗi'), 'error'));
  },

  bindGlobal() {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeModal();
    });
  },

  switchView(name) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('on'));
    document.querySelectorAll('.nav-item, .mobile-nav-item').forEach(n => {
      n.classList.toggle('on', n.dataset.view === name);
    });
    const el = document.getElementById('view-' + name);
    if (el) el.classList.add('on');
    if (name === 'home') this.loadHome();
    if (name === 'friends') this.loadFriends();
    if (name === 'ranks') this.loadLeaderboard();
    if (name === 'settings') this.renderUserUI();
  },

  // ═══ HOME ═══
  async loadHome() {
    this.loadFriends();
    this.loadTop5();
    this.loadRecentMatches();
  },

  async loadRecentMatches() {
    try {
      const r = await Auth.api('/api/matches/recent');
      const matches = r.matches || [];
      const el = document.getElementById('homeRecentMatches');
      if (!el) return;
      if (matches.length === 0) {
        el.innerHTML = '<div class="text-muted" style="font-size:13px;padding:10px 0">Chưa có trận nào</div>';
        return;
      }
      el.innerHTML = matches.map(m => {
        const icon = m.youWin ? '🏆' : m.youDraw ? '🤝' : '😔';
        const cls = m.youWin ? 'color:var(--green)' : m.youDraw ? 'color:var(--gold)' : 'color:var(--red)';
        const sign = m.myDelta >= 0 ? '+' : '';
        const dt = new Date(m.timestamp).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
        return `<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--border)">
          <div style="font-size:22px">${icon}</div>
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:13px">vs ${this.esc(m.opponent)}</div>
            <div class="text-muted" style="font-size:11px">${dt}</div>
          </div>
          <div style="${cls};font-weight:900;font-size:15px">${sign}${m.myDelta}</div>
        </div>`;
      }).join('');
    } catch (e) { console.error('[loadRecentMatches]', e); }
  },

  async loadFriends() {
    try {
      const r = await Auth.api('/api/friends');
      if (r.error) return;
      this.friendsData = r;
      const pend = r.pending?.length || 0;
      this.updatePendingBadge(pend);
      this.renderOnlineFriends();
      if (document.getElementById('view-friends').classList.contains('on')) {
        this.renderFriendsList();
      }
    } catch (e) {}
  },

  updatePendingBadge(n) {
    const set = (id, show) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.style.display = show ? 'inline-block' : 'none';
      el.textContent = n;
    };
    set('sideBadgeFriends', n > 0);
    set('mobBadgeFriends', n > 0);
    const pb = document.getElementById('pendingBadge');
    if (pb) { pb.style.display = n > 0 ? 'inline-block' : 'none'; pb.textContent = n; }
  },

  renderOnlineFriends() {
    const cont = document.getElementById('homeOnlineFriends');
    if (!cont) return;
    const online = (this.friendsData.friends || []).filter(f => f.online);
    if (online.length === 0) {
      cont.innerHTML = `<div class="empty-state" style="padding:20px">
        <div class="text-muted" style="font-size:13px">Chưa có bạn bè online</div></div>`;
      return;
    }
    cont.innerHTML = online.map(f => `
      <div class="online-friend">
        <div class="avatar sm">${this.esc((f.displayName || f.username).slice(0, 2).toUpperCase())}</div>
        <div class="online-friend-name">${this.esc(f.displayName)}</div>
        <div class="text-muted" style="font-size:11px">${f.elo} ELO</div>
        <div class="online-dot"></div>
        <button class="btn btn-primary btn-sm" onclick="App.openChallenge('${this.esc(f.username)}')">⚔️</button>
      </div>
    `).join('');
  },

  async loadTop5() {
    try {
      const r = await fetch('/api/leaderboard');
      const data = await r.json();
      this.top5 = data.leaderboard || [];
      const cont = document.getElementById('homeTop5');
      if (!cont) return;
      cont.innerHTML = this.top5.slice(0, 5).map(u => `
        <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border)">
          <div class="rank-badge ${u.rank === 1 ? 'gold' : u.rank === 2 ? 'silver' : u.rank === 3 ? 'bronze' : ''}">${u.rank}</div>
          <div style="flex:1;min-width:0">
            <div class="user-cell-name">${this.esc(u.displayName)}</div>
            <div class="user-cell-sub">${u.gamesPlayed} trận</div>
          </div>
          <div class="elo-cell">${u.elo}</div>
        </div>
      `).join('') || '<div class="text-muted" style="font-size:13px">Chưa có ai</div>';
    } catch (e) {}
  },

  // ═══ FRIENDS ═══
  switchFriendsTab(tab) {
    this.friendsTab = tab;
    document.querySelectorAll('.friends-tab').forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
    this.renderFriendsList();
  },

  renderFriendsList() {
    const cont = document.getElementById('friendsList');
    if (!cont) return;
    const tab = this.friendsTab;
    const data = this.friendsData;
    let arr = tab === 'all' ? data.friends : tab === 'pending' ? data.pending : data.sent;

    if (!arr || arr.length === 0) {
      cont.innerHTML = `<div class="empty-state">
        <div class="empty-state-icon">👥</div>
        <div class="empty-state-title">Chưa có ${tab === 'all' ? 'bạn bè' : tab === 'pending' ? 'lời mời' : 'lời mời đã gửi'}</div>
        ${tab === 'all' ? '<button class="btn btn-primary btn-sm" style="margin-top:12px" onclick="App.openAddFriend()">➕ Thêm bạn</button>' : ''}
      </div>`;
      return;
    }

    cont.innerHTML = arr.map(f => {
      const isOnline = f.online || this.onlineFriends.has(f.username);
      let actions = '';
      if (tab === 'all') {
        actions = `
          <button class="btn btn-primary btn-sm" onclick="App.openChallenge('${this.esc(f.username)}')" ${!isOnline ? 'disabled title="Không online"' : ''}>⚔️</button>
          <button class="btn btn-ghost btn-sm" onclick="App.removeFriend('${this.esc(f.username)}')">🗑</button>
        `;
      } else if (tab === 'pending') {
        actions = `
          <button class="btn btn-primary btn-sm" onclick="App.acceptFriend('${this.esc(f.username)}')">✓ Chấp nhận</button>
          <button class="btn btn-ghost btn-sm" onclick="App.declineFriend('${this.esc(f.username)}')">✕</button>
        `;
      } else {
        actions = `<span class="text-muted" style="font-size:12px">Đang chờ...</span>`;
      }

      return `
        <div class="friend-card">
          <div class="avatar">${this.esc((f.displayName || f.username).slice(0, 2).toUpperCase())}</div>
          <div class="friend-info">
            <div class="friend-name">
              ${this.esc(f.displayName || f.username)}
              ${tab === 'all' ? `<span class="online-dot ${isOnline ? '' : 'offline'}" style="width:8px;height:8px"></span>` : ''}
            </div>
            <div class="friend-status">
              ${f.elo !== undefined ? f.elo + ' ELO' : ''}
              ${f.gamesPlayed !== undefined ? ` · ${f.gamesPlayed} trận` : ''}
              ${tab === 'all' ? ` · ${isOnline ? '<span style="color:var(--green)">Online</span>' : 'Offline'}` : ''}
            </div>
          </div>
          <div class="friend-actions">${actions}</div>
        </div>
      `;
    }).join('');
  },

  openAddFriend() {
    const html = `
      <div class="modal">
        <div class="modal-title">➕ Thêm bạn bè</div>
        <div class="modal-desc">Nhập tên đăng nhập của người bạn muốn kết bạn</div>
        <div class="field">
          <input type="text" id="addFriendInput" placeholder="Tên đăng nhập" autocomplete="off">
        </div>
        <div id="addFriendResult"></div>
        <div class="modal-actions">
          <button class="btn btn-ghost" onclick="App.closeModal()">Hủy</button>
          <button class="btn btn-primary" onclick="App.sendFriendRequest()">Gửi lời mời</button>
        </div>
      </div>`;
    this.openModal(html);
    setTimeout(() => document.getElementById('addFriendInput')?.focus(), 100);
  },

  async sendFriendRequest() {
    const input = document.getElementById('addFriendInput');
    const username = input.value.trim();
    if (!username) return;
    const r = await Auth.api('/api/friends/request', 'POST', { username });
    const res = document.getElementById('addFriendResult');
    if (r.error) {
      res.innerHTML = `<div class="error">${this.esc(r.error)}</div>`;
      return;
    }
    this.toast(r.autoAccepted ? 'Đã trở thành bạn bè!' : 'Đã gửi lời mời kết bạn', 'success');
    this.closeModal();
    this.loadFriends();
  },

  async acceptFriend(username) {
    const r = await Auth.api('/api/friends/accept', 'POST', { username });
    if (r.error) return this.toast(r.error, 'error');
    this.toast('Đã chấp nhận kết bạn', 'success');
    this.loadFriends();
  },

  async declineFriend(username) {
    await Auth.api('/api/friends/decline', 'POST', { username });
    this.loadFriends();
  },

  async removeFriend(username) {
    this.confirmModal('🗑 Xóa bạn?', `Xóa ${username} khỏi danh sách bạn bè?`, async () => {
      await Auth.api('/api/friends/remove', 'POST', { username });
      this.toast('Đã xóa bạn', 'info');
      this.loadFriends();
    });
  },

  // ═══ CHALLENGE ═══
  openChallenge(username) {
    const html = `
      <div class="modal">
        <div class="modal-title">⚔️ Thách đấu ${this.esc(username)}</div>
        <div class="modal-desc">Chọn thời gian mỗi bên</div>
        <div class="time-picker" id="challengeTimes">
          <div class="time-opt" data-tc="3">3 phút</div>
          <div class="time-opt on" data-tc="5">5 phút</div>
          <div class="time-opt" data-tc="10">10 phút</div>
          <div class="time-opt" data-tc="15">15 phút</div>
          <div class="time-opt" data-tc="0">∞</div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" onclick="App.closeModal()">Hủy</button>
          <button class="btn btn-primary" onclick="App.sendChallenge('${this.esc(username)}')">Gửi thách đấu</button>
        </div>
      </div>`;
    this.openModal(html);
    document.querySelectorAll('#challengeTimes .time-opt').forEach(el => {
      el.onclick = () => {
        document.querySelectorAll('#challengeTimes .time-opt').forEach(x => x.classList.remove('on'));
        el.classList.add('on');
      };
    });
  },

  sendChallenge(username) {
    const sel = document.querySelector('#challengeTimes .time-opt.on');
    const tc = sel ? parseInt(sel.dataset.tc) : 5;
    Sock.send('challenge', { friend: username, timeControl: tc === 0 ? null : tc });
    this.closeModal();
  },

  handleChallengeReceived(d) {
    this.pendingChallengeFrom = d;
    const tcText = d.timeControl ? d.timeControl + ' phút' : 'Không giới hạn';
    this.confirmModal(
      '⚔️ Thách đấu!',
      `${this.esc(d.displayName || d.from)} thách đấu bạn (${tcText})`,
      () => {
        Sock.send('acceptChallenge', { from: d.from, timeControl: d.timeControl });
        this.closeModal();
      },
      () => {
        Sock.send('declineChallenge', { from: d.from });
        this.closeModal();
      },
      'Chấp nhận',
      'Từ chối'
    );
  },

  handleChallengeAccepted(d) {
    this.closeModal();
    this.toast('Đối thủ đã chấp nhận, bắt đầu!', 'success');
    Game.start(d.roomId, d.color);
  },

  // ═══ MATCHMAKING ═══
  openMatchmaking() {
    const html = `
      <div class="modal">
        <div class="modal-title">⚔️ Tìm đối thủ</div>
        <div class="modal-desc">Ghép cặp theo ELO (±200)</div>
        <div class="searching-spinner">
          <div class="spinner"></div>
          <div class="text-muted">Đang tìm đối thủ...</div>
          <div class="searching-time" id="queueTimer">00:00</div>
          <div class="text-muted" style="font-size:11px;margin-top:8px">Tự động hủy sau 60 giây</div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost btn-block" onclick="App.cancelMatchmaking()">Hủy tìm</button>
        </div>
      </div>`;
    this.openModal(html, true);
    this.queueStart = Date.now();
    const qt = document.getElementById('queueTimer');
    if (qt) qt.textContent = '00:00';
    this.queueTimer = setInterval(() => {
      const el = document.getElementById('queueTimer');
      if (!el) { this.stopQueueTimer(); return; }
      const s = Math.floor((Date.now() - this.queueStart) / 1000);
      el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 500);
    Sock.send('queue');
  },

  cancelMatchmaking() {
    Sock.send('cancelQueue');
    this.stopQueueTimer();
    this.closeModal();
  },

  stopQueueTimer() {
    if (this.queueTimer) clearInterval(this.queueTimer);
    this.queueTimer = null;
  },

  handleMatched(d) {
    this.stopQueueTimer();
    this.closeModal();
    this.toast('🎯 Đã ghép trận! Bắt đầu...', 'success');
    Game.start(d.roomId, d.color);
  },

  handleQueueTimeout() {
    this.stopQueueTimer();
    this.toast('Không tìm thấy đối thủ, thử lại sau', 'error');
    this.closeModal();
  },

  // ═══ ROOMS ═══
  openCreateRoom() {
    const html = `
      <div class="modal">
        <div class="modal-title">🎯 Tạo phòng</div>
        <div class="modal-desc">Chọn thời gian mỗi bên</div>
        <div class="time-picker" id="createRoomTimes">
          <div class="time-opt" data-tc="3">3 phút</div>
          <div class="time-opt on" data-tc="5">5 phút</div>
          <div class="time-opt" data-tc="10">10 phút</div>
          <div class="time-opt" data-tc="15">15 phút</div>
          <div class="time-opt" data-tc="0">∞</div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" onclick="App.closeModal()">Hủy</button>
          <button class="btn btn-primary" onclick="App.createRoom()">Tạo phòng</button>
        </div>
      </div>`;
    this.openModal(html);
    document.querySelectorAll('#createRoomTimes .time-opt').forEach(el => {
      el.onclick = () => {
        document.querySelectorAll('#createRoomTimes .time-opt').forEach(x => x.classList.remove('on'));
        el.classList.add('on');
      };
    });
  },

  createRoom() {
    const sel = document.querySelector('#createRoomTimes .time-opt.on');
    const tc = sel ? parseInt(sel.dataset.tc) : 5;
    Sock.send('createRoom', { timeControl: tc === 0 ? null : tc });
  },

  handleRoomCreated(d) {
    const html = `
      <div class="modal">
        <div class="modal-title">🎯 Phòng đã tạo</div>
        <div class="modal-desc">Gửi mã này cho bạn bè để họ vào</div>
        <div style="text-align:center;padding:20px 0;border:1px solid var(--border-2);border-radius:12px;margin:16px 0;background:var(--bg-3)">
          <div style="font-size:42px;font-weight:900;color:var(--gold-bright);letter-spacing:8px;font-family:'Courier New',monospace">${d.code}</div>
          <div class="text-muted" style="font-size:11px;margin-top:4px">${d.timeControl ? d.timeControl + ' phút' : 'Không giới hạn'}</div>
        </div>
        <div class="text-muted" style="text-align:center;font-size:13px;margin-bottom:12px">
          <span class="spinner" style="width:14px;height:14px;border-width:2px;vertical-align:middle;margin-right:6px"></span>
          Đang chờ bạn bè tham gia...
        </div>
        <div class="modal-actions">
          <button class="btn btn-secondary btn-block" onclick="App.copyCode('${d.code}')">📋 Copy mã</button>
          <button class="btn btn-ghost btn-block" onclick="App.closeModal()">Đóng</button>
        </div>
      </div>`;
    this.openModal(html, true);
  },

  handleRoomJoined(d) {
    this.closeModal();
    this.toast('Đối thủ đã vào phòng! Bắt đầu...', 'success');
    Game.start(d.roomId, d.color);
  },

  copyCode(code) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).then(() => this.toast('Đã copy mã phòng', 'success'));
    } else {
      this.toast('Mã phòng: ' + code, 'info');
    }
  },

  openJoinRoom() {
    const html = `
      <div class="modal">
        <div class="modal-title">🔗 Vào phòng</div>
        <div class="modal-desc">Nhập mã 6 ký tự từ bạn bè</div>
        <div class="field">
          <input type="text" id="joinRoomInput" placeholder="ABC123"
            style="text-align:center;font-size:28px;letter-spacing:8px;font-family:'Courier New',monospace;text-transform:uppercase"
            maxlength="6" autocomplete="off">
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" onclick="App.closeModal()">Hủy</button>
          <button class="btn btn-primary" onclick="App.joinRoom()">Vào phòng</button>
        </div>
      </div>`;
    this.openModal(html);
    setTimeout(() => document.getElementById('joinRoomInput')?.focus(), 100);
  },

  joinRoom() {
    const code = (document.getElementById('joinRoomInput')?.value || '').toUpperCase().trim();
    if (code.length !== 6) return this.toast('Mã phải 6 ký tự', 'error');
    Sock.send('joinRoom', { code });
    this.closeModal();
  },

  // ═══ LEADERBOARD ═══
  async loadLeaderboard() {
    try {
      const r = await fetch('/api/leaderboard');
      const data = await r.json();
      const body = document.getElementById('ranksBody');
      if (!body) return;
      const list = data.leaderboard || [];
      if (list.length === 0) {
        body.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:30px" class="text-muted">Chưa có ai</td></tr>';
        return;
      }
      body.innerHTML = list.map(u => {
        const badgeCls = u.rank === 1 ? 'gold' : u.rank === 2 ? 'silver' : u.rank === 3 ? 'bronze' : '';
        return `<tr class="${u.rank <= 3 ? 'top-' + u.rank : ''}">
          <td><div class="rank-badge ${badgeCls}">${u.rank}</div></td>
          <td>
            <div class="user-cell">
              <div class="avatar sm">${this.esc((u.displayName || u.username).slice(0, 2).toUpperCase())}</div>
              <div>
                <div class="user-cell-name">${this.esc(u.displayName)}</div>
                <div class="user-cell-sub">@${this.esc(u.username)}</div>
              </div>
            </div>
          </td>
          <td class="elo-cell">${u.elo}</td>
          <td class="hide-mobile">${u.highestElo}</td>
          <td class="hide-mobile">${u.gamesPlayed}</td>
          <td class="hide-mobile">${u.wins}/${u.losses}/${u.draws}</td>
        </tr>`;
      }).join('');
    } catch (e) {}
  },

  // ═══ SETTINGS ═══
  openRename() {
    const html = `
      <div class="modal">
        <div class="modal-title">Đổi tên hiển thị</div>
        <div class="modal-desc">Có thể đổi bao nhiêu lần cũng được</div>
        <div class="field">
          <input type="text" id="renameInput" value="${this.esc(this.user.displayName)}" maxlength="24" autocomplete="off">
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" onclick="App.closeModal()">Hủy</button>
          <button class="btn btn-primary" onclick="App.submitRename()">Đổi tên</button>
        </div>
      </div>`;
    this.openModal(html);
    setTimeout(() => document.getElementById('renameInput')?.select(), 100);
  },

  async submitRename() {
    const name = document.getElementById('renameInput').value.trim();
    if (name.length < 2) return this.toast('Tên phải ≥ 2 ký tự', 'error');
    const r = await Auth.api('/api/rename', 'POST', { displayName: name });
    if (r.error) return this.toast(r.error, 'error');
    await this.refreshUser();
    this.toast('Đã đổi tên', 'success');
    this.closeModal();
  },

  openChangePin() {
    const html = `
      <div class="modal">
        <div class="modal-title">Đổi mã PIN</div>
        <div class="field">
          <label>PIN cũ</label>
          <input type="password" id="oldPinInput" placeholder="PIN hiện tại">
        </div>
        <div class="field">
          <label>PIN mới</label>
          <input type="password" id="newPinInput" placeholder="Ít nhất 4 ký tự">
        </div>
        <div class="field">
          <label>Nhập lại PIN mới</label>
          <input type="password" id="newPinInput2" placeholder="Nhập lại">
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" onclick="App.closeModal()">Hủy</button>
          <button class="btn btn-primary" onclick="App.submitChangePin()">Đổi PIN</button>
        </div>
      </div>`;
    this.openModal(html);
  },

  async submitChangePin() {
    const oldPin = document.getElementById('oldPinInput').value;
    const newPin = document.getElementById('newPinInput').value;
    const newPin2 = document.getElementById('newPinInput2').value;
    if (newPin !== newPin2) return this.toast('PIN mới nhập lại không khớp', 'error');
    if (newPin.length < 4) return this.toast('PIN mới ≥ 4 ký tự', 'error');
    const r = await Auth.api('/api/change-pin', 'POST', { oldPin, newPin });
    if (r.error) return this.toast(r.error, 'error');
    this.toast('Đã đổi PIN', 'success');
    this.closeModal();
  },

  // ═══ PRACTICE ═══
  openPractice() {
    const html = `
      <div class="modal">
        <div class="modal-title">🤖 Chơi với AI</div>
        <div class="modal-desc">Luyện tập — không tính ELO</div>
        <div class="field">
          <label>Độ khó AI</label>
          <div class="time-picker" id="practiceDiff" style="grid-template-columns:repeat(4,1fr)">
            <div class="time-opt" data-d="1">😊 Dễ</div>
            <div class="time-opt on" data-d="2">🙂 TB</div>
            <div class="time-opt" data-d="3">😐 Khó</div>
            <div class="time-opt" data-d="4">😈 Khó +</div>
          </div>
        </div>
        <div class="field">
          <label>Bạn cầm quân</label>
          <div class="time-picker" id="practiceColor" style="grid-template-columns:repeat(3,1fr)">
            <div class="time-opt on" data-c="w">⚪ Trắng</div>
            <div class="time-opt" data-c="b">⚫ Đen</div>
            <div class="time-opt" data-c="r">🎲 Ngẫu nhiên</div>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" onclick="App.closeModal()">Hủy</button>
          <button class="btn btn-primary" onclick="App.startPractice()">Bắt đầu</button>
        </div>
      </div>`;
    this.openModal(html);
    ['practiceDiff', 'practiceColor'].forEach(id => {
      document.querySelectorAll(`#${id} .time-opt`).forEach(el => {
        el.onclick = () => {
          document.querySelectorAll(`#${id} .time-opt`).forEach(x => x.classList.remove('on'));
          el.classList.add('on');
        };
      });
    });
  },

  startPractice() {
    const diffEl = document.querySelector('#practiceDiff .time-opt.on');
    const colorEl = document.querySelector('#practiceColor .time-opt.on');
    let difficulty = diffEl ? Math.min(parseInt(diffEl.dataset.d), 4) : 2;
    let color = colorEl ? colorEl.dataset.c : 'w';
    if (color === 'r') color = Math.random() < 0.5 ? 'w' : 'b';
    this.closeModal();
    Game.startPractice(difficulty, color);
  },

  // ═══ ADMIN ═══
  openAdmin() {
    if (!this.user.isAdmin) return;
    location.href = '/admin.html';
  },

  doLogout() {
    this.confirmModal('Đăng xuất?', 'Bạn có chắc muốn đăng xuất?', () => Auth.logout());
  },

  // ═══ MODAL ═══
  openModal(html, noClose) {
    const container = document.getElementById('modals');
    container.innerHTML = `<div class="modal-backdrop" ${noClose ? '' : 'onclick="if(event.target===this)App.closeModal()"'}>${html}</div>`;
  },

  closeModal() {
    document.getElementById('modals').innerHTML = '';
    this.stopQueueTimer();
  },

  confirmModal(title, desc, onOk, onCancel, okText = 'Xác nhận', cancelText = 'Hủy') {
    const html = `
      <div class="modal">
        <div class="modal-title">${this.esc(title)}</div>
        <div class="modal-desc">${this.esc(desc)}</div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="confirmCancelBtn">${this.esc(cancelText)}</button>
          <button class="btn btn-primary" id="confirmOkBtn">${this.esc(okText)}</button>
        </div>
      </div>`;
    this.openModal(html);
    document.getElementById('confirmOkBtn').onclick = () => {
      this.closeModal();
      if (onOk) onOk();
    };
    document.getElementById('confirmCancelBtn').onclick = () => {
      this.closeModal();
      if (onCancel) onCancel();
    };
  },

  // ═══ TOAST ═══
  toast(msg, type = 'info') {
    const c = document.getElementById('toasts');
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 350); }, 3200);
  },

  // ═══ UTIL ═══
  esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }
};

window.addEventListener('DOMContentLoaded', () => App.init());
