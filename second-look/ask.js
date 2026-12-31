// Ask anything: Google's Gemini with your own free key, told everything the brain found out about your games.
import * as store from './store.js';
import { esc } from './train.js';
import { mood } from './board.js';
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const MODELS = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite']; // shortcut: update if Google renames them all
const key = () => store.get('key', null) ?? store.old('aiKey');
export const hasKey = () => !!key();

async function gemini(system, chat) {
  let last = '';
  for (const m of MODELS) {
    const r = await fetch(`${API}/${m}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key() },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: chat.map(x => ({ role: x.r, parts: [{ text: x.t }] })) }) }).catch(() => null);
    if (!r) throw new Error('I can’t reach Google. Check your internet.');
    const j = await r.json().catch(() => ({}));
    if (r.ok) { const t = (j.candidates?.[0]?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? '').join('').trim(); if (t) return t; continue; }
    last = j.error?.message ?? `error ${r.status}`;
    if (![404, 429, 503].includes(r.status)) break; // renamed, used up or busy: try the next model
  }
  throw new Error(`Google’s AI didn’t answer. ${last}`);
}

export function askView(view, facts) {
  const draw = () => {
    const chat = store.get('chat', []);
    view.innerHTML = `<section class="ask"><h1>Ask me about your chess</h1>${!key() ? `<div class="sheet"><p>This part uses Google’s AI. It’s free, but you need your own key. No card needed.</p>
      <ol><li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> and sign in.</li><li>Press Create API key and copy it.</li><li>Paste it here. It stays on this device.</li></ol>
      <form class="row"><input name="t" aria-label="Google AI key" placeholder="Paste your key" autocomplete="off" required><button class="go">Save</button></form></div>`
      : `<div class="log">${chat.map(m => `<p class="${m.r}">${esc(m.t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[-*] /gm, '• ').replace(/\n/g, '<br>')}</p>`).join('') || '<p class="model">I know your last games, what you give away and which openings work for you. Your question and those facts go to Google to get an answer.</p>'}</div>
      <div class="chips">${['Why do I keep losing?', 'What should I do this week?', 'Which openings should I play?'].map(q => `<button>${q}</button>`).join('')}</div>
      <form class="row"><input name="t" aria-label="Your question" placeholder="Ask anything" autocomplete="off" maxlength="600" required><button class="go">Ask</button></form>`}</section>`;
    view.querySelector('form').onsubmit = e => { e.preventDefault(); const t = e.target.t.value.trim(); if (!key()) { store.set('key', t); draw(); } else send(t); };
    view.querySelector('.chips')?.addEventListener('click', e => { if (e.target.tagName === 'BUTTON') send(e.target.textContent); });
  };
  const send = async t => {
    const chat = [...store.get('chat', []), { r: 'user', t }]; store.set('chat', chat); draw();
    const log = view.querySelector('.log'); log.insertAdjacentHTML('beforeend', '<p class="model">Thinking…</p>'); log.lastChild.scrollIntoView({ block: 'end' }); mood('shut');
    try {
      const a = await gemini(`You are the coach in Second Look, a free chess trainer. You coach one beginner. Answer in 2 to 5 short sentences in very simple English; use "- " lines only for a plan. Be honest and kind.
Only use facts below for claims about their games. Never invent moves or variations. The trainer has: Today (their session), Play (bot with a coach), Games (their real games reviewed move by move).\n\n${facts()}`, chat.slice(-12));
      store.set('chat', [...chat, { r: 'model', t: a }].slice(-40));
    } catch (e) { store.set('chat', [...chat, { r: 'model', t: e.message }].slice(-40)); }
    mood(''); if (view.querySelector('.ask')) { draw(); view.querySelector('.log')?.lastElementChild?.scrollIntoView({ block: 'end' }); }
  };
  draw();
}
