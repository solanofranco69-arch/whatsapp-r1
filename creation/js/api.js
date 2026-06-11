/* Bridge client: REST + WebSocket. All calls carry the bearer token.
 * Network failures are tagged err.network = true so the UI can show the red
 * "bridge unreachable" status (distinct from HTTP/app errors). */
(function () {
  function trimSlash(u) { return (u || '').trim().replace(/\/+$/, ''); }

  class BridgeClient {
    constructor() {
      this.baseUrl = '';
      this.token = '';
      this.ws = null;
      this.onEvent = () => {};
      this._wsRetry = 0;
      this._wantWs = false;
    }

    configure(url, token) {
      this.baseUrl = trimSlash(url);
      this.token = (token || '').trim();
    }

    get configured() { return !!(this.baseUrl && this.token); }

    async _fetch(path, opts = {}) {
      const headers = Object.assign({ Authorization: 'Bearer ' + this.token }, opts.headers || {});
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeout || 15000);
      let res;
      try {
        res = await fetch(this.baseUrl + path, { ...opts, headers, signal: ctrl.signal });
      } catch (e) {
        const err = new Error('Bridge unreachable');
        err.network = true;
        throw err;
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) {
        let msg = 'HTTP ' + res.status;
        try { const j = await res.json(); if (j.error) msg = j.error; } catch (e) { /* ignore */ }
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      const ct = res.headers.get('content-type') || '';
      return ct.includes('application/json') ? res.json() : res.text();
    }

    async getMediaBlob(chatId, messageId) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      let res;
      try {
        res = await fetch(this.baseUrl + '/media/' + encodeURIComponent(chatId) + '/' + encodeURIComponent(messageId), {
          headers: { Authorization: 'Bearer ' + this.token },
          signal: ctrl.signal,
        });
      } catch (e) {
        const err = new Error('Bridge unreachable');
        err.network = true;
        throw err;
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) {
        let msg = 'HTTP ' + res.status;
        try { const j = await res.json(); if (j.error) msg = j.error; } catch (e) { /* ignore */ }
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      return res.blob();
    }

    health() { return this._fetch('/health', { timeout: 6000 }); }
    getPair() { return this._fetch('/pair'); }
    getChats(limit = 20) { return this._fetch('/chats?limit=' + limit); }
    getMessages(chatId, limit = 30) { return this._fetch('/messages/' + encodeURIComponent(chatId) + '?limit=' + limit); }

    sendText(chatId, text) {
      return this._fetch('/send/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId, text }),
        timeout: 20000,
      });
    }

    sendVoice(chatId, blob) {
      const fd = new FormData();
      fd.append('chatId', chatId);
      fd.append('audio', blob, 'voice.webm');
      return this._fetch('/send/voice', { method: 'POST', body: fd, timeout: 30000 });
    }

    logout() { return this._fetch('/logout', { method: 'POST' }); }

    // ---- WebSocket push ----
    connectWs(onEvent) {
      this.onEvent = onEvent || this.onEvent;
      this._wantWs = true;
      this._openWs();
    }

    _wsUrl() {
      const base = this.baseUrl.replace(/^http/, 'ws');
      return base + '/?token=' + encodeURIComponent(this.token);
    }

    _openWs() {
      if (!this.configured || !this._wantWs) return;
      try { this.ws && this.ws.close(); } catch (e) { /* ignore */ }
      let ws;
      try { ws = new WebSocket(this._wsUrl()); } catch (e) { this._scheduleWsRetry(); return; }
      this.ws = ws;
      ws.onopen = () => { this._wsRetry = 0; this.onEvent('ws_open', {}); };
      ws.onmessage = (ev) => {
        let parsed; try { parsed = JSON.parse(ev.data); } catch (e) { return; }
        if (parsed && parsed.event) this.onEvent(parsed.event, parsed.data || {});
      };
      ws.onclose = () => { this.onEvent('ws_close', {}); this._scheduleWsRetry(); };
      ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
    }

    _scheduleWsRetry() {
      if (!this._wantWs) return;
      this._wsRetry = Math.min(this._wsRetry + 1, 6);
      const delay = Math.min(1000 * 2 ** this._wsRetry, 15000);
      clearTimeout(this._wsTimer);
      this._wsTimer = setTimeout(() => this._openWs(), delay);
    }

    closeWs() {
      this._wantWs = false;
      clearTimeout(this._wsTimer);
      try { this.ws && this.ws.close(); } catch (e) { /* ignore */ }
      this.ws = null;
    }
  }

  window.BridgeClient = BridgeClient;
})();
