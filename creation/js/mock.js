/* Demo-mode seed data. Used ONLY when no bridge is configured, behind a clear
 * "Demo Mode" banner. We never fall back to this when a configured bridge fails
 * — that surfaces the real error instead. */
(function () {
  const now = Date.now();
  const min = 60 * 1000;

  const chats = [
    { id: 'demo-ana@s', name: 'Ana', preview: 'see you at 8 then 🙂', timestamp: now - 3 * min, unread: 2, lastIsVoice: false },
    { id: 'demo-mom@s', name: 'Mom', preview: '🎤 call me when you land, te quiero', timestamp: now - 40 * min, unread: 0, lastIsVoice: true },
    { id: 'demo-team@g', name: 'Team Standup', preview: 'Diego: pushed the fix', timestamp: now - 2 * 60 * min, unread: 5, lastIsVoice: false },
    { id: 'demo-leo@s', name: 'Leo', preview: 'haha no way', timestamp: now - 26 * 60 * min, unread: 0, lastIsVoice: false },
  ];

  const messages = {
    'demo-ana@s': [
      { id: 'a1', sender: 'them', text: 'hey! still on for dinner tonight?', timestamp: now - 30 * min, type: 'text' },
      { id: 'a2', sender: 'me', text: 'yes! what time works', timestamp: now - 20 * min, type: 'text', status: 'read' },
      { id: 'a3', sender: 'them', text: 'maybe 8? that new ramen place', timestamp: now - 10 * min, type: 'text' },
      { id: 'a4', sender: 'them', text: 'see you at 8 then 🙂', timestamp: now - 3 * min, type: 'text' },
    ],
    'demo-mom@s': [
      { id: 'm1', sender: 'them', text: '', timestamp: now - 45 * min, type: 'voice', voiceSeconds: 12, transcription: "Hi mijo, did you get on the flight okay? Let me know." },
      { id: 'm2', sender: 'me', text: 'just boarded, all good ❤️', timestamp: now - 43 * min, type: 'text', status: 'delivered' },
      { id: 'm3', sender: 'them', text: '', timestamp: now - 40 * min, type: 'voice', voiceSeconds: 7, transcription: 'Call me when you land, te quiero.' },
    ],
    'demo-team@g': [
      { id: 't1', sender: 'them', text: 'Diego: standup in 5', timestamp: now - 3 * 60 * min, type: 'text' },
      { id: 't2', sender: 'me', text: 'omw', timestamp: now - 2.6 * 60 * min, type: 'text', status: 'read' },
      { id: 't3', sender: 'them', text: 'Diego: pushed the fix', timestamp: now - 2 * 60 * min, type: 'text' },
    ],
    'demo-leo@s': [
      { id: 'l1', sender: 'me', text: 'you will not believe what just happened', timestamp: now - 27 * 60 * min, type: 'text', status: 'read' },
      { id: 'l2', sender: 'them', text: 'haha no way', timestamp: now - 26 * 60 * min, type: 'text' },
    ],
  };

  window.MOCK = {
    getChats: () => chats.map((c) => ({ ...c })),
    getMessages: (id) => (messages[id] || []).map((m) => ({ ...m })),
    addMessage: (id, msg) => { (messages[id] = messages[id] || []).push(msg); },
  };
})();
