'use strict';

const Sock = {
  socket: null,
  handlers: {},
  isReady: false,
  reconnectAttempts: 0,

  connect() {
    if (this.socket) return;
    this.socket = io({
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 4000,
      reconnectionAttempts: Infinity,
      timeout: 20000,
      transports: ['websocket', 'polling']
    });

    this.socket.on('connect', () => {
      console.log('[Sock] connected, id:', this.socket.id);
      this.reconnectAttempts = 0;
      this.socket.emit('auth', { token: Auth.token });
    });

    this.socket.on('disconnect', (reason) => {
      console.log('[Sock] disconnected:', reason);
      this.isReady = false;
      this.emit('disconnected', { reason });
    });

    this.socket.on('reconnect_attempt', (n) => {
      this.reconnectAttempts = n;
      console.log('[Sock] reconnect attempt:', n);
      this.emit('reconnecting', { attempt: n });
    });

    this.socket.on('connect_error', (err) => {
      console.warn('[Sock] connect error:', err.message);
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
      'gameReconnect', 'opponentDisconnected', 'opponentReconnected',
      'error'
    ];
    events.forEach(ev => {
      this.socket.on(ev, (data) => this.emit(ev, data));
    });

    // Force reconnect khi tab visible (mobile browser suspend socket khi ẩn tab)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.socket && !this.socket.connected) {
        console.log('[Sock] Tab visible → forcing reconnect');
        this.socket.connect();
      }
    });

    // Network online/offline (WiFi ↔ 4G switch)
    window.addEventListener('online', () => {
      console.log('[Sock] Network online → forcing reconnect');
      if (this.socket && !this.socket.connected) this.socket.connect();
    });
    window.addEventListener('offline', () => {
      console.log('[Sock] Network offline');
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
    if (this.socket && this.socket.connected && this.isReady) {
      this.socket.emit(event, data);
    } else {
      console.warn('[Sock] not ready, cannot send:', event);
    }
  }
};
