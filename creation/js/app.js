/* WhatsApp R1 — app engine: state, navigation, hardware wiring, data flows.
 * Pure rendering lives in screens.js; this file owns behavior. */
(function () {
  const { setStatus, setDemo, setHint } = UI;

  const App = {
    config: { url: '', token: '' },
    bridge: new BridgeClient(),
    demoMode: false,
    reachable: false,
    waStatus: 'init',
    qrSvg: '', qrPayload: '',
    chats: [],
    chat: null,           // { id, name }
    messages: [],
    draft: '',
    pendingSend: null,    // { chatId, text }
    lastRecording: null,  // { blob, durationMs }
    styleNotes: '',
    screen: 'connecting',
    _lastSide: 0,
    ctx: null,

    // ---------- boot ----------
    async boot() {
      this.wireHardware();
      this.config = (await creationStore.getItem('config', { url: '', token: '' })) || { url: '', token: '' };
      this.styleNotes = (await creationStore.getItem('styleNotes', '')) || '';
      this.demoMode = !(this.config.url && this.config.token);

      if (this.demoMode) { this.go('settings'); return; }

      this.bridge.configure(this.config.url, this.config.token);
      this.bridge.connectWs((ev, data) => this.onWsEvent(ev, data));
      this.go('connecting');
      await this.refreshStatus();
      this.route();
    },

    // ---------- status / routing ----------
    async refreshStatus() {
      if (this.demoMode) { this.reachable = false; this.applyStatusDot(); return; }
      try {
        const h = await this.bridge.health();
        this.reachable = true;
        this.waStatus = h.status || 'init';
      } catch (e) {
        this.reachable = false;
      }
      if (this.reachable) {
        try { const p = await this.bridge.getPair(); this.waStatus = p.status; this.qrSvg = p.qrSvg || ''; this.qrPayload = p.payload || ''; } catch (e) { /* ignore */ }
      }
      this.applyStatusDot();
    },

    statusState() {
      if (this.demoMode) return 'orange';
      if (!this.reachable) return 'red';
      return this.waStatus === 'connected' ? 'green' : 'orange';
    },
    applyStatusDot() { setStatus(this.statusState()); setDemo(this.demoMode); },

    route() {
      if (this.demoMode) return this.go('inbox');
      if (!this.reachable) return this.go('error', { msg: 'Bridge unreachable. Check the URL/token in Settings.', back: 'settings' });
      if (this.waStatus === 'connected') return this.go('inbox');
      return this.go('pairing');
    },

    // tap on the status dot
    onStatusTap() {
      const s = this.statusState();
      if (s === 'red') this.go('settings');
      else if (s === 'orange' && !this.demoMode) this.go('pairing');
    },

    // ---------- screen lifecycle ----------
    resetCtx() {
      this.ctx = { focusables: [], focusIndex: -1, scroll: null, side: { hint: '', fn: null }, longPress: { start: null, end: null }, scrollEl: null };
    },
    addFocus(el, onActivate) { if (el) { el.__activate = onActivate; this.ctx.focusables.push(el); } },
    setScroll(fn) { this.ctx.scroll = fn; },
    setScrollEl(el) { this.ctx.scrollEl = el; },
    setSide(hint, fn) { this.ctx.side = { hint, fn }; },
    setLongPress(start, end) { this.ctx.longPress = { start, end }; },
    focusDefault(i) { this.ctx.focusIndex = i; },

    go(screen, opts) {
      this.screen = screen;
      this.opts = opts || {};
      this.render();
    },
    render() {
      this.resetCtx();
      const fn = Screens[this.screen];
      if (!fn) { UI.setScreen('<div class="empty">missing screen: ' + this.screen + '</div>'); return; }
      fn(this, this.opts || {});
      this.applyStatusDot();
      this.applyFocus();
      setHint(this.ctx.side.hint || '●');
    },

    applyFocus() {
      const { focusables, focusIndex } = this.ctx;
      focusables.forEach((el, i) => el.classList.toggle('focused', i === focusIndex));
      if (focusIndex >= 0 && focusables[focusIndex]) focusables[focusIndex].scrollIntoView({ block: 'nearest' });
    },
    moveFocus(dir) {
      const f = this.ctx.focusables;
      if (!f.length) return;
      this.ctx.focusIndex = this.ctx.focusIndex < 0 ? (dir > 0 ? 0 : 0) : Math.min(f.length - 1, Math.max(0, this.ctx.focusIndex + dir));
      this.applyFocus();
    },
    activateFocus() {
      const el = this.ctx.focusables[this.ctx.focusIndex];
      if (el && el.__activate) el.__activate();
    },

    // ---------- hardware ----------
    wireHardware() {
      const scroll = (d) => this.onScroll(d);
      window.addEventListener('scrollUp', () => scroll(-1));
      window.addEventListener('scrollDown', () => scroll(1));
      window.addEventListener('sideClick', () => this.onSide());
      window.addEventListener('longPressStart', () => this.onLongStart());
      window.addEventListener('longPressEnd', () => this.onLongEnd());
      window.addEventListener('click', () => {}); // ensure focusable body

      // dev fallbacks
      let spaceDown = 0, longFired = false;
      window.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp') { e.preventDefault(); scroll(-1); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); scroll(1); }
        else if (e.code === 'Space') {
          e.preventDefault();
          if (!spaceDown) { spaceDown = Date.now(); longFired = false; this._longTimer = setTimeout(() => { longFired = true; this.onLongStart(); }, 400); }
        }
      });
      window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') {
          e.preventDefault();
          clearTimeout(this._longTimer);
          if (longFired) this.onLongEnd(); else this.onSide();
          spaceDown = 0;
        }
      });
    },

    onScroll(dir) {
      if (this.ctx && this.ctx.scroll) this.ctx.scroll(dir);
      else this.moveFocus(dir);
    },
    onSide() {
      const now = Date.now();
      if (now - this._lastSide < 300) return; // debounce
      this._lastSide = now;
      if (this.ctx.focusIndex >= 0 && this.ctx.focusables.length) this.activateFocus();
      else if (this.ctx.side.fn) this.ctx.side.fn();
    },
    onLongStart() { if (this.ctx && this.ctx.longPress.start) this.ctx.longPress.start(); },
    onLongEnd() { if (this.ctx && this.ctx.longPress.end) this.ctx.longPress.end(); },

    // ---------- data ----------
    async loadChats() {
      if (this.demoMode) { this.chats = MOCK.getChats(); return; }
      const r = await this.bridge.getChats(20);
      this.chats = r.chats || [];
    },
    async openChat(id, name) {
      this.chat = { id, name };
      if (this.demoMode) this.messages = MOCK.getMessages(id);
      else { const r = await this.bridge.getMessages(id, 30); this.messages = r.messages || []; }
      this.go('conversation');
    },
    async reloadMessages() {
      if (!this.chat) return;
      if (this.demoMode) this.messages = MOCK.getMessages(this.chat.id);
      else { const r = await this.bridge.getMessages(this.chat.id, 30); this.messages = r.messages || []; }
    },
    myStyleHint() {
      const mine = this.messages.filter((m) => m.sender === 'me' && m.text).slice(-5).map((m) => m.text);
      return [this.styleNotes, mine.length ? 'Recent examples of how I text: ' + mine.join(' / ') : ''].filter(Boolean).join('. ');
    },

    // ---------- send text ----------
    gotoConfirm(text) {
      const t = (text || '').trim();
      if (!t) return;
      this.pendingSend = { chatId: this.chat.id, text: t };
      this.go('confirm');
    },
    async confirmSend() {
      const { chatId, text } = this.pendingSend || {};
      if (!chatId) return;
      this.go('sending');
      try {
        let status = 'sent';
        if (this.demoMode) { MOCK.addMessage(chatId, { id: 'x' + Date.now(), sender: 'me', text, timestamp: Date.now(), type: 'text', status: 'sent' }); }
        else { const r = await this.bridge.sendText(chatId, text); status = r.status || 'sent'; }
        await this.reloadMessages();
        this.persistStyleFromDraft(text);
        this.draft = '';
        this.go('sent', { status });
        setTimeout(() => { if (this.screen === 'sent') this.go('conversation'); }, 1500);
      } catch (e) {
        this.draft = text; // never lose the message
        this.go('error', { msg: 'Send failed: ' + e.message, back: 'draft' });
      }
    },

    // ---------- draft ----------
    async enterDraft(initial) {
      this.draft = initial || '';
      this.go('draft', { loading: !initial });
      if (!initial) await this.regenDraft();
    },
    async regenDraft() {
      this.draftError = '';
      this.go('draft', { loading: true });
      try {
        if (!LLM.available()) throw new Error('LLM unavailable on this device');
        const text = await LLM.draftReply(this.messages, this.myStyleHint());
        this.draft = text || '';
      } catch (e) {
        this.draftError = e.message;
      }
      this.go('draft', { loading: false });
    },
    async applyVoiceEdit(transcript) {
      if (!transcript) return;
      this.go('draft', { loading: true, note: 'Applying voice edit…' });
      try { this.draft = (await LLM.reviseDraft(this.draft, transcript)) || this.draft; }
      catch (e) { this.draftError = e.message; }
      this.go('draft', { loading: false });
    },
    async persistStyleFromDraft(finalText) {
      // lightweight "learning": remember the latest sent phrasing as a style anchor
      this.styleNotes = ('Keep my tone consistent with: "' + finalText + '"').slice(0, 240);
      await creationStore.setItem('styleNotes', this.styleNotes);
    },

    // ---------- voice note ----------
    async sendVoiceNote() {
      if (!this.lastRecording) return;
      this.go('sending');
      try {
        if (this.demoMode) {
          MOCK.addMessage(this.chat.id, { id: 'v' + Date.now(), sender: 'me', text: '', timestamp: Date.now(), type: 'voice', voiceSeconds: Math.round(this.lastRecording.durationMs / 1000), status: 'sent' });
        } else {
          await this.bridge.sendVoice(this.chat.id, this.lastRecording.blob);
        }
        this.lastRecording = null;
        await this.reloadMessages();
        this.go('sent', { status: 'sent' });
        setTimeout(() => { if (this.screen === 'sent') this.go('conversation'); }, 1500);
      } catch (e) {
        this.go('error', { msg: 'Voice send failed: ' + e.message, back: 'voice' });
      }
    },

    // ---------- voice playback ----------
    async playVoice(m, el) {
      // tapping the playing bubble again stops it
      if (this._audio) {
        try { this._audio.pause(); } catch (e) { /* ignore */ }
        const wasPlaying = this._audioId === m.id;
        this._audio = null; this._audioId = null;
        document.querySelectorAll('.bub.playing,.bub.loading').forEach((b) => b.classList.remove('playing', 'loading'));
        if (wasPlaying) return;
      }
      if (this.demoMode) return;
      this._audioId = m.id;
      if (el) el.classList.add('loading');
      try {
        const blob = await this.bridge.getMediaBlob(this.chat.id, m.id);
        if (this._audioId !== m.id) return; // user tapped something else meanwhile
        const a = new Audio(URL.createObjectURL(blob));
        this._audio = a;
        if (el) { el.classList.remove('loading'); el.classList.add('playing'); }
        a.onended = () => {
          if (el) el.classList.remove('playing');
          if (this._audio === a) { this._audio = null; this._audioId = null; }
        };
        a.onerror = a.onended;
        await a.play();
      } catch (e) {
        if (el) {
          el.classList.remove('loading', 'playing');
          el.classList.add('failed');
          setTimeout(() => el.classList.remove('failed'), 1500);
        }
        this._audio = null; this._audioId = null;
      }
    },

    // ---------- image viewing ----------
    async viewImage(m, el) {
      if (!el) return;
      const box = el.querySelector('.imgbox');
      if (el.dataset.loaded) {
        if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
        return;
      }
      if (this.demoMode || el.classList.contains('loading')) return;
      el.classList.add('loading');
      try {
        const blob = await this.bridge.getMediaBlob(this.chat.id, m.id);
        el.classList.remove('loading');
        el.dataset.loaded = '1';
        if (box) {
          box.innerHTML = '';
          const img = document.createElement('img');
          img.src = URL.createObjectURL(blob);
          box.appendChild(img);
          box.style.display = '';
        }
      } catch (e) {
        el.classList.remove('loading');
        el.classList.add('failed');
        setTimeout(() => el.classList.remove('failed'), 1500);
      }
    },

    // ---------- websocket ----------
    onWsEvent(event, data) {
      if (event === 'ws_open') { this.reachable = true; this.applyStatusDot(); }
      if (event === 'ws_close') { /* retrying; refresh on next tick */ }
      if (event === 'hello' || event === 'qr') {
        if (data && (data.qrSvg || data.payload)) { this.qrSvg = data.qrSvg || ''; this.qrPayload = data.payload || ''; }
        if (data && data.status) this.waStatus = data.status;
        if (this.screen === 'pairing') this.render();
        this.applyStatusDot();
      }
      if (event === 'pair_success' || event === 'connected') {
        this.waStatus = 'connected';
        this.applyStatusDot();
        if (this.screen === 'pairing' || this.screen === 'connecting') { this.loadChats().then(() => this.go('inbox')); }
      }
      if (event === 'new_message') {
        if (this.screen === 'inbox') this.loadChats().then(() => this.render());
        else if (this.screen === 'conversation' && this.chat && data.chatId === this.chat.id) this.reloadMessages().then(() => this.render());
      }
      if (event === 'message_status' && this.screen === 'conversation') {
        const m = this.messages.find((x) => x.id === data.id);
        if (m) { m.status = data.status; this.render(); }
      }
      if (event === 'transcription') {
        if (this.screen === 'conversation' && this.chat && data.chatId === this.chat.id) {
          const m = this.messages.find((x) => x.id === data.id);
          if (m) { m.transcription = data.transcription; this.render(); }
        } else if (this.screen === 'inbox') {
          this.loadChats().then(() => { if (this.screen === 'inbox') this.render(); });
        }
      }
      if (event === 'disconnected') {
        this.waStatus = 'unlinked';
        this.applyStatusDot();
        if (!data || data.reconnecting === false) this.go('pairing', { note: 'WhatsApp was unlinked. Re-scan to reconnect.' });
      }
    },

    // ---------- settings actions ----------
    async saveAndConnect(url, token) {
      this.config = { url: url.trim(), token: token.trim() };
      await creationStore.setItem('config', this.config);
      this.demoMode = !(this.config.url && this.config.token);
      if (this.demoMode) { this.go('inbox'); return; }
      this.bridge.configure(this.config.url, this.config.token);
      this.bridge.connectWs((ev, d) => this.onWsEvent(ev, d));
      this.go('connecting');
      await this.refreshStatus();
      this.route();
    },
    async logout() {
      try { if (!this.demoMode) await this.bridge.logout(); } catch (e) { /* ignore */ }
      this.go('pairing', { note: 'Logged out. Scan to link again.' });
      this.refreshStatus();
    },
    enterDemo() { this.demoMode = true; this.applyStatusDot(); this.loadChats().then(() => this.go('inbox')); },
  };

  window.App = App;
  document.addEventListener('DOMContentLoaded', () => App.boot());
})();
