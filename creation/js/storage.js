/* creationStorage with localStorage fallback.
 *
 * Rabbit creations expose window.creationStorage.plain with async
 * getItem/setItem/removeItem (base64-encoded values). We wrap it and fall back
 * to localStorage in a normal browser so the app is testable off-device.
 * All methods are async. */
(function () {
  const NS = 'wa_r1:';
  const plain = (typeof window !== 'undefined' && window.creationStorage && window.creationStorage.plain) || null;

  const b64encode = (s) => { try { return btoa(unescape(encodeURIComponent(s))); } catch { return btoa(s); } };
  const b64decode = (s) => { try { return decodeURIComponent(escape(atob(s))); } catch { return atob(s); } };

  async function setItem(key, value) {
    const raw = JSON.stringify(value);
    if (plain) {
      try { await plain.setItem(NS + key, b64encode(raw)); return; } catch (e) { /* fall through */ }
    }
    try { localStorage.setItem(NS + key, raw); } catch (e) { /* storage full / blocked */ }
  }

  async function getItem(key, fallback = null) {
    if (plain) {
      try {
        const v = await plain.getItem(NS + key);
        if (v != null) return JSON.parse(b64decode(v));
      } catch (e) { /* fall through to localStorage */ }
    }
    try {
      const v = localStorage.getItem(NS + key);
      return v == null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }

  async function removeItem(key) {
    if (plain) { try { await plain.removeItem(NS + key); } catch (e) { /* ignore */ } }
    try { localStorage.removeItem(NS + key); } catch (e) { /* ignore */ }
  }

  window.creationStore = { setItem, getItem, removeItem };
})();
