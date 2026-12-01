'use strict';

const Auth = {
  token: localStorage.getItem('token'),
  user: (() => {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); }
    catch (e) { return null; }
  })(),

  async verify() {
    if (!this.token) return false;
    try {
      const r = await fetch('/api/me', { headers: { 'x-token': this.token } });
      if (!r.ok) { this.logout(); return false; }
      const data = await r.json();
      this.user = data.user;
      localStorage.setItem('user', JSON.stringify(data.user));
      return true;
    } catch (e) { return false; }
  },

  logout() {
    this.token = null;
    this.user = null;
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    location.href = '/';
  },

  async api(endpoint, method = 'GET', body = null) {
    const opts = { method, headers: { 'x-token': this.token } };
    if (body) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(endpoint, opts);
    return r.json();
  }
};