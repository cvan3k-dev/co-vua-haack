'use strict';

const Vip = {
  active: false,
  panelOpen: false,
  autoPlay: false,
  showDanger: false,
  depth: 3,
  autoPlayTimer: null,
  lastBest: null,
  lastBoardHash: null,
  cachedBest: null,
  refreshDebounce: null,

  init() {
    if (!App.user?.isAdmin) return;
    this.active = true;
    this.injectUI();
    const origRender = Game.renderBoard.bind(Game);
    Game.renderBoard = () => {
      origRender();
      if (this.showDanger) this.paintDanger();
      if (this.autoPlay && this.isMyTurn()) setTimeout(() => this.autoPlayMove(), 300);
    };
  },

  injectUI() {
    if (document.getElementById('vipBtn')) return;
    const html = `
      <button id="vipBtn" onclick="Vip.togglePanel()" style="display:none;position:fixed;bottom:20px;right:20px;z-index:900;width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,#a855f7,#7c3aed);color:white;border:none;font-size:24px;cursor:pointer;box-shadow:0 4px 20px rgba(168,85,247,.5);font-weight:900">🤖</button>
      <div id="vipPanel" style="display:none;position:fixed;bottom:86px;right:20px;z-index:899;width:min(340px,calc(100vw - 40px));background:rgba(15,13,10,.97);border:1px solid rgba(168,85,247,.4);border-radius:16px;padding:14px;box-shadow:0 8px 32px rgba(0,0,0,.8);color:var(--text);font-size:13px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid rgba(168,85,247,.25)">
          <div style="font-size:20px">🤖</div>
          <div style="font-weight:900;color:#c9a3ff;letter-spacing:1px">AI VIP TOOL</div>
          <button onclick="Vip.togglePanel()" style="margin-left:auto;background:none;border:none;color:var(--muted);font-size:20px;cursor:pointer;padding:0 4px">×</button>
        </div>
        <div style="margin-bottom:10px">
          <div style="font-size:10px;font-weight:800;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:4px">💡 Nước đi tốt nhất</div>
          <div id="vipBestMove" style="font-size:20px;font-weight:900;color:#c9a3ff;font-family:'Courier New',monospace">--</div>
          <div id="vipEval" style="font-size:12px;color:var(--muted);margin-top:2px">Đánh giá: --</div>
        </div>
        <div style="margin-bottom:10px;padding:8px;background:rgba(168,85,247,.08);border-radius:8px">
          <div style="font-size:10px;font-weight:800;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">🎯 Độ sâu AI: <span id="vipDepthVal" style="color:#c9a3ff">${this.depth}</span></div>
          <input type="range" id="vipDepth" min="1" max="5" value="${this.depth}" oninput="Vip.setDepth(this.value)" style="width:100%">
        </div>
        <div style="display:flex;gap:6px;margin-bottom:6px">
          <button id="vipAutoBtn" onclick="Vip.toggleAutoPlay()" style="flex:1;padding:8px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:8px;color:var(--text);font-size:11px;font-weight:800;cursor:pointer">⚡ Auto-play: OFF</button>
          <button id="vipDangerBtn" onclick="Vip.toggleDanger()" style="flex:1;padding:8px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:8px;color:var(--text);font-size:11px;font-weight:800;cursor:pointer">⚠️ Danger: OFF</button>
        </div>
        <div id="vipOppInfo" style="font-size:11px;color:var(--muted);padding:8px;background:rgba(0,0,0,.3);border-radius:8px;line-height:1.5">
          <b style="color:#c9a3ff">Đối thủ:</b> --
        </div>
        <button onclick="Vip.refresh()" style="width:100%;margin-top:8px;padding:8px;background:linear-gradient(135deg,#a855f7,#7c3aed);border:none;border-radius:8px;color:white;font-weight:800;font-size:12px;cursor:pointer">🔄 Tính lại</button>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
  },

  show() { const btn = document.getElementById('vipBtn'); if (btn && this.active) btn.style.display = 'flex'; },
  hide() {
    const btn = document.getElementById('vipBtn');
    const panel = document.getElementById('vipPanel');
    if (btn) btn.style.display = 'none';
    if (panel) panel.style.display = 'none';
    this.panelOpen = false;
    this.stopAutoPlay();
  },

  togglePanel() {
    this.panelOpen = !this.panelOpen;
    const panel = document.getElementById('vipPanel');
    if (panel) panel.style.display = this.panelOpen ? 'block' : 'none';
    if (this.panelOpen) this.refresh();
  },

  setDepth(v) {
    this.depth = parseInt(v);
    const el = document.getElementById('vipDepthVal');
    if (el) el.textContent = v;
    this.cachedBest = null;
    this.refresh();
  },

  refresh() {
    if (this.refreshDebounce) clearTimeout(this.refreshDebounce);
    this.refreshDebounce = setTimeout(() => this._doRefresh(), 150);
  },

  async _doRefresh() {
    if (!Game.state) return;
    const s = Game.state;
    const bm = document.getElementById('vipBestMove');
    const ev = document.getElementById('vipEval');

    const hash = JSON.stringify(s.board) + '|' + s.turn;
    if (this.cachedBest && this.lastBoardHash === hash) {
      this.applyBestResult(this.cachedBest);
      this.updateOppInfo();
      return;
    }

    if (bm) bm.textContent = '⟳ Đang tính...';
    if (ev) ev.textContent = '...';

    let result = null;
    try {
      if (typeof AIWorker !== 'undefined') {
        result = await AIWorker.compute(
          s.board, s.turn, s.enPassant, s.castleW, s.castleB,
          700, 1, this.depth
        );
      } else if (typeof CE !== 'undefined') {
        // Fallback sync nếu AIWorker không load
        await new Promise(r => setTimeout(r, 20));
        result = CE.getBestMove(s.board, s.turn, s.enPassant, s.castleW, s.castleB, 700, 1, this.depth);
      }
    } catch (e) {
      console.error('[Vip] compute error:', e);
    }

    if (result) {
      this.cachedBest = result;
      this.lastBoardHash = hash;
      this.applyBestResult(result);
    } else {
      if (bm) bm.textContent = 'Lỗi tính';
      if (ev) ev.textContent = 'Thử lại sau';
    }
    this.updateOppInfo();
  },

  applyBestResult(result) {
    if (!result || !result.move) {
      const bm = document.getElementById('vipBestMove');
      if (bm) bm.textContent = 'Không có nước';
      return;
    }
    const m = result.move;
    const files = 'abcdefgh', ranks = '87654321';
    const from = files[m.fc] + ranks[m.fr];
    const to = files[m.tc] + ranks[m.tr];
    const bm = document.getElementById('vipBestMove');
    if (bm) bm.textContent = from + ' → ' + to;
    const sc = (result.score / 100).toFixed(2);
    const ev = document.getElementById('vipEval');
    if (ev) ev.textContent = 'Đánh giá: ' + (parseFloat(sc) >= 0 ? '+' : '') + sc + ' (d' + (result.depth || 0) + ')';
    this.lastBest = m;
  },

  updateOppInfo() {
    const el = document.getElementById('vipOppInfo');
    if (!el || !Game.state) return;
    const s = Game.state;
    if (Game.practice && Game.practice.active) {
      el.innerHTML = '<b style="color:#c9a3ff">Đối thủ:</b> AI (Practice)';
      return;
    }
    const oppName = Game.myColor === 'w' ? s.black : s.white;
    const oppRem = s.timeLeft?.[Game.myColor === 'w' ? 'b' : 'w'];
    el.innerHTML = `<b style="color:#c9a3ff">Đối thủ:</b> ${this.esc(oppName)}<br>Thời gian: ${this.fmt(oppRem)}`;
  },

  fmt(ms) {
    if (ms === null || ms === undefined) return '∞';
    const s = Math.ceil(ms / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  },

  toggleAutoPlay() {
    this.autoPlay = !this.autoPlay;
    const btn = document.getElementById('vipAutoBtn');
    if (btn) btn.textContent = '⚡ Auto-play: ' + (this.autoPlay ? 'ON' : 'OFF');
    if (btn) btn.style.color = this.autoPlay ? 'var(--green)' : 'var(--text)';
    if (this.autoPlay) this.autoPlayMove();
    else this.stopAutoPlay();
  },

  stopAutoPlay() {
    if (this.autoPlayTimer) {
      clearTimeout(this.autoPlayTimer);
      this.autoPlayTimer = null;
    }
  },

  async autoPlayMove() {
    if (!this.autoPlay || !Game.state || Game.state.gameOver) return;
    if (!this.isMyTurn()) return;
    const s = Game.state;

    let result = null;
    try {
      if (typeof AIWorker !== 'undefined') {
        result = await AIWorker.compute(
          s.board, s.turn, s.enPassant, s.castleW, s.castleB,
          700, 2, Math.min(4, this.depth)
        );
      } else if (typeof CE !== 'undefined') {
        result = CE.getBestMove(s.board, s.turn, s.enPassant, s.castleW, s.castleB, 700, 2, Math.min(4, this.depth));
      }
    } catch (e) {
      console.error('[Vip autoplay]', e);
    }

    if (!result || !result.move || !this.autoPlay) return;
    const m = result.move;
    Game.selected = { r: m.fr, c: m.fc };
    Game.validMoves = Game.getLegalFrom(m.fr, m.fc);
    Game.renderBoard();
    setTimeout(() => {
      if (!this.autoPlay) return;
      Game.selected = null;
      Game.validMoves = [];
      if (Game.practice && Game.practice.active) {
        Game.applyPracticeMove(m.fr, m.fc, m.tr, m.tc, 'Q');
      } else {
        Game.sendMove(m.fr, m.fc, m.tr, m.tc, 'Q');
      }
    }, 120);
  },

  isMyTurn() {
    return Game.state && Game.state.turn === Game.myColor && !Game.state.gameOver;
  },

  toggleDanger() {
    this.showDanger = !this.showDanger;
    const btn = document.getElementById('vipDangerBtn');
    if (btn) btn.textContent = '⚠️ Danger: ' + (this.showDanger ? 'ON' : 'OFF');
    if (btn) btn.style.color = this.showDanger ? 'var(--red)' : 'var(--text)';
    if (this.showDanger) this.paintDanger();
    else this.clearDanger();
  },

  paintDanger() {
    this.clearDanger();
    if (!Game.state) return;
    const s = Game.state;
    const oppColor = Game.myColor === 'w' ? 'b' : 'w';
    const legal = CE.getLegalMoves(s.board, oppColor, s.enPassant, s.castleW, s.castleB);
    const targets = new Set();
    legal.forEach(m => targets.add(m.tr + ',' + m.tc));
    const board = document.getElementById('chessBoard');
    if (!board) return;
    const flip = Game.myColor === 'b';
    const children = board.children;
    targets.forEach(t => {
      const [r, c] = t.split(',').map(Number);
      const _r = flip ? 7 - r : r, _c = flip ? 7 - c : c;
      const el = children[_r * 8 + _c];
      if (el) {
        el.style.boxShadow = 'inset 0 0 0 3px rgba(255,50,50,.55)';
        el.dataset.dangerMark = '1';
      }
    });
  },

  clearDanger() {
    const board = document.getElementById('chessBoard');
    if (!board) return;
    Array.from(board.children).forEach(el => {
      if (el.dataset.dangerMark) {
        el.style.boxShadow = '';
        delete el.dataset.dangerMark;
      }
    });
  },

  esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
};

window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => Vip.init(), 600);
});
