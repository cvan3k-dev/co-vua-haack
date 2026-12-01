'use strict';

const Sock = {
  socket: null,
  handlers: {},
  isReady: false,

  connect() {
    if (this.socket) return;
    this.socket = io({
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 10
    });

    this.socket.on('connect', () => {
      console.log('[Sock] connected, authenticating...');
      this.socket.emit('auth', { token: Auth.token });
    });

    this.socket.on('disconnect', () => {
      console.log('[Sock] disconnected');
      this.isReady = false;
    });

    this.socket.on('authOk', (data) => {
      console.log('[Sock] authenticated');
      this.isReady = true;
      this.emit('ready', data);
    });

    this.socket.on('authFail', () => {
      console.warn('[Sock] auth failed');
      Auth.logout();
    });

    const events = [
      'friendRequest', 'friendAccepted', 'friendOnline', 'friendOffline',
      'matched', 'queueTimeout', 'queued', 'queueCancelled',
      'roomCreated', 'roomJoined',
      'moveMade', 'gameEnded', 'roomState',
      'drawOffered', 'drawDeclined',
      'challengeReceived', 'challengeSent',
      'challengeAccepted', 'challengeDeclined',
      'error'
    ];
    events.forEach(ev => {
      this.socket.on(ev, (data) => this.emit(ev, data));
    });
  },

  on(event, fn) {
    if (!this.handlers[event]) this.handlers[event] = [];
    this.handlers[event].push(fn);
  },

  emit(event, data) {
    (this.handlers[event] || []).forEach(fn => {
      try { fn(data); } catch (e) { console.error('[Sock handler]', event, e); }
    });
  },

  send(event, data) {
    if (this.socket && this.socket.connected) {
      this.socket.emit(event, data);
    } else {
      App.toast('Mất kết nối server, đang thử lại...', 'error');
    }
  }
};