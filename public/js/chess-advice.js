'use strict';

/* ═══════════════════════════════════════════════════════════════
   CHESS ADVICE — Tactical Themes + Vietnamese Tips
   Port từ chess_advisor_module.ts (TypeScript) sang JS thuần
   Tương thích hệ tọa độ: board[row][col], row 0 = rank 8
   ═══════════════════════════════════════════════════════════════ */
const ChessAdvice = {
  PIECE_VAL: { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 },

  THEMES: {
    checkmate:      { name: 'Chiếu hết',           emoji: '🏆' },
    check:          { name: 'Chiếu',               emoji: '⚠️' },
    fork:           { name: 'Nạng',                emoji: '🍴' },
    pin:            { name: 'Ghim',                emoji: '📌' },
    skewer:         { name: 'Móc',                 emoji: '🗡️' },
    discoveredCheck:{ name: 'Chiếu phát hiện',     emoji: '💡' },
    capture:        { name: 'Ăn quân',             emoji: '⚔️' },
    promote:        { name: 'Phong cấp',           emoji: '👑' },
    castle:         { name: 'Nhập thành',          emoji: '🏰' },
    centerControl:  { name: 'Kiểm soát trung tâm', emoji: '🎯' },
    development:    { name: 'Phát triển quân',     emoji: '🚀' },
    endgameKing:    { name: 'Vua hoạt động',       emoji: '👁️' }
  },

  // ═══ Phát hiện chiến thuật trong 1 nước đi ═══
  // board: 8x8 array, row 0 = rank 8 (cùng hệ chess-engine.js)
  // mv: { fr, fc, tr, tc, castle?, enp? }
  // color: 'w' hoặc 'b'
  detectThemes(board, mv, color, isCheck, isCheckmate, promo) {
    const themes = [];
    const fromPiece = board[mv.fr][mv.fc];
    const toPiece = board[mv.tr][mv.tc];
    if (!fromPiece) return themes;

    const pt = fromPiece.toLowerCase();
    const oppColor = color === 'w' ? 'b' : 'w';

    // Chiếu hết
    if (isCheckmate) themes.push(this.THEMES.checkmate);
    // Chiếu
    else if (isCheck) themes.push(this.THEMES.check);

    // Ăn quân
    if ((toPiece && CE.colorOf(toPiece) !== color) || mv.enp) {
      themes.push(this.THEMES.capture);
      // Móc: ăn quân giá trị cao bằng quân giá trị thấp
      if (toPiece) {
        const victimVal = this.PIECE_VAL[toPiece.toLowerCase()] || 0;
        const attackerVal = this.PIECE_VAL[pt] || 0;
        if (victimVal > 500 && attackerVal < 400) themes.push(this.THEMES.skewer);
      }
    }

    // Phong cấp
    if (promo) themes.push(this.THEMES.promote);

    // Nhập thành
    if (mv.castle) themes.push(this.THEMES.castle);

    // Nạng: mã đến vị trí tấn công 2+ quân giá trị ≥ 300
    if (pt === 'n') {
      const knightOffsets = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
      let attackCount = 0;
      for (const [dr, dc] of knightOffsets) {
        const r = mv.tr + dr, c = mv.tc + dc;
        if (r < 0 || r > 7 || c < 0 || c > 7) continue;
        const t = board[r][c];
        if (t && CE.colorOf(t) === oppColor) {
          const val = this.PIECE_VAL[t.toLowerCase()] || 0;
          if (val >= 300) attackCount++;
        }
      }
      if (attackCount >= 2) themes.push(this.THEMES.fork);
    }

    // Chiếu phát hiện: quân không phải b/r/q di chuyển mà gây chiếu
    if (isCheck && pt !== 'b' && pt !== 'r' && pt !== 'q') {
      themes.push(this.THEMES.discoveredCheck);
    }

    // Kiểm soát trung tâm: tốt vào d4/e4/d5/e5
    // Trong hệ row 0=rank8: d4 = row 4, col 3; e4 = row 4, col 4
    if (pt === 'p') {
      const centerSquares = [[3,3],[3,4],[4,3],[4,4]]; // d5,e5,d4,e4
      if (centerSquares.some(([r,c]) => r === mv.tr && c === mv.tc)) {
        themes.push(this.THEMES.centerControl);
      }
    }

    // Phát triển quân: mã/tượng rời hàng cuối trong khai cuộc
    if (pt === 'n' || pt === 'b') {
      const backRank = color === 'w' ? 7 : 0;
      if (mv.fr === backRank) themes.push(this.THEMES.development);
    }

    // Vua hoạt động (tàn cuộc)
    if (pt === 'k' && Math.abs(mv.tr - mv.fr) <= 1) {
      themes.push(this.THEMES.endgameKing);
    }

    return themes;
  },

  // ═══ Sinh tip tiếng Việt theo ngữ cảnh ═══
  generateTip(themes, score, phase) {
    const names = themes.map(t => t.name);

    if (names.includes('Chiếu hết')) {
      return '🏆 Chiếu hết ngay nước này!';
    }
    if (names.includes('Nạng')) {
      return '🍴 Nạng cực mạnh! Tấn công hai quân cùng lúc — đối phương không thoát được cả hai.';
    }
    if (names.includes('Ghim')) {
      return '📌 Ghim quân đối phương — họ không thể di chuyển mà không mất quân quan trọng hơn.';
    }
    if (names.includes('Móc')) {
      return '🗡️ Móc: buộc quân mạnh di chuyển để lấy quân phía sau. Rất có lợi!';
    }
    if (names.includes('Phong cấp')) {
      return '👑 Phong cấp! Tốt lên Hậu — thay đổi thế cờ hoàn toàn.';
    }
    if (names.includes('Nhập thành')) {
      return '🏰 Nhập thành để bảo vệ vua và kết nối xe. Rất cần thiết!';
    }
    if (names.includes('Chiếu phát hiện')) {
      return '💡 Chiếu phát hiện — di chuyển để lộ đường chiếu ẩn, cực kỳ nguy hiểm!';
    }
    if (names.includes('Ăn quân')) {
      const ev = score / 100;
      return ev > 2
        ? '⚔️ Ăn quân có lợi lớn — chiếm ưu thế vật chất rõ rệt!'
        : '⚔️ Ăn quân có lợi — trao đổi tốt cho vị trí của bạn.';
    }
    if (names.includes('Kiểm soát trung tâm') && phase === 'opening') {
      return '🎯 Kiểm soát trung tâm — nguyên tắc cơ bản khai cuộc, tạo không gian hoạt động cho quân.';
    }
    if (names.includes('Phát triển quân')) {
      return '🚀 Phát triển quân — đưa quân ra để sẵn sàng chiến đấu và kiểm soát bàn cờ.';
    }
    if (phase === 'endgame') {
      return '👁️ Tàn cuộc: đưa vua vào tham chiến và tạo tốt thông.';
    }
    if (score > 200) return '✨ Nước tốt nhất — cải thiện vị trí đáng kể!';
    if (score > 50) return '✅ Nước tốt — duy trì ưu thế nhẹ.';
    return '⚖️ Nước tốt nhất trong tình huống cân bằng — giữ thế tốt.';
  },

  // ═══ Phát hiện phase ═══
  detectPhase(board, moveCount) {
    if (moveCount <= 10) return 'opening';
    let material = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.toLowerCase() !== 'k') {
        material += this.PIECE_VAL[p.toLowerCase()] || 0;
      }
    }
    // 32 quân ban đầu ~ 8000 điểm (không tính vua)
    if (material < 3500) return 'endgame';
    return 'middlegame';
  },

  // ═══ Phân tích đầy đủ 1 vị trí + best move ═══
  // Trả về object cho Vip hiển thị
  analyzePosition(gameState, bestMove) {
    if (!gameState || !bestMove) return null;
    const board = gameState.board;
    const color = gameState.turn;
    const moveCount = gameState.moveHistory ? gameState.moveHistory.length : 0;
    const phase = this.detectPhase(board, moveCount);

    const mv = { fr: bestMove.fr, fc: bestMove.fc, tr: bestMove.tr, tc: bestMove.tc, castle: bestMove.castle, enp: bestMove.enp };
    const promo = bestMove.promo;
    const isCheck = CE.isInCheck(board, CE.oppColor(color)) || false;

    const themes = this.detectThemes(board, mv, color, false, false, promo);
    const tip = this.generateTip(themes, bestMove.score || 0, phase);

    return {
      themes,
      tip,
      phase,
      category: this.categorize(themes, phase),
      emojiLine: themes.map(t => t.emoji).join(' ')
    };
  },

  categorize(themes, phase) {
    const names = themes.map(t => t.name);
    if (names.includes('Chiếu hết')) return 'checkmate';
    if (names.some(n => ['Nạng','Ghim','Móc','Chiếu phát hiện'].includes(n))) return 'tactical';
    if (names.includes('Chiếu') || names.includes('Ăn quân')) return 'tactical';
    if (phase === 'endgame') return 'endgame';
    return 'positional';
  }
};
