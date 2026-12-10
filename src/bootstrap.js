import { localize, languageInfo } from './core/shell.mjs';
import { companionCopy } from './companion/copy.mjs';
import { companionLine } from './companion/lines.mjs';
import { bootIntroDelay } from './core/boot-timing.mjs';
import { version } from '../package.json';
import { activeRecovery, workspaceKey } from './core/profile-scope.mjs';

const root = document.getElementById('root');
const splash = document.getElementById('startup');
const form = document.getElementById('startup-checkin');
const status = document.getElementById('boot-status');
const retry = document.getElementById('boot-retry');
const motion = document.getElementById('skip-motion');
const enter = document.getElementById('boot-continue');
const skip = document.getElementById('boot-skip');
const phone = location.pathname.replace(/\/$/, '') === '/phone' || location.pathname.replace(/\/$/, '') === '/phone/companion';
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
let storedSettings;
try {
  storedSettings = JSON.parse(localStorage.getItem(workspaceKey(activeRecovery?.id)))?.settings;
} catch { /* A damaged setting should never block startup. */ }

const savedReduced = storedSettings?.reducedMotion === true;
const language = languageInfo(storedSettings?.language).id;
const t = label => localize(language, label);
document.documentElement.lang = language;
for (const element of splash.querySelectorAll('[data-boot-label], #startup-heading, .startup-intro, .mood-text > *, .breath-note, #boot-continue, #boot-skip, #boot-retry')) {
  element.textContent = t(element.textContent.trim());
}
for (const credit of splash.querySelectorAll('.boot-byline, .startup-credit')) {
  const phrase = t('Founded by Hansraj Tiwari');
  const name = 'Hansraj Tiwari';
  const index = phrase.indexOf(name);
  const strong = document.createElement('strong');
  strong.textContent = name;
  credit.replaceChildren();
  if (index < 0) credit.textContent = phrase;
  else credit.append(phrase.slice(0, index), strong, phrase.slice(index + name.length));
}

let paused = phone || savedReduced;
let mount;
let entered = false;
form.reset();
if (phone) {
  splash.classList.add('boot-phone');
  splash.classList.remove('boot-loading');
  splash.removeAttribute('aria-labelledby');
  splash.setAttribute('aria-label', 'Opening phone companion');
} else {
  const prelude = document.getElementById('boot-prelude');
  const content = splash.querySelector('.startup-content');
  const duration = bootIntroDelay(savedReduced || systemMotion.matches);
  document.title = 'StillVoice Workspace ' + version;
  for (const label of splash.querySelectorAll('[data-app-version]')) label.textContent = 'v' + version;
  splash.style.setProperty('--boot-duration', duration + 'ms');
  content.addEventListener('animationend', event => {
    if (event.target === content && event.animationName === 'checkin-arrive') splash.classList.remove('checkin-entering');
  });
  function reveal(moveFocus = false) {
    if (!paused && !systemMotion.matches) splash.classList.add('checkin-entering');
    splash.classList.remove('boot-loading');
    splash.removeAttribute('aria-label');
    splash.setAttribute('aria-labelledby', 'startup-heading');
    if (moveFocus || prelude.contains(document.activeElement)) {
      const heading = document.getElementById('startup-heading');
      heading.tabIndex = -1;
      heading.focus();
    }
  }
  const delay = setTimeout(reveal, duration);
  document.getElementById('boot-reveal').addEventListener('click', () => {
    clearTimeout(delay);
    reveal(true);
  });
}

function updateMotion() {
  const stopped = paused || systemMotion.matches;
  splash.classList.toggle('motion-stopped', stopped);
  if (stopped) splash.classList.remove('checkin-entering');
  motion.hidden = systemMotion.matches || phone;
  motion.textContent = t(paused ? 'Resume animation' : 'Pause animation');
}

updateMotion();
motion.addEventListener('click', () => {
  paused = !paused;
  updateMotion();
});
systemMotion.addEventListener('change', updateMotion);
retry.addEventListener('click', () => location.reload());
window.addEventListener('pageshow', event => {
  if (event.persisted && !phone) location.reload();
});

function ready() {
  const restoreFocus = !phone && splash.contains(document.activeElement);
  splash.inert = true;
  root.inert = false;
  systemMotion.removeEventListener('change', updateMotion);
  if (restoreFocus) root.querySelector('.taskbar button')?.focus();
  if (phone || systemMotion.matches || paused || splash.dataset.mood === 'tired') {
    splash.remove();
    return;
  }
  splash.classList.add('ready');
  setTimeout(() => splash.remove(), 220);
}

function open(mood = '') {
  if (!mount || entered) return;
  entered = true;
  enter.disabled = true;
  skip.disabled = true;
  mount(ready, mood);
}

function selectedMood() {
  return form.elements.mood.value;
}

form.addEventListener('change', () => {
  const mood = selectedMood();
  splash.dataset.mood = mood;
  enter.disabled = !mount || !mood;
});
form.addEventListener('submit', event => {
  event.preventDefault();
  if (selectedMood()) open(selectedMood());
});
skip.addEventListener('click', () => open());

function showReturningCompanion() {
  const ask = globalThis.stillvoiceDesktop?.companion;
  if (typeof ask !== 'function' || phone) return;
  void ask('status').then(status => {
    if (!status || status.needsChoice || status.off || status.form === 'later' || !status.name) return;
    for (const change of splash.querySelectorAll('[data-companion-change]')) {
      change.textContent = companionCopy(language, 'Change companion');
      change.hidden = false;
      change.addEventListener('click', () => sessionStorage.setItem('stillvoice.companion.change', '1'), { once: true });
    }
    if (status.muted || status.quiet) return;
    void ask('greet').then(result => {
      if (!result?.speak || !result.line) return;
      const sentence = companionLine(language, status.form, result.line);
      for (const greeting of splash.querySelectorAll('[data-companion-greeting]')) {
        const strong = document.createElement('strong');
        strong.textContent = status.name;
        greeting.replaceChildren(strong, document.createTextNode(' ' + sentence));
        greeting.hidden = false;
        setTimeout(() => { greeting.hidden = true; }, 2000);
      }
    }).catch(() => {});
  }).catch(() => {});
}
showReturningCompanion();

const recovery = setTimeout(() => {
  status.textContent = t('Take your time. StillVoice is still opening.');
  retry.hidden = false;
}, 20_000);

import('./main.jsx').then(module => {
  clearTimeout(recovery);
  mount = module.mount;
  retry.hidden = true;
  status.textContent = '';
  if (phone) open();
  else {
    enter.disabled = !selectedMood();
    skip.disabled = false;
  }
}).catch(() => {
  clearTimeout(recovery);
  status.textContent = t('StillVoice could not open.');
  retry.hidden = false;
});
