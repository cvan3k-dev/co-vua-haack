'use strict';

const Vip = {
  active: false,
  panelOpen: false,
  autoPlay: false,
  showDanger: false,
  depth: 3,
  lastBoardHash: null,
  cachedBest: null,
  refreshDebounce: null,
  initRetries: 0,

  init() {
    if (typeof App === 'undefined' || !App.user) {
      if (this.initRetries < 15) {
        this.initRetries++;
        setTimeout(() => this.init(), 1000);
        return;
      }
      return;
    }
    if (!App.user.isAdmin) { this.active = false; return; }
    if (this.active) return;
    this.active = true;
    console.log('[Vip] Activated for admin:', App.user.username);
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
    document.body.insertAdjacentHTML('beforeend', `
      <button id="vipBtn" onclick="Vip.togglePanel()" style="display:none;position:fixed;bottom:20px;right:20px;z-index:9999;width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,#a855f7,#7c3aed);color:white;border:none;font-size:24px;cursor:pointer;box-shadow:0 4px 20px rgba(168,85,247,.6);font-weight:900">🤖</button>
      <div id="vipPanel" style="display:none;position:fixed;bottom:86px;right:20px;z-index:9998;width:min(340px,calc(100vw - 40px));background:rgba(15,13,10,.97);border:1px solid rgba(168,85,247,.4);border-radius:16px;padding:14px;box-shadow:0 8px 32px rgba(0,0,0,.8);color:#e8e6e3;font-size:13px;max-height:70vh;overflow-y:auto">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid rgba(168,85,247,.25)">
          <div style="font-size:20px">🤖</div>
          <div style="font-weight:900;color:#c9a3ff">AI VIP</div>
          <button onclick="Vip.togglePanel()" style="margin-left:auto;background:none;border:none;color:#a09d9a;font-size:20px;cursor:pointer">×</button>
        </div>
        <div style="margin-bottom:10px">
          <div style="font-size:10px;font-weight:800;color:#a09d9a;text-transform:uppercase;margin-bottom:4px">💡 Nước đi tốt nhất</div>
          <div id="vipBestMove" style="font-size:20px;font-weight:900;color:#c9a3ff;font-family:monospace">--</div>
          <div id="vipEval" style="font-size:12px;color:#a09d9a;margin-top:4px;line-height:1.5">Đánh giá: --</div>
        </div>
        <div style="margin-bottom:10px;padding:8px;background:rgba(168,85,247,.12);border-radius:8px">
          <div style="font-size:10px;font-weight:800;color:#a09d9a;text-transform:uppercase;margin-bottom:6px">🎯 Độ sâu: <span id="vipDepthVal" style="color:#c9a3ff">3</span></div>
          <input type="range" id="vipDepth" min="1" max="5" value="3" oninput="Vip.setDepth(this.value)" style="width:100%">
        </div>
        <div style="display:flex;gap:6px;margin-bottom:6px">
          <button id="vipAutoBtn" onclick="Vip.toggleAutoPlay()" style="flex:1;padding:8px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.15);border-radius:8px;color:#e8e6e3;font-size:11px;font-weight:800;cursor:pointer">⚡ Auto: OFF</button>
          <button id="vipDangerBtn" onclick="Vip.toggleDanger()" style="flex:1;padding:8px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.15);border-radius:8px;color:#e8e6e3;font-size:11px;font-weight:800;cursor:pointer">⚠️ Danger: OFF</button>
        </div>
        <div id="vipOppInfo" style="font-size:11px;color:#a09d9a;padding:8px;background:rgba(0,0,0,.4);border-radius:8px">Đối thủ: --</div>
        <button onclick="Vip.refresh()" style="width:100%;margin-top:8px;padding:8px;background:linear-gradient(135deg,#a855f7,#7c3aed);border:none;border-radius:8px;color:white;font-weight:800;font-size:12px;cursor:pointer">🔄 Tính lại</button>
      </div>
    `);
  },

  show() {
    if (!document.getElementById('vipBtn')) this.injectUI();
    const btn = document.getElementById('vipBtn');
    if (btn && this.active) btn.style.display = 'flex';
  },

  hide() {
    const b = document.getElementById('vipBtn'), p = document.getElementById('vipPanel');
    if (b) b.style.display = 'none';
    if (p) p.style.display = 'none';
    this.panelOpen = false;
    this.autoPlay = false;
  },

  togglePanel() {
    this.panelOpen = !this.panelOpen;
    const p = document.getElementById('vipPanel');
    if (p) p.style.display = this.panelOpen ? 'block' : 'none';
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
    this.refreshDebounce = setTimeout(() => this._doRefresh(), 100);
  },

  async _doRefresh() {
    if (!Game.state) return;
    const s = Game.state;
    const bm = document.getElementById('vipBestMove');
    const ev = document.getElementById('vipEval');
    const hash = JSON.stringify(s.board) + '|' + s.turn;
    if (this.cachedBest && this.lastBoardHash === hash) {
      this.applyResult(this.cachedBest);
      return;
    }
    if (bm) bm.textContent = '⟳ Đang tính...';
    if (ev) ev.textContent = '...';
    let result = null;
    try {
      if (typeof AIWorker !== 'undefined') {
        result = await AIWorker.compute(s.board, s.turn, s.enPassant, s.castleW, s.castleB, 700, 1, this.depth);
      }
    } catch (e) { console.warn('[Vip]', e); }
    if (!result || !result.move) {
      try {
        result = CE.getBestMove(s.board, s.turn, s.enPassant, s.castleW, s.castleB, 700, 1, this.depth);
      } catch (e) {}
    }
    if (result) {
      this.cachedBest = result;
      this.lastBoardHash = hash;
      this.applyResult(result);
    } else {
      if (bm) bm.textContent = 'Lỗi';
      if (ev) ev.textContent = '';
    }
    this.updateOppInfo();
  },

  applyResult(r) {
    if (!r || !r.move) {
      const bm = document.getElementById('vipBestMove');
      if (bm) bm.textContent = 'Không có nước';
      return;
    }
    const m = r.move;
    const files = 'abcdefgh', ranks = '87654321';
    const bm = document.getElementById('vipBestMove');
    const ev = document.getElementById('vipEval');
    if (bm) bm.textContent = files[m.fc] + ranks[m.fr] + ' → ' + files[m.tc] + ranks[m.tr];
    if (typeof ChessAdvice !== 'undefined' && Game.state) {
      const advice = ChessAdvice.analyzePosition(Game.state, {
        fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc,
        castle: m.castle, enp: m.enp, promo: r.promo,
        score: r.score
      });
      if (advice && ev) {
        const sc = (r.score / 100).toFixed(2);
        const sign = parseFloat(sc) >= 0 ? '+' : '';
        ev.innerHTML = 'Đánh giá: <b style="color:#c9a3ff">' + sign + sc + '</b> (d' + (r.depth || 0) + ')<br>' +
          '<span style="font-size:14px">' + advice.emojiLine + '</span><br>' +
          '<span style="font-size:11px;line-height:1.4;display:block;margin-top:4px">' + advice.tip + '</span>';
      }
    } else if (ev) {
      const sc = (r.score / 100).toFixed(2);
      ev.textContent = 'Đánh giá: ' + (parseFloat(sc) >= 0 ? '+' : '') + sc + ' (d' + (r.depth || 0) + ')';
    }
  },

  updateOppInfo() {
    const el = document.getElementById('vipOppInfo');
    if (!el || !Game.state) return;
    if (Game.practice && Game.practice.active) {
      el.innerHTML = '<b style="color:#c9a3ff">Đối thủ:</b> AI Practice';
      return;
    }
    const s = Game.state;
    const oppName = Game.myColor === 'w' ? s.black : s.white;
    el.innerHTML = '<b style="color:#c9a3ff">Đối thủ:</b> ' + this.esc(oppName);
  },

  toggleAutoPlay() {
    this.autoPlay = !this.autoPlay;
    const btn = document.getElementById('vipAutoBtn');
    if (btn) btn.textContent = '⚡ Auto: ' + (this.autoPlay ? 'ON' : 'OFF');
    if (btn) btn.style.color = this.autoPlay ? '#6bbf5e' : '#e8e6e3';
    if (this.autoPlay) this.autoPlayMove();
  },

  async autoPlayMove() {
    if (!this.autoPlay || !Game.state || Game.state.gameOver) return;
    if (!this.isMyTurn()) return;
    const s = Game.state;
    let result = null;
    try {
      if (typeof AIWorker !== 'undefined') {
        result = await AIWorker.compute(s.board, s.turn, s.enPassant, s.castleW, s.castleB, 700, 2, Math.min(4, this.depth));
      }
    } catch (e) {}
    if (!result || !result.move) {
      try { result = CE.getBestMove(s.board, s.turn, s.enPassant, s.castleW, s.castleB, 700, 2, Math.min(4, this.depth)); }
      catch (e) {}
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
      if (Game.practice && Game.practice.active) Game.applyPracticeMove(m.fr, m.fc, m.tr, m.tc, 'Q');
      else Game.sendMove(m.fr, m.fc, m.tr, m.tc, 'Q');
    }, 100);
  },

  isMyTurn() { return Game.state && Game.state.turn === Game.myColor && !Game.state.gameOver; },

  toggleDanger() {
    this.showDanger = !this.showDanger;
    const btn = document.getElementById('vipDangerBtn');
    if (btn) btn.textContent = '⚠️ Danger: ' + (this.showDanger ? 'ON' : 'OFF');
    if (btn) btn.style.color = this.showDanger ? '#e05252' : '#e8e6e3';
    if (this.showDanger) this.paintDanger();
    else this.clearDanger();
  },

  paintDanger() {
    this.clearDanger();
    if (!Game.state) return;
    const s = Game.state;
    const oppColor = Game.myColor === 'w' ? 'b' : 'w';
    const legal = CE.getLegalMoves(s.board, oppColor, s.enPassant, s.castleW, s.castleB);
    const targets = new Set(legal.map(m => m.tr * 8 + m.tc));
    const board = document.getElementById('chessBoard');
    if (!board) return;
    const flip = Game.myColor === 'b';
    targets.forEach(idx => {
      const r = Math.floor(idx / 8), c = idx % 8;
      const _r = flip ? 7 - r : r, _c = flip ? 7 - c : c;
      const el = board.children[_r * 8 + _c];
      if (el) { el.style.boxShadow = 'inset 0 0 0 4px rgba(255,50,50,.7)'; el.dataset.dm = '1'; }
    });
  },

  clearDanger() {
    const board = document.getElementById('chessBoard');
    if (!board) return;
    Array.from(board.children).forEach(el => {
      if (el.dataset.dm) { el.style.boxShadow = ''; delete el.dataset.dm; }
    });
  },

  esc(s) {
    return s == null ? '' : String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }
};

window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => Vip.init(), 800);
});
