/* Small DOM + formatting helpers and the persistent chrome (header dot / title,
 * demo badge, footer hint bar). */
(function () {
  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Build a single element from an HTML string.
  function node(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function screenEl() { return $('screen'); }
  function setScreen(html) { screenEl().innerHTML = html; screenEl().scrollTop = 0; }

  function setHeaderTitle(t) { $('hdrTitle').textContent = t; }
  function setStatus(state) { // 'green' | 'orange' | 'red'
    const map = { green: 'ok', orange: 'warn', red: 'err' };
    $('statusDot').className = 'dot ' + (map[state] || 'err');
  }
  function setDemo(on) { $('demoBadge').style.display = on ? '' : 'none'; }
  function setHint(html) { $('hint').innerHTML = html; }

  function relTime(ts) {
    if (!ts) return '';
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    if (s < 7 * 86400) return Math.round(s / 86400) + 'd';
    return new Date(ts).toLocaleDateString();
  }

  function clockMs(ms) {
    const total = Math.floor(ms / 1000);
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return m + ':' + s;
  }

  function initials(name) {
    const p = (name || '?').trim().split(/\s+/);
    return ((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase() || '#';
  }

  window.UI = { $, esc, node, screenEl, setScreen, setHeaderTitle, setStatus, setDemo, setHint, relTime, clockMs, initials };
})();
