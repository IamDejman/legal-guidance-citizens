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

// Says only what this server does: who writes replies when AI is on, and what is kept when chats are saved.
function show({ ai, kept }) {
  const code = ai ? chosen() : 'en';
  const t = STRINGS[code];
  document.documentElement.lang = code;
  document.title = t.privacy;
  document.getElementById('home').textContent = t.title;
  document.getElementById('heading').textContent = t.privacy;
  const lines = [ai && t.privacyAi, kept && `${t.kept} ${t.privacyStored}`, !ai && !kept && 'This service does not save what you type.'].filter(Boolean);
  document.getElementById('body').replaceChildren(...lines.map((line) => Object.assign(document.createElement('p'), { textContent: line })));
}

fetch('/api/config')
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
  .then((config) => show({ ai: config.ai === true, kept: config.kept === true }))
  .catch(() => show({ ai: true, kept: true }));
