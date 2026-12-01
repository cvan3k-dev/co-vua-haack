'use strict';

const Adm = {
  users: [],
  filtered: [],
  matches: [],
  tab: 'dash',

  async init() {
    if (!Auth.token) { location.href = '/'; return; }
    const ok = await Auth.verify();
    if (!ok || !Auth.user?.isAdmin) { location.href = '/app.html'; return; }
    document.getElementById('adminAvatar').textContent =
      (Auth.user.displayName || 'AD').slice(0, 2).toUpperCase();
    this.loadDashboard();
    this.loadUsers();
  },

  switchTab(tab) {
    this.tab = tab;
    ['dash', 'users', 'matches', 'system'].forEach(t => {
      document.getElementById('tab-' + t).style.display = t === tab ? 'block' : 'none';
    });
    document.querySelectorAll('.nav-item[data-tab]').forEach(n => {
      n.classList.toggle('on', n.dataset.tab === tab);
    });
    if (tab === 'users') this.loadUsers();
    if (tab === 'matches') this.loadMatches();
  },

  async loadDashboard() {
    try {
      const [usersR, matchesR] = await Promise.all([
        Auth.api('/api/admin/users'),
        Auth.api('/api/admin/matches')
      ]);
      const users = usersR.users || [];
      const matches = matchesR.matches || [];
      const active = users.filter(u => !u.banned && !u.isAdmin);
      const banned = users.filter(u => u.banned);
      const totalGames = users.reduce((s, u) => s + u.gamesPlayed, 0);
      const avgElo = active.length ? Math.round(active.reduce((s, u) => s + u.elo, 0) / active.length) : 0;

      document.getElementById('statsGrid').innerHTML = `
        <div class="stat-card">
          <div class="stat-card-label">Tổng người dùng</div>
          <div class="stat-card-value">${users.length}</div>
          <div class="stat-card-sub">${active.length} hoạt động · ${banned.length} bị ban</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">Tổng trận đấu</div>
          <div class="stat-card-value">${totalGames}</div>
          <div class="stat-card-sub">${matches.length} gần đây</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">ELO trung bình</div>
          <div class="stat-card-value">${avgElo}</div>
          <div class="stat-card-sub">Người chơi hoạt động</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">Server status</div>
          <div class="stat-card-value" style="font-size:20px;color:var(--green)">●</div>
          <div class="stat-card-sub">Đang hoạt động</div>
        </div>
      `;

      const top5 = [...active].sort((a, b) => b.elo - a.elo).slice(0, 5);
      document.getElementById('dashTop5').innerHTML = top5.map((u, i) => `
        <tr><td>${i + 1}</td>
          <td>${this.esc(u.displayName)} <span class="text-muted" style="font-size:11px">@${this.esc(u.username)}</span></td>
          <td class="elo-cell" style="color:var(--gold);font-weight:900">${u.elo}</td>
          <td>${u.highestElo}</td>
          <td>${u.gamesPlayed}</td>
        </tr>
      `).join('') || '<tr><td colspan="5" style="text-align:center;padding:20px" class="text-muted">Chưa có dữ liệu</td></tr>';
    } catch (e) { console.error(e); }
  },

  async loadUsers() {
    try {
      const r = await Auth.api('/api/admin/users');
      if (r.error) return;
      this.users = r.users || [];
      this.filterUsers();
    } catch (e) {}
  },

  filterUsers() {
    const q = (document.getElementById('userSearch')?.value || '').toLowerCase().trim();
    const filter = document.getElementById('userFilter')?.value || 'all';
    this.filtered = this.users.filter(u => {
      if (q && !u.username.toLowerCase().includes(q) && !(u.displayName || '').toLowerCase().includes(q)) return false;
      if (filter === 'active' && (u.banned || u.isAdmin)) return false;
      if (filter === 'banned' && !u.banned) return false;
      if (filter === 'admin' && !u.isAdmin) return false;
      return true;
    });
    this.renderUsers();
  },

  renderUsers() {
    const body = document.getElementById('usersBody');
    if (!body) return;
    if (this.filtered.length === 0) {
      body.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:30px" class="text-muted">Không có user</td></tr>';
      return;
    }
    body.innerHTML = this.filtered.map(u => `
      <tr class="${u.banned ? 'banned' : ''}">
        <td><b>@${this.esc(u.username)}</b></td>
        <td>${this.esc(u.displayName)}</td>
        <td style="color:var(--gold);font-weight:900">${u.elo}</td>
        <td class="hide-mobile">${u.gamesPlayed}</td>
        <td>
          ${u.isAdmin ? '<span class="badge-sm badge-admin">Admin</span>' : ''}
          ${u.banned ? '<span class="badge-sm badge-banned">Banned</span>' : ''}
          ${!u.isAdmin && !u.banned ? '<span class="badge-sm badge-active">Active</span>' : ''}
        </td>
        <td>
          <div class="tbl-actions">
            ${!u.isAdmin ? `
              <button class="btn btn-sm ${u.banned ? 'btn-primary' : 'btn-danger'}" onclick="Adm.toggleBan('${this.esc(u.username)}', ${!!u.banned})">
                ${u.banned ? '🔓 Mở' : '🚫 Ban'}
              </button>
              <button class="btn btn-secondary btn-sm" onclick="Adm.resetElo('${this.esc(u.username)}')">↺ ELO</button>
              <button class="btn btn-ghost btn-sm" onclick="Adm.deleteUser('${this.esc(u.username)}')">🗑</button>
            ` : '<span class="text-muted" style="font-size:11px">—</span>'}
          </div>
        </td>
      </tr>
    `).join('');
  },

  async toggleBan(username, currentlyBanned) {
    const r = await Auth.api('/api/admin/ban', 'POST', { username, banned: !currentlyBanned });
    if (r.error) return this.toast(r.error, 'error');
    this.toast(!currentlyBanned ? 'Đã ban ' + username : 'Đã mở khóa ' + username, 'success');
    this.loadUsers();
  },

  async resetElo(username) {
    if (!confirm('Reset ELO của ' + username + ' về 1000?')) return;
    const r = await Auth.api('/api/admin/reset-elo', 'POST', { username });
    if (r.error) return this.toast(r.error, 'error');
    this.toast('Đã reset ELO', 'success');
    this.loadUsers();
  },

  async deleteUser(username) {
    if (!confirm('XÓA VĨNH VIỄN tài khoản ' + username + '?\nKhông thể khôi phục!')) return;
    const r = await Auth.api('/api/admin/delete-user', 'POST', { username });
    if (r.error) return this.toast(r.error, 'error');
    this.toast('Đã xóa ' + username, 'success');
    this.loadUsers();
  },

  async loadMatches() {
    try {
      const r = await Auth.api('/api/admin/matches');
      if (r.error) return;
      this.matches = r.matches || [];
      const body = document.getElementById('matchesBody');
      if (!body) return;
      if (this.matches.length === 0) {
        body.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:30px" class="text-muted">Chưa có trận nào</td></tr>';
        return;
      }
      body.innerHTML = this.matches.slice(0, 50).map(m => {
        const resultText = m.result === 'white' ? '⚪ Trắng thắng' : m.result === 'black' ? '⚫ Đen thắng' : '🤝 Hòa';
        const dW = m.deltaW >= 0 ? '+' + m.deltaW : String(m.deltaW);
        const dB = m.deltaB >= 0 ? '+' + m.deltaB : String(m.deltaB);
        const time = new Date(m.timestamp).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
        return `<tr>
          <td>@${this.esc(m.white)}</td>
          <td>@${this.esc(m.black)}</td>
          <td>${resultText}</td>
          <td class="hide-mobile" style="font-size:12px">
            <span style="color:var(--gold)">${m.whiteElo}</span> / <span style="color:var(--gold)">${m.blackElo}</span>
          </td>
          <td class="hide-mobile" style="font-size:12px">
            <span style="color:${m.deltaW >= 0 ? 'var(--green)' : 'var(--red)'}">${dW}</span> /
            <span style="color:${m.deltaB >= 0 ? 'var(--green)' : 'var(--red)'}">${dB}</span>
          </td>
          <td class="hide-mobile" style="font-size:11px;color:var(--muted)">${time}</td>
        </tr>`;
      }).join('');
    } catch (e) {}
  },

  toast(msg, type = 'info') {
    const c = document.getElementById('toasts');
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 350); }, 3000);
  },

  esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
};

window.addEventListener('DOMContentLoaded', () => Adm.init());