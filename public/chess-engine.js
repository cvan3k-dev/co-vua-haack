(function (global) {
  'use strict';

  const INIT_RANK = 'rnbqkbnr'.split('');
  const PIECE_VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
  const WPIECES = { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' };
  const BPIECES = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

  function colorOf(sq) { return !sq ? '' : (sq === sq.toUpperCase() ? 'w' : 'b'); }
  function oppColor(c) { return c === 'w' ? 'b' : 'w'; }
  function isOnBoard(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
  function cloneBoard(bd) { return bd.map(r => [...r]); }

  function initBoard() {
    const bd = [];
    for (let r = 0; r < 8; r++) bd.push(new Array(8).fill(''));
    INIT_RANK.forEach((p, c) => bd[0][c] = p);
    for (let c = 0; c < 8; c++) bd[1][c] = 'p';
    for (let c = 0; c < 8; c++) bd[6][c] = 'P';
    INIT_RANK.forEach((p, c) => bd[7][c] = p.toUpperCase());
    return bd;
  }

  function pieceMoves(bd, r, c, enp, castleW, castleB) {
    const sq = bd[r][c]; if (!sq) return [];
    const col = colorOf(sq); const pt = sq.toLowerCase();
    const moves = [];
    function tryAdd(tr, tc) {
      if (!isOnBoard(tr, tc)) return false;
      const t = bd[tr][tc];
      if (t && colorOf(t) === col) return false;
      moves.push({ fr: r, fc: c, tr, tc });
      return !t;
    }
    function slide(dr, dc) {
      for (let i = 1; i < 8; i++) {
        const tr = r + dr * i, tc = c + dc * i;
        if (!tryAdd(tr, tc)) break;
      }
    }
    if (pt === 'p') {
      const dir = col === 'w' ? -1 : 1;
      const startR = col === 'w' ? 6 : 1;
      if (isOnBoard(r + dir, c) && !bd[r + dir][c]) {
        moves.push({ fr: r, fc: c, tr: r + dir, tc: c });
        if (r === startR && !bd[r + 2 * dir][c]) moves.push({ fr: r, fc: c, tr: r + 2 * dir, tc: c });
      }
      for (const dc of [-1, 1]) {
        const tr = r + dir, tc = c + dc;
        if (!isOnBoard(tr, tc)) continue;
        if (bd[tr][tc] && colorOf(bd[tr][tc]) !== col) moves.push({ fr: r, fc: c, tr, tc });
        if (enp && tr === enp.r && tc === enp.c) moves.push({ fr: r, fc: c, tr, tc, enp: true });
      }
    } else if (pt === 'n') {
      for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) tryAdd(r + dr, c + dc);
    } else if (pt === 'b') {
      for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) slide(dr, dc);
    } else if (pt === 'r') {
      for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) slide(dr, dc);
    } else if (pt === 'q') {
      for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]) slide(dr, dc);
    } else if (pt === 'k') {
      for (const [dr, dc] of [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]) tryAdd(r + dr, c + dc);
      if (col === 'w' && castleW) {
        if (castleW.kside && !bd[7][5] && !bd[7][6] && bd[7][7] === 'R')
          if (!isSquareAttacked(bd, 7, 4, 'b') && !isSquareAttacked(bd, 7, 5, 'b') && !isSquareAttacked(bd, 7, 6, 'b'))
            moves.push({ fr: 7, fc: 4, tr: 7, tc: 6, castle: 'K' });
        if (castleW.qside && !bd[7][3] && !bd[7][2] && !bd[7][1] && bd[7][0] === 'R')
          if (!isSquareAttacked(bd, 7, 4, 'b') && !isSquareAttacked(bd, 7, 3, 'b') && !isSquareAttacked(bd, 7, 2, 'b'))
            moves.push({ fr: 7, fc: 4, tr: 7, tc: 2, castle: 'Q' });
      }
      if (col === 'b' && castleB) {
        if (castleB.kside && !bd[0][5] && !bd[0][6] && bd[0][7] === 'r')
          if (!isSquareAttacked(bd, 0, 4, 'w') && !isSquareAttacked(bd, 0, 5, 'w') && !isSquareAttacked(bd, 0, 6, 'w'))
            moves.push({ fr: 0, fc: 4, tr: 0, tc: 6, castle: 'k' });
        if (castleB.qside && !bd[0][3] && !bd[0][2] && !bd[0][1] && bd[0][0] === 'r')
          if (!isSquareAttacked(bd, 0, 4, 'w') && !isSquareAttacked(bd, 0, 3, 'w') && !isSquareAttacked(bd, 0, 2, 'w'))
            moves.push({ fr: 0, fc: 4, tr: 0, tc: 2, castle: 'q' });
      }
    }
    return moves;
  }

  function isSquareAttacked(bd, r, c, byColor) {
    for (let sr = 0; sr < 8; sr++) for (let sc = 0; sc < 8; sc++) {
      const sq = bd[sr][sc];
      if (!sq || colorOf(sq) !== byColor) continue;
      const mvs = pieceMoves(bd, sr, sc, null, null, null);
      if (mvs.some(m => m.tr === r && m.tc === c)) return true;
    }
    return false;
  }

  function findKing(bd, col) {
    const kp = col === 'w' ? 'K' : 'k';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (bd[r][c] === kp) return [r, c];
    return null;
  }

  function isInCheck(bd, col) {
    const kpos = findKing(bd, col);
    if (!kpos) return false;
    return isSquareAttacked(bd, kpos[0], kpos[1], oppColor(col));
  }

  function applyMoveInPlace(bd, m, promo) {
    const fromSq = bd[m.fr][m.fc];
    const toSq = bd[m.tr][m.tc];
    bd[m.tr][m.tc] = fromSq;
    bd[m.fr][m.fc] = '';
    let enpCap = null;
    if (m.enp) { enpCap = { r: m.fr, c: m.tc, piece: bd[m.fr][m.tc] }; bd[m.fr][m.tc] = ''; }
    let rook = null;
    if (m.castle === 'K') rook = { from: [7, 7], to: [7, 5], piece: 'R' };
    else if (m.castle === 'Q') rook = { from: [7, 0], to: [7, 3], piece: 'R' };
    else if (m.castle === 'k') rook = { from: [0, 7], to: [0, 5], piece: 'r' };
    else if (m.castle === 'q') rook = { from: [0, 0], to: [0, 3], piece: 'r' };
    if (rook) { bd[rook.from[0]][rook.from[1]] = ''; bd[rook.to[0]][rook.to[1]] = rook.piece; }
    if (fromSq.toLowerCase() === 'p') {
      if (m.tr === 0 && colorOf(fromSq) === 'w') bd[m.tr][m.tc] = (promo || 'Q').toUpperCase();
      if (m.tr === 7 && colorOf(fromSq) === 'b') bd[m.tr][m.tc] = (promo || 'q').toLowerCase();
    }
    return { fromSq, toSq, enpCap, rook };
  }

  function undoMoveInPlace(bd, m, st) {
    bd[m.fr][m.fc] = st.fromSq;
    bd[m.tr][m.tc] = st.toSq;
    if (st.enpCap) bd[st.enpCap.r][st.enpCap.c] = st.enpCap.piece;
    if (st.rook) { bd[st.rook.from[0]][st.rook.from[1]] = st.rook.piece; bd[st.rook.to[0]][st.rook.to[1]] = ''; }
  }

  function applyMoveBoard(bd, m, promo) {
    const sq = bd[m.fr][m.fc];
    bd[m.tr][m.tc] = sq;
    bd[m.fr][m.fc] = '';
    if (m.enp) bd[m.fr][m.tc] = '';
    if (m.castle === 'K') { bd[7][7] = ''; bd[7][5] = 'R'; }
    else if (m.castle === 'Q') { bd[7][0] = ''; bd[7][3] = 'R'; }
    else if (m.castle === 'k') { bd[0][7] = ''; bd[0][5] = 'r'; }
    else if (m.castle === 'q') { bd[0][0] = ''; bd[0][3] = 'r'; }
    const pt = sq.toLowerCase();
    if (pt === 'p') {
      if (m.tr === 0 && colorOf(sq) === 'w') bd[m.tr][m.tc] = (promo || 'Q').toUpperCase();
      if (m.tr === 7 && colorOf(sq) === 'b') bd[m.tr][m.tc] = (promo || 'q').toLowerCase();
    }
    return bd;
  }

  function getLegalMoves(bd, col, enp, cW, cB) {
    const legal = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const sq = bd[r][c];
      if (!sq || colorOf(sq) !== col) continue;
      const mvs = pieceMoves(bd, r, c, enp, cW, cB);
      for (const m of mvs) {
        const st = applyMoveInPlace(bd, m, 'Q');
        if (!isInCheck(bd, col)) legal.push(m);
        undoMoveInPlace(bd, m, st);
      }
    }
    return legal;
  }

  const PST = {
    p: [[0,0,0,0,0,0,0,0],[50,50,50,50,50,50,50,50],[10,10,20,30,30,20,10,10],
        [5,5,10,25,25,10,5,5],[0,0,0,20,20,0,0,0],[5,-5,-10,0,0,-10,-5,5],
        [5,10,10,-20,-20,10,10,5],[0,0,0,0,0,0,0,0]],
    n: [[-50,-40,-30,-30,-30,-30,-40,-50],[-40,-20,0,0,0,0,-20,-40],
        [-30,0,10,15,15,10,0,-30],[-30,5,15,20,20,15,5,-30],
        [-30,0,15,20,20,15,0,-30],[-30,5,10,15,15,10,5,-30],
        [-40,-20,0,5,5,0,-20,-40],[-50,-40,-30,-30,-30,-30,-40,-50]],
    b: [[-20,-10,-10,-10,-10,-10,-10,-20],[-10,0,0,0,0,0,0,-10],
        [-10,0,5,10,10,5,0,-10],[-10,5,5,10,10,5,5,-10],
        [-10,0,10,10,10,10,0,-10],[-10,10,10,10,10,10,10,-10],
        [-10,5,0,0,0,0,5,-10],[-20,-10,-10,-10,-10,-10,-10,-20]],
    r: [[0,0,0,0,0,0,0,0],[5,10,10,10,10,10,10,5],[-5,0,0,0,0,0,0,-5],
        [-5,0,0,0,0,0,0,-5],[-5,0,0,0,0,0,0,-5],[-5,0,0,0,0,0,0,-5],
        [-5,0,0,0,0,0,0,-5],[0,0,0,5,5,0,0,0]],
    q: [[-20,-10,-10,-5,-5,-10,-10,-20],[-10,0,0,0,0,0,0,-10],
        [-10,0,5,5,5,5,0,-10],[-5,0,5,5,5,5,0,-5],[0,0,5,5,5,5,0,-5],
        [-10,5,5,5,5,5,0,-10],[-10,0,5,0,0,0,0,-10],[-20,-10,-10,-5,-5,-10,-10,-20]],
    k: [[-30,-40,-40,-50,-50,-40,-40,-30],[-30,-40,-40,-50,-50,-40,-40,-30],
        [-30,-40,-40,-50,-50,-40,-40,-30],[-30,-40,-40,-50,-50,-40,-40,-30],
        [-20,-30,-30,-40,-40,-30,-30,-20],[-10,-20,-20,-20,-20,-20,-20,-10],
        [20,20,0,0,0,0,20,20],[20,30,10,0,0,10,30,20]]
  };

  function evaluate(bd) {
    let score = 0, wBishops = 0, bBishops = 0;
    const wP = [0,0,0,0,0,0,0,0], bP = [0,0,0,0,0,0,0,0];
    let wK = null, bK = null;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const sq = bd[r][c]; if (!sq) continue;
      const col = colorOf(sq); const pt = sq.toLowerCase();
      const val = PIECE_VAL[pt] || 0;
      const pstRow = col === 'w' ? r : 7 - r;
      const pst = (PST[pt] ? PST[pt][pstRow][c] : 0);
      score += col === 'w' ? (val + pst) : -(val + pst);
      if (pt === 'b') { if (col === 'w') wBishops++; else bBishops++; }
      else if (pt === 'p') { if (col === 'w') wP[c]++; else bP[c]++; }
      else if (pt === 'k') { if (col === 'w') wK = [r, c]; else bK = [r, c]; }
    }
    if (wBishops >= 2) score += 30;
    if (bBishops >= 2) score -= 30;
    for (let c = 0; c < 8; c++) {
      if (wP[c] > 1) score -= 15 * (wP[c] - 1);
      if (bP[c] > 1) score += 15 * (bP[c] - 1);
      if (wP[c] > 0) { const l = c > 0 ? wP[c-1] : 0, r2 = c < 7 ? wP[c+1] : 0; if (l === 0 && r2 === 0) score -= 12 * wP[c]; }
      if (bP[c] > 0) { const l = c > 0 ? bP[c-1] : 0, r2 = c < 7 ? bP[c+1] : 0; if (l === 0 && r2 === 0) score += 12 * bP[c]; }
    }
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const sq = bd[r][c]; if (!sq || sq.toLowerCase() !== 'r') continue;
      const col = colorOf(sq);
      const myP = col === 'w' ? wP : bP, oppP = col === 'w' ? bP : wP;
      let bonus = 0;
      if (myP[c] === 0 && oppP[c] === 0) bonus = 20;
      else if (myP[c] === 0) bonus = 10;
      score += col === 'w' ? bonus : -bonus;
    }
    if (wK && wK[0] >= 6) for (let dc = -1; dc <= 1; dc++) { const c = wK[1] + dc; if (c >= 0 && c < 8 && bd[wK[0]-1][c] === 'P') score += 10; }
    if (bK && bK[0] <= 1) for (let dc = -1; dc <= 1; dc++) { const c = bK[1] + dc; if (c >= 0 && c < 8 && bd[bK[0]+1][c] === 'p') score -= 10; }
    return score;
  }

  function moveScore(bd, m) {
    const victim = bd[m.tr][m.tc], attacker = bd[m.fr][m.fc];
    let s = 0;
    if (victim) s += 10 * (PIECE_VAL[victim.toLowerCase()] || 0) - (PIECE_VAL[attacker.toLowerCase()] || 0);
    if (m.castle) s += 50;
    return s;
  }
  function orderMoves(bd, moves) {
    moves.sort((a, b) => moveScore(bd, b) - moveScore(bd, a));
    return moves;
  }

  function quiescence(bd, alpha, beta, isMax, enp, cW, cB, qd) {
    const stand = evaluate(bd);
    if (qd >= 6) return stand;
    if (isMax) { if (stand >= beta) return beta; if (stand > alpha) alpha = stand; }
    else { if (stand <= alpha) return alpha; if (stand < beta) beta = stand; }
    const col = isMax ? 'w' : 'b';
    let moves = getLegalMoves(bd, col, enp, cW, cB).filter(m => bd[m.tr][m.tc] || m.enp);
    if (moves.length === 0) return stand;
    moves = orderMoves(bd, moves);
    if (isMax) {
      for (const m of moves) {
        const st = applyMoveInPlace(bd, m, 'Q');
        const sc = quiescence(bd, alpha, beta, false, null, cW, cB, qd + 1);
        undoMoveInPlace(bd, m, st);
        if (sc >= beta) return beta;
        if (sc > alpha) alpha = sc;
      }
      return alpha;
    } else {
      for (const m of moves) {
        const st = applyMoveInPlace(bd, m, 'Q');
        const sc = quiescence(bd, alpha, beta, true, null, cW, cB, qd + 1);
        undoMoveInPlace(bd, m, st);
        if (sc <= alpha) return alpha;
        if (sc < beta) beta = sc;
      }
      return beta;
    }
  }

  function minimax(bd, depth, alpha, beta, isMax, enp, cW, cB) {
    if (depth === 0) return quiescence(bd, alpha, beta, isMax, enp, cW, cB, 0);
    const col = isMax ? 'w' : 'b';
    const moves = orderMoves(bd, getLegalMoves(bd, col, enp, cW, cB));
    if (moves.length === 0) {
      if (isInCheck(bd, col)) return isMax ? -900000 + depth : 900000 - depth;
      return 0;
    }
    if (isMax) {
      let best = -Infinity;
      for (const m of moves) {
        const st = applyMoveInPlace(bd, m, 'Q');
        const sc = minimax(bd, depth - 1, alpha, beta, false, null, cW, cB);
        undoMoveInPlace(bd, m, st);
        if (sc > best) best = sc;
        if (best > alpha) alpha = best;
        if (beta <= alpha) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (const m of moves) {
        const st = applyMoveInPlace(bd, m, 'Q');
        const sc = minimax(bd, depth - 1, alpha, beta, true, null, cW, cB);
        undoMoveInPlace(bd, m, st);
        if (sc < best) best = sc;
        if (best < beta) beta = best;
        if (beta <= alpha) break;
      }
      return best;
    }
  }

  const OPENING_BOOK = {
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w': [{uci:'e2e4',w:40},{uci:'d2d4',w:35},{uci:'g1f3',w:15},{uci:'c2c4',w:10}],
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b': [{uci:'e7e5',w:30},{uci:'c7c5',w:30},{uci:'e7e6',w:15},{uci:'c7c6',w:12},{uci:'g8f6',w:8},{uci:'d7d5',w:5}],
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w': [{uci:'g1f3',w:50},{uci:'f1c4',w:20},{uci:'b1c3',w:15},{uci:'f2f4',w:10},{uci:'d2d4',w:5}],
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b': [{uci:'b8c6',w:50},{uci:'g8f6',w:30},{uci:'d7d6',w:10}],
    'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b': [{uci:'d7d5',w:40},{uci:'g8f6',w:35},{uci:'e7e6',w:15},{uci:'c7c5',w:10}],
    'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w': [{uci:'c2c4',w:50},{uci:'g1f3',w:25},{uci:'c1f4',w:10},{uci:'b1c3',w:10}],
    'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w': [{uci:'g1f3',w:60},{uci:'b1c3',w:15},{uci:'d2d4',w:15},{uci:'c2c3',w:10}],
    'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w': [{uci:'f1b5',w:40},{uci:'f1c4',w:35},{uci:'d2d4',w:15}],
    'rnbqkbnr/pppp1ppp/8/4p3/2P5/8/PP1PPPPP/RNBQKBNR w': [{uci:'b1c3',w:40},{uci:'g1f3',w:30},{uci:'g2g3',w:20}],
    'rnbqkbnr/pppp1ppp/8/4p3/2P5/5N2/PP1PPPPP/RNBQKB1R b': [{uci:'b8c6',w:50},{uci:'g8f6',w:30}],
    'rnbqkbnr/pppp1ppp/8/4p3/2P5/2N5/PP1PPPPP/R1BQKBNR b': [{uci:'g8f6',w:50},{uci:'b8c6',w:30}],
    'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w': [{uci:'d2d4',w:60},{uci:'g1f3',w:20},{uci:'b1c3',w:10}],
    'rnbqkbnr/pppp1ppp/4p3/8/3PP3/8/PPP2PPP/RNBQKBNR b': [{uci:'d7d5',w:70},{uci:'g8f6',w:20}],
    'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w': [{uci:'b1c3',w:40},{uci:'g1f3',w:30},{uci:'e4e5',w:20}],
    'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w': [{uci:'d2d4',w:60},{uci:'g1f3',w:20},{uci:'b1c3',w:10}],
    'rnbqkbnr/pp1ppppp/2p5/8/3PP3/8/PPP2PPP/RNBQKBNR b': [{uci:'d7d5',w:70},{uci:'g8f6',w:15}],
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b': [{uci:'g8f6',w:50},{uci:'f8c5',w:30},{uci:'d7d6',w:10}],
    'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w': [{uci:'d2d3',w:50},{uci:'b1c3',w:25},{uci:'d2d4',w:15}],
    'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R b': [{uci:'g8f6',w:40},{uci:'f8c5',w:30},{uci:'d7d6',w:20}],
    'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w': [{uci:'f3e5',w:40},{uci:'b1c3',w:30},{uci:'d2d4',w:20}],
    'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w': [{uci:'e4d5',w:60},{uci:'b1c3',w:20},{uci:'d2d4',w:10}],
    'rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPP1PPP/RNBQKBNR w': [{uci:'e4e5',w:60},{uci:'b1c3',w:20},{uci:'d2d3',w:10}],
    'rnbqkb1r/pppppppp/5n2/8/3PP3/8/PPP2PPP/RNBQKBNR b': [{uci:'g8f6',w:60},{uci:'d7d5',w:20}],
    'rnbqkbnr/pppppppp/8/8/3PP3/8/PPP2PPP/RNBQKBNR b': [{uci:'g8f6',w:50},{uci:'e7e6',w:20},{uci:'d7d5',w:20}],
    'rnbqkb1r/ppp1pppp/5n2/3p4/3PP3/8/PPP2PPP/RNBQKBNR w': [{uci:'b1c3',w:50},{uci:'e4e5',w:30},{uci:'f1d3',w:10}],
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w': [{uci:'d2d3',w:50},{uci:'b2b4',w:20},{uci:'d2d4',w:20}],
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b': [{uci:'f8c5',w:60},{uci:'g8f6',w:20},{uci:'d7d6',w:10}]
  };

  function simpleFEN(bd, turn) {
    let f = '';
    for (let r = 0; r < 8; r++) {
      let e = 0;
      for (let c = 0; c < 8; c++) {
        if (bd[r][c]) { if (e) { f += e; e = 0; } f += bd[r][c]; }
        else e++;
      }
      if (e) f += e;
      if (r < 7) f += '/';
    }
    return f + ' ' + turn;
  }

  function uciToMove(uci, bd, enp, cW, cB) {
    const fc = uci.charCodeAt(0) - 97;
    const fr = 8 - parseInt(uci[1]);
    const tc = uci.charCodeAt(2) - 97;
    const tr = 8 - parseInt(uci[3]);
    const col = colorOf(bd[fr][fc]);
    if (!col) return null;
    const legal = getLegalMoves(bd, col, enp, cW, cB);
    return legal.find(m => m.fr === fr && m.fc === fc && m.tr === tr && m.tc === tc);
  }

  function bookMove(bd, col, enp, cW, cB) {
    const key = simpleFEN(bd, col);
    const entries = OPENING_BOOK[key];
    if (!entries) return null;
    let total = 0; entries.forEach(e => total += e.w);
    let r = Math.random() * total;
    for (const e of entries) {
      r -= e.w;
      if (r <= 0) { const m = uciToMove(e.uci, bd, enp, cW, cB); if (m) return m; }
    }
    return null;
  }

  function getBestMove(bd, col, enp, cW, cB, maxTime = 1800, minDepth = 2, maxDepth = 7) {
    const start = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const bm = bookMove(bd, col, enp, cW, cB);
    if (bm) return { move: bm, score: 0, depth: 0, fromBook: true };
    const isMax = col === 'w';
    let moves = orderMoves(bd, getLegalMoves(bd, col, enp, cW, cB));
    if (moves.length === 0) return null;
    let bestMove = moves[0], bestScore = isMax ? -Infinity : Infinity, lastDepth = 0;
    for (let depth = minDepth; depth <= maxDepth; depth++) {
      let curBest = null, curScore = isMax ? -Infinity : Infinity;
      let alpha = -Infinity, beta = Infinity;
      let timedOut = false;
      for (const m of moves) {
        const st = applyMoveInPlace(bd, m, 'Q');
        const sc = minimax(bd, depth - 1, alpha, beta, !isMax, null, cW, cB);
        undoMoveInPlace(bd, m, st);
        if (isMax) { if (sc > curScore) { curScore = sc; curBest = m; } if (sc > alpha) alpha = sc; }
        else { if (sc < curScore) { curScore = sc; curBest = m; } if (sc < beta) beta = sc; }
        if (now() - start > maxTime) { timedOut = true; break; }
      }
      if (curBest && !timedOut) {
        bestMove = curBest; bestScore = curScore; lastDepth = depth;
        const idx = moves.indexOf(bestMove);
        if (idx > 0) { moves.splice(idx, 1); moves.unshift(bestMove); }
      } else break;
      if (now() - start > maxTime * 0.6) break;
    }
    return { move: bestMove, score: bestScore, depth: lastDepth };
  }

  const ChessEngine = {
    INIT_RANK, PIECE_VAL, WPIECES, BPIECES, PST, OPENING_BOOK,
    colorOf, oppColor, isOnBoard, cloneBoard,
    initBoard, pieceMoves, isSquareAttacked, findKing, isInCheck,
    applyMoveInPlace, undoMoveInPlace, applyMoveBoard,
    getLegalMoves, evaluate, getBestMove, bookMove,
    simpleFEN, uciToMove
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ChessEngine;
  else global.CE = global.ChessEngine = ChessEngine;

})(typeof window !== 'undefined' ? window : globalThis);
