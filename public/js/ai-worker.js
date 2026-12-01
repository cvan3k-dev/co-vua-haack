'use strict';

/* ═══════════════════════════════════════════════════════════════
   AI WORKER — chạy AI trong background thread
   Global scope, load TRƯỚC game.js và vip-tool.js
   ═══════════════════════════════════════════════════════════════ */
const AIWorker = {
  worker: null,
  pending: new Map(),
  nextId: 1,
  initFailed: false,

  init() {
    if (this.worker || this.initFailed) return;
    try {
      const src = `
        self.importScripts('/chess-engine.js');
        self.onmessage = function(e) {
          const { id, board, turn, enp, cW, cB, maxTime, minDepth, maxDepth } = e.data;
          try {
            if (typeof CE === 'undefined') {
              self.postMessage({ id, error: 'CE not loaded' });
              return;
            }
            const result = CE.getBestMove(board, turn, enp, cW, cB, maxTime, minDepth, maxDepth);
            self.postMessage({ id, result });
          } catch (err) {
            self.postMessage({ id, error: String(err) });
          }
        };
      `;
      const blob = new Blob([src], { type: 'application/javascript' });
      this.worker = new Worker(URL.createObjectURL(blob));
      this.worker.onmessage = (e) => {
        const { id, result, error } = e.data;
        const cb = this.pending.get(id);
        if (cb) {
          this.pending.delete(id);
          if (error) {
            console.warn('[AIWorker] worker error:', error);
            cb(null);
          } else {
            cb(result);
          }
        }
      };
      this.worker.onerror = (e) => {
        console.error('[AIWorker] worker crashed:', e.message);
        this.pending.forEach(cb => cb(null));
        this.pending.clear();
        this.initFailed = true;
      };
    } catch (err) {
      console.warn('[AIWorker] Worker not available, using fallback:', err);
      this.worker = null;
      this.initFailed = true;
    }
  },

  compute(board, turn, enp, cW, cB, maxTime, minDepth, maxDepth) {
    return new Promise((resolve) => {
      this.init();

      if (!this.worker) {
        // Fallback: chạy sync nhưng trì hoãn để UI kịp render
        setTimeout(() => {
          try {
            if (typeof CE === 'undefined') { resolve(null); return; }
            resolve(CE.getBestMove(board, turn, enp, cW, cB, maxTime, minDepth, maxDepth));
          } catch (e) {
            console.error('[AIWorker fallback]', e);
            resolve(null);
          }
        }, 20);
        return;
      }

      const id = this.nextId++;
      this.pending.set(id, resolve);
      try {
        this.worker.postMessage({ id, board, turn, enp, cW, cB, maxTime, minDepth, maxDepth });
      } catch (err) {
        console.error('[AIWorker postMessage]', err);
        this.pending.delete(id);
        resolve(null);
        return;
      }
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          console.warn('[AIWorker] timeout, resolving null');
          resolve(null);
        }
      }, maxTime + 1500);
    });
  }
};
