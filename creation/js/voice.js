/* Voice capture for the R1.
 *
 * Two distinct things:
 *  1) Recorder  — captures REAL audio (getUserMedia + MediaRecorder) for a
 *     WhatsApp voice note. If the webview can't capture mic audio, isSupported()
 *     is false and the Voice Note feature is hidden (we never fake it).
 *  2) Dictation — uses the R1 speech-to-text (CreationVoiceHandler) to turn a
 *     spoken instruction into text for the Draft screen's voice-edit.
 *
 * CreationVoiceHandler / 'sttEnded' are R1 platform hooks — verify names on your
 * firmware; everything is feature-detected and degrades cleanly. */
(function () {
  // ---------- Recorder (real audio for voice notes) ----------
  function recorderSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  }

  class Recorder {
    constructor() { this.media = null; this.rec = null; this.chunks = []; this.startedAt = 0; this._ac = null; this._level = 0; }

    async start(onLevel) {
      if (!recorderSupported()) throw new Error('Voice capture unsupported on this firmware');
      this.media = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.chunks = [];
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
      this.rec = new MediaRecorder(this.media, mime ? { mimeType: mime } : undefined);
      this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
      this.rec.start(100);
      this.startedAt = Date.now();

      // Live level metering for the recording indicator.
      try {
        this._ac = new (window.AudioContext || window.webkitAudioContext)();
        const src = this._ac.createMediaStreamSource(this.media);
        const analyser = this._ac.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const loop = () => {
          if (!this.rec || this.rec.state === 'inactive') return;
          analyser.getByteFrequencyData(buf);
          let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i];
          this._level = Math.min(1, sum / buf.length / 128);
          if (onLevel) onLevel(this._level);
          requestAnimationFrame(loop);
        };
        loop();
      } catch (e) { /* metering optional */ }
    }

    get elapsedMs() { return this.startedAt ? Date.now() - this.startedAt : 0; }

    stop() {
      return new Promise((resolve) => {
        if (!this.rec) return resolve(null);
        const durationMs = this.elapsedMs;
        this.rec.onstop = () => {
          const blob = new Blob(this.chunks, { type: this.rec.mimeType || 'audio/webm' });
          this._cleanup();
          resolve({ blob, durationMs });
        };
        try { this.rec.stop(); } catch (e) { this._cleanup(); resolve(null); }
      });
    }

    cancel() { try { this.rec && this.rec.stop(); } catch (e) { /* ignore */ } this._cleanup(); }

    _cleanup() {
      try { this.media && this.media.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
      try { this._ac && this._ac.close(); } catch (e) { /* ignore */ }
      this.media = null; this.rec = null; this._ac = null;
    }
  }

  // ---------- Dictation (R1 STT for voice-edit) ----------
  function dictationSupported() {
    return !!(window.CreationVoiceHandler || window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  // Resolves with a transcript string. Call stop() (e.g. on long-press release).
  function startDictation() {
    let resolveFn, rejectFn, settled = false;
    const promise = new Promise((res, rej) => { resolveFn = res; rejectFn = rej; });

    const finish = (text) => { if (settled) return; settled = true; cleanup(); resolveFn((text || '').trim()); };
    const fail = (err) => { if (settled) return; settled = true; cleanup(); rejectFn(err); };

    function onSttEnded(e) { finish((e && e.detail && (e.detail.transcript || e.detail.text)) || ''); }
    function cleanup() {
      window.removeEventListener('sttEnded', onSttEnded);
      try { window.CreationVoiceHandler && window.CreationVoiceHandler.stopListening && window.CreationVoiceHandler.stopListening(); } catch (e) { /* ignore */ }
      if (recognition) { try { recognition.stop(); } catch (e) { /* ignore */ } }
    }

    let recognition = null;

    if (window.CreationVoiceHandler && window.CreationVoiceHandler.startListening) {
      window.addEventListener('sttEnded', onSttEnded);
      try { window.CreationVoiceHandler.startListening(); } catch (e) { fail(e); }
    } else if (window.SpeechRecognition || window.webkitSpeechRecognition) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognition = new SR();
      recognition.lang = 'en-US';
      recognition.interimResults = false;
      recognition.onresult = (ev) => finish(ev.results[0] && ev.results[0][0] && ev.results[0][0].transcript);
      recognition.onerror = (ev) => fail(new Error('dictation error: ' + (ev.error || 'unknown')));
      recognition.onend = () => finish('');
      try { recognition.start(); } catch (e) { fail(e); }
    } else {
      fail(new Error('Dictation unsupported on this firmware'));
    }

    return { promise, stop: () => cleanup() };
  }

  window.Voice = { recorderSupported, Recorder, dictationSupported, startDictation };
})();
