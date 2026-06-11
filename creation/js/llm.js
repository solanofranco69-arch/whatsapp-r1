/* On-device LLM access via PluginMessageHandler.
 *
 * LEGITIMATE uses only: draft a reply from REAL context, summarize a thread,
 * and revise a draft from a spoken instruction. The LLM is never asked to
 * "fetch" or "send" WhatsApp messages — that all goes through the bridge.
 *
 * The plugin doesn't echo a request id, so we resolve pending requests FIFO as
 * responses arrive on window.onPluginMessage. */
(function () {
  const pending = [];
  const haveHandler = () =>
    typeof window !== 'undefined' && window.PluginMessageHandler &&
    typeof window.PluginMessageHandler.postMessage === 'function';

  // Single dispatcher for plugin replies. (Voice STT uses its own handler.)
  const prevHandler = (typeof window !== 'undefined' && window.onPluginMessage) || null;
  if (typeof window !== 'undefined') {
    window.onPluginMessage = function (payload) {
      let data = payload;
      if (typeof payload === 'string') { try { data = JSON.parse(payload); } catch (e) { data = { data: payload }; } }
      const text = (data && (data.data ?? data.message ?? data.text ?? data.response)) || '';
      const req = pending.shift();
      if (req) { clearTimeout(req.timer); req.resolve(String(text).trim()); }
      if (prevHandler) { try { prevHandler(payload); } catch (e) { /* ignore */ } }
    };
  }

  function ask(message, { timeout = 30000 } = {}) {
    if (!haveHandler()) return Promise.reject(new Error('LLM unavailable on this device'));
    return new Promise((resolve, reject) => {
      const req = { resolve, reject };
      req.timer = setTimeout(() => {
        const i = pending.indexOf(req);
        if (i >= 0) pending.splice(i, 1);
        reject(new Error('LLM timed out'));
      }, timeout);
      pending.push(req);
      try {
        window.PluginMessageHandler.postMessage(JSON.stringify({ message, useLLM: true }));
      } catch (e) {
        clearTimeout(req.timer);
        const i = pending.indexOf(req); if (i >= 0) pending.splice(i, 1);
        reject(e);
      }
    });
  }

  function renderThread(messages) {
    return (messages || [])
      .map((m) => `${m.sender === 'me' ? 'Me' : 'Them'}: ${m.transcription || m.text || (m.type === 'voice' ? '(voice note)' : '')}`)
      .join('\n');
  }

  async function draftReply(messages, styleNotes) {
    const thread = renderThread(messages.slice(-15));
    const style = styleNotes ? `\nMy texting style notes: ${styleNotes}` : '';
    const prompt =
      `You are drafting MY next WhatsApp reply in this conversation. ` +
      `Write only the message text I should send — no quotes, no preamble, no options. ` +
      `Write the reply in the same language the conversation is in (Spanish if the ` +
      `conversation is in Spanish, English if in English). ` +
      `Keep it short and natural, matching how I text.${style}\n\n` +
      `Conversation so far:\n${thread}\n\nMy reply:`;
    return ask(prompt);
  }

  async function summarize(messages) {
    const thread = renderThread(messages);
    return ask(`Summarize this WhatsApp conversation in 1-2 short sentences:\n\n${thread}`);
  }

  async function reviseDraft(currentDraft, spokenInstruction) {
    const prompt =
      `Here is a draft WhatsApp message:\n"${currentDraft}"\n\n` +
      `I just said: "${spokenInstruction}"\n\n` +
      `If that was an instruction to change the draft, apply it. If it was a full ` +
      `replacement message, use it as the new message. Keep the message in the same ` +
      `language as the current draft (Spanish stays Spanish, English stays English) ` +
      `unless my speech was itself a replacement message in another language. ` +
      `Reply with ONLY the final message text — no quotes, no explanation.`;
    return ask(prompt);
  }

  window.LLM = { available: haveHandler, draftReply, summarize, reviseDraft, ask };
})();
