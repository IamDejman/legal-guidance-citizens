import { STRINGS } from './strings.js';

// The language picked on the chat page, else the device's language, else English.
function chosen() {
  let saved = null;
  try {
    saved = localStorage.getItem('lang-1');
  } catch {
    // Storage can be blocked. The device's language is used.
  }
  const codes = [saved, ...(navigator.languages ?? []).map((tag) => tag.split('-')[0].toLowerCase())];
  return codes.find((code) => code && Object.hasOwn(STRINGS, code)) ?? 'en';
}

// Says only what this server does: who writes replies when AI is on, what is kept when chats are saved, and who
// carries messages when WhatsApp is on.
function show({ ai, kept, signIn, whatsapp }) {
  const code = ai ? chosen() : 'en';
  const t = STRINGS[code];
  document.documentElement.lang = code;
  document.title = t.privacy;
  document.getElementById('home').textContent = t.title;
  document.getElementById('heading').textContent = t.privacy;
  const lines = [ai && t.privacyAi, kept && `${t.kept} ${t.privacyStored}`, signIn && t.privacyAccount, whatsapp && t.privacyWhatsApp, !ai && !kept && 'This service does not save what you type.'].filter(Boolean);
  const body = document.getElementById('body');
  body.replaceChildren(...lines.map((line) => Object.assign(document.createElement('p'), { textContent: line })));
  if (signIn) account(body, t);
}

// Someone signed in sees their address, and can delete the account with its chats.
async function account(body, t) {
  const who = await fetch('/api/me').then((res) => (res.ok ? res.json() : {})).catch(() => ({}));
  if (typeof who.email !== 'string') return;
  const line = Object.assign(document.createElement('p'), { textContent: `${who.email} ` });
  const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: t.deleteAccount });
  remove.addEventListener('click', async () => {
    if (!confirm(`${t.deleteAccount}?`)) return;
    remove.disabled = true;
    const res = await fetch('/api/me', { method: 'DELETE' }).catch(() => null);
    if (res?.ok) line.textContent = t.deleted;
    else remove.disabled = false;
  });
  line.append(remove);
  body.append(line);
}

fetch('/api/config')
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
  .then((config) => show({ ai: config.ai === true, kept: config.kept === true, signIn: Array.isArray(config.signIn) && config.signIn.length > 0, whatsapp: config.whatsapp === true }))
  .catch(() => show({ ai: true, kept: true, signIn: false, whatsapp: true }));
