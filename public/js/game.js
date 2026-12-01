'use strict';

/* ═══════════════════════════════════════════════════════════════
   GAME OBJECT
   Phụ thuộc: CE (chess-engine.js), AIWorker (ai-worker.js), App, Sock
   ═══════════════════════════════════════════════════════════════ */
const Game = {
  state: null,
  myColor: null,
  roomId: null,
  selected: null,
  validMoves: [],
  lastMove: null,
  timerInterval: null,
  lastTickAt: null,
  pendingPromo: null,
  drawOfferedBy: null,
  practice: { active: false, difficulty: 2, thinking: false },

  // ═══ START (online) ═══
  start(roomId, myColor) {
    this.roomId = roomId;
    this.myColor = myColor;
    this.practice = { active: false, difficulty: 2, thinking: false };
    this.selected = null;
    this.validMoves = [];
    this.lastMove = null;
    this.state = null;
    App.switchView('play');
    document.getElementById('gameArena').innerHTML =
      '<div class="empty-state"><div class="spinner" style="margin:0 auto"></div><div class="text-muted" style="margin-top:12px">Đang tải ván đấu...</div></div>';
    Sock.send('getRoomState', { roomId });
    if (typeof Vip !== 'undefined' && Vip.active) Vip.show();
  },

  setupFromState(state) {
    this.state = {
      board: state.board,
      turn: state.turn,
      castleW: state.castleW || { kside: true, qside: true },
      castleB: state.castleB || { kside: true, qside: true },
      enPassant: state.enPassant || null,
      timeControl: state.timeControl,
      timeLeft: { ...state.timeLeft },
      white: state.white,
      black: state.black,
      gameOver: state.gameOver,
      result: state.result,
      reason: state.reason
    };
    this.lastTickAt = Date.now();
    this.render();
    this.startTimer();
    if (state.gameOver) this.showGameEnd(state.result, state.reason, null);
  },

  // ═══ RENDER ═══
  render() {
    const s = this.state;
    const my = this.myColor;
    const oppName = my === 'w' ? s.black : s.white;
    const myName = my === 'w' ? s.white : s.black;
    const isPractice = this.practice && this.practice.active;

    document.getElementById('gameArena').innerHTML = `
      <div class="game-topbar">
        <div class="game-info">
          <strong>${isPractice ? 'Practice' : (s.timeControl ? s.timeControl + ' phút' : '∞')}</strong>
          <span>·</span>
          <span>${isPractice ? 'vs AI' : 'Mã: <strong>' + this.roomId + '</strong>'}</span>
        </div>
        <button class="btn btn-sm btn-danger" onclick="Game.confirmResign()">🏳 Đầu hàng</button>
      </div>
      <div class="player-panel" id="ppTop">
        <div class="avatar">${my === 'w' ? '♚' : '♔'}</div>
        <div>
          <div class="player-panel-name">${App.esc(oppName)}</div>
          <div class="player-panel-info">${my === 'w' ? 'Đen' : 'Trắng'}</div>
        </div>
        <div class="player-panel-timer" id="timerTop">--:--</div>
      </div>
      <div class="board-wrap">
        <div class="chess-board" id="chessBoard"></div>
      </div>
      <div class="player-panel" id="ppBottom">
        <div class="avatar">${my === 'w' ? '♔' : '♚'}</div>
        <div>
          <div class="player-panel-name">${App.esc(myName)}</div>
          <div class="player-panel-info">${my === 'w' ? 'Trắng' : 'Đen'} (bạn)</div>
        </div>
        <div class="player-panel-timer" id="timerBottom">--:--</div>
      </div>
      <div class="game-status" id="gameStatus">Đang chờ...</div>
      <div class="game-controls">
        <button class="btn btn-secondary btn-sm" onclick="Game.offerDraw()">🤝 Cầu hòa</button>
        <button class="btn btn-secondary btn-sm" onclick="Game.leave()">🚪 ${isPractice ? 'Thoát' : 'Rời ván'}</button>
      </div>
    `;
    this.renderBoard();
    this.updateStatus();
    this.updateActivePanel();
    this.updateTimers();
  },

  renderBoard() {
    const bd = document.getElementById('chessBoard');
    if (!bd || !this.state) return;
    const board = this.state.board;
    const flip = this.myColor === 'b';
    const frag = document.createDocumentFragment();

    const validSet = new Set(this.validMoves.map(m => m.tr * 8 + m.tc));

    let checkR = -1, checkC = -1;
    if (this.state.turn && CE.isInCheck(board, this.state.turn)) {
      const kpos = CE.findKing(board, this.state.turn);
      if (kpos) { checkR = kpos[0]; checkC = kpos[1]; }
    }

    for (let _r = 0; _r < 8; _r++) {
      for (let _c = 0; _c < 8; _c++) {
        const r = flip ? 7 - _r : _r;
        const c = flip ? 7 - _c : _c;
        const isLight = (r + c) % 2 === 0;
        const piece = board[r][c];

        const div = document.createElement('div');
        let cls = 'sq ' + (isLight ? 'light' : 'dark');

        if (this.lastMove) {
          if ((this.lastMove.from.r === r && this.lastMove.from.c === c) ||
              (this.lastMove.to.r === r && this.lastMove.to.c === c)) {
            cls += ' last-move';
          }
        }
        if (this.selected && this.selected.r === r && this.selected.c === c) cls += ' selected';
        if (validSet.has(r * 8 + c)) cls += piece ? ' capture' : ' valid';
        if (r === checkR && c === checkC) cls += ' check';

        div.className = cls;

        if (piece) {
          const color = CE.colorOf(piece);
          const pt = piece.toLowerCase();
          const sym = color === 'w' ? CE.WPIECES[pt] : CE.BPIECES[pt];
          const span = document.createElement('span');
          span.className = 'piece ' + color;
          span.textContent = sym;
          div.appendChild(span);
        }

        if (_r === 7) {
          const lbl = document.createElement('span');
          lbl.className = 'coord file';
          lbl.textContent = String.fromCharCode(97 + c);
          div.appendChild(lbl);
        }
        if (_c === 0) {
          const lbl = document.createElement('span');
          lbl.className = 'coord rank';
          lbl.textContent = 8 - r;
          div.appendChild(lbl);
        }

        div.addEventListener('click', () => this.onSquareClick(r, c));
        frag.appendChild(div);
      }
    }
    bd.innerHTML = '';
    bd.appendChild(frag);
  },

  onSquareClick(r, c) {
    if (!this.state || this.state.gameOver) return;
    if (this.state.turn !== this.myColor) return;
    if (this.practice && this.practice.active && this.practice.thinking) return;

    const board = this.state.board;
    const sq = board[r][c];

    if (this.selected) {
      const mv = this.validMoves.find(m => m.tr === r && m.tc === c);
      if (mv) {
        const piece = board[this.selected.r][this.selected.c];
        if (piece && piece.toLowerCase() === 'p' && (r === 0 || r === 7)) {
          this.pendingPromo = { fr: this.selected.r, fc: this.selected.c, tr: r, tc: c };
          this.showPromoModal();
          return;
        }
        this.sendMove(this.selected.r, this.selected.c, r, c, 'Q');
        return;
      }
      if (sq && CE.colorOf(sq) === this.myColor) {
        this.selected = { r, c };
        this.validMoves = this.getLegalFrom(r, c);
        this.renderBoard();
        return;
      }
      this.selected = null;
      this.validMoves = [];
      this.renderBoard();
      return;
    }

    if (sq && CE.colorOf(sq) === this.myColor) {
      this.selected = { r, c };
      this.validMoves = this.getLegalFrom(r, c);
      this.renderBoard();
    }
  },

  getLegalFrom(r, c) {
    const legal = CE.getLegalMoves(
      this.state.board,
      this.myColor,
      this.state.enPassant,
      this.state.castleW,
      this.state.castleB
    );
    return legal.filter(m => m.fr === r && m.fc === c);
  },

  sendMove(fr, fc, tr, tc, promo) {
    if (this.practice && this.practice.active) {
      this.applyPracticeMove(fr, fc, tr, tc, promo);
      return;
    }
    Sock.send('move', {
      roomId: this.roomId,
      from: { r: fr, c: fc },
      to: { r: tr, c: tc },
      promo
    });
    this.selected = null;
    this.validMoves = [];
  },

  showPromoModal() {
    const color = this.myColor;
    const syms = color === 'w' ? CE.WPIECES : CE.BPIECES;
    const choices = color === 'w' ? ['Q', 'R', 'B', 'N'] : ['q', 'r', 'b', 'n'];
    const html = `
      <div class="modal">
        <div class="modal-title">🎉 Phong cấp Tốt</div>
        <div style="display:flex;gap:12px;justify-content:center;margin-top:16px">
          ${choices.map(p => `
            <button class="btn btn-secondary" style="font-size:40px;padding:12px 20px;line-height:1"
              onclick="Game.choosePromo('${p}')">${syms[p.toLowerCase()]}</button>
          `).join('')}
        </div>
      </div>`;
    App.openModal(html);
  },

  choosePromo(p) {
    App.closeModal();
    const m = this.pendingPromo;
    this.pendingPromo = null;
    if (m) this.sendMove(m.fr, m.fc, m.tr, m.tc, p);
  },

  handleMoveMade(data) {
    if (!this.state) return;
    const board = this.state.board;
    const fromPiece = board[data.from.r][data.from.c];
    const color = CE.colorOf(fromPiece);

    const mv = {
      fr: data.from.r, fc: data.from.c,
      tr: data.to.r, tc: data.to.c
    };

    if (fromPiece && fromPiece.toLowerCase() === 'k' && Math.abs(data.to.c - data.from.c) === 2) {
      mv.castle = (color === 'w' ? (data.to.c > data.from.c ? 'K' : 'Q') : (data.to.c > data.from.c ? 'k' : 'q'));
    }
    if (fromPiece && fromPiece.toLowerCase() === 'p' && data.from.c !== data.to.c && !board[data.to.r][data.to.c]) {
      mv.enp = true;
    }

    CE.applyMoveBoard(board, mv, data.promo || 'Q');

    if (mv.fr === 7 && mv.fc === 4) this.state.castleW = { kside: false, qside: false };
    if (mv.fr === 7 && mv.fc === 7) this.state.castleW = { ...this.state.castleW, kside: false };
    if (mv.fr === 7 && mv.fc === 0) this.state.castleW = { ...this.state.castleW, qside: false };
    if (mv.fr === 0 && mv.fc === 4) this.state.castleB = { kside: false, qside: false };
    if (mv.fr === 0 && mv.fc === 7) this.state.castleB = { ...this.state.castleB, kside: false };
    if (mv.fr === 0 && mv.fc === 0) this.state.castleB = { ...this.state.castleB, qside: false };

    const newPiece = board[mv.tr][mv.tc];
    if (newPiece && newPiece.toLowerCase() === 'p' && Math.abs(mv.tr - mv.fr) === 2) {
      this.state.enPassant = { r: (mv.fr + mv.tr) / 2, c: mv.tc };
    } else {
      this.state.enPassant = null;
    }

    this.lastMove = { from: data.from, to: data.to };
    this.state.turn = data.turn;
    if (data.timeLeft) this.state.timeLeft = { ...data.timeLeft };
    this.lastTickAt = Date.now();
    this.selected = null;
    this.validMoves = [];

    this.renderBoard();
    this.updateStatus();
    this.updateActivePanel();
    this.updateTimers();
  },

  updateStatus() {
    if (!this.state) return;
    const el = document.getElementById('gameStatus');
    if (!el) return;
    if (this.state.gameOver) return;
    if (this.practice && this.practice.active && this.practice.thinking) {
      el.innerHTML = '<span class="spinner" style="width:14px;height:14px;border-width:2px;vertical-align:middle;margin-right:6px"></span> AI đang suy nghĩ...';
      return;
    }
    const inCheck = CE.isInCheck(this.state.board, this.state.turn);
    if (this.state.turn === this.myColor) {
      el.innerHTML = inCheck
        ? '<span style="color:var(--red)">⚠️ Bạn đang bị chiếu! Phải cứu vua</span>'
        : '<span style="color:var(--gold)">👉 Lượt của bạn</span>';
    } else {
      el.innerHTML = inCheck
        ? '<span style="color:var(--red)">Đối thủ đang bị chiếu</span>'
        : '⏳ Đang chờ đối thủ...';
    }
  },

  updateActivePanel() {
    if (!this.state) return;
    const top = document.getElementById('ppTop');
    const bottom = document.getElementById('ppBottom');
    if (!top || !bottom) return;
    const myTurn = this.state.turn === this.myColor;
    bottom.classList.toggle('active', myTurn);
    top.classList.toggle('active', !myTurn);
  },

  startTimer() {
    this.stopTimer();
    this.timerInterval = setInterval(() => this.tickTimer(), 250);
  },
  stopTimer() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.timerInterval = null;
  },
  tickTimer() {
    if (!this.state || this.state.gameOver) { this.stopTimer(); return; }
    if (!this.state.timeControl) {
      const tTop = document.getElementById('timerTop');
      const tBot = document.getElementById('timerBottom');
      if (tTop) tTop.textContent = '∞';
      if (tBot) tBot.textContent = '∞';
      return;
    }
    this.updateTimers();
  },
  updateTimers() {
    if (!this.state || !this.state.timeControl) return;
    const elapsed = Date.now() - this.lastTickAt;
    const active = this.state.turn;
    const remActive = Math.max(0, this.state.timeLeft[active] - elapsed);
    const remInactive = this.state.timeLeft[active === 'w' ? 'b' : 'w'];
    const myRem = active === this.myColor ? remActive : remInactive;
    const oppRem = active === this.myColor ? remInactive : remActive;
    const tTop = document.getElementById('timerTop');
    const tBot = document.getElementById('timerBottom');
    if (tBot) {
      tBot.textContent = this.fmt(myRem);
      tBot.classList.toggle('low', myRem < 30000);
    }
    if (tTop) {
      tTop.textContent = this.fmt(oppRem);
      tTop.classList.toggle('low', oppRem < 30000);
    }
  },
  fmt(ms) {
    if (ms === null || ms === undefined) return '∞';
    const s = Math.ceil(ms / 1000);
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return m + ':' + String(sec).padStart(2, '0');
  },

  confirmResign() {
    if (!this.state || this.state.gameOver) return;
    if (this.practice && this.practice.active) {
      App.confirmModal('🏳 Đầu hàng?', 'Kết thúc ván practice.', () => {
        this.state.gameOver = true;
        this.state.result = this.myColor === 'w' ? 'black' : 'white';
        this.state.reason = 'resign';
        this.showGameEnd(this.state.result, 'resign', null);
      });
      return;
    }
    App.confirmModal('🏳 Đầu hàng?', 'Bạn sẽ thua ván này và mất ELO.', () => {
      Sock.send('resign', { roomId: this.roomId });
    });
  },

  offerDraw() {
    if (!this.state || this.state.gameOver) return;
    if (this.practice && this.practice.active) {
      App.toast('AI không biết cầu hòa 😄', 'info');
      return;
    }
    Sock.send('offerDraw', { roomId: this.roomId });
    App.toast('Đã gửi lời cầu hòa', 'info');
  },

  handleDrawOffered(data) {
    this.drawOfferedBy = data.from;
    App.confirmModal('🤝 Đối thủ cầu hòa',
      `${data.from} muốn hòa ván này. Đồng ý?`,
      () => Sock.send('acceptDraw', { roomId: this.roomId }),
      () => Sock.send('declineDraw', { roomId: this.roomId }),
      'Đồng ý hòa', 'Từ chối');
  },

  handleDrawDeclined() {
    App.toast('Đối thủ từ chối hòa', 'info');
  },

  leave() {
    if (this.practice && this.practice.active) {
      App.confirmModal('🚪 Thoát practice?', 'Ván đấu sẽ bị hủy.', () => this.leavePractice());
      return;
    }
    App.confirmModal('🚪 Rời ván?', 'Bạn sẽ bị xử thua nếu đang trong ván đấu.', () => {
      Sock.send('resign', { roomId: this.roomId });
      this.cleanup();
      App.switchView('home');
    });
  },

  cleanup() {
    if (typeof Vip !== 'undefined' && Vip.active) Vip.hide();
    this.practice = { active: false, difficulty: 2, thinking: false };
    this.stopTimer();
    this.state = null;
    this.roomId = null;
    this.myColor = null;
    this.selected = null;
    this.validMoves = [];
    this.lastMove = null;
    const arena = document.getElementById('gameArena');
    if (arena) {
      arena.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">♟</div>
          <div class="empty-state-title">Chưa có ván đấu</div>
          <div class="text-muted" style="margin-bottom:20px">Chọn chế độ để bắt đầu</div>
          <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
            <button class="btn btn-primary" onclick="App.openMatchmaking()">⚔️ Tìm đối thủ</button>
            <button class="btn btn-secondary" onclick="App.openCreateRoom()">🎯 Tạo phòng</button>
            <button class="btn btn-secondary" onclick="App.openJoinRoom()">🔗 Vào phòng</button>
          </div>
        </div>`;
    }
  },

  handleGameEnded(data) {
    this.stopTimer();
    if (this.state) {
      this.state.gameOver = true;
      this.state.result = data.result;
      this.state.reason = data.reason;
    }
    this.showGameEnd(data.result, data.reason, data);
  },

  showGameEnd(result, reason, data) {
    const my = this.myColor;
    let title, icon, cls;
    if (result === 'draw') { title = 'Hòa'; icon = '🤝'; cls = 'text-gold'; }
    else if (result === my) { title = 'Bạn thắng!'; icon = '🏆'; cls = 'text-green'; }
    else { title = 'Bạn thua'; icon = '😔'; cls = 'text-red'; }

    const reasonText = {
      checkmate: 'Chiếu hết',
      stalemate: 'Hết nước đi (hòa)',
      resign: 'Đầu hàng',
      disconnect: 'Mất kết nối',
      timeout: 'Hết thời gian',
      agreed: 'Thỏa thuận hòa'
    }[reason] || reason;

    let eloHtml = '';
    if (data && data.eloResult) {
      const myDelta = my === 'w' ? data.eloResult.deltaW : data.eloResult.deltaB;
      const newElo = my === 'w' ? data.eloResult.newEloW : data.eloResult.newEloB;
      const sign = myDelta >= 0 ? '+' : '';
      const color = myDelta >= 0 ? 'up' : 'down';
      eloHtml = `
        <div class="result-elo">
          <div class="result-elo-item">
            <div class="val text-gold">${newElo}</div>
            <div class="lbl">ELO mới</div>
          </div>
          <div class="result-elo-item">
            <div class="val change ${color}">${sign}${myDelta}</div>
            <div class="lbl">Thay đổi</div>
          </div>
        </div>`;
    }

    const isPractice = this.practice && this.practice.active;
    const btnHome = isPractice
      ? `onclick="App.closeModal(); Game.leavePractice();"`
      : `onclick="App.closeModal(); Game.cleanup(); App.switchView('home');"`;

    const html = `
      <div class="modal result-modal">
        <div class="result-icon">${icon}</div>
        <div class="result-title ${cls}">${title}</div>
        <div class="result-sub">${reasonText}</div>
        ${eloHtml}
        <div class="modal-actions">
          <button class="btn btn-primary" ${btnHome}>Về trang chủ</button>
        </div>
      </div>`;
    App.openModal(html, true);
    if (!isPractice) App.refreshUser();
  },

  // ═══ PRACTICE MODE — dùng AIWorker, không lag ═══
  startPractice(difficulty, playerColor) {
    this.practice = { active: true, difficulty, thinking: false };
    this.myColor = playerColor;
    this.roomId = 'PRACTICE';
    this.selected = null;
    this.validMoves = [];
    this.lastMove = null;
    this.state = {
      board: CE.initBoard(),
      turn: 'w',
      castleW: { kside: true, qside: true },
      castleB: { kside: true, qside: true },
      enPassant: null,
      timeControl: null,
      timeLeft: { w: null, b: null },
      white: playerColor === 'w' ? (App.user?.displayName || 'Bạn') : 'AI (Lv.' + difficulty + ')',
      black: playerColor === 'b' ? (App.user?.displayName || 'Bạn') : 'AI (Lv.' + difficulty + ')',
      gameOver: false,
      result: null,
      reason: null
    };
    App.switchView('play');
    this.render();
    this.startTimer();
    if (typeof Vip !== 'undefined' && Vip.active) Vip.show();
    if (playerColor === 'b') setTimeout(() => this.makeAIMove(), 200);
  },

  async makeAIMove() {
    if (!this.practice.active || !this.state || this.state.gameOver) return;
    if (this.state.turn === this.myColor) return;
    this.practice.thinking = true;
    this.updateStatus();

    const s = this.state;
    const timeLimit = this.practice.difficulty >= 4 ? 900 : 500;
    const maxDepth = Math.min(this.practice.difficulty + 1, 4);

    let result = null;
    try {
      if (typeof AIWorker !== 'undefined') {
        result = await AIWorker.compute(
          s.board, s.turn, s.enPassant, s.castleW, s.castleB,
          timeLimit, 1, maxDepth
        );
      }
    } catch (e) {
      console.warn('[Game] AIWorker failed, fallback:', e);
    }

    this.practice.thinking = false;

    if (result && result.move) {
      const m = result.move;
      this.applyPracticeMove(m.fr, m.fc, m.tr, m.tc, 'Q');
    } else {
      // Fallback: nước đi ngẫu nhiên hợp lệ
      const legal = CE.getLegalMoves(s.board, s.turn, s.enPassant, s.castleW, s.castleB);
      if (legal.length > 0) {
        const m = legal[Math.floor(Math.random() * legal.length)];
        this.applyPracticeMove(m.fr, m.fc, m.tr, m.tc, 'Q');
      }
    }
  },

  applyPracticeMove(fr, fc, tr, tc, promo) {
    if (!this.state || this.state.gameOver) return;
    const s = this.state;
    const legal = CE.getLegalMoves(s.board, s.turn, s.enPassant, s.castleW, s.castleB);
    const mv = legal.find(m => m.fr === fr && m.fc === fc && m.tr === tr && m.tc === tc);
    if (!mv) return;
    CE.applyMoveBoard(s.board, mv, promo || 'Q');
    if (mv.fr === 7 && mv.fc === 4) s.castleW = { kside: false, qside: false };
    if (mv.fr === 7 && mv.fc === 7) s.castleW.kside = false;
    if (mv.fr === 7 && mv.fc === 0) s.castleW.qside = false;
    if (mv.fr === 0 && mv.fc === 4) s.castleB = { kside: false, qside: false };
    if (mv.fr === 0 && mv.fc === 7) s.castleB.kside = false;
    if (mv.fr === 0 && mv.fc === 0) s.castleB.qside = false;
    const piece = s.board[mv.tr][mv.tc];
    if (piece && piece.toLowerCase() === 'p' && Math.abs(mv.tr - mv.fr) === 2)
      s.enPassant = { r: (mv.fr + mv.tr) / 2, c: mv.tc };
    else s.enPassant = null;
    this.lastMove = { from: { r: fr, c: fc }, to: { r: tr, c: tc } };
    s.turn = s.turn === 'w' ? 'b' : 'w';
    this.selected = null;
    this.validMoves = [];
    this.renderBoard();
    this.updateStatus();
    this.updateActivePanel();

    const legal2 = CE.getLegalMoves(s.board, s.turn, s.enPassant, s.castleW, s.castleB);
    if (legal2.length === 0) {
      const inCheck = CE.isInCheck(s.board, s.turn);
      if (inCheck) {
        s.gameOver = true;
        s.result = s.turn === 'w' ? 'black' : 'white';
        s.reason = 'checkmate';
      } else {
        s.gameOver = true;
        s.result = 'draw';
        s.reason = 'stalemate';
      }
      this.showGameEnd(s.result, s.reason, null);
      return;
    }
    if (s.turn !== this.myColor) setTimeout(() => this.makeAIMove(), 200);
  },

  leavePractice() {
    if (typeof Vip !== 'undefined' && Vip.active) Vip.hide();
    this.practice = { active: false, difficulty: 2, thinking: false };
    this.cleanup();
    App.switchView('home');
  }
};
