'use strict';

const AIWorker = {
  worker: null,
  pending: new Map(),
  nextId: 1,
  initTried: false,

  init() {
    if (this.initTried) return;
    this.initTried = true;
    try {
      const src = `
        try { importScripts(self.location.origin + '/chess-engine.js'); }
        catch(e) { self.postMessage({id:0, error:'load:'+e.message}); }
        self.onmessage = function(e) {
          const { id, board, turn, enp, cW, cB, maxTime, minDepth, maxDepth } = e.data;
          try {
            if (typeof CE === 'undefined') { self.postMessage({ id, error: 'CE not loaded' }); return; }
            const result = CE.getBestMove(board, turn, enp, cW, cB, maxTime, minDepth, maxDepth);
            self.postMessage({ id, result });
          } catch (err) { self.postMessage({ id, error: String(err) }); }
        };
      `;
      const blob = new Blob([src], { type: 'application/javascript' });
      this.worker = new Worker(URL.createObjectURL(blob));
      this.worker.onmessage = (e) => {
        const { id, result, error } = e.data;
        if (id === 0 && error) {
          console.warn('[AIWorker] load failed:', error);
          this.worker = null;
          return;
        }
        const cb = this.pending.get(id);
        if (cb) { this.pending.delete(id); cb(error ? null : result); }
      };
      this.worker.onerror = (e) => {
        console.error('[AIWorker] crash:', e.message);
        this.worker = null;
        this.pending.forEach(cb => cb(null));
        this.pending.clear();
      };
    } catch (err) {
      console.warn('[AIWorker] init failed:', err);
      this.worker = null;
    }
  },

  compute(board, turn, enp, cW, cB, maxTime, minDepth, maxDepth) {
    return new Promise((resolve) => {
      this.init();
      if (!this.worker) {
        setTimeout(() => {
          try {
            if (typeof CE === 'undefined') { resolve(null); return; }
            resolve(CE.getBestMove(board, turn, enp, cW, cB, maxTime, minDepth, maxDepth));
          } catch (e) { resolve(null); }
        }, 20);
        return;
      }
      const id = this.nextId++;
      this.pending.set(id, resolve);
      try {
        this.worker.postMessage({ id, board, turn, enp, cW, cB, maxTime, minDepth, maxDepth });
      } catch (err) {
        this.pending.delete(id);
        setTimeout(() => {
          try { resolve(CE.getBestMove(board, turn, enp, cW, cB, maxTime, minDepth, maxDepth)); }
          catch (e) { resolve(null); }
        }, 20);
        return;
      }
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve(null);
        }
      }, maxTime + 1500);
    });
  }
};
