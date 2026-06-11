/* Screen renderers. Each builds DOM into #screen and registers focusables /
 * side action / scroll + long-press handlers on the app. */
(function () {
  const { esc, relTime, clockMs, initials, setHeaderTitle, screenEl } = UI;

  function header(app, title) { setHeaderTitle(title); document.getElementById('statusDot').onclick = () => app.onStatusTap(); }

  const Screens = {
    // ---------------- connecting ----------------
    connecting(app) {
      header(app, 'WhatsApp R1');
      UI.setScreen('<div class="center"><div class="spinner"></div><div class="sub">Connecting to bridge…</div></div>');
      app.setSide('', null);
    },

    // ---------------- sending ----------------
    sending(app) {
      header(app, 'WhatsApp R1');
      UI.setScreen('<div class="center"><div class="spinner"></div><div class="sub">Sending…</div></div>');
      app.setSide('', null);
    },

    // ---------------- settings / setup ----------------
    settings(app, opts) {
      header(app, 'Setup');
      app._setupVals = app._setupVals || { url: app.config.url || '', token: app.config.token || '' };
      const v = app._setupVals;
      UI.setScreen(
        '<div class="pad">' +
        (opts.msg ? '<div class="errbox">' + esc(opts.msg) + '</div>' : '') +
        '<div class="field"><label>Bridge URL</label><div class="val" id="fUrl">' + (esc(v.url) || '<span style="color:#777">https://host:8787</span>') + '</div>' +
        '<div class="hint-sm">Tap to type · hold side button to dictate</div></div>' +
        '<div class="field"><label>Token</label><div class="val" id="fTok">' + (v.token ? '••••••••' : '<span style="color:#777">bearer secret</span>') + '</div></div>' +
        '<div class="row-actions"><button class="btn accent" id="bSave">Save &amp; Connect</button></div>' +
        '<div class="row-actions"><button class="btn ghost" id="bDemo">Try Demo Mode</button></div>' +
        (app.config.url ? '<div class="row-actions"><button class="btn ghost" id="bOut">Logout / Unlink</button></div>' : '') +
        '</div>'
      );

      const urlEl = document.getElementById('fUrl');
      const tokEl = document.getElementById('fTok');
      const editField = (key) => {
        let cur = v[key];
        try {
          const r = window.prompt(key === 'url' ? 'Bridge URL' : 'Token', cur);
          if (r != null) { v[key] = r.trim(); app.go('settings'); return; }
        } catch (e) { /* prompt unavailable on device */ }
        // no prompt -> hint to use voice dictation (hold side button)
      };
      app.addFocus(urlEl, () => editField('url'));
      urlEl.onclick = () => editField('url');
      app.addFocus(tokEl, () => editField('token'));
      tokEl.onclick = () => editField('token');

      const save = () => app.saveAndConnect(v.url, v.token);
      const bSave = document.getElementById('bSave');
      app.addFocus(bSave, save); bSave.onclick = save;
      const bDemo = document.getElementById('bDemo');
      app.addFocus(bDemo, () => app.enterDemo()); bDemo.onclick = () => app.enterDemo();
      const bOut = document.getElementById('bOut');
      if (bOut) { app.addFocus(bOut, () => app.logout()); bOut.onclick = () => app.logout(); }

      app.focusDefault(0);
      app.setSide('<b>side</b> ▸ edit / save', null);

      // hold side button to dictate into the focused field
      app.setLongPress(
        () => {
          const idx = app.ctx.focusIndex;
          const key = idx === 0 ? 'url' : idx === 1 ? 'token' : null;
          if (!key || !Voice.dictationSupported()) return;
          app._dict = Voice.startDictation();
          app._dictKey = key;
        },
        async () => {
          if (!app._dict) return;
          app._dict.stop();
          try { const t = await app._dict.promise; if (t) { v[app._dictKey] = t.replace(/\s+/g, app._dictKey === 'url' ? '' : ''); app.go('settings'); } }
          catch (e) { /* ignore */ }
          app._dict = null;
        }
      );
    },

    // ---------------- pairing ----------------
    pairing(app, opts) {
      header(app, 'Link WhatsApp');
      let qr;
      if (app.qrSvg) qr = '<div class="qr-card">' + app.qrSvg + '</div>';
      else if (app.qrPayload) qr = '<div class="qr-card"><div style="color:#000;font-size:10px;word-break:break-all;padding:6px">' + esc(app.qrPayload.slice(0, 120)) + '…</div></div>';
      else qr = '<div class="qr-card"><div class="spinner"></div></div>';

      UI.setScreen(
        '<div class="pair-wrap">' +
        (opts.note ? '<div class="errbox">' + esc(opts.note) + '</div>' : '') +
        qr +
        '<div class="pair-steps">On your phone: <b>WhatsApp ▸ Settings ▸ Linked Devices ▸ Link a Device</b>, then scan this.</div>' +
        '<div class="qr-msg">QR refreshes automatically.</div>' +
        '<div class="row-actions"><button class="btn ghost" id="bRefresh">Refresh</button><button class="btn ghost" id="bSet">Settings</button></div>' +
        '</div>'
      );
      const bRefresh = document.getElementById('bRefresh');
      const refresh = () => app.refreshStatus().then(() => app.screen === 'pairing' && app.render());
      app.addFocus(bRefresh, refresh); bRefresh.onclick = refresh;
      const bSet = document.getElementById('bSet');
      app.addFocus(bSet, () => app.go('settings')); bSet.onclick = () => app.go('settings');
      app.focusDefault(0);
      app.setSide('<b>side</b> ▸ refresh', refresh);
    },

    // ---------------- inbox ----------------
    inbox(app) {
      header(app, app.demoMode ? 'Chats' : 'Chats');
      const rows = app.chats.map((c, i) =>
        '<div class="chat" data-i="' + i + '">' +
        '<div class="av">' + esc(initials(c.name)) + '</div>' +
        '<div class="mid"><div class="nm">' + esc(c.name) + '</div>' +
        '<div class="pv">' + (c.lastIsVoice ? '🎤 ' : '') + esc(c.preview || '') + '</div></div>' +
        '<div class="rt"><div class="ts">' + relTime(c.timestamp) + '</div>' +
        (c.unread ? '<div class="ud">' + c.unread + '</div>' : '') + '</div></div>'
      ).join('');

      UI.setScreen(
        (app.demoMode ? '<div class="banner">DEMO MODE — mock data. Configure a bridge in Settings.</div>' : '') +
        '<div class="chat" id="refreshRow" style="justify-content:center;color:#9a9a9a">↻ Refresh</div>' +
        (rows || '<div class="empty">No conversations yet.</div>')
      );

      const refreshRow = document.getElementById('refreshRow');
      const refresh = () => app.loadChats().then(() => app.render());
      app.addFocus(refreshRow, refresh); refreshRow.onclick = refresh;

      screenEl().querySelectorAll('.chat[data-i]').forEach((el) => {
        const c = app.chats[+el.dataset.i];
        const open = () => app.openChat(c.id, c.name);
        app.addFocus(el, open);
        el.onclick = open;
      });

      app.focusDefault(app.chats.length ? 1 : 0);
      app.setSide('<b>side</b> ▸ open', null);
    },

    // ---------------- conversation ----------------
    conversation(app) {
      const chat = app.chat || { name: 'Chat' };
      header(app, chat.name);
      const bubbles = app.messages.map((m) => {
        const side = m.sender === 'me' ? 'me' : 'them';
        const sender = m.senderName ? '<span class="snd">' + esc(m.senderName) + '</span>' : '';
        let inner;
        let attrs = '';
        if (m.type === 'voice') {
          inner = '<span class="voice">' + (m.hasAudio ? '<b class="vplay">▶</b>' : '') +
            '🎤 Voice · ' + (m.voiceSeconds || 0) + 's</span>' +
            (m.transcription ? '<span class="tr">' + esc(m.transcription) + '</span>' : '');
          if (m.hasAudio) attrs = ' data-mid="' + esc(m.id) + '" data-kind="voice"';
        } else if (m.type === 'image') {
          inner = '📷 ' + (esc(m.text) || 'Photo') + (m.hasImage ? ' <i class="imghint">· tap to view</i><div class="imgbox" style="display:none"></div>' : '');
          if (m.hasImage) attrs = ' data-mid="' + esc(m.id) + '" data-kind="image"';
        } else {
          inner = esc(m.text);
        }
        const meta = relTime(m.timestamp) + (m.sender === 'me' && m.status ? ' · ' + esc(m.status) : '');
        return '<div class="bub ' + side + '"' + attrs + '>' + sender + inner + '<span class="meta">' + meta + '</span></div>';
      }).join('');

      UI.setScreen(
        '<div style="display:flex;flex-direction:column;height:100%">' +
        '<div class="thread" id="thread" style="flex:1;overflow-y:auto">' + (bubbles || '<div class="empty">No messages.</div>') + '</div>' +
        '<div class="row-actions" style="border-top:1px solid #1c1c1c">' +
        '<button class="btn" id="bBack">‹</button>' +
        '<button class="btn accent" id="bDraft">✨</button>' +
        '<button class="btn" id="bVoice">🎤</button>' +
        '</div></div>'
      );

      const thread = document.getElementById('thread');
      app.setScrollEl(thread);

      // tap a voice bubble to play/stop it; tap an image bubble to load/show it
      thread.querySelectorAll('.bub[data-mid]').forEach((el) => {
        const m = app.messages.find((x) => x.id === el.dataset.mid);
        if (!m) return;
        el.onclick = () => (el.dataset.kind === 'image' ? app.viewImage(m, el) : app.playVoice(m, el));
      });

      const bBack = document.getElementById('bBack');
      const bDraft = document.getElementById('bDraft');
      const bVoice = document.getElementById('bVoice');
      const backFn = () => app.go('inbox');
      const draftFn = () => app.enterDraft();
      const voiceFn = () => app.go('voice', { phase: 'idle' });
      app.addFocus(bBack, backFn); bBack.onclick = backFn;
      app.addFocus(bDraft, draftFn); bDraft.onclick = draftFn;
      app.addFocus(bVoice, voiceFn); bVoice.onclick = voiceFn;

      app.focusDefault(-1); // start in scroll mode
      app.setSide('<b>side</b> ▸ ✨ Draft', draftFn);
      app.setScroll((dir) => {
        const el = app.ctx.scrollEl;
        const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
        if (app.ctx.focusIndex < 0) {
          if (dir > 0) { if (atBottom) { app.ctx.focusIndex = 0; app.applyFocus(); } else el.scrollTop += 64; }
          else el.scrollTop = Math.max(0, el.scrollTop - 64);
        } else {
          if (dir < 0 && app.ctx.focusIndex === 0) { app.ctx.focusIndex = -1; app.applyFocus(); }
          else app.moveFocus(dir);
        }
      });
      thread.scrollTop = thread.scrollHeight;
    },

    // ---------------- draft & edit ----------------
    draft(app, opts) {
      header(app, 'Draft');
      if (opts.loading) {
        UI.setScreen('<div class="center"><div class="spinner"></div><div class="sub">' + esc(opts.note || 'Drafting reply…') + '</div></div>');
        app.setSide('', null);
        return;
      }
      UI.setScreen(
        '<div class="pad">' +
        (app.draftError ? '<div class="errbox">' + esc(app.draftError) + '</div>' : '') +
        '<div class="draft-area" id="draftBox" contenteditable="true" data-ph="Tap to edit, or hold side to dictate">' + esc(app.draft) + '</div>' +
        '<div class="hint-sm">Hold side button to revise by voice.</div>' +
        '<div class="row-actions">' +
        '<button class="btn" id="bBack">‹</button>' +
        '<button class="btn ghost" id="bRedo">↻</button>' +
        '<button class="btn accent" id="bSend">Send</button>' +
        '</div></div>'
      );
      const box = document.getElementById('draftBox');
      box.addEventListener('input', () => { app.draft = box.innerText; });

      const back = () => app.go('conversation');
      const redo = () => app.regenDraft();
      const send = () => app.gotoConfirm(box.innerText);
      const bBack = document.getElementById('bBack'); app.addFocus(bBack, back); bBack.onclick = back;
      const bRedo = document.getElementById('bRedo'); app.addFocus(bRedo, redo); bRedo.onclick = redo;
      const bSend = document.getElementById('bSend'); app.addFocus(bSend, send); bSend.onclick = send;

      app.focusDefault(-1); // side = Send by default
      app.setSide('<b>side</b> ▸ Send', send);

      app.setLongPress(
        () => { if (Voice.dictationSupported()) { app._dict = Voice.startDictation(); } },
        async () => { if (!app._dict) return; app._dict.stop(); try { const t = await app._dict.promise; if (t) app.applyVoiceEdit(t); } catch (e) { /* ignore */ } app._dict = null; }
      );
    },

    // ---------------- voice note ----------------
    voice(app, opts) {
      header(app, 'Voice Note');
      const phase = opts.phase || 'idle';

      if (!Voice.recorderSupported()) {
        UI.setScreen('<div class="center"><div class="big-emoji">🚫</div><div class="lead">Voice notes unsupported</div><div class="sub">This firmware does not expose mic capture.</div><button class="btn ghost" id="bBack" style="margin-top:4vw">‹ Back</button></div>');
        const b = document.getElementById('bBack'); const back = () => app.go('conversation'); app.addFocus(b, back); b.onclick = back; app.focusDefault(0); app.setSide('<b>side</b> ▸ back', back);
        return;
      }

      if (phase === 'preview' && app.lastRecording) {
        const secs = Math.round(app.lastRecording.durationMs / 1000);
        UI.setScreen(
          '<div class="rec-wrap"><div class="big-emoji">🎧</div><div class="rec-timer">' + clockMs(app.lastRecording.durationMs) + '</div>' +
          '<div class="sub">' + secs + 's voice note ready</div>' +
          '<div class="row-actions" style="width:100%"><button class="btn" id="bPlay">▶</button><button class="btn ghost" id="bRe">✗</button><button class="btn accent" id="bSend">✓</button></div></div>'
        );
        const play = () => { try { const a = new Audio(URL.createObjectURL(app.lastRecording.blob)); a.play(); } catch (e) { /* ignore */ } };
        const re = () => { app.lastRecording = null; app.go('voice', { phase: 'idle' }); };
        const send = () => app.sendVoiceNote();
        const bPlay = document.getElementById('bPlay'); app.addFocus(bPlay, play); bPlay.onclick = play;
        const bRe = document.getElementById('bRe'); app.addFocus(bRe, re); bRe.onclick = re;
        const bSend = document.getElementById('bSend'); app.addFocus(bSend, send); bSend.onclick = send;
        app.focusDefault(2); app.setSide('<b>side</b> ▸ ✓ Send', send);
        return;
      }

      const recording = phase === 'recording';
      UI.setScreen(
        '<div class="rec-wrap">' +
        '<div class="rec-mic ' + (recording ? 'live' : '') + '">🎤</div>' +
        '<div class="rec-timer" id="recTimer">00:00</div>' +
        '<div class="level"><i id="recLevel"></i></div>' +
        '<div class="sub">' + (recording ? 'Recording… release side button to stop' : 'Hold the side button to record') + '</div>' +
        '<button class="btn ghost" id="bBack" style="margin-top:3vw">‹ Back</button>' +
        '</div>'
      );
      const back = () => app.go('conversation');
      const bBack = document.getElementById('bBack'); app.addFocus(bBack, back); bBack.onclick = back;
      app.focusDefault(0);
      app.setSide(recording ? 'recording…' : '<b>hold side</b> ▸ record', null);

      app.setLongPress(() => startRec(app), () => stopRec(app));
      if (recording) tickTimer(app);
    },

    // ---------------- confirm send ----------------
    confirm(app) {
      header(app, 'Send?');
      const ps = app.pendingSend || { text: '' };
      UI.setScreen(
        '<div class="pad"><div class="field"><label>To</label><div class="val">' + esc(app.chat ? app.chat.name : '') + '</div></div>' +
        '<div class="field"><label>Message</label><div class="val" style="min-height:64px;align-items:flex-start;padding-top:2vw">' + esc(ps.text) + '</div></div>' +
        '<div class="row-actions"><button class="btn ghost" id="bCancel">Cancel</button><button class="btn accent" id="bConfirm">Confirm</button></div></div>'
      );
      const cancel = () => app.go('draft', { loading: false });
      const confirm = () => app.confirmSend();
      const bCancel = document.getElementById('bCancel'); app.addFocus(bCancel, cancel); bCancel.onclick = cancel;
      const bConfirm = document.getElementById('bConfirm'); app.addFocus(bConfirm, confirm); bConfirm.onclick = confirm;
      app.focusDefault(1); // side = Confirm
      app.setSide('<b>side</b> ▸ Confirm', confirm);
    },

    // ---------------- sent ----------------
    sent(app, opts) {
      header(app, 'Sent');
      UI.setScreen('<div class="center"><div class="big-emoji">✓</div><div class="lead">Sent</div><div class="sub">' + esc(opts.status || 'delivered') + '</div><button class="btn ghost" id="bDone" style="margin-top:4vw">Done</button></div>');
      const done = () => app.go('conversation');
      const b = document.getElementById('bDone'); app.addFocus(b, done); b.onclick = done;
      app.focusDefault(0); app.setSide('<b>side</b> ▸ done', done);
    },

    // ---------------- error ----------------
    error(app, opts) {
      header(app, 'Error');
      UI.setScreen('<div class="center"><div class="big-emoji">⚠️</div><div class="sub">' + esc(opts.msg || 'Something went wrong.') + '</div>' +
        '<div class="row-actions" style="width:100%"><button class="btn" id="bBack">Back</button><button class="btn ghost" id="bSet">Settings</button></div></div>');
      const back = () => app.go(opts.back || 'inbox', opts.back === 'draft' ? { loading: false } : {});
      const bBack = document.getElementById('bBack'); app.addFocus(bBack, back); bBack.onclick = back;
      const bSet = document.getElementById('bSet'); const set = () => app.go('settings'); app.addFocus(bSet, set); bSet.onclick = set;
      app.focusDefault(0); app.setSide('<b>side</b> ▸ back', back);
    },
  };

  // ---- voice recording helpers (shared by the voice screen) ----
  async function startRec(app) {
    if (app._rec) return;
    const rec = new Voice.Recorder();
    app._rec = rec;
    app.go('voice', { phase: 'recording' });
    app._recStart = rec.start((lvl) => {
      const bar = document.getElementById('recLevel');
      if (bar) bar.style.width = Math.round(lvl * 100) + '%';
    }).catch((e) => { app._rec = null; app.go('error', { msg: e.message, back: 'conversation' }); });
  }
  async function stopRec(app) {
    const rec = app._rec;
    if (!rec) return;
    clearInterval(app._recTimer); app._recTimer = null;
    try { await app._recStart; } catch (e) { /* start failed already handled */ }
    const result = await rec.stop();
    app._rec = null;
    if (result && result.durationMs > 400) { app.lastRecording = result; app.go('voice', { phase: 'preview' }); }
    else app.go('voice', { phase: 'idle' });
  }
  function tickTimer(app) {
    clearInterval(app._recTimer);
    app._recTimer = setInterval(() => {
      const t = document.getElementById('recTimer');
      if (t && app._rec) t.textContent = clockMs(app._rec.elapsedMs);
    }, 200);
  }

  window.Screens = Screens;
})();
