/* =====================================================================
   Civics Quest — a gamified civics study game
   Content adapted from Civics360 (Florida middle-school civics, SS.7.CG)
   ===================================================================== */
'use strict';

/* ---------------- tiny helpers ---------------- */
const $  = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(kid));
  }
  return node;
}
const shuffle = arr => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/* ---------------- persistent state ---------------- */
const SAVE_KEY = 'civics-quest-v1';
const defaultState = () => ({
  xp: 0, totalCorrect: 0, totalAnswered: 0, speedCorrect: 0,
  streakDays: 0, bestStreak: 0, lastActive: '',
  mastery: {},              // benchmark -> { streak, done, last, hits, miss }
  notes: {},                // topicId -> note text
  cardBoxes: {},            // flashcard Leitner: cardId -> { box, due }
  knownCards: [],           // flashcard ids marked "got it"
  flashGot: 0, matchBest: null,
  ach: [],                  // achievement ids
  sound: true,
  theme: 'light',
  nickname: '',
  onboarded: false,         // placement quiz done
  mascot: { name: 'Sam', hat: 'none' },
  dayLog: {},               // 'YYYY-MM-DD' -> true, for the streak calendar
  streakFreezes: 0, lastFreezeGrant: 0,
  doubleXpNext: false, chestsOpened: 0, spotChecks: 0, chatSeconds: 0,
  blitzBest: 0, weekHistory: {},
  bestQuizPct: 0, eocBestPct: 0, dailyDone: '',
  unitsVisited: [], dailyXP: 0, dailyDate: ''
});
let S = defaultState();
try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
  if (saved) S = Object.assign(defaultState(), saved);
} catch { /* fresh start */ }

function save() { try {
  const email = currentEmail();
  if (email) {
    const db = accountsDB();
    if (db[email]) { db[email].state = S; writeAccounts(db); return; }
  }
  localStorage.setItem(SAVE_KEY, JSON.stringify(S));
} catch {} }

/* ---------------- levels & titles ---------------- */
const TITLES = [
  ['New Citizen', '🥚'], ['Town Hall Visitor', '🏛️'], ['Petitioner', '🖋️'],
  ['Debater', '💬'], ['Juror', '⚖️'], ['Council Member', '🏛️'],
  ['Mayor', '🏙️'], ['State Senator', '🌴'], ['Governor', '⭐'],
  ['Congress Member', '🇺🇸'], ['Supreme Justice', '⚖️'], ['President', '🎖️'],
  ['Founding Legend', '🦅'], ['Civics Champion', '🏆'], ['Constitution Master', '👑']
];
function levelInfo() {
  // each level costs 150 + 25*level XP; clamp to last title
  let lvl = 1, need = 0, rem = S.xp;
  while (lvl < TITLES.length) {
    const cost = 150 + 25 * (lvl - 1);
    if (rem < cost) { need = cost; break; }
    rem -= cost; lvl++;
  }
  const title = TITLES[Math.min(lvl - 1, TITLES.length - 1)];
  const into = lvl < TITLES.length ? rem : 1;
  const pct = lvl < TITLES.length ? Math.round(rem / need * 100) : 100;
  return { lvl, title, pct, into, need };
}

/* ---------------- achievements ---------------- */
const ACHIEVEMENTS = {
  first_correct:  { emoji: '🎂', name: 'First Steps',      desc: 'Answer your first question correctly' },
  streak5:        { emoji: '🔥', name: 'On Fire',          desc: 'Get a 5-question streak in a quiz' },
  perfect:        { emoji: '💯', name: 'Perfectionist',    desc: 'Finish a quiz with zero misses' },
  match_flawless: { emoji: '🧩', name: 'Puzzle Pro',       desc: 'Match all pairs in the Match game with no wrong clicks' },
  cards20:        { emoji: '🃏', name: 'Card Shark',        desc: 'Master 20 flashcards' },
  speed10:        { emoji: '⚡', name: 'Speed Demon',       desc: '10 fast (< 6s) correct answers' },
  boss10:         { emoji: '🛡️', name: 'Boss Slayer',      desc: 'Master 10 benchmarks in Boss Battle' },
  boss40:         { emoji: '👑', name: 'Constitution Conqueror', desc: 'Master all 40 benchmarks' },
  days3:          { emoji: '📅', name: 'Regular',           desc: 'Study 3 days in a row' },
  days7:          { emoji: '🗓️', name: 'Dedicated',        desc: 'Study 7 days in a row' },
  centurion:      { emoji: '🎯', name: 'Centurion',        desc: '100 total correct answers' },
  explorer:       { emoji: '🗺️', name: 'Explorer',         desc: 'Browse every unit in Topics' },
  eoc80:          { emoji: '🥇', name: 'EOC Ready',         desc: 'Score 80%+ on an official EOC set' },
  level5:         { emoji: '🌟', name: 'Rising Star',       desc: 'Reach level 5' },
  buddy1:         { emoji: '🤝', name: 'Wingman',           desc: 'Match with a StudyMegl study buddy' },
  night_owl:      { emoji: '🌙', name: 'Night Owl',          desc: 'Study after 9 PM', hidden: true },
  chatterbox:     { emoji: '🗣️', name: 'Debate Club',        desc: 'Spend 10 minutes chatting with a study buddy', hidden: true },
  double_trouble: { emoji: '🎪', name: 'Glutton for Punishment', desc: 'Miss the same question twice in one quiz', hidden: true },
  chest_lord:     { emoji: '🎁', name: 'Loot Collector',     desc: 'Open 5 reward chests', hidden: true },
  goldbadge:      { emoji: '🥇', name: 'Constitutional Gold', desc: 'Keep a 14-day streak alive', hidden: true },
  blitzer:        { emoji: '⚡', name: 'Sprinter',            desc: 'Finish a 60-second Blitz round', hidden: true },
  spotmaster:     { emoji: '🕰️', name: 'Timekeeper',         desc: 'Pass 5 mastery spot checks', hidden: true },
  birdwatcher:    { emoji: '🦅', name: 'Bird Watcher',       desc: 'Give your eagle a name', hidden: true }
};

function unlock(id) {
  if (S.ach.includes(id)) return;
  S.ach.push(id);
  save();
  const a = ACHIEVEMENTS[id];
  if (!a) return;
  toast(a.emoji, `Achievement unlocked: ${a.name}!`, a.desc, true);
  confettiBurst(120);
  beep('achieve');
}

function checkAchievements() {
  if (S.totalCorrect >= 1) unlock('first_correct');
  if (S.speedCorrect >= 10) unlock('speed10');
  if (S.totalCorrect >= 100) unlock('centurion');
  if (S.flashGot >= 20) unlock('cards20');
  if (S.streakDays >= 3) unlock('days3');
  if (S.streakDays >= 7) unlock('days7');
  if (S.unitsVisited && S.unitsVisited.length >= DATA.study.length) unlock('explorer');
  if (levelInfo().lvl >= 5) unlock('level5');
  const done = Object.values(S.mastery).filter(m => m.done).length;
  if (done >= 10) unlock('boss10');
  if (done >= Object.keys(DATA.practice).length) unlock('boss40');
  if (S.eocBestPct >= 80) unlock('eoc80');
  const hr = new Date().getHours();
  if (hr >= 21 || hr < 5) unlock('night_owl');
  if ((S.spotChecks || 0) >= 5) unlock('spotmaster');
}

/* ---------------- daily streak ---------------- */
function touchDailyStreak() {
  const today = new Date().toDateString();
  if (S.lastActive === today) return;
  const yesterday = new Date(Date.now() - 864e5).toDateString();
  if (S.lastActive !== yesterday) {
    const gapDays = S.lastActive ? Math.round((Date.now() - new Date(S.lastActive).getTime()) / 864e5) : 99;
    if ((S.streakFreezes || 0) > 0 && gapDays === 2) {
      S.streakFreezes--;
      toast('🧊', 'Streak freeze used!', 'Your streak survived a missed day.');
    } else {
      S.streakDays = 1;
    }
  } else {
    S.streakDays++;
  }
  S.bestStreak = Math.max(S.bestStreak || 0, S.streakDays);
  S.lastActive = today;
  S.dayLog = S.dayLog || {};
  S.dayLog[new Date().toISOString().slice(0, 10)] = true;
  if (S.streakDays > 1) toast('🔥', `${S.streakDays}-day streak!`, 'Come back tomorrow to keep it going.');
  // escalating rewards, all earned by showing up and studying
  if (S.streakDays > 0 && S.streakDays % 5 === 0) {
    S.streakFreezes = (S.streakFreezes || 0) + 1;
    toast('🧊', 'Streak freeze earned!', 'A missed day won\'t break your streak once.');
  }
  if (S.streakDays >= 7 && !(S.cosmetics && S.cosmetics.santa)) {
    S.cosmetics = Object.assign({ santa: true }, S.cosmetics);
    toast('🎅', '7-day streak!', 'You unlocked the SANTA hat for your eagle!');
  }
  if (S.streakDays >= 14) unlock('goldbadge');
  if ((S.streakDays >= 3) && !(S.mascot && S.mascot.hat !== 'none')) {
    if (!S.mascot) S.mascot = defaultState().mascot;
  }
  save();
}

/* ---------------- XP ---------------- */
function addXP(amount, reason) {
  if (!amount) return;
  if (S.doubleXpNext) {
    amount *= 2;
    S.doubleXpNext = false;
    toast('⚡', 'Double XP spent!', 'That quiz paid out double.');
  }
  if (xmasActive()) {
    amount *= 2; // 🎄 season bonus
    if (!xmasToastDone) { xmasToastDone = true; toast('🎄', 'Christmas double XP!', 'Every reward pays double through the holidays.'); }
  }
  const before = levelInfo().lvl;
  S.xp += amount;
  touchDailyStreak();
  const after = levelInfo();
  if (after.lvl > before) {
    toast('🎖️', `Level up! You are now a ${after.title[0]}`, `Level ${after.lvl} · +${amount} XP`, true);
    confettiBurst(160);
    beep('level');
  }
  save();
  renderHUD();
  if (reason) checkAchievements();
}

/* ---------------- audio ---------------- */
let actx = null;
function beep(kind) {
  if (!S.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const now = actx.currentTime;
    const notes = {
      click:   [[520, 0, .05]],
      correct: [[523, 0, .09], [659, .09, .09], [784, .18, .16]],
      wrong:   [[196, 0, .22], [147, .1, .25]],
      achieve: [[523, 0, .1], [659, .1, .1], [784, .2, .1], [1047, .3, .25]],
      level:   [[392, 0, .12], [523, .12, .12], [659, .24, .12], [784, .36, .3]]
    }[kind] || [];
    for (const [freq, at, dur] of notes) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = kind === 'wrong' ? 'sawtooth' : 'triangle';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.001, now + at);
      g.gain.exponentialRampToValueAtTime(0.12, now + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + at + dur);
      o.connect(g); g.connect(actx.destination);
      o.start(now + at); o.stop(now + at + dur + .05);
    }
  } catch { /* audio unavailable */ }
}

/* ---------------- confetti ---------------- */
const confettiCanvas = $('#confetti');
const ctx2d = confettiCanvas.getContext('2d');
let pieces = [];
function sizeCanvas() { confettiCanvas.width = innerWidth; confettiCanvas.height = innerHeight; }
sizeCanvas();
addEventListener('resize', sizeCanvas);

function confettiBurst(n = 100) {
  const colors = ['#e2445c', '#2f6fed', '#ffb703', '#2fbf71', '#8b5cf6', '#fff'];
  for (let i = 0; i < n; i++) {
    pieces.push({
      x: confettiCanvas.width / 2 + (Math.random() - .5) * confettiCanvas.width * .5,
      y: confettiCanvas.height * .35 + (Math.random() - .5) * 120,
      vx: (Math.random() - .5) * 12, vy: Math.random() * -9 - 3,
      size: 5 + Math.random() * 7, rot: Math.random() * Math.PI,
      vr: (Math.random() - .5) * .3, color: colors[i % colors.length], life: 70 + Math.random() * 50
    });
  }
  if (!confettiRunning) confettiLoop();
}
let confettiRunning = false;
function confettiLoop() {
  confettiRunning = true;
  ctx2d.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  pieces = pieces.filter(p => p.life > 0 && p.y < confettiCanvas.height + 40);
  for (const p of pieces) {
    p.x += p.vx; p.y += p.vy; p.vy += .35; p.rot += p.vr; p.life--;
    ctx2d.save();
    ctx2d.translate(p.x, p.y); ctx2d.rotate(p.rot);
    ctx2d.globalAlpha = Math.min(1, p.life / 30);
    ctx2d.fillStyle = p.color;
    ctx2d.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * .6);
    ctx2d.restore();
  }
  if (pieces.length) requestAnimationFrame(confettiLoop);
  else { confettiRunning = false; ctx2d.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height); }
}

/* ---------------- toast ---------------- */
function toast(emoji, title, sub, gold) {
  const region = $('#toast-region');
  while (region.children.length >= 3) region.firstChild.remove(); // never flood the corner
  const t = el('div', { class: 'toast' + (gold ? ' gold' : '') },
    el('span', { class: 't-emoji' }, emoji),
    el('div', {}, el('strong', null, title), sub ? el('small', null, sub) : null));
  region.append(t);
  setTimeout(() => { t.classList.add('hide'); setTimeout(() => t.remove(), 350); }, 3400);
}

/* anchored popover for vocab chips & achievement details */
let popEl = null;
function showPopover(anchor, contentNode) {
  hidePopover();
  popEl = el('div', { class: 'pop' }, contentNode);
  window.document.body.append(popEl);
  const r = anchor.getBoundingClientRect();
  const w = Math.min(250, window.innerWidth - 24);
  popEl.style.width = w + 'px';
  popEl.style.left = Math.max(10, Math.min(r.left, window.innerWidth - w - 12)) + 'px';
  popEl.style.top = Math.min(r.bottom + 6, window.innerHeight - 120) + 'px';
  setTimeout(() => {
    const off = e => { if (popEl && !popEl.contains(e.target) && e.target !== anchor) hidePopover(); };
    window.document.addEventListener('click', off, { once: true });
  }, 0);
}
function hidePopover() { if (popEl) { popEl.remove(); popEl = null; } }

/* ================= DATA ================= */
let DATA = null;
const topicById = new Map();
let unitOfTopic = new Map();   // topic id -> unit index (0-based)
let benchByTopic = new Map();  // topic id -> benchmark code
let allQuestions = [];         // {prompt, choices, answer, explanation, topicId, bench, official}
let vocabAll = [];             // {term, def, topicId}

async function loadData() {
  const [study, practice, eoc, videos] = await Promise.all([
    fetch('data/study.json').then(r => r.json()),
    fetch('data/practice.json').then(r => r.json()),
    fetch('data/eoc.json').then(r => r.json()),
    fetch('data/videos.json').then(r => r.json()).catch(() => ({ eoc: [], units: [] }))
  ]);
  DATA = { study, practice, eoc, videos };

  study.forEach((unit, ui) => unit.topics.forEach(t => {
    topicById.set(t.id, t);
    unitOfTopic.set(t.id, ui);
    benchByTopic.set(t.id, t.code);
    t.vocabulary.forEach(([term, def]) => vocabAll.push({ term, def, topicId: t.id }));
  }));

  const push = (q, bench, official) => {
    if (q.answer === undefined || !q.choices || q.choices.length < 2) return;
    allQuestions.push({
      prompt: q.prompt, choices: q.choices, answer: q.answer,
      explanation: q.explanation || '', topicId: q.topic, bench,
      official: !!official
    });
  };
  for (const [bench, list] of Object.entries(practice)) list.forEach(q => push(q, bench, false));
  eoc.forEach(q => push(q, benchByTopic.get(q.topic), true));
}

function unitName(ui) { return DATA.study[ui].title; }
function masteryOf(bench) { return S.mastery[bench] || { streak: 0, done: false }; }
function unitMasteryPct(ui) {
  const benches = new Set(DATA.study[ui].topics.map(t => t.code));
  let done = 0;
  for (const b of benches) if (masteryOf(b).done) done++;
  return Math.round(done / benches.size * 100);
}
function overallMasteryPct() {
  const total = Object.keys(DATA.practice).length;
  const done = Object.values(S.mastery).filter(m => m.done).length;
  return Math.round(done / total * 100);
}
function starsFor(bench) {
  const m = masteryOf(bench);
  if (m.done) return '★★★';
  if (m.streak === 1) return '★★☆';
  return '☆☆☆';
}

/* ================= ROUTER ================= */
const VIEWS = {};
let currentView = 'home';
let dataReady = false;
let currentHash = '';

function showView(name, param) {
  if (!AUTH_BYPASS) {
    const signedIn = currentEmail();
    const acct = signedIn ? (accountsDB()[signedIn] || {}) : null;
    if (!signedIn && name !== 'auth') name = 'auth'; // account gate
    else if (signedIn && mailEndpoint() && acct && !acct.discord && !acct.emailVerified && !acct.skippedVerify && name !== 'auth' && name !== 'settings') name = 'auth'; // email verification gate (email accounts only)
    if (name === 'auth' && signedIn && authMode !== 'verify' && acct && !acct.discord && mailEndpoint() && !acct.emailVerified && !acct.skippedVerify) authMode = 'verify';
  }
  currentView = name;
  if (name === 'topics' && param !== undefined && !Number.isNaN(+param)) activeUnit = +param;
  if (name === 'videos' && param !== undefined && !Number.isNaN(+param)) videoSel.unit = +param;
  $$('.tab').forEach(t => {
    t.classList.toggle('active', t.dataset.view === name);
    t.setAttribute('aria-selected', String(t.dataset.view === name));
  });
  const app = $('#app');
  app.innerHTML = '';
  if (!dataReady) {
    app.append(el('div', { class: 'card', style: 'text-align:center;padding:44px 20px' },
      el('span', { class: 'result-emoji' }, '⏳'),
      el('h2', null, 'Loading your quest…'),
      el('p', { style: 'color:var(--muted);font-weight:600' }, 'Sharpening pencils and counting electoral votes…')));
    return;
  }
  app.append(VIEWS[name]());
  app.focus({ preventScroll: true });
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'instant' });
  beep('click');
  // keep the URL in sync so back/refresh/share links work (#/topics/2)
  const target = '#/' + name + (param !== undefined ? '/' + param : '');
  if (location.hash !== target) { currentHash = target; location.hash = target; }
}

function applyHash() {
  if (location.hash === currentHash || !location.hash || location.hash === '#') return;
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const name = parts[0];
  if (name === 'challenge') { startChallengeQuiz(parts[1]); return; }
  if (name === 'discord-callback') { handleDiscordCallback(parts[1]); return; }
  if (VIEWS[name]) showView(name, parts[1]);
  else showView('home');
}
window.addEventListener('hashchange', applyHash);

$$('.tab').forEach(t => t.addEventListener('click', () => showView(t.dataset.view)));
$('#brand-home').addEventListener('click', () => showView('home'));
// arrow-key navigation across the tab bar
$('.tabs').addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const tabs = $$('.tab');
  const idx = tabs.findIndex(t => t.classList.contains('active'));
  const next = tabs[(idx + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
  next.focus();
  showView(next.dataset.view);
  e.preventDefault();
});

/* ---------------- HUD ---------------- */
function applyTheme() {
  document.body.classList.toggle('dark', S.theme === 'dark');
  const icon = $('#theme-icon');
  if (icon) icon.textContent = S.theme === 'dark' ? '☀️' : '🌙';
  const btn = $('#theme-toggle');
  if (btn) btn.setAttribute('aria-pressed', String(S.theme === 'dark'));
}
$('#theme-toggle').addEventListener('click', () => {
  S.theme = S.theme === 'dark' ? 'light' : 'dark';
  save();
  applyTheme();
  beep('click');
});
function renderHUD() {
  const lv = levelInfo();
  $('#hud-level-text').textContent = `Lv ${lv.lvl}`;
  $('#hud-level').title = `${lv.title[0]} — ${lv.pct}% to next level`;
  $('#hud-streak-text').textContent = S.streakDays;
  $('#xpbar').style.width = lv.pct + '%';
  $('#sound-toggle').setAttribute('aria-pressed', String(S.sound));
  $('#sound-icon').textContent = S.sound ? '🔊' : '🔇';
}
$('#sound-toggle').addEventListener('click', () => {
  S.sound = !S.sound; save(); renderHUD();
  if (S.sound) beep('click');
});

/* =====================================================================
   VIEW: HOME
   ===================================================================== */
const TIPS = [
  'Try the Match game — it is the fastest way to memorize vocabulary!',
  'In Boss Battle you must get 2 in a row to defeat a benchmark. Stay sharp!',
  'Fast answers earn bonus XP. Speed matters, accuracy matters more.',
  'A 3-second answer bonus? No — a 6-second bonus! Be quick AND right.',
  'Streaks pay off. Check in every day to grow your 🔥.',
  'Reading the topic card first makes the quiz questions way easier.',
  'Every benchmark you master gets ★★★. Collect all 40!'
];
function mascotHTML() {
  const hat = S.mascot && S.mascot.hat !== 'none' ? S.mascot.hat : (document.body.classList.contains('xmas') ? '🎅' : '');
  const name = (S.mascot && S.mascot.name) || 'Sam';
  return { hat, name };
}
VIEWS.home = () => {
  const lv = levelInfo();
  const wrap = el('div');
  const m = mascotHTML();

  // first visit: placement quiz with an instant win + ONE clear next step
  let hero;
  if (!S.onboarded) {
    hero = el('div', { class: 'hero-grid' },
      el('div', { class: 'hero-card' },
        el('span', { class: 'overline' }, 'Florida Middle-School Civics'),
        el('h1', null, 'Civics ', el('em', null, 'Quest')),
        el('p', null, 'New here? Take the 60-second placement quiz — 5 questions, no pressure, and see how much you already know.'),
        el('div', { class: 'hero-actions' },
          el('button', { class: 'btn gold big', onclick: () => { quizConfig = { scope: 'all', count: 5, lives: 99, practice: true, onboarding: true }; startQuiz(); showView('quiz'); } }, '🎯 Start placement quiz'))),
      el('div', { class: 'mascot-says' },
        el('span', { class: 'who' }, `🦅 ${m.name} the Eagle says:`),
        el('p', { class: 'bubble' }, 'First — give me a name!'),
        el('div', { style: 'display:flex;gap:8px;margin-top:8px;flex-wrap:wrap' },
          el('input', { id: 'mascot-name', maxlength: '14', placeholder: 'e.g. Liberty', style: 'padding:10px 12px;border:1.5px solid var(--line-strong);border-radius:10px;font:inherit;width:150px' }),
          el('button', { class: 'btn', onclick: () => {
            const v = ($('#mascot-name') || {}).value || '';
            const clean = v.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 14);
            if (clean) {
              S.mascot = S.mascot || { name: 'Sam', hat: 'none' };
              S.mascot.name = clean;
              save();
              unlock('birdwatcher');
              showView('home');
            }
          } }, 'Name my eagle'))));
  } else {
    // daily challenge card: countdown + streak calendar
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    const left = midnight - Date.now();
    const cd = `${Math.floor(left / 36e5)}:${String(Math.floor(left % 36e5 / 6e4)).padStart(2, '0')}:${String(Math.floor(left % 6e4 / 1000)).padStart(2, '0')}`;
    const doneToday = S.dailyDone === new Date().toDateString();
    const days = [];
    for (let i = 27; i >= 0; i--) {
      const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
      days.push(el('span', { class: 'cal-day' + ((S.dayLog || {})[d] ? ' on' : '') }, ''));
    }
    hero = el('div', { class: 'hero-grid' },
      el('div', { class: 'hero-card' },
        el('span', { class: 'overline' }, 'Florida Middle-School Civics'),
        el('h1', null, 'Civics ', el('em', null, 'Quest')),
        el('p', null, `Welcome back, ${lv.title[0]}. Master all 40 benchmarks, earn your ranks, and become the Constitution Master.`),
        el('div', { class: 'daily-card' },
          el('div', null,
            el('strong', null, '📅 Daily Challenge'),
            el('div', { style: 'font-size:.8rem;color:#c3c8e8' }, doneToday ? '✅ Done today — come back tomorrow!' : `resets in ${cd} · 🔥 keep your ${S.streakDays}-day streak`)),
          el('button', { class: 'btn gold', disabled: doneToday ? '' : null, onclick: () => { quizConfig = { scope: 'daily', count: 5 }; startQuiz(); showView('quiz'); } }, doneToday ? 'Done ✓' : 'Play now')),
        el('div', { class: 'cal-grid' }, days),
        el('div', { class: 'hero-actions' },
          el('button', { class: 'btn gold big', onclick: () => showView('quiz') }, '⚡ Play a Quiz'),
          el('button', { class: 'hero-ghost', onclick: () => showView('boss') }, '👑 Boss Battle'))),
      el('div', { class: 'mascot-says' },
        el('span', { class: 'who' }, `🦅${m.hat ? ' ' + m.hat : ''} ${m.name} the Eagle says:`),
        el('p', { class: 'bubble' }, TIPS[Math.floor(Math.random() * TIPS.length)]),
        el('div', { class: 'stat-grid', style: 'margin-top:12px' },
          statTile('accent-green', overallMasteryPct() + '%', 'Mastered'),
          statTile('accent-gold', `Lv ${lv.lvl}`, 'Level'),
          statTile('accent-red', S.streakDays, 'Day streak'),
          statTile('accent-blue', S.totalCorrect, 'Correct'))));
  }

  const modes = el('div', { class: 'mode-grid' },
    modeCard('📚', 'Topic Explorer', 'Read summaries, examples & key vocabulary', () => showView('topics')),
    modeCard('🎬', 'Video Library', 'YouTube lessons for every unit', () => showView('videos')),
    modeCard('📝', 'Note Studio', 'Guided note-taking per topic, autosaved', () => showView('notes')),
    modeCard('🃏', 'Flashcards', 'Flip through vocabulary & big ideas', () => showView('flashcards')),
    modeCard('🧩', 'Match Game', 'Pair terms with definitions, race the clock', () => showView('match')),
    modeCard('⚡', 'Quiz Arena', 'Earn XP with streaks, combos & lives', () => showView('quiz')),
    modeCard('👑', 'Boss Battle', 'Beat all 40 benchmarks — 2 in a row wins', () => showView('boss')),
    modeCard('🤝', 'StudyMegl', 'Match with a real study buddy & chat', () => showView('meet')));

  const mastery = el('div', { class: 'card mastery-strip' },
    el('div', { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px' },
      el('h2', { class: 'section-title', style: 'font-size:1.2rem;margin:0' }, '🗺️ Your conquest map'),
      el('button', { class: 'btn ghost', style: 'margin-left:auto;padding:8px 14px;font-size:.85rem', onclick: printReportCard }, '📋 Report card (print)')),
    DATA.study.map((u, i) => {
      const pct = unitMasteryPct(i);
      return el('button', { class: 'mastery-row', title: 'Open this unit in Topics', onclick: () => showView('topics', i) },
        el('span', { class: 'name' }, u.title),
        el('div', { class: 'bar' }, el('div', { class: 'fill', style: `width:${pct}%` })),
        el('span', { class: 'pct' }, `${pct}%`));
    }));

  const weak = weakestBenchmarks(3);
  const weakCard = el('div', { class: 'card', style: 'margin-top:16px' },
    el('h2', { class: 'section-title', style: 'font-size:1.2rem' }, '🎯 Your 3 weakest benchmarks'),
    el('p', { style: 'color:var(--muted);font-size:.9rem;margin:4px 0 10px' }, 'Give these five minutes and your weakest links get stronger.'),
    el('div', { class: 'weak-list' },
      weak.map(w => el('div', { class: 'weak-item' },
        el('span', { class: 'code-chip' }, w.code.replace('SS.7.CG.', '')),
        el('span', { class: 'weak-title' }, w.title)))),
    el('button', { class: 'btn gold', style: 'margin-top:12px', onclick: practiceWeakSpots }, '⚡ Drill these now'));

  const backup = el('div', { class: 'card', style: 'margin-top:16px' },
    el('h2', { class: 'section-title', style: 'font-size:1.2rem' }, ' Move this account to another device'),
    el('p', { style: 'color:var(--muted);font-size:.9rem;margin:4px 0 10px' }, 'Your progress lives in this browser. Switching devices? Export it here and import it there — school computer to home computer works too.'),
    el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' },
      el('button', { class: 'btn', onclick: backupExport }, '⬇️ Export this account'),
      el('label', { class: 'btn ghost', style: 'cursor:pointer' }, '⬆️ Import from file',
        el('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: e => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => backupImport(String(reader.result));
          reader.readAsText(file);
          e.target.value = '';
        } }))),
    el('textarea', { id: 'backup-paste', placeholder: '…or paste a account code here', style: 'margin-top:10px;width:100%;min-height:60px;padding:10px;border:1.5px solid var(--line-strong);border-radius:10px;font-size:.8rem;font-family:inherit' }),
    el('button', { class: 'btn ghost', style: 'margin-top:8px', onclick: () => backupImport($('#backup-paste').value) }, 'Import pasted account'));
  const achs = el('div', { class: 'card', style: 'margin-top:16px' },
    el('div', { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap' },
      el('h2', { class: 'section-title', style: 'font-size:1.2rem;margin:0' }, `🏆 Achievements`),
      el('button', { class: 'btn ghost', style: 'padding:6px 14px;font-size:.82rem', onclick: () => showView('settings') }, `${S.ach.length}/${Object.keys(ACHIEVEMENTS).length} — view all`)));

  wrap.append(hero, modes, mastery, weakCard, achs);
  return wrap;
};

/* =====================================================================
   ACCOUNTS — device-local accounts with per-account progress.
   Signup requires a valid email, a password, and a captcha. Passwords are
   stored salted+hashed (never plaintext). Without a backend there is no way
   to send verification emails or sync across devices — see Settings for the
   export/import tool that moves an account between devices.
   ===================================================================== */
const ACCOUNTS_KEY = 'cq-accounts';
const SESSION_KEY = 'cq-session';
const AUTH_BYPASS = (() => { try { return localStorage.getItem('cq-auth-bypass') === '1'; } catch { return false; } })();

/* Email verification: paste your deployed verification-worker URL here (see
   cloudflare-worker/README.md) — signup then requires a 6-digit code emailed
   via Resend. Empty = accounts are device accounts (no email gate). */
const MAIL_ENDPOINT_DEFAULT = '';
function mailEndpoint() {
  try { return localStorage.getItem('cq-mail-endpoint') || MAIL_ENDPOINT_DEFAULT; } catch { return MAIL_ENDPOINT_DEFAULT; }
}
let authVerifyEmail = null;
let authLastSend = 0;
let authSendFails = 0;
function accountVerified() {
  const acct = accountsDB()[currentEmail()];
  return !!(acct && acct.emailVerified);
}
function accountSkippedVerify() {
  const acct = accountsDB()[currentEmail()];
  return !!(acct && acct.skippedVerify);
}
async function sendVerificationEmail(email, code) {
  const ep = mailEndpoint();
  if (!ep) return { sent: false, reason: 'not-configured' };
  try {
    const r = await fetch(ep, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: email, code })
    });
    return { sent: r.ok };
  } catch { return { sent: false, reason: 'network' }; }
}

/* ---------------- Discord sign-in (OAuth via worker) ----------------
   Signup/sign-in happens through Discord: real identity, Discord-verified
   email, and the captcha keeps scripted signups off the site. Requires the
   OAuth worker (see cloudflare-worker/discord-oauth.js). */
const OAUTH_ENDPOINT_DEFAULT = '';
function oauthEndpoint() {
  try { return localStorage.getItem('cq-oauth-endpoint') || OAUTH_ENDPOINT_DEFAULT; } catch { return OAUTH_ENDPOINT_DEFAULT; }
}
let authDiscordProfile = null;

function startDiscordSignIn() {
  const ep = oauthEndpoint();
  if (!ep) { toast('😅', 'Discord sign-in not configured', 'The OAuth worker URL needs to be set first.'); return; }
  window.location.href = ep + '/auth/discord/start?returnUrl=' + encodeURIComponent(location.origin + location.pathname);
}

async function handleDiscordCallback(ticket) {
  const ep = oauthEndpoint();
  let profile = null;
  try {
    const r = await fetch(ep + '/auth/discord/whoami?t=' + encodeURIComponent(ticket));
    if (!r.ok) throw new Error('invalid ticket');
    profile = await r.json();
    if (!profile.uid || !String(profile.uid).startsWith('discord:')) throw new Error('bad profile');
  } catch {
    toast('❌', 'Discord sign-in failed', 'The sign-in link expired or the service is down. Try again.');
    showView('auth');
    return;
  }
  authDiscordProfile = profile;
  const db = accountsDB();
  if (db[profile.uid]) {
    // returning Discord user → straight in
    localStorage.setItem(SESSION_KEY, profile.uid);
    S = Object.assign(defaultState(), db[profile.uid].state || {});
    authMode = 'signup';
    authFinish();
    return;
  }
  // first time on this device → confirm name + captcha, then create
  authMode = 'discord-confirm';
  document.body.classList.remove('logged-out');
  applyTheme();
  renderHUD();
  showView('auth');
  authMsg('Almost done — confirm your name and solve the captcha to create your account.');
}

function createDiscordAccount() {
  const p = authDiscordProfile;
  if (!p) { showView('auth'); return; }
  const cap = (($('#auth-cap') || {}).value || '').trim().toUpperCase();
  if (cap !== authCaptchaCode) {
    authDrawCaptcha();
    const c = $('#auth-cap'); if (c) c.value = '';
    return authMsg('Captcha did not match — here is a new code.');
  }
  const name = meglSanitizeNick(($('#auth-name') || {}).value || p.name);
  const db = accountsDB();
  if (db[p.uid]) {
    localStorage.setItem(SESSION_KEY, p.uid);
    S = Object.assign(defaultState(), db[p.uid].state || {});
    authFinish();
    return;
  }
  let state = defaultState();
  try { // adopt unclaimed device progress
    const legacy = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (legacy && typeof legacy === 'object' && !legacy.__claimed) {
      state = Object.assign(defaultState(), legacy);
      legacy.__claimed = true;
      localStorage.setItem(SAVE_KEY, JSON.stringify(legacy));
    }
  } catch {}
  state.nickname = state.nickname || name;
  db[p.uid] = {
    uid: p.uid, name, discord: true, discordName: p.name,
    email: p.email || '', emailVerified: !!p.email,
    avatarUrl: p.avatar ? `https://cdn.discordapp.com/avatars/${p.uid.replace('discord:', '')}/${p.avatar}.png` : '',
    createdAt: Date.now(), state
  };
  writeAccounts(db);
  localStorage.setItem(SESSION_KEY, p.uid);
  S = state;
  authDiscordProfile = null;
  authMode = 'signup';
  authFinish();
}

function accountsDB() { try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY)) || {}; } catch { return {}; } }
function writeAccounts(db) { try { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(db)); } catch {} }
function currentEmail() {
  try { return localStorage.getItem(SESSION_KEY); } catch { return null; }
}
async function hashPassword(password, salt) {
  const msg = salt + '::' + password;
  try {
    if (window.crypto && crypto.subtle && crypto.subtle.digest) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(msg));
      return 's' + Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {}
  let h = 2166136261; // fallback hash (device-local accounts)
  for (let i = 0; i < msg.length; i++) { h ^= msg.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'f' + (h >>> 0).toString(16) + '-' + msg.length;
}

let authMode = 'signup';
let authCaptchaCode = '';
function authMsg(text, ok) {
  const m = $('#auth-msg');
  if (m) { m.hidden = false; m.textContent = text; m.className = 'auth-msg' + (ok ? ' ok' : ' err'); }
}

function authDrawCaptcha() {
  const canvas = $('#auth-captcha');
  if (!canvas) return;
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  authCaptchaCode = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  const W = canvas.width = 190, H = canvas.height = 58;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#eef3fc'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = `hsla(${Math.floor(Math.random() * 360)},70%,55%,.55)`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.random() * W, Math.random() * H);
    ctx.bezierCurveTo(Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H);
    ctx.stroke();
  }
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.translate(20 + i * 36, H / 2 + (Math.random() * 10 - 5));
    ctx.rotate((Math.random() - 0.5) * 0.6);
    ctx.font = 'bold 28px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = `hsl(${Math.floor(Math.random() * 360)},60%,32%)`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(authCaptchaCode[i], 0, 0);
    ctx.restore();
  }
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = 'rgba(20,40,80,.28)';
    ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
}

function authFinish() {
  document.body.classList.remove('logged-out');
  applyTheme();
  renderHUD();
  save();
  toast('👋', `Welcome${authMode === 'signup' ? '' : ' back'}!`, 'Progress loaded for this account.');
  showView('home');
}

async function authSignup() {
  const email = ($('#auth-email') || {}).value ? $('#auth-email').value.trim().toLowerCase() : '';
  const name = meglSanitizeNick(($('#auth-name') || {}).value || '');
  const pw = ($('#auth-pass') || {}).value || '';
  const pw2 = ($('#auth-pass2') || {}).value || '';
  const cap = (($('#auth-cap') || {}).value || '').trim().toUpperCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return authMsg('Enter a valid email address.');
  if (!name) return authMsg('Pick a display name (letters, numbers, spaces).');
  if (pw.length < 6) return authMsg('Password needs at least 6 characters.');
  if (pw !== pw2) return authMsg('Passwords do not match.');
  if (cap !== authCaptchaCode) {
    authDrawCaptcha();
    const c = $('#auth-cap'); if (c) c.value = '';
    return authMsg('Captcha did not match — here is a new code.');
  }
  const db = accountsDB();
  if (db[email]) return authMsg('An account already exists with that email — sign in instead.');
  const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const hash = await hashPassword(pw, salt);
  let state = defaultState();
  try { // adopt unclaimed device progress into the new account
    const legacy = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (legacy && typeof legacy === 'object' && !legacy.__claimed) {
      state = Object.assign(defaultState(), legacy);
      legacy.__claimed = true;
      localStorage.setItem(SAVE_KEY, JSON.stringify(legacy));
      toast('📦', 'Found existing progress!', 'We attached it to your new account.');
    }
  } catch {}
  state.nickname = state.nickname || name;
  db[email] = { email, name, salt, hash, createdAt: Date.now(), emailVerified: false, state };
  writeAccounts(db);
  localStorage.setItem(SESSION_KEY, email);
  S = state;
  db[email].pendingCode = String(Math.floor(100000 + Math.random() * 900000));
  writeAccounts(db);
  if (mailEndpoint()) {
    // email verification is configured: gate the account behind the emailed code
    authVerifyEmail = email;
    authMode = 'verify';
    const r = await sendVerificationEmail(email, db[email].pendingCode);
    if (r.sent) { authLastSend = Date.now(); authSendFails = 0; }
    else authSendFails++;
    document.body.classList.remove('logged-out');
    applyTheme();
    renderHUD();
    showView('auth');
    authMsg(r.sent ? `Verification code sent to ${email} — check the inbox (and spam)!` : 'Could not send the email right now — you can resend below or continue for now.', r.sent);
    return;
  }
  authFinish();
}

async function authVerifyCode() {
  const code = (($('#auth-verify-code') || {}).value || '').trim();
  const email = currentEmail();
  const db = accountsDB();
  const acct = db[email];
  if (!acct || !acct.pendingCode) return authMsg('Nothing to verify — you are all set!', true) || authFinish();
  if (code !== acct.pendingCode) return authMsg('That code is not right — check the latest email.');
  acct.emailVerified = true;
  delete acct.pendingCode;
  writeAccounts(db);
  authFinish();
  toast('✅', 'Email verified!', 'Your account is fully set up.');
}

async function authResendCode() {
  const email = currentEmail();
  const db = accountsDB();
  const acct = db[email];
  if (!acct) return;
  if (Date.now() - authLastSend < 30000) {
    return authMsg(`Wait ${Math.ceil((30000 - (Date.now() - authLastSend)) / 1000)}s before resending.`);
  }
  acct.pendingCode = String(Math.floor(100000 + Math.random() * 900000));
  writeAccounts(db);
  const r = await sendVerificationEmail(email, acct.pendingCode);
  if (r.sent) { authLastSend = Date.now(); authSendFails = 0; authMsg('Code resent — check the inbox!', true); }
  else { authSendFails++; authMsg('Still could not send. Your email provider may block it — continue for now and try later.'); }
}

function authSkipVerify() {
  const email = currentEmail();
  const db = accountsDB();
  if (db[email]) { db[email].skippedVerify = true; writeAccounts(db); }
  authFinish();
}

async function authLogin() {
  const email = (($('#auth-email') || {}).value || '').trim().toLowerCase();
  const pw = ($('#auth-pass') || {}).value || '';
  const db = accountsDB();
  const acct = db[email];
  if (!acct) return authMsg('No account with that email — create one below.');
  const now = Date.now();
  if (acct.lockUntil && now < acct.lockUntil) {
    return authMsg(`Too many attempts. Try again in ${Math.ceil((acct.lockUntil - now) / 1000)}s.`);
  }
  const hash = await hashPassword(pw, acct.salt);
  if (hash !== acct.hash) {
    acct.fails = (acct.fails || 0) + 1;
    if (acct.fails >= 5) {
      acct.lockUntil = now + 30000;
      acct.fails = 0;
      writeAccounts(db);
      return authMsg('Too many wrong attempts — locked for 30 seconds.');
    }
    writeAccounts(db);
    return authMsg('Wrong password. Attempts: ' + (5 - acct.fails) + ' left.');
  }
  acct.fails = 0;
  writeAccounts(db);
  localStorage.setItem(SESSION_KEY, email);
  S = Object.assign(defaultState(), acct.state || {});
  authMode = 'login';
  if (mailEndpoint() && !acct.emailVerified && !acct.skippedVerify) {
    authVerifyEmail = email;
    authMode = 'verify';
    document.body.classList.remove('logged-out');
    applyTheme();
    renderHUD();
    showView('auth');
    authMsg('One more step: verify your email to continue.');
    return;
  }
  authFinish();
}

function authLogout() {
  try { localStorage.removeItem(SESSION_KEY); } catch {}
  S = defaultState();
  document.body.classList.add('logged-out');
  renderHUD();
  showView('auth');
  toast('🔒', 'Signed out', 'Your progress is saved on this account.');
}

async function authDelete() {
  const email = currentEmail();
  const pw = ($('#set-del-pass') || {}).value || '';
  const db = accountsDB();
  const acct = db[email];
  if (!acct) { authLogout(); return; }
  if (acct.discord) {
    if (pw.trim().toUpperCase() !== 'DELETE') return toast('❌', 'Type DELETE to confirm', 'Discord accounts have no password — type DELETE in the box to erase this account.');
  } else {
    const hash = await hashPassword(pw, acct.salt);
    if (hash !== acct.hash) return toast('❌', 'Wrong password', 'Account not deleted.');
  }
  delete db[email];
  writeAccounts(db);
  authLogout();
  toast('🗑️', 'Account deleted', 'All its progress was erased from this device.');
}

VIEWS.auth = () => {
  const wrap = el('div', { class: 'auth-wrap' });
  const card = el('div', { class: 'card auth-card' });
  card.append(el('span', { class: 'overline' }, 'Civics Quest'),
    el('h1', { style: 'font-size:1.7rem;margin:4px 0 2px' }, 'Create your explorer profile'),
    el('p', { style: 'color:var(--muted);font-size:.9rem;margin:0 0 14px' },
      'Accounts keep your XP, mastery, streaks and notes separate — and a captcha keeps the bots out.'));

  if (authMode === 'discord-confirm' && authDiscordProfile) {
    card.append(
      el('div', { class: 'auth-field' },
        el('div', { style: 'font-weight:800;font-size:.92rem' }, `Signed in via Discord as ${authDiscordProfile.name}`),
        el('p', { style: 'color:var(--muted);font-size:.82rem;margin:2px 0 8px' }, 'Confirm your display name and solve the captcha to create your account.')),
      el('div', { class: 'auth-field' },
        el('input', { id: 'auth-name', maxlength: '20', placeholder: 'Display name', value: meglSanitizeNick(authDiscordProfile.name) })),
      el('div', { class: 'megl-captcha', id: 'auth-captcha-wrap' },
        el('canvas', { id: 'auth-captcha', width: '190', height: '58' }),
        el('button', { class: 'megl-emoji', onclick: () => { authDrawCaptcha(); const c = $('#auth-cap'); if (c) c.value = ''; } }, '🔄'),
        el('input', { id: 'auth-cap', maxlength: '5', placeholder: 'CODE', autocomplete: 'off', style: 'width:120px;letter-spacing:3px;text-transform:uppercase;font-weight:800' })),
      el('p', { id: 'auth-msg', class: 'auth-msg err', hidden: true }),
      el('button', { class: 'btn gold big', style: 'width:100%', onclick: () => createDiscordAccount() }, '🎮 Create account & play'));
    wrap.append(card);
    setTimeout(authDrawCaptcha, 0);
    return wrap;
  }

  if (oauthEndpoint()) {
    // Discord-first gate: one big button; email/password kept for legacy accounts
    card.append(
      el('button', { class: 'btn gold big', style: 'width:100%', onclick: () => startDiscordSignIn() }, '🎮 Continue with Discord'),
      el('p', { style: 'color:var(--muted);font-size:.82rem;margin:8px 0 0;text-align:center' },
        'Uses your Discord identity — the email already verified on your Discord account counts, and the captcha keeps bots out.'),
      el('button', { class: 'btn ghost', style: 'width:100%;margin-top:12px', onclick: () => { authMode = 'login'; showView('auth'); } }, 'Sign in with email & password instead'),
      el('button', { class: 'btn ghost', style: 'width:100%;margin-top:8px', onclick: () => { authMode = 'signup'; showView('auth'); } }, 'Create an email & password account'));
    wrap.append(card);
    return wrap;
  }

  const tabsRow = el('div', { class: 'auth-tabs' },
    el('button', { class: 'auth-tab' + (authMode === 'signup' ? ' active' : ''), onclick: () => { authMode = 'signup'; showView('auth'); } }, 'Create account'),
    el('button', { class: 'auth-tab' + (authMode === 'login' ? ' active' : ''), onclick: () => { authMode = 'login'; showView('auth'); } }, 'Sign in'));
  card.append(tabsRow);

  const email = el('input', { id: 'auth-email', type: 'email', placeholder: 'Email (required)', autocomplete: 'email', style: 'width:100%' });
  const msg = el('p', { id: 'auth-msg', class: 'auth-msg err', hidden: true });

  if (authMode === 'signup' && !oauthEndpoint()) {
    card.append(
      el('div', { class: 'auth-field' }, email),
      el('div', { class: 'auth-field' }, el('input', { id: 'auth-name', maxlength: '20', placeholder: 'Display name (what buddies see)' })),
      el('div', { class: 'auth-field auth-row' },
        el('input', { id: 'auth-pass', type: 'password', placeholder: 'Password (6+ chars)' }),
        el('input', { id: 'auth-pass2', type: 'password', placeholder: 'Confirm password' })),
      el('div', { class: 'megl-captcha', id: 'auth-captcha-wrap' },
        el('canvas', { id: 'auth-captcha', width: '190', height: '58' }),
        el('button', { class: 'megl-emoji', onclick: () => { authDrawCaptcha(); const c = $('#auth-cap'); if (c) c.value = ''; } }, '🔄'),
        el('input', { id: 'auth-cap', maxlength: '5', placeholder: 'CODE', autocomplete: 'off', style: 'width:120px;letter-spacing:3px;text-transform:uppercase;font-weight:800' })),
      msg,
      el('button', { class: 'btn gold big', style: 'width:100%', onclick: () => authSignup() }, '🚀 Create account & play'),
      el('p', { style: 'font-size:.78rem;color:var(--muted);margin:10px 0 0' },
        'Emails and passwords are stored only on this device (hashed, never plain text). No spam, ever — there is nobody to send it.'));
  } else if (authMode === 'discord-confirm') {
    // Discord OAuth first-time setup: confirm name + captcha
    card.append(
      el('div', { class: 'auth-field' },
        el('div', { style: 'font-weight:800;font-size:.92rem' }, `Signed in via Discord as ${authDiscordProfile.name}`),
        el('p', { style: 'color:var(--muted);font-size:.82rem;margin:2px 0 8px' }, 'Confirm your display name and solve the captcha to create your account.')),
      el('div', { class: 'auth-field' },
        el('input', { id: 'auth-name', maxlength: '20', placeholder: 'Display name', value: meglSanitizeNick(authDiscordProfile.name) })),
      el('div', { class: 'megl-captcha', id: 'auth-captcha-wrap' },
        el('canvas', { id: 'auth-captcha', width: '190', height: '58' }),
        el('button', { class: 'megl-emoji', onclick: () => { authDrawCaptcha(); const c = $('#auth-cap'); if (c) c.value = ''; } }, '🔄'),
        el('input', { id: 'auth-cap', maxlength: '5', placeholder: 'CODE', autocomplete: 'off', style: 'width:120px;letter-spacing:3px;text-transform:uppercase;font-weight:800' })),
      msg,
      el('button', { class: 'btn gold big', style: 'width:100%', onclick: () => createDiscordAccount() }, '🎮 Create account & play'));
  } else if (authMode === 'verify') {
    // verify the emailed 6-digit code
    card.append(
      el('div', { class: 'auth-field' },
        el('div', { style: 'font-weight:800;font-size:.92rem' }, `Verify ${authVerifyEmail || currentEmail()}`),
        el('p', { style: 'color:var(--muted);font-size:.82rem;margin:2px 0 8px' }, 'Enter the 6-digit code we emailed you to finish setting up your account.')),
      el('div', { class: 'auth-field auth-row' },
        el('input', { id: 'auth-verify-code', maxlength: '6', placeholder: '••••••', autocomplete: 'one-time-code', style: 'letter-spacing:8px;font-size:1.2rem;font-weight:800;text-align:center' }),
        el('button', { class: 'megl-emoji', title: 'Resend code', onclick: () => authResendCode() }, '✉️')),
      msg,
      el('button', { class: 'btn gold big', style: 'width:100%', onclick: () => authVerifyCode() }, '✅ Verify email'),
      el('button', { class: 'btn ghost', style: 'width:100%;margin-top:8px', onclick: () => authResendCode() }, 'Resend code'),
      el('button', { class: 'btn ghost', style: 'width:100%;margin-top:8px', onclick: () => authSkipVerify() }, 'Continue without verifying (verify later in Settings)'),
      el('button', { class: 'btn ghost', style: 'width:100%;margin-top:8px', onclick: () => authLogout() }, 'Use a different email'));
  } else {
    card.append(
      el('div', { class: 'auth-field' }, email),
      el('div', { class: 'auth-field' }, el('input', { id: 'auth-pass', type: 'password', placeholder: 'Password' })),
      msg,
      el('button', { class: 'btn gold big', style: 'width:100%', onclick: () => authLogin() }, '🔓 Sign in'));
  }
  wrap.append(card);
  if (!authCaptchaCode || authMode === 'signup') setTimeout(authDrawCaptcha, 0);
  return wrap;
};
let resetArmed = false;
function doneCount() { return Object.values(S.mastery).filter(m => m.done).length; }
function xmasActive() { return document.body.classList.contains('xmas'); }
VIEWS.settings = () => {
  const wrap = el('div');
  const m = mascotHTML();
  wrap.append(el('h2', { class: 'section-title' }, '⚙️ Settings'),
    el('p', { class: 'section-sub' }, 'Your eagle, your sound, your progress.'));

  const lv = levelInfo();
  wrap.append(el('div', { class: 'card' },
    el('h3', { style: 'margin:0 0 6px' }, '🎖️ Profile'),
    el('p', { style: 'color:var(--muted);margin:0 0 12px' }, `Level ${lv.lvl} · ${lv.title[0]} · ${S.xp} XP · 🔥 ${S.streakDays}-day streak (best: ${S.bestStreak || 0}) · 🧊 ${S.streakFreezes || 0} freezes`)));

  wrap.append(el('div', { class: 'card', style: 'margin-top:14px' },
    el('h3', { style: 'margin:0 0 6px' }, '🦅 Your eagle'),
    el('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:end' },
      el('label', { style: 'display:grid;gap:4px;font-size:.75rem;font-weight:800;color:var(--muted)' }, 'Name',
        el('input', { id: 'set-mascot-name', maxlength: '14', value: m.name, style: 'padding:10px 12px;border:1.5px solid var(--line-strong);border-radius:10px;font:inherit;width:150px' })),
      el('label', { style: 'display:grid;gap:4px;font-size:.75rem;font-weight:800;color:var(--muted)' }, 'Hat',
        (() => {
          const sel = el('select', { id: 'set-mascot-hat', style: 'padding:10px 12px;border:1.5px solid var(--line-strong);border-radius:10px;font:inherit' },
            el('option', { value: 'none' }, 'No hat'),
            el('option', { value: '🎅' }, '🎅 Santa hat' + (xmasActive() || (S.cosmetics || {}).santa ? '' : ' (7-day streak)')),
            el('option', { value: '🎩' }, '🎩 Top hat' + (doneCount() >= 10 ? '' : ' (defeat 10 bosses)')),
            el('option', { value: '👑' }, '👑 Crown' + (S.totalCorrect >= 100 ? '' : ' (100 correct)')),
            el('option', { value: '🧢' }, '🧢 Cap' + (S.streakDays >= 3 ? '' : ' (3-day streak)')));
          sel.value = m.hat;
          return sel;
        })()),
      el('button', { class: 'btn', onclick: () => {
        S.mascot = S.mascot || { name: 'Sam', hat: 'none' };
        const name = ($('#set-mascot-name') || {}).value || '';
        const clean = name.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 14);
        if (clean) { S.mascot.name = clean; if (clean !== 'Sam') unlock('birdwatcher'); }
        S.mascot.hat = ($('#set-mascot-hat') || {}).value || S.mascot.hat;
        save();
        toast('🦅', 'Eagle updated!', `${S.mascot.name} looks great.`);
        showView('settings');
      } }, 'Save eagle'))));

  wrap.append(el('div', { class: 'card', style: 'margin-top:14px' },
    el('h3', { style: 'margin:0 0 6px' }, '🔊 Sound'),
    el('button', { class: 'btn ghost', onclick: () => { S.sound = !S.sound; save(); renderHUD(); showView('settings'); } },
      S.sound ? '🔊 Sound: ON (tap to mute)' : '🔇 Sound: OFF (tap to unmute)')));

  wrap.append(el('div', { class: 'card', style: 'margin-top:14px' },
    el('h3', { style: 'margin:0 0 6px' }, '🤝 Chat nickname'),
    el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
      el('input', { id: 'set-nick', maxlength: '20', value: meglNickname(), style: 'padding:10px 12px;border:1.5px solid var(--line-strong);border-radius:10px;font:inherit;width:180px' }),
      el('button', { class: 'btn', onclick: () => {
        const v = meglSanitizeNick(($('#set-nick') || {}).value || '');
        S.nickname = v; save();
        toast('✅', 'Nickname saved', `You'll show up as ${v}.`);
        showView('settings');
      } }, 'Save'))));

  wrap.append(el('div', { class: 'card', style: 'margin-top:14px' },
    el('h3', { style: 'margin:0 0 6px' }, ' Move this account to another device'),
    el('p', { style: 'color:var(--muted);font-size:.9rem;margin:4px 0 10px' }, 'Accounts live on this device. To play on a school computer AND home, export this account and import it on the other one. — school computer to home computer works too.'),
    el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' },
      el('button', { class: 'btn', onclick: backupExport }, '⬇️ Export this account'),
      el('label', { class: 'btn ghost', style: 'cursor:pointer' }, '⬆️ Import from file',
        el('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: e => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => backupImport(String(reader.result));
          reader.readAsText(file);
          e.target.value = '';
        } }))),
    el('textarea', { id: 'backup-paste', placeholder: '…or paste a account code here', style: 'margin-top:10px;width:100%;min-height:60px;padding:10px;border:1.5px solid var(--line-strong);border-radius:10px;font-size:.8rem;font-family:inherit' }),
    el('button', { class: 'btn ghost', style: 'margin-top:8px', onclick: () => backupImport($('#backup-paste').value) }, 'Import pasted account')));

  wrap.append(el('div', { class: 'card', style: 'margin-top:14px' },
    el('h3', { style: 'margin:0 0 6px' }, '👤 Account'),
    (() => {
      const acct = accountsDB()[currentEmail()] || {};
      if (acct.discord) {
        return el('p', { style: 'color:var(--muted);font-size:.9rem;margin:0 0 10px' },
          `Signed in with Discord as ${acct.discordName || acct.name} · email on file: ${acct.email || 'none shared'} ✅ (verified by Discord)`);
      }
      const verifyStatus = !mailEndpoint()
        ? 'device account (no email verification configured)'
        : acct.emailVerified ? '✅ email verified' : acct.skippedVerify ? '⚠️ email not verified yet' : '⚠️ email verification pending';
      return el('p', { style: 'color:var(--muted);font-size:.9rem;margin:0 0 10px' },
        AUTH_BYPASS ? 'Test mode — accounts disabled.' :
        `Signed in as ${currentEmail()} · ${verifyStatus}`);
    })(),
    el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
      (() => { const a = accountsDB()[currentEmail()] || {}; return a.discord ? null : (!accountVerified() && mailEndpoint() && !AUTH_BYPASS ? el('button', { class: 'btn gold', onclick: () => { authVerifyEmail = currentEmail(); authMode = 'verify'; showView('auth'); } }, '✉️ Verify email now') : null); })(),
      el('button', { class: 'btn ghost', onclick: () => authLogout() }, '🔒 Sign out')),
    el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px' },
      el('input', { id: 'set-del-pass', type: 'password', placeholder: (accountsDB()[currentEmail()] || {}).discord ? 'Type DELETE to confirm' : 'Password to confirm deletion', style: 'padding:10px 12px;border:1.5px solid var(--line-strong);border-radius:10px;font:inherit;width:240px' }),
      el('button', { class: 'btn red', onclick: () => authDelete() }, '🗑️ Delete account'))));

  const achs = el('div', { class: 'card', style: 'margin-top:14px' },
    el('h3', { style: 'margin:0 0 10px' }, `🏆 Achievements — ${S.ach.length}/${Object.keys(ACHIEVEMENTS).length}`),
    el('div', { class: 'ach-strip' },
      Object.entries(ACHIEVEMENTS).map(([id, a]) => {
        const locked = !S.ach.includes(id);
        const hidden = a.hidden && locked;
        return el('button', { class: 'ach-chip ' + (locked ? 'locked' : 'unlocked'), onclick: e => {
          showPopover(e.currentTarget, el('div', null,
            el('strong', null, hidden ? '??? Secret achievement' : `${a.emoji} ${a.name}`),
            el('div', null, hidden ? 'Keep playing to discover this one!' : a.desc)));
        } }, hidden ? '❓ ???' : `${a.emoji} ${a.name}`);
      })));

  const resetBtn = el('button', { class: 'btn red', onclick: e => {
    if (!resetArmed) {
      resetArmed = true;
      e.currentTarget.textContent = '⚠️ Tap again to erase EVERYTHING';
      setTimeout(() => { resetArmed = false; if (e.currentTarget.isConnected) e.currentTarget.textContent = 'Reset all progress'; }, 3500);
      return;
    }
    S = defaultState();
    save();
    renderHUD();
    resetArmed = false;
    showView('home');
    toast('🧹', 'Fresh start!', 'All progress wiped. Good luck!');
  } }, 'Reset all progress');
  wrap.append(achs, el('div', { class: 'card', style: 'margin-top:14px' },
    el('h3', { style: 'margin:0 0 6px' }, '🧹 Danger zone'),
    el('p', { style: 'color:var(--muted);font-size:.9rem;margin:0 0 10px' }, 'Erases XP, mastery, streaks and notes on this device. Export first!'),
    resetBtn));
  return wrap;
};
function statTile(color, num, lbl) {
  return el('div', { class: `stat-tile ${color}` }, el('div', { class: 'num' }, String(num)), el('div', { class: 'lbl' }, lbl));
}
function modeCard(emoji, title, desc, onClick) {
  return el('button', { class: 'mode-card', onclick: onClick },
    el('span', { class: 'big-emoji' }, emoji),
    el('h3', null, title), el('p', null, desc), el('span', { class: 'play' }, 'Play →'));
}

/* =====================================================================
   VIEW: TOPICS
   ===================================================================== */
let activeUnit = 0;
VIEWS.topics = () => {
  if (!S.unitsVisited.includes(activeUnit)) { S.unitsVisited.push(activeUnit); save(); checkAchievements(); }

  const wrap = el('div');
  wrap.append(el('h2', { class: 'section-title' }, '📚 Topic Explorer'),
    el('p', { class: 'section-sub' }, 'Pick a unit, study the card, then quiz yourself. Star ratings show your Boss Battle mastery.'));

  const layout = el('div', { class: 'topics-layout' });
  const unitList = el('div', { class: 'unit-list' });
  const grid = el('div', { class: 'topic-grid' });

  wrap.append(el('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px' },
    el('button', { class: 'btn ghost', id: 'cram-btn', style: 'padding:8px 14px;font-size:.85rem', onclick: () => printCramSheet(activeUnit) }, `🖨️ Print cram sheet for Unit ${activeUnit + 1}`)));

  function renderUnits() {
    unitList.innerHTML = '';
    DATA.study.forEach((u, i) => {
      const b = el('button', { class: 'unit-btn' + (i === activeUnit ? ' active' : ''), onclick: () => { activeUnit = i; renderUnits(); renderGrid(); } },
        el('span', null, `${i + 1}. ${u.title}`),
        el('span', { class: 'badge' }, `${u.topics.length}`));
      unitList.append(b);
    });
    const cram = $('#cram-btn');
    if (cram) cram.textContent = `🖨️ Print cram sheet for Unit ${activeUnit + 1}`;
  }
  function renderGrid() {
    grid.innerHTML = '';
    DATA.study[activeUnit].topics.forEach(t => grid.append(topicCard(t)));
  }

  layout.append(unitList, grid);
  wrap.append(layout);
  renderUnits(); renderGrid();
  return wrap;
};

function topicCard(t) {
  const card = el('div', { class: 'card topic-card' });
  const head = el('div', { class: 'topic-head' },
    el('span', { class: 'code-chip' }, t.code),
    el('h3', null, t.title),
    el('span', { class: 'stars', title: 'Boss Battle mastery' }, starsFor(t.code)));
  card.append(head);

  const blocks = el('div', { class: 'topic-blocks' });

  blocks.append(el('div', { class: 'topic-block' }, el('h4', null, 'The big idea'), el('p', null, t.summary)));

  if (t.example) blocks.append(el('div', { class: 'topic-block example' }, el('h4', null, 'Real-life example'), el('p', null, t.example)));

  if (t.question) {
    const qa = el('div', { class: 'topic-block qa' }, el('h4', null, 'Check yourself'),
      el('p', null, t.question),
      el('details', null, el('summary', { style: 'font-weight:700;color:var(--blue)' }, 'Show answer'), el('p', { class: 'answer' }, t.answer)));
    blocks.append(qa);
  }

  if (t.vocabulary && t.vocabulary.length) {
    const chips = el('div', { class: 'vocab-chips' });
    t.vocabulary.forEach(([term, def]) => {
      const chip = el('span', { class: 'vocab-chip' },
        el('button', { title: 'Tap for the definition', onclick: e => {
          beep('click');
          showPopover(e.currentTarget, el('div', null,
            el('strong', null, term), el('div', null, def)));
        } }, term));
      chips.append(chip);
    });
    blocks.append(el('div', { class: 'topic-block' }, el('h4', null, 'Key vocabulary'), chips));
  }

  if (t.readings && t.readings.length) {
    const list = el('ul', { class: 'reading-list reading-links' },
      t.readings.map(r => el('li', null,
        el('a', { href: r.url, target: '_blank', rel: 'noopener' }, r.title),
        r.page ? el('small', null, ` · p. ${r.page}`) : null)));
    blocks.append(el('div', { class: 'topic-block' }, el('h4', null, 'Original readings (Civics360)'), list));
  }

  card.append(blocks);

  card.append(el('div', { class: 'topic-actions' },
    el('button', { class: 'btn', onclick: () => { quizConfig = { scope: 'topic', topicId: t.id, count: 5 }; showView('quiz'); } }, '⚡ Quiz me on this'),
    el('button', { class: 'btn ghost', onclick: () => { flashConfig = { scope: 'topic', topicId: t.id }; showView('flashcards'); } }, '🃏 Study these cards')));

  if (t.references && t.references.length) {
    card.append(el('p', { class: 'ref-links' }, 'Sources: ',
      t.references.map(([label, url], i) => {
        const a = el('a', { href: url, target: '_blank', rel: 'noopener' }, label);
        return i < t.references.length - 1 ? [a, ' · '] : a;
      })));
  }
  return card;
}

/* =====================================================================
   VIEW: FLASHCARDS
   ===================================================================== */
let flashConfig = { scope: 'all', topicId: null };
let flashDeck = [], flashIdx = 0, flashFlipped = false;
let flashStageEl = null;
let flashReviewRun = false;

VIEWS.flashcards = () => {
  const wrap = el('div');
  wrap.append(el('h2', { class: 'section-title' }, '🃏 Flashcards'),
    el('p', { class: 'section-sub' }, 'Tap a card to flip it. "Got it" moves it to your mastered pile — 20 cards unlocks an achievement.'));

  const setup = el('div', { class: 'setup-bar' });
  const scopeSel = el('select', null,
    el('option', { value: 'all' }, 'All units'),
    DATA.study.map((u, i) => el('option', { value: String(i) }, `Unit ${i + 1}: ${u.title}`)));
  scopeSel.value = flashConfig.scope === 'all' || flashConfig.scope === 'topic' ? 'all' : String(flashConfig.unit);
  const modeSel = el('select', null,
    el('option', { value: 'vocab' }, 'Key vocabulary'),
    el('option', { value: 'concept' }, 'Big-idea questions'),
    el('option', { value: 'both' }, 'Everything'));
  modeSel.value = flashConfig.mode || 'vocab';
  const masteredCheck = el('input', { type: 'checkbox' });
  masteredCheck.checked = !!flashConfig.includeMastered;
  masteredCheck.addEventListener('change', () => { flashConfig.includeMastered = masteredCheck.checked; });
  setup.append(
    el('label', null, 'Deck', scopeSel),
    el('label', null, 'Card type', modeSel),
    el('label', { style: 'display:flex;gap:7px;align-items:center;text-transform:none;letter-spacing:0;font-size:.8rem;color:var(--ink)' },
      masteredCheck, 'Include mastered cards'),
    el('button', { class: 'btn', onclick: () => { flashConfig = { scope: scopeSel.value === 'all' ? 'all' : 'unit', unit: +scopeSel.value, mode: modeSel.value, includeMastered: masteredCheck.checked }; startDeck(); } }, '🔄 New deck'));

  const stage = el('div', { class: 'flash-stage', id: 'flash-stage' });
  flashStageEl = stage;
  wrap.append(setup, stage);
  if (flashConfig.scope === 'topic' && flashConfig.topicId) {
    wrap.prepend(el('p', { style: 'font-weight:800;color:var(--blue-dark);margin:0 0 10px' },
      `🎯 Topic sprint: cards from "${(topicById.get(flashConfig.topicId) || {}).title}". Pick a different deck below.`));
  }
  if (flashDeck.length) {
    // a fully mastered deck counts as "finished" — reopen it as a review run
    if (flashDeck.every(c => S.knownCards.includes(c.id)) && !flashReviewRun) startDeck({ review: true });
    else renderFlashStage();
  } else startDeck();
  return wrap;
};

function flashPool() {
  let cards = [];
  let topics;
  if (flashConfig.scope === 'topic' && flashConfig.topicId) {
    const t = topicById.get(flashConfig.topicId);
    topics = t ? [t] : [];
  } else if (flashConfig.scope === 'all') {
    topics = DATA.study.flatMap(u => u.topics);
  } else {
    topics = DATA.study[flashConfig.unit || 0].topics;
  }
  const mode = flashConfig.mode || 'vocab';
  for (const t of topics) {
    if (mode !== 'concept')
      t.vocabulary.forEach(([term, def]) => cards.push({
        id: `v:${t.id}:${term}`, kind: 'Key term', front: term, back: def
      }));
    if (mode !== 'vocab' && t.question)
      cards.push({ id: `q:${t.id}`, kind: 'Big idea', front: t.question, back: t.answer });
  }
  return cards;
}

function flashStage() { return flashStageEl || $('#flash-stage'); }

function startDeck(opts = {}) {
  if (opts.review) flashConfig.includeMastered = true;
  if (opts.fresh) flashConfig.includeMastered = false;
  flashReviewRun = !!flashConfig.includeMastered;
  let pool = flashPool();
  if (!flashConfig.includeMastered) pool = pool.filter(c => !S.knownCards.includes(c.id));
  // spaced repetition: unseen first, then overdue, then soonest-due
  const now = Date.now();
  const prio = c => {
    const st = cardState(c.id);
    return !st ? 0 : st.due <= now ? 1 : 2;
  };
  pool.sort((a, b) => prio(a) - prio(b));
  flashDeck = shuffle(pool.slice(0, 20));
  flashIdx = 0; flashFlipped = false;
  renderFlashStage();
  if (!flashDeck.length) {
    const hasKnown = flashPool().some(c => S.knownCards.includes(c.id));
    flashStage().append(el('div', { class: 'card result-card' },
      el('span', { class: 'result-emoji' }, '🎉'),
      el('h2', null, 'Deck cleared!'),
      el('p', null, hasKnown
        ? "You've mastered every card in this pool. Need a refresher? Run them again."
        : 'No cards in this pool yet — switch decks or pick a unit with topics.'),
      hasKnown ? el('div', { class: 'result-actions' },
        el('button', { class: 'btn gold', onclick: () => startDeck({ review: true }) }, '🔁 Review mastered cards'),
        el('button', { class: 'btn ghost', onclick: () => showView('quiz') }, '⚡ Quiz time')) : null));
  }
}

function renderFlashStage() {
  const stage = flashStage();
  if (!stage) return;
  stage.innerHTML = '';
  if (!flashDeck.length) return;
  const c = flashDeck[flashIdx];
  const known = S.knownCards.length;
  const dueCount = flashPool().filter(x => cardIsDue(x) && S.knownCards.includes(x.id)).length;
  stage.append(
    el('div', { class: 'flash-meta' }, `${flashReviewRun ? '🔁 Review run · ' : ''}Card ${flashIdx + 1} of ${flashDeck.length} · ${known} learned · ${dueCount} due for review`),
    el('div', { class: 'flash-card' + (flashFlipped ? ' flipped' : ''), onclick: () => { flashFlipped = !flashFlipped; beep('click'); renderFlashStage(); } },
      el('div', { class: 'flash-face front' },
        el('span', { class: 'kind' }, c.kind), el('div', { class: 'term' }, c.front),
        el('span', { class: 'kind' }, 'tap to flip')),
      el('div', { class: 'flash-face back' },
        el('span', { class: 'kind' }, 'Answer'), el('div', { class: 'def' }, c.back))),
    el('p', { class: 'flash-hint' }, 'Try to answer before flipping!'),
    el('div', { class: 'flash-controls' },
      el('button', { class: 'btn red', onclick: () => { beep('wrong'); nextCard(false); } }, '😅 Still learning'),
      el('button', { class: 'btn green', onclick: () => { beep('correct'); nextCard(true); } }, '✅ Got it!')));
}

/* Leitner box spaced repetition: again → back tomorrow's-queue (box 0),
   good → box grows, intervals expand (1 day → 3 days). "Got it" cards return
   when due instead of disappearing forever. */
const FLASH_BOX_DELAYS = [0, 864e5, 3 * 864e5];
function cardState(id) { return (S.cardBoxes && S.cardBoxes[id]) || null; }
function cardGrade(id, good) {
  if (!S.cardBoxes) S.cardBoxes = {};
  const st = S.cardBoxes[id] || { box: 0, due: 0 };
  st.box = good ? Math.min((st.box || 0) + 1, 2) : 0;
  st.due = Date.now() + FLASH_BOX_DELAYS[st.box];
  S.cardBoxes[id] = st;
}
function cardIsDue(c) {
  const st = cardState(c.id);
  return !st || st.due <= Date.now(); // never-seen cards are always due
}

function nextCard(got) {
  const c = flashDeck[flashIdx];
  if (got && c) {
    if (!S.knownCards.includes(c.id)) {
      S.knownCards.push(c.id);
      S.flashGot = S.knownCards.length;
      addXP(2);
      save();
      checkAchievements();
    }
  }
  if (c) cardGrade(c.id, got); // both buttons update the schedule
  flashIdx++;
  flashFlipped = false;
  if (flashIdx >= flashDeck.length) {
    const stage = flashStage();
    stage.innerHTML = '';
    confettiBurst(90);
    stage.append(el('div', { class: 'card result-card' },
      el('span', { class: 'result-emoji' }, '🃏'),
      el('h2', null, 'Deck finished!'),
      el('p', null, `You mastered ${S.knownCards.length} cards so far. Cards you grade "Got it" come back on a spaced schedule.`),
      el('div', { class: 'result-actions' },
        el('button', { class: 'btn gold', onclick: () => startDeck({ review: true }) }, '🔁 Review again'),
        el('button', { class: 'btn', onclick: () => startDeck({ fresh: true }) }, '🔄 Fresh deck'),
        el('button', { class: 'btn ghost', onclick: () => showView('quiz') }, '⚡ Quiz time'))));
    return;
  }
  renderFlashStage();
}

/* =====================================================================
   VIEW: MATCH GAME
   ===================================================================== */
let matchState = null;
let matchAreaEl = null;
VIEWS.match = () => {
  const wrap = el('div');
  wrap.append(el('h2', { class: 'section-title' }, '🧩 Match Attack'),
    el('p', { class: 'section-sub' }, 'Click a term, then its definition. Match all 6 pairs — flawless runs earn bonus XP!'));

  const setup = el('div', { class: 'setup-bar' });
  const scopeSel = el('select', null,
    el('option', { value: 'all' }, 'All units'),
    DATA.study.map((u, i) => el('option', { value: String(i) }, `Unit ${i + 1}: ${u.title}`)));
  setup.append(
    el('label', null, 'Word pool', scopeSel),
    el('button', { class: 'btn gold', onclick: () => startMatch(scopeSel.value) }, '▶ Start round'));
  if (S.matchBest) setup.append(el('span', { style: 'margin-left:auto;align-self:center;font-weight:800;color:var(--muted);font-size:.85rem' }, `⚡ Best time: ${fmtTime(S.matchBest)}`));
  const board = el('div', { id: 'match-area' });
  matchAreaEl = board;
  wrap.append(setup, board);
  if (matchState) renderMatchBoard();
  return wrap;
};

function matchArea() { return matchAreaEl || $('#match-area'); }

function startMatch(scope) {
  if (matchState && matchState.timerId) clearInterval(matchState.timerId);
  const pool = scope === 'all' ? vocabAll : vocabAll.filter(v => unitOfTopic.get(v.topicId) === +scope);
  const n = Math.min(6, pool.length);
  const picked = shuffle(pool).slice(0, n);
  matchState = {
    pairs: picked.map(p => ({ term: p.term, def: p.def, topicId: p.topicId })),
    left: shuffle(picked.map(p => ({ text: p.term, id: p.term }))),
    right: shuffle(picked.map(p => ({ text: p.def, id: p.term }))),
    sel: null, done: 0, wrongClicks: 0, t0: Date.now(), timerId: null
  };
  matchState.timerId = setInterval(() => {
    const tEl = $('#match-timer');
    if (tEl && matchState) tEl.textContent = fmtTime((Date.now() - matchState.t0) / 1000);
  }, 500);
  renderMatchBoard();
}

function renderMatchBoard() {
  const area = matchArea();
  if (!area) return;
  area.innerHTML = '';
  const m = matchState;
  area.append(el('div', { class: 'match-hud' },
    el('span', { class: 'pill' }, '⏱️ ', el('span', { id: 'match-timer' }, '0:00')),
    el('span', { class: 'pill' }, `✅ ${m.done}/${m.pairs.length}`),
    el('span', { class: 'pill' }, `❌ ${m.wrongClicks}`)));

  const board = el('div', { class: 'match-board' });
  board.append(el('div', { class: 'match-colhead' }, '📖 Terms'),
    el('div', { class: 'match-colhead' }, '📝 Definitions'));
  const mkTile = (item, side) => {
    const tile = el('button', { class: 'match-tile', 'data-side': side, 'data-id': item.id },
      item.text);
    tile.addEventListener('click', () => matchClick(tile, side, item.id));
    return tile;
  };
  m.left.forEach(it => board.append(mkTile(it, 'left')));
  m.right.forEach(it => board.append(mkTile(it, 'right')));
  area.append(board);
}

function matchClick(tile, side, id) {
  const m = matchState;
  if (!m || tile.classList.contains('done')) return;
  beep('click');
  if (side === 'left') {
    $$('.match-tile.sel', matchArea()).forEach(t => t.classList.remove('sel'));
    tile.classList.add('sel');
    m.sel = { tile, id };
    return;
  }
  if (!m.sel) return;
  if (m.sel.id === id) {
    m.sel.tile.classList.add('done'); m.sel.tile.classList.remove('sel');
    tile.classList.add('done');
    m.sel.tile.disabled = tile.disabled = true;
    m.sel = null; m.done++;
    addXP(3);
    beep('correct');
    if (m.done === m.pairs.length) {
      clearInterval(m.timerId);
      const secs = (Date.now() - m.t0) / 1000;
      const flawless = m.wrongClicks === 0;
      if (flawless) unlock('match_flawless');
      let bonus = flawless ? 15 : 0;
      if (secs < 30 && flawless) { bonus += 10; }
      if (bonus) addXP(bonus);
      S.matchBest = S.matchBest === null ? secs : Math.min(S.matchBest, secs);
      save();
      confettiBurst(flawless ? 140 : 70);
      matchArea().append(el('div', { class: 'card match-result' },
        el('span', { class: 'result-emoji' }, flawless ? '🏆' : '🎉'),
        el('h2', null, `All matched in ${fmtTime(secs)}!`),
        el('p', null, flawless ? `Flawless! +${15 + (secs < 30 ? 10 : 0)} bonus XP` : `Wrong clicks: ${m.wrongClicks}. Try a flawless run for bonus XP!`),
        el('div', { class: 'result-actions' },
          el('button', { class: 'btn gold', onclick: startMatchAgain }, '▶ Play again'),
          el('button', { class: 'btn ghost', onclick: () => showView('quiz') }, '⚡ Quiz time'))));
    }
  } else {
    m.wrongClicks++;
    tile.classList.add('wrong');
    setTimeout(() => tile.classList.remove('wrong'), 400);
    beep('wrong');
  }
}
function startMatchAgain() {
  const sel = $('.setup-bar select');
  startMatch(sel ? sel.value : 'all');
}

/* =====================================================================
   VIEW: QUIZ ARENA
   ===================================================================== */
let quizConfig = { scope: 'all', count: 10 };
let quiz = null;

const SCOPE_LABELS = {
  all: 'Mixed review', eoc: '🥇 Official EOC questions',
  daily: '📅 Daily Challenge', unit: 'Unit challenge', topic: 'Topic sprint'
};

VIEWS.quiz = () => {
  const wrap = el('div');
  wrap.append(el('h2', { class: 'section-title' }, '⚡ Quiz Arena'),
    el('p', { class: 'section-sub' }, 'Correct answers = XP. Fast answers & streaks = even more XP. Three lives — use them wisely!'));

  if (quiz && quiz.live) { renderQuizPlay(); return el('div'); }

  const setup = el('div', { class: 'card' });
  const scopeSel = el('select', null,
    el('option', { value: 'all' }, '🎲 Mixed review (all units)'),
    el('option', { value: 'blitz' }, '⚡ Blitz (60-second sprint)'),
    el('option', { value: 'daily' }, '📅 Daily Challenge (weakest benchmarks)'),
    el('option', { value: 'eoc' }, '🥇 Official EOC questions'),
    DATA.study.map((u, i) => el('option', { value: 'unit:' + i }, `Unit ${i + 1}: ${u.title}`)));
  scopeSel.value = quizConfig.scope;
  const countSel = el('select', null,
    [5, 10, 15, 20].map(n => el('option', { value: String(n) }, `${n} questions`)));
  countSel.value = String(quizConfig.count || 10);  const heartsSel = el('select', null,
    el('option', { value: '3' }, '❤️❤️❤️ Classic (3 lives)'),
    el('option', { value: '1' }, '💀 Sudden death (1 life)'),
    el('option', { value: '99' }, '🌿 Zen (no lives)'),
    el('option', { value: 'practice' }, '🧘 Practice (no timer, no pressure)'));

  setup.append(
    el('div', { style: 'display:flex;gap:12px;flex-wrap:wrap;align-items:end' },
      el('label', { style: 'display:grid;gap:4px;font-size:.8rem;font-weight:800;color:var(--muted)' }, 'Game mode', scopeSel),
      el('label', { style: 'display:grid;gap:4px;font-size:.8rem;font-weight:800;color:var(--muted)' }, 'Length', countSel),
      el('label', { style: 'display:grid;gap:4px;font-size:.8rem;font-weight:800;color:var(--muted)' }, 'Lives', heartsSel),
      el('button', { class: 'btn gold big', onclick: () => {
        const v = scopeSel.value;
        quizConfig = v.startsWith('unit:')
          ? { scope: 'unit', unit: +v.split(':')[1], count: +countSel.value }
          : { scope: v, count: +countSel.value };
        quizConfig.lives = heartsSel.value === 'practice' ? 99 : +heartsSel.value;
        quizConfig.practice = heartsSel.value === 'practice';
        startQuiz();
      } }, '🚀 Start quiz')));

  if (S.bestQuizPct) wrap.append(el('p', { style: 'color:var(--muted);font-weight:700;margin-top:12px' },
    `Best quiz score: ${S.bestQuizPct}% · EOC best: ${S.eocBestPct || '—'}%`));
  wrap.append(setup);
  wrap.append(el('p', { style: 'color:var(--muted);font-size:.78rem;margin-top:10px' },
    '🥇 Official EOC questions are adapted from Florida\'s released end-of-course assessment materials (FLDOE).'));
  return wrap;
};

function buildPool(cfg) {
  let pool;
  if (cfg.scope === 'eoc') pool = allQuestions.filter(q => q.official);
  else if (cfg.scope === 'custom') pool = allQuestions.filter(q => !q.official && cfg.benches.includes(q.bench));
  else if (cfg.scope === 'topic') pool = allQuestions.filter(q => q.topicId === cfg.topicId);
  else if (cfg.scope === 'unit') {
    const benches = new Set(DATA.study[cfg.unit].topics.map(t => t.code));
    pool = allQuestions.filter(q => benches.has(q.bench));
  } else if (cfg.scope === 'daily') {
    const notDone = Object.keys(DATA.practice).filter(b => !masteryOf(b).done);
    const focus = (notDone.length ? notDone : Object.keys(DATA.practice)).slice(0, 12);
    pool = allQuestions.filter(q => !q.official && focus.includes(q.bench));
  } else pool = allQuestions;
  return pool;
}

function startQuiz() {
  let pool = shuffle(buildPool(quizConfig));
  const len = quizConfig.scope === 'daily' ? 5 : Math.min(quizConfig.count, pool.length);
  if (!pool.length) { toast('😅', 'No questions for that scope yet!', 'Try another unit.'); return; }
  quiz = {
    live: true, pool: pool.slice(0, len), idx: 0, correct: 0, combo: 0, bestCombo: 0,
    lives: quizConfig.lives ?? 3, fast: 0, t0: Date.now(),
    timerId: null, answered: false, daily: quizConfig.scope === 'daily',
    practice: !!quizConfig.practice,
    blitz: quizConfig.scope === 'blitz',
    onboarding: !!quizConfig.onboarding,
    challenge: quizConfig.challenge || null,
    endAt: quizConfig.scope === 'blitz' ? Date.now() + 60000 : 0
  };
  if (quiz.blitz) { quiz.lives = 99; quiz.pool = shuffle(buildPool({ scope: 'all' })); }
  renderQuizPlay();
}

function renderQuizPlay() {
  const app = $('#app');
  app.innerHTML = '';
  const wrap = el('div', { class: 'quiz-shell' });

  if (quiz.idx >= quiz.pool.length || quiz.lives <= 0) { renderQuizResult(wrap); app.append(wrap); return; }

  const q = quiz.pool[quiz.idx];
  quiz.answered = false;

  const hud = el('div', { class: 'quiz-hud' },
    el('span', { class: 'pill' }, `Q ${quiz.idx + 1}/${quiz.pool.length}`),
    el('span', { class: 'pill combo' }, `🔥 combo ×${quiz.combo}`),
    quiz.practice
      ? el('span', { class: 'pill' }, '🧘 Practice — no timer')
      : quiz.lives < 99
        ? el('span', { class: 'pill lives' }, '❤️'.repeat(Math.max(0, quiz.lives)) + '🖤'.repeat(Math.max(0, 3 - quiz.lives)))
        : el('span', { class: 'pill' }, '🌿 Zen mode'),
    el('span', { class: 'pill' }, `⭐ ${quiz.correct} right`));

  if (quiz.blitz) {
    const blitzPill = el('span', { class: 'pill', id: 'blitz-clock' }, '⏱️ 60s');
    hud.append(blitzPill);
    quiz.blitzTimer = setInterval(() => {
      if (!quiz || !quiz.live) { clearInterval(quiz && quiz.blitzTimer); return; }
      const left = Math.max(0, Math.ceil((quiz.endAt - Date.now()) / 1000));
      const b = $('#blitz-clock');
      if (b) b.textContent = `⏱️ ${left}s`;
      if (left <= 0) { clearInterval(quiz.blitzTimer); renderQuizResult($('#app .quiz-shell')); }
    }, 250);
  }

  const timer = quiz.practice ? null : el('div', { class: 'quiz-timer', id: 'quiz-timer' }, el('div', { class: 'fill', id: 'timer-fill' }));

  const choices = el('div', { class: 'choices' });
  const card = el('div', { class: 'q-card' },
    el('span', { class: 'q-topic-chip' }, q.bench ? `SS.7.CG · ${q.bench.replace('SS.7.CG.', '')}` : 'Question'),
    el('p', { class: 'q-prompt' }, q.prompt),
    choices);

  wrap.append(hud);
  if (timer) wrap.append(timer);
  wrap.append(card);
  wrap.append(el('div', { class: 'quiz-actions', id: 'quiz-actions' }));
  app.append(wrap);

  q.shuffled = shuffle(q.choices.map((text, i) => ({ text, i })));
  q.shuffled.forEach((c, pos) => {
    const btn = el('button', { class: 'choice' },
      el('span', { class: 'key' }, String(pos + 1)), el('span', null, c.text));
    btn.addEventListener('click', () => answerQuiz(btn, c.i, q));
    choices.append(btn);
  });

  quiz.qStart = Date.now();
  if (!quiz.practice) {
    const tick = () => {
      if (!quiz || !quiz.live || quiz.answered) return;
      const fill = $('#timer-fill');
      const bar = $('#quiz-timer');
      if (!fill) return;
      const elapsed = (Date.now() - quiz.qStart) / 1000;
      const p = Math.max(0, 1 - elapsed / 15);
      fill.style.transform = `scaleX(${p})`;
      fill.classList.toggle('low', p < .3);
      if (bar) bar.classList.toggle('pulse', p < .3);
      if (p <= 0) { answerQuiz(null, -1, q); return; }
      quiz.timerId = requestAnimationFrame(tick);
    };
    quiz.timerId = requestAnimationFrame(tick);
  }
}

function answerQuiz(btn, choiceIdx, q) {
  if (quiz.answered) return;
  quiz.answered = true;
  if (quiz.timerId) { cancelAnimationFrame(quiz.timerId); clearInterval(quiz.timerId); }
  const good = choiceIdx === q.answer;
  const secs = (Date.now() - quiz.qStart) / 1000;

  $$('.choice', $('#app')).forEach((c, i) => {
    c.disabled = true;
    const mapped = q.shuffled[i];
    if (mapped.i === q.answer) c.classList.add('correct');
    if (btn === c && !good) c.classList.add('wrong');
  });

  S.totalAnswered++;
  const m = masteryOf(q.bench);
  if (good) {
    S.totalCorrect++;
    quiz.correct++;
    quiz.combo++;
    quiz.bestCombo = Math.max(quiz.bestCombo, quiz.combo);
    if (secs < 6) { quiz.fast++; S.speedCorrect++; }
    if (q.bench) {
      m.streak = (m.streak || 0) + 1;
      m.hits = (m.hits || 0) + 1;
      m.last = Date.now();
      if (m.streak >= 2 && !m.done) { m.done = true; toast('🛡️', `Benchmark mastered: ${q.bench}!`, '★★★ unlocked'); }
      S.mastery[q.bench] = m;
    }
    let xp = 10 + Math.min(quiz.combo, 5) * 2 + (secs < 6 ? 5 : 0);
    // crit: ~8% of correct answers pay out big — pure felt-reward math
    const crit = Math.random() < 0.08;
    if (crit) { xp += 20; toast('💥', 'CRITICAL HIT!', `+${xp} XP — nice shot!`, true); confettiBurst(70); beep('achieve'); }
    if (quiz.blitz) xp += 2; // blitz pays a touch more per answer
    quiz.lastXP = xp;
    quiz.lastCrit = crit;
    addXP(xp);
    if (!crit) beep('correct');
    if (quiz.combo >= 5) { confettiBurst(60); unlock('streak5'); }
    checkAchievements();
  } else {
    quiz.combo = 0;
    quiz.lives = quiz.lives >= 99 ? 99 : quiz.lives - 1;
    if (q.bench) {
      m.streak = 0;
      m.miss = (m.miss || 0) + 1;
      m.last = Date.now();
      S.mastery[q.bench] = m;
    }
    // hidden: same question missed twice in one quiz
    quiz.wrongCount = quiz.wrongCount || {};
    quiz.wrongCount[q.prompt] = (quiz.wrongCount[q.prompt] || 0) + 1;
    if (quiz.wrongCount[q.prompt] >= 2) unlock('double_trouble');
    beep('wrong');
  }
  save();

  const fb = el('div', { class: 'feedback ' + (good ? 'good' : 'bad') },
    el('strong', null, good
      ? `${quiz.lastCrit ? '💥 CRITICAL! ' : '✅ Correct! '}+${quiz.lastXP} XP`
      : `❌ Not quite — the answer is: ${q.choices[q.answer]}`),
    q.explanation ? el('span', null, q.explanation) : null);

  const actions = $('#quiz-actions');
  actions.innerHTML = '';
  actions.append(fb);
  if (quiz.blitz) {
    // sprint: no waiting — brief feedback, auto-advance
    if (Date.now() < quiz.endAt) {
      setTimeout(() => { quiz.idx++; renderQuizPlay(); }, 450);
    } else {
      renderQuizResult($('#app .quiz-shell'));
    }
    return;
  }
  const next = el('button', { class: 'btn gold', onclick: () => { quiz.idx++; renderQuizPlay(); } },
    quiz.idx + 1 >= quiz.pool.length || quiz.lives <= 0 ? 'See results 🏁' : 'Next question →');
  actions.append(next);
  next.focus({ preventScroll: true });
}

function renderQuizResult(wrap) {
  quiz.live = false;
  if (quiz.blitzTimer) clearInterval(quiz.blitzTimer);
  if (quiz.timerId) { cancelAnimationFrame(quiz.timerId); clearInterval(quiz.timerId); }
  const isBlitz = quiz.blitz;
  const total = isBlitz ? Math.max(1, quiz.correct) : quiz.pool.length;
  const pct = isBlitz ? Math.min(100, Math.round(quiz.correct / 12 * 100)) : Math.round(quiz.correct / total * 100);
  const secs = (Date.now() - quiz.t0) / 1000;
  if (!isBlitz && pct > S.bestQuizPct && quiz.pool.every(q => !q.official)) { S.bestQuizPct = pct; }
  if (quizConfig.scope === 'eoc' && pct > S.eocBestPct) S.eocBestPct = pct;
  if (isBlitz) { S.blitzBest = Math.max(S.blitzBest || 0, quiz.correct); unlock('blitzer'); }
  if (pct === 100 && !isBlitz) unlock('perfect');
  checkAchievements();
  save();

  const verdict = isBlitz ? ['⚡', 'Blitz over!', 'gold'] : pct >= 90 ? ['🏆', 'Legendary!', 'gold'] : pct >= 70 ? ['🎉', 'Great job!', 'good'] : pct >= 50 ? ['💪', 'Good effort!', 'mid'] : ['📚', 'Keep studying!', 'low'];
  if (pct >= 70) confettiBurst(pct >= 90 ? 200 : 110);

  if (quiz.daily) {
    const today = new Date().toDateString();
    if (S.dailyDone !== today) {
      S.dailyDone = today;
      addXP(25);
      toast('📅', 'Daily Challenge complete!', '+25 XP bonus. See you tomorrow!');
    }
  }

  const sameSettings = () => startQuiz();
  const actions = [];
  if (quiz.onboarding) {
    // placement result: encourage, reward, and hand ONE clear next step
    if (!S.onboarded) {
      S.onboarded = true;
      addXP(150);
      toast('🎖️', 'Welcome bonus!', '+150 XP — consider yourself leveled up!', true);
    }
    const nextBoss = Object.keys(DATA.practice).find(b => !masteryOf(b).done) || Object.keys(DATA.practice)[0];
    wrap.innerHTML = '';
    wrap.append(el('div', { class: 'card result-card' },
      el('span', { class: 'result-emoji' }, '🎉'),
      el('h2', null, `You scored ${quiz.correct}/${total}!`),
      el('p', { style: 'font-family:var(--display);font-weight:700;font-size:1.15rem' },
        pct >= 60 ? "You're already better than you think." : 'Every expert started exactly here. Let\'s build up!'),
      el('p', { style: 'color:var(--muted)' }, 'Your eagle companion is ready. Time for your first real challenge:'),
      el('div', { class: 'result-actions' },
        el('button', { class: 'btn gold big', onclick: () => { boss = { live: true, manual: nextBoss, queue: [nextBoss], used: {}, current: null, answered: false }; nextBossQuestion(); showView('boss'); } },
          `⚔️ Your first boss awaits: ${nextBoss.replace('SS.7.CG.', '')}`))));
    quiz = null;
    return;
  }

  // loot chest keyed to performance
  let chest;
  if (isBlitz) {
    chest = null;
  } else {
    chest = el('div', { class: 'chest-wrap' },
      el('button', { class: 'chest', onclick: e => {
        const btn = e.currentTarget;
        btn.disabled = true;
        const rewards = [
          { xp: pct >= 70 ? 50 : 20, label: 'XP bonus!' },
          { freeze: 1, label: '🔥 Streak freeze earned!' },
          { dbl: 1, label: '⚡ Double XP on your next quiz!' }
        ];
        const r = rewards[Math.floor(Math.random() * rewards.length)];
        if (r.xp) addXP(r.xp);
        if (r.freeze) { S.streakFreezes = (S.streakFreezes || 0) + 1; save(); }
        if (r.dbl) { S.doubleXpNext = true; save(); }
        S.chestsOpened = (S.chestsOpened || 0) + 1;
        if (S.chestsOpened >= 5) unlock('chest_lord');
        save();
        confettiBurst(90);
        beep('achieve');
        btn.textContent = r.label;
        btn.style.pointerEvents = 'none';
      }, class: 'btn gold big' }, '🎁 Open your chest'));
  }

  // challenge link: same seeded questions for a friend
  const seed = Math.random().toString(36).slice(2, 8);
  const challengeLink = `${location.origin}${location.pathname}#/challenge/${seed}`;

  const resultCode = isBlitz ? null : `${seed.slice(0, 3).toUpperCase()}-${pct.toString(36).toUpperCase()}`;

  wrap.innerHTML = '';
  const card = el('div', { class: 'card result-card' },
    el('span', { class: 'result-emoji' }, verdict[0]),
    el('h2', null, verdict[1]),
    el('p', { style: 'color:var(--muted);font-weight:700' },
      isBlitz ? `${quiz.correct} correct in 60 seconds${S.blitzBest ? ` · best: ${S.blitzBest}` : ''}`
        : quiz.lives <= 0 ? 'Out of lives!' : quiz.daily ? 'Daily Challenge' : quiz.challenge ? 'Friend challenge' : SCOPE_LABELS[quizConfig.scope] || 'Quiz'),
    el('div', { class: 'result-stats' },
      isBlitz ? statTile('accent-gold', quiz.correct, 'Correct')
        : statTile('accent-gold', pct + '%', 'Score'),
      statTile('accent-blue', isBlitz ? fmtTime(secs) : `${quiz.correct}/${total}`, isBlitz ? 'Time' : 'Correct'),
      statTile('accent-red', quiz.bestCombo, 'Best combo'),
      statTile('accent-green', fmtTime(secs), 'Time')),
    chest,
    el('div', { class: 'result-actions' },
      el('button', { class: 'btn gold big', onclick: sameSettings }, '▶ One more round (same settings)'),
      el('button', { class: 'btn', onclick: () => { quiz = null; showView('quiz'); } }, '⚙️ Change mode')),
    el('div', { class: 'result-actions', style: 'margin-top:8px' },
      el('button', { class: 'btn ghost', onclick: () => {
        const url = challengeLink;
        const ta = el('textarea', { style: 'position:fixed;opacity:0' }, url);
        window.document.body.append(ta);
        ta.select();
        try { window.document.execCommand('copy'); toast('⚡', 'Challenge link copied!', 'Send it to a friend — you battle the same 10 questions.'); }
        catch { toast('🔗', 'Challenge ready!', url); }
        ta.remove();
      } }, '⚡ Challenge a friend')),
    quiz.challenge ? el('div', { style: 'margin-top:10px' },
      el('p', { style: 'font-weight:800;font-size:.9rem' }, `Your result code: ${resultCode}`),
      el('div', { style: 'display:flex;gap:8px;justify-content:center;flex-wrap:wrap' },
        el('input', { id: 'opp-code', placeholder: "Paste friend's code (e.g. ABC-4T)", style: 'padding:9px 12px;border:1.5px solid var(--line-strong);border-radius:10px;font:inherit;width:210px' }),
        el('button', { class: 'btn', onclick: () => {
          const v = ($('#opp-code') || {}).value || '';
          const m = v.trim().match(/^([A-Z0-9]{3})-([0-9A-Z]+)$/i);
          if (!m) { toast('😅', 'That code looks off', 'It should look like ABC-4T.'); return; }
          const oppPct = parseInt(m[2], 36);
          if (Number.isNaN(oppPct)) { toast('😅', 'That code looks off', 'Try again.'); return; }
          toast(oppPct > pct ? '😤' : '🏆', oppPct > pct ? `${m[1]} wins: ${oppPct}% vs your ${pct}%` : `You win: ${pct}% vs ${oppPct}%!`,
            oppPct > pct ? 'Rematch!' : 'Send them a rematch challenge!');
        } }, 'Compare'))) : null,
    el('p', { style: 'color:var(--muted);font-size:.85rem;margin-top:10px' },
      `${S.streakDays}-day streak going · ${S.streakDays > 0 ? "tomorrow's Daily Challenge is ready 🔥" : 'start a streak tomorrow 🔥'}`));
  wrap.append(card);
  quiz = null;
}

/* =====================================================================
   VIEW: BOSS BATTLE (adaptive mastery)
   ===================================================================== */
let boss = null;
const BOSS_FACES = ['😤', '😟', '😌', '😎'];
const MASTERY_STALE_MS = 7 * 864e5; // mastered benchmarks get spot-checked weekly

function masteryStale(code) {
  const m = masteryOf(code);
  if (!m.done) return false;
  return !m.last || Date.now() - m.last > MASTERY_STALE_MS;
}

VIEWS.boss = () => {
  const wrap = el('div');
  wrap.append(
    el('div', { class: 'boss-intro' },
      el('span', { class: 'boss-emoji' }, '👑'),
      el('h2', { class: 'section-title' }, 'Boss Battle: 40 Benchmarks'),
      el('p', { class: 'section-sub' }, 'Every civics benchmark is a mini-boss. Answer 2 questions in a row correctly to defeat it — one miss and the boss heals. Defeat all 40 to become the Constitution Master!')));

  const doneCount = Object.values(S.mastery).filter(m => m.done).length;
  const staleCount = Object.keys(DATA.practice).filter(masteryStale).length;
  wrap.append(el('p', { class: 'boss-progress', style: 'text-align:center' },
    `Defeated: ${doneCount} / ${Object.keys(DATA.practice).length}` + (staleCount ? ` · 🕰️ ${staleCount} need a spot check` : '')));

  const grid = el('div', { class: 'boss-grid' });
  Object.keys(DATA.practice).forEach(code => {
    const m = masteryOf(code);
    const face = masteryStale(code) ? '🕰️' : m.done ? BOSS_FACES[3] : m.streak === 1 ? BOSS_FACES[2] : m.streak < 0 || (m.seen && !m.done) ? BOSS_FACES[1] : BOSS_FACES[0];
    grid.append(el('button', { class: 'boss-tile ' + (masteryStale(code) ? 'stale' : m.done ? 'mastered' : m.streak === 1 ? 'almost' : m.seen ? 'hurt' : ''), title: bossTitle(code) + ' — tap to battle!', onclick: () => { beep('click'); boss = { live: true, manual: code, queue: [code], used: {}, current: null, answered: false }; nextBossQuestion(); } },
      el('span', { class: 'face' }, face),
      el('span', null, code.replace('SS.7.CG.', ''))));
  });
  wrap.append(grid);

  if (boss && boss.live && boss.q) {
    wrap.append(el('p', { style: 'text-align:center;color:var(--muted);font-weight:700' }, '⚔️ A battle is in progress — jump back in!'));
    wrap.append(el('div', { class: 'result-actions', style: 'justify-content:center;margin-top:8px' },
      el('button', { class: 'btn gold big', onclick: bossPlayScreen }, 'Return to battle'),
      el('button', { class: 'btn ghost big', onclick: () => { boss = null; showView('boss'); } }, 'Leave battle')));
  } else {
    wrap.append(el('div', { class: 'result-actions', style: 'justify-content:center;margin-top:8px' },
      el('button', { class: 'btn red big', onclick: startBossBattle }, doneCount ? '⚔️ Continue the battle' : '⚔️ Begin the battle')));
  }
  return wrap;
};

function startBossBattle() {
  const all = Object.keys(DATA.practice);
  const remaining = all.filter(b => !masteryOf(b).done);
  const stale = all.filter(masteryStale);
  boss = {
    live: true,
    queue: shuffle(remaining.length ? remaining : stale.length ? stale : all),
    used: {},               // bench -> set of question prompts used this battle (anti-repeat)
    current: null, answered: false
  };
  nextBossQuestion();
}

/* boss identity: name + taunt per benchmark */
function bossTitle(code) {
  const t = DATA.study.flatMap(u => u.topics).find(x => x.code === code);
  return t ? t.title : code;
}
const BOSS_TAUNTS = [
  '"Nothing gets past me!"', '"You call THAT studying?"', '"Good luck — you\'ll need it."',
  '"I\'ve flunked better students than you."', '"Two in a row? Ha!"', '"My HP says otherwise."',
  '"Come back with a textbook."', '"Is that your final answer?"'
];
function bossTaunt(code) { return BOSS_TAUNTS[(code.charCodeAt(7) + code.charCodeAt(9)) % BOSS_TAUNTS.length]; }

function nextBossQuestion() {
  if (!boss) return;
  const all = Object.keys(DATA.practice);
  if (!boss.manual) boss.queue = boss.queue.filter(b => !masteryOf(b).done);
  if (!boss.queue.length) {
    const stale = all.filter(masteryStale);
    if (stale.length) {
      // all defeated — but some mastered benchmarks are stale: run spot checks
      boss.spot = true;
      boss.queue = shuffle(stale);
      toast('🕰️', 'Spot check!', 'Some mastered benchmarks are due for a refresher. One right answer refreshes them.');
    } else {
      boss.live = false;
      confettiBurst(250);
      toast('👑', 'ALL BENCHMARKS MASTERED!', 'You are the Constitution Master!', true);
      showView('boss');
      return;
    }
  }
  boss.current = boss.queue[0];
  // never serve the same question twice in one battle (kills answer-pattern gaming)
  const used = boss.used[boss.current] || (boss.used[boss.current] = []);
  let list = (DATA.practice[boss.current] || []).filter(q => !used.includes(q.prompt));
  if (!list.length) { boss.used[boss.current] = []; list = DATA.practice[boss.current] || []; }
  const q = shuffle(list)[0];
  if (!used.includes(q.prompt)) used.push(q.prompt);
  boss.q = Object.assign({ bench: boss.current }, q);
  const m = masteryOf(boss.current);
  m.seen = true; S.mastery[boss.current] = m; save();
  bossPlayScreen();
}


/* Boss question rendering — full-play variant keeps its own screen */
function bossPlayScreen() {
  const app = $('#app');
  app.innerHTML = '';
  const wrap = el('div', { class: 'quiz-shell' });
  const q = boss.q;
  boss.answered = false;

  const remaining = Object.keys(DATA.practice).length - Object.values(S.mastery).filter(m => m.done).length;
  const bm = masteryOf(q.bench);
  const hp = bm.done ? 1 : 1 - Math.min(bm.streak || 0, 2) / 2; // spot check = full bar
  wrap.append(
    el('div', { class: 'quiz-hud' },
      el('span', { class: 'pill combo' }, `⚔️ ${q.bench}`),
      el('span', { class: 'pill' }, `🛡️ ${remaining} bosses left`),
      bm.streak && !bm.done ? el('span', { class: 'pill' }, `🔥 streak ${bm.streak}/2`) : null),
    el('div', { class: 'boss-head' },
      el('div', { class: 'boss-name' }, `${bm.done && !masteryStale(q.bench) ? 'Elite ' : ''}${bossTitle(q.bench)}`),
      el('p', { class: 'boss-taunt' }, bossTaunt(q.bench)),
      el('div', { class: 'boss-hp' }, el('div', { class: 'hp-fill', style: `transform:scaleX(${hp})` }))),
    el('div', { class: 'q-card' },
    el('span', { class: 'q-topic-chip' }, `Boss: ${q.bench}`),
    el('p', { class: 'q-prompt' }, q.prompt),
    (() => {
      const choices = el('div', { class: 'choices' });
      q.shuffled = shuffle(q.choices.map((text, i) => ({ text, i })));
      q.shuffled.forEach((c, pos) => {
        const btn = el('button', { class: 'choice' },
          el('span', { class: 'key' }, String(pos + 1)), el('span', null, c.text));
        btn.addEventListener('click', () => answerBoss(btn, c.i, q));
        choices.append(btn);
      });
      return choices;
    })()),
    el('div', { class: 'quiz-actions', id: 'quiz-actions' }));
  app.append(wrap);
}

function answerBoss(btn, choiceIdx, q) {
  if (boss.answered) return;
  boss.answered = true;
  const good = choiceIdx === q.answer;
  S.totalAnswered++;

  $$('.choice', $('#app')).forEach((c, i) => {
    c.disabled = true;
    const mapped = q.shuffled[i];
    if (mapped.i === q.answer) c.classList.add('correct');
    if (btn === c && !good) c.classList.add('wrong');
  });

  const m = masteryOf(q.bench);
  m.last = Date.now();
  const spot = m.done;
  if (good) {
    S.totalCorrect++;
    m.streak = (m.streak || 0) + 1;
    m.hits = (m.hits || 0) + 1;
    addXP(spot ? 6 : 12 + (m.streak >= 2 ? 8 : 0));
    beep('correct');
    if (m.streak >= 2 && !m.done) {
      m.done = true;
      boss.queue.shift();
      toast('🛡️', `${q.bench} defeated!`, 'Boss down — next one incoming.');
      confettiBurst(80);
    } else if (spot) {
      // already mastered (spot check / practice run) — leave the queue
      boss.queue.shift();
      S.spotChecks = (S.spotChecks || 0) + 1;
      if (boss.manual) toast('✅', 'Practice run complete!', 'Benchmark refreshed.');
    }
  } else {
    m.streak = 0;
    m.miss = (m.miss || 0) + 1;
    beep('wrong');
  }
  S.mastery[q.bench] = m;
  save();
  checkAchievements();

  const actions = $('#quiz-actions');
  actions.append(el('div', { class: 'feedback ' + (good ? 'good' : 'bad') },
    el('strong', null, good ? '✅ Direct hit!' : `❌ The boss counters — answer: ${q.choices[q.answer]}`),
    q.explanation ? el('span', null, q.explanation) : null));
  const next = el('button', { class: 'btn gold', onclick: () => nextBossQuestion() },
    good && m.done ? 'Next boss →' : good ? 'Strike again →' : 'Retry the boss →');
  actions.append(next);
  next.focus({ preventScroll: true });
}

/* =====================================================================
   VIEW: VIDEO LIBRARY — curated YouTube lessons per unit
   ===================================================================== */
let videoSel = { unit: 0 };

function ytSearchUrl(ui) {
  return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(
    `florida civics EOC ${unitName(ui)}`);
}

function videoCard(v) {
  const card = el('div', { class: 'video-card' });
  const thumb = el('div', { class: 'video-thumb' },
    el('img', { src: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`, alt: '', loading: 'lazy' }),
    el('span', { class: 'video-play' }, '▶'));
  const open = () => {
    card.innerHTML = '';
    card.append(el('div', { class: 'video-embed' },
      el('iframe', {
        src: `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0`,
        allow: 'autoplay; encrypted-media; picture-in-picture',
        allowfullscreen: '', title: v.title
      })));
    beep('click');
  };
  thumb.addEventListener('click', open);
  card.append(thumb,
    el('h3', { class: 'video-title' }, v.title),
    el('div', { class: 'video-meta' },
      el('span', { class: 'video-channel' }, v.channel),
      el('a', { class: 'video-open', href: `https://www.youtube.com/watch?v=${v.id}`, target: '_blank', rel: 'noopener' }, 'YouTube ↗')));
  return card;
}

VIEWS.videos = () => {
  const wrap = el('div');
  wrap.append(el('h2', { class: 'section-title' }, '🎬 Video Library'),
    el('p', { class: 'section-sub' }, 'Real YouTube lessons matched to the unit you pick — Crash Course plus Florida EOC teachers. Tap a thumbnail to play it right here.'));

  const sel = el('select', null,
    DATA.study.map((u, i) => el('option', { value: String(i) }, `Unit ${i + 1}: ${u.title}`)));
  sel.value = String(videoSel.unit);
  const ytLink = el('a', { class: 'btn ghost', href: ytSearchUrl(videoSel.unit), target: '_blank', rel: 'noopener' }, '🔎 More on YouTube');
  sel.addEventListener('change', () => {
    videoSel.unit = +sel.value;
    ytLink.href = ytSearchUrl(videoSel.unit);
    renderUnitVideos();
    beep('click');
  });
  wrap.append(el('div', { class: 'setup-bar' }, el('label', null, 'Unit', sel), ytLink));

  if (DATA.videos.eoc && DATA.videos.eoc.length) {
    const eocRow = el('div', { class: 'video-row' });
    DATA.videos.eoc.forEach(v => eocRow.append(videoCard(v)));
    wrap.append(el('h3', { class: 'subsection' }, '🥇 EOC crash courses (whole-exam reviews)'), eocRow);
  }

  const grid = el('div', { class: 'video-grid', id: 'video-grid' });
  function renderUnitVideos() {
    grid.innerHTML = '';
    (DATA.videos.units[videoSel.unit] || []).forEach(v => grid.append(videoCard(v)));
  }
  wrap.append(el('h3', { class: 'subsection' }, `📚 ${unitName(videoSel.unit)} videos`), grid);
  renderUnitVideos();
  return wrap;
};

/* =====================================================================
   VIEW: NOTE STUDIO — structured note-taking per topic
   ===================================================================== */
let noteSel = { unit: 0, topicId: null };
let noteSaveTimer = null;

function noteText(id) { return (S.notes && S.notes[id]) || ''; }

const NOTE_TEMPLATE = [
  '📌 BIG IDEA',
  '(what is this topic about, in one sentence?)',
  '',
  '🔍 KEY VOCAB',
  'term — meaning in your own words',
  '',
  '🌍 REAL-WORLD EXAMPLE',
  '',
  '❓ QUESTIONS I STILL HAVE',
  ''
].join('\n');

function noteOnInput() {
  const ta = $('#note-text');
  if (!ta || !noteSel.topicId) return;
  const wc = $('#note-words');
  if (wc) wc.textContent = `${ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0} words`;
  clearTimeout(noteSaveTimer);
  noteSaveTimer = setTimeout(() => {
    S.notes[noteSel.topicId] = ta.value;
    save();
    const ind = $('#note-saved');
    if (ind) { ind.hidden = false; setTimeout(() => { if (ind) ind.hidden = true; }, 1400); }
  }, 600);
}

function noteInsert(text) {
  const ta = $('#note-text');
  if (!ta) return;
  const pos = ta.selectionStart !== undefined ? ta.selectionStart : ta.value.length;
  const end = ta.selectionEnd !== undefined ? ta.selectionEnd : pos;
  ta.value = ta.value.slice(0, pos) + text + ta.value.slice(end);
  ta.selectionStart = ta.selectionEnd = pos + text.length;
  ta.focus();
  noteOnInput();
  beep('click');
}

function noteExport() {
  const lines = ['Civics Quest — my notes', '='.repeat(30), ''];
  DATA.study.forEach((u, ui) => {
    lines.push(`UNIT ${ui + 1} — ${u.title}`);
    u.topics.forEach(t => {
      const txt = noteText(t.id).trim();
      if (!txt) return;
      lines.push('', `  [${t.code}] ${t.title}`, '  ' + '-'.repeat(Math.min(60, t.title.length + 8)));
      txt.split('\n').forEach(l => lines.push('  ' + l));
    });
    lines.push('');
  });
  const body = lines.join('\n');
  try {
    const blob = new Blob([body], { type: 'text/plain' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'civics-quest-notes.txt' });
    window.document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('⬇️', 'Notes exported!', 'civics-quest-notes.txt downloaded.');
  } catch {
    try { navigator.clipboard.writeText(body); toast('📋', 'Notes copied!', 'Paste them anywhere to save.'); }
    catch { toast('😅', 'Export unavailable', 'Your browser blocked downloads here.'); }
  }
}

VIEWS.notes = () => {
  const wrap = el('div');
  wrap.append(el('h2', { class: 'section-title' }, '📝 Note Studio'),
    el('p', { class: 'section-sub' }, 'Pick a topic, take notes with a guided scaffold, and pull in the summary and vocabulary with one tap. Everything autosaves in your browser — and you can export it all.'));

  const layout = el('div', { class: 'notes-layout' });
  const side = el('div', { class: 'unit-list' });
  const main = el('div', { class: 'notes-main' });

  function renderSide() {
    side.innerHTML = '';
    DATA.study.forEach((u, i) => {
      const b = el('button', { class: 'unit-btn' + (i === noteSel.unit ? ' active' : ''), onclick: () => { noteSel.unit = i; noteSel.topicId = DATA.study[i].topics[0].id; renderSide(); renderMain(); beep('click'); } },
        el('span', null, `${i + 1}. ${u.title}`));
      side.append(b);
    });
    side.append(el('div', { style: 'height:6px' }));
    DATA.study[noteSel.unit].topics.forEach(t => {
      const has = !!noteText(t.id).trim();
      side.append(el('button', { class: 'unit-btn note-topic' + (t.id === noteSel.topicId ? ' active' : ''), onclick: () => { noteSel.topicId = t.id; renderSide(); renderMain(); beep('click'); } },
        el('span', null, (has ? '📝 ' : '· ') + t.title),
        has ? el('span', { class: 'badge' }, 'notes') : null));
    });
  }

  function renderMain() {
    main.innerHTML = '';
    const t = topicById.get(noteSel.topicId) || DATA.study[noteSel.unit].topics[0];
    noteSel.topicId = t.id;
    const ta = el('textarea', { id: 'note-text', spellcheck: 'true', placeholder: 'Start typing your notes for this topic…' });
    ta.value = noteText(t.id);
    ta.addEventListener('input', noteOnInput);
    ta.addEventListener('keydown', e => { // Tab inserts indent instead of leaving the editor
      if (e.key === 'Tab') { e.preventDefault(); noteInsert('  '); }
    });

    main.append(el('div', { class: 'card notes-card' },
      el('div', { class: 'topic-head' },
        el('span', { class: 'code-chip' }, t.code),
        el('h3', null, t.title)),
      el('details', { class: 'note-info' },
        el('summary', null, '📚 Quick facts for this topic (summary, example & vocab — tap to copy them in)'),
        el('div', { class: 'note-info-body' },
          el('p', null, t.summary),
          t.example ? el('p', { style: 'color:var(--muted)' }, 'Example: ' + t.example) : null,
          el('div', { class: 'vocab-chips' },
            (t.vocabulary || []).map(([term, def]) =>
              el('button', { onclick: () => noteInsert(`\n${term} — ${def}\n`) }, term))))),
      el('div', { class: 'notes-toolbar' },
        el('button', { class: 'megl-emoji', title: 'Insert the guided template', onclick: () => { if (!ta.value.trim()) { ta.value = NOTE_TEMPLATE; noteOnInput(); } } }, '🧱 Template'),
        el('button', { class: 'megl-emoji', title: 'Insert the topic summary', onclick: () => noteInsert(`\n📌 BIG IDEA: ${t.summary}\n`) }, '📋 Summary'),
        el('button', { class: 'megl-emoji', title: 'Export every note as a text file', onclick: noteExport }, '⬇️ Export all'),
        el('span', { class: 'note-meta', id: 'note-words' }, `${ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0} words`),
        el('span', { class: 'note-meta saved', id: 'note-saved', hidden: true }, '✓ saved')),
      ta,
      el('p', { class: 'note-hint' }, 'Autosaves as you type · Tab indents · notes stay on this device')));
  }

  layout.append(side, main);
  wrap.append(layout);
  if (!noteSel.topicId) noteSel.topicId = DATA.study[noteSel.unit].topics[0].id;
  renderSide();
  renderMain();
  return wrap;
};

/* ---------------- weak spots & backup ---------------- */
function weakestBenchmarks(n = 3) {
  return Object.keys(DATA.practice)
    .map(code => {
      const m = masteryOf(code);
      const weakness = (!m.done ? 1 : 0) + (m.miss || 0) * 0.2 + (!m.seen ? 0.3 : 0) - (m.hits || 0) * 0.05;
      const topic = DATA.study.flatMap(u => u.topics).find(t => t.code === code);
      return { code, title: topic ? topic.title : code, weakness, done: m.done };
    })
    .sort((a, b) => b.weakness - a.weakness)
    .slice(0, n);
}

function practiceWeakSpots() {
  const list = weakestBenchmarks(3).map(w => 'SS.7.CG.' + w.code.replace('SS.7.CG.', ''));
  if (!list.length) return;
  quizConfig = { scope: 'custom', benches: list, count: 6 };
  startQuiz();
  showView('quiz');
}

function printReportCard() {
  const lv = levelInfo();
  const rows = DATA.study.map((u, i) => {
    const pct = unitMasteryPct(i);
    return `<tr><td style="padding:6px 10px;border-bottom:1px solid #ddd">${i + 1}. ${esc(u.title)}</td><td style="padding:6px 10px;border-bottom:1px solid #ddd;font-weight:bold;color:${pct >= 70 ? '#1e9a58' : pct >= 40 ? '#b3831f' : '#b23a48'}">${pct}%</td></tr>`;
  }).join('');
  const weak = weakestBenchmarks(3).map(w => `<li>${esc(w.code.replace('SS.7.CG.', ''))} — ${esc(w.title)}</li>`).join('');
  const html = `<html><head><title>Civics Quest — Progress Report</title></head>
<body style="font-family:Georgia,serif;max-width:700px;margin:30px auto;color:#17294b">
<h1 style="border-bottom:3px double #b3831f;padding-bottom:8px">📋 Civics Quest Progress Report</h1>
<p>Level ${lv.lvl} — <b>${esc(lv.title[0])}</b> · ${S.xp} XP · 🔥 ${S.streakDays}-day streak · ${overallMasteryPct()}% of benchmarks mastered</p>
<h3>Benchmarks by unit</h3><table style="border-collapse:collapse;width:100%">${rows}</table>
<h3>Focus areas next</h3><ol>${weak}</ol>
<p style="color:#777;font-size:.85em">Generated ${new Date().toLocaleString()} · from Civics360-aligned practice · civics-quest</p>
<script>window.onload=()=>window.print()<\/script>
</body></html>`;
  try {
    const w = window.open('', '_blank');
    w.document.write(html);
    w.document.close();
  } catch { toast('😅', 'Popup blocked', 'Allow pop-ups for this site to print the report.'); }
}

function printCramSheet(ui) {
  const u = DATA.study[ui];
  const topics = u.topics.map(t => `
    <div style="page-break-inside:avoid;margin-bottom:14px">
      <h3 style="margin:0 0 2px">[${t.code.replace('SS.7.CG.', '')}] ${esc(t.title)}</h3>
      <p style="margin:2px 0"><b>Big idea:</b> ${esc(t.summary)}</p>
      <p style="margin:2px 0"><b>Vocab:</b> ${esc((t.vocabulary || []).map(v => v[0]).join(' · '))}</p>
      <p style="margin:2px 0"><b>Know this:</b> ${esc(t.question || '')} → <i>${esc(t.answer || '')}</i></p>
    </div>`).join('');
  const html = `<html><head><title>Civics Quest — Cram Sheet: ${esc(u.title)}</title></head>
<body style="font-family:Georgia,serif;max-width:740px;margin:26px auto;color:#17294b">
<h1 style="border-bottom:3px double #b3831f;padding-bottom:8px">🦅 Cram Sheet — ${esc(u.title)}</h1>
${topics}
<p style="color:#777;font-size:.85em">From Civics360-aligned study materials · civics-quest</p>
<script>window.onload=()=>window.print()<\/script>
</body></html>`;
  try {
    const w = window.open('', '_blank');
    w.document.write(html);
    w.document.close();
  } catch { toast('😅', 'Popup blocked', 'Allow pop-ups for this site to print the cram sheet.'); }
}

/* ---------------- progress backup (export / import) ---------------- */
function backupExport() {
  try {
    const payload = JSON.stringify({ quest: 1, date: new Date().toISOString(), state: S });
    const code = btoa(unescape(encodeURIComponent(payload)));
    const ta = $('#backup-paste');
    if (ta) ta.value = code;
    try {
      const blob = new Blob([payload], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: 'civics-quest-progress.json' });
      window.document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('⬇️', 'Progress exported!', 'Save the JSON file — or copy the backup code below.');
    } catch {
      toast('📋', 'Backup code ready!', 'Copy the code below to move your progress.');
    }
  } catch { toast('😅', 'Export failed', 'Your browser blocked downloads.'); }
}

function backupImport(code) {
  try {
    let raw = String(code || '').trim();
    if (!raw) { toast('😅', 'Nothing to import', 'Pick a file or paste a backup code first.'); return; }
    if (!raw.startsWith('{')) raw = decodeURIComponent(escape(atob(raw)));
    const data = JSON.parse(raw);
    const state = data.state || data;
    if (!state || typeof state !== 'object' || typeof state.xp !== 'number') throw new Error('bad shape');
    S = Object.assign(defaultState(), state);
    if (!S.notes || typeof S.notes !== 'object') S.notes = {};
    if (!S.cardBoxes || typeof S.cardBoxes !== 'object') S.cardBoxes = {};
    save();
    renderHUD();
    showView('home');
    toast('✅', 'Progress restored!', `Level ${levelInfo().lvl} · ${S.xp} XP is back.`);
  } catch {
    toast('❌', 'Import failed', 'That backup code or file is not valid.');
  }
}

/* ---------------- challenge links (async versus) ---------------- */
function mulberry32(seedNum) {
  return function () {
    seedNum |= 0; seedNum = seedNum + 0x6D2B79F5 | 0;
    let t = Math.imul(seedNum ^ seedNum >>> 15, 1 | seedNum);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function strHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function startChallengeQuiz(seed) {
  if (!dataReady) { setTimeout(() => startChallengeQuiz(seed), 300); return; }
  const rnd = mulberry32(strHash(seed || 'x'));
  const pool = allQuestions.filter(q => !q.official);
  const idxs = pool.map((_, i) => i);
  for (let i = idxs.length - 1; i > 0; i--) { // seeded shuffle — same 10 for everyone with the link
    const j = Math.floor(rnd() * (i + 1));
    [idxs[i], idxs[j]] = [idxs[j], idxs[i]];
  }
  quizConfig = { scope: 'all', count: 10, challenge: seed, lives: 3 };
  quiz = {
    live: true, pool: idxs.slice(0, 10).map(i => pool[i]), idx: 0, correct: 0, combo: 0, bestCombo: 0,
    lives: 3, fast: 0, t0: Date.now(), timerId: null, answered: false, challenge: seed
  };
  showView('quiz');
  renderQuizPlay();
  toast('⚔️', 'Friend challenge loaded!', 'Same 10 questions they took — good luck!');
}

/* ---------------- season: Christmas (Dec 10 – Jan 6) ---------------- */
let xmasToastDone = false;
function xmasCheck() {
  const now = new Date();
  const active = (now.getMonth() === 11 && now.getDate() >= 10) || (now.getMonth() === 0 && now.getDate() <= 6);
  if (!active) return;
  document.body.classList.add('xmas');
  const layer = el('div', { class: 'snow-layer', 'aria-hidden': 'true' });
  for (let i = 0; i < 34; i++) {
    const f = el('span', { class: 'flake' }, ['❄', '❅', '•'][i % 3]);
    f.style.left = (Math.random() * 100) + '%';
    f.style.fontSize = (8 + Math.random() * 12) + 'px';
    f.style.animationDuration = (7 + Math.random() * 9) + 's';
    f.style.animationDelay = (-Math.random() * 12) + 's';
    layer.append(f);
  }
  document.body.append(layer);
}
function spawnSnow() { xmasCheck(); }

/* =====================================================================
   VIEW: STUDYMEGL — random study-buddy matchmaking
   Real people only: visitors connect browser-to-browser over WebRTC
   (PeerJS data channels). One shared lobby slot acts as the rendezvous;
   extra seekers poll until the slot frees up.
   ===================================================================== */
const LOBBY_ID = 'cq-studymegl-lobby-v1';
const MEGL_OPTS = () => ({
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    ]
  },
  debug: 1
});
const MEGL_AVATARS = ['🦅', '🗽', '⚖️', '🏛️', '⭐', '🇺🇸', '🎩', '🗳️', '🎒'];
const MEGL_NAME_ROOTS = ['EagleFan', 'LibertyKid', 'JusticeJr', 'PreamblePro', 'CivicStar', 'BallotBoss', 'CourtKid', 'FreedomFan', 'AmendKid'];

let meglEl = null;
let meglPhaseState = 'idle';   // idle | searching | waiting | chatting | ended | error
let meglPeer = null, meglLobby = null, meglSession = null;
let meglRetryId = null, meglUiTimer = null;
let meglStatus = '', meglStartTs = 0, meglEndMsg = '', meglAttempts = 0, meglDialFails = 0;
let meglMaxAttempts = 6;       // overridable for tests
let meglDialTimeout = 6000;    // ms to wait for the waiter's 'ready'
let meglBusyDelay = 3000;      // base delay between busy-polls
let meglChat = [];
let meglQuiz = null;
let meglTypingSent = 0, meglTypingOff = null;

/* ---------------- human check (captcha) ----------------
   Required once per page load before matchmaking can start.
   Kept in memory only — a refresh asks again. */
let meglVerified = false;
let meglCaptchaCode = '';

function meglDrawCaptcha() {
  const canvas = $('#megl-captcha');
  if (!canvas) return;
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I/L/O/0/1 — too easy to confuse
  meglCaptchaCode = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  const W = canvas.width = 200, H = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#eef3fc';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 4; i++) { // squiggle lines
    ctx.strokeStyle = `hsla(${Math.floor(Math.random() * 360)},70%,55%,.55)`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.random() * W, Math.random() * H);
    ctx.bezierCurveTo(Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H);
    ctx.stroke();
  }
  for (let i = 0; i < 5; i++) { // the code
    ctx.save();
    ctx.translate(24 + i * 38, H / 2 + (Math.random() * 12 - 6));
    ctx.rotate((Math.random() - 0.5) * 0.6);
    ctx.font = 'bold 30px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = `hsl(${Math.floor(Math.random() * 360)},60%,32%)`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meglCaptchaCode[i], 0, 0);
    ctx.restore();
  }
  for (let i = 0; i < 28; i++) { // noise dots
    ctx.fillStyle = 'rgba(20,40,80,.28)';
    ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
}

function meglCaptchaInput(e) {
  const v = e.target.value.trim().toUpperCase();
  if (v === meglCaptchaCode) {
    meglVerified = true;
    beep('correct');
    confettiBurst(30);
    meglRender();
  } else if (v.length >= meglCaptchaCode.length) {
    beep('wrong');
    const wrap = $('#megl-captcha-wrap');
    if (wrap) { wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake'); }
    e.target.value = '';
    meglDrawCaptcha();
  }
}

function meglNickname() {
  if (!S.nickname) {
    S.nickname = meglRandomNick();
    save();
  }
  return S.nickname;
}
function meglAvatar() { return MEGL_AVATARS[Math.floor(Math.random() * MEGL_AVATARS.length)]; }

VIEWS.meet = () => {
  const wrap = el('div');
  wrap.append(el('h2', { class: 'section-title' }, '🤝 StudyMegl'),
    el('p', { class: 'section-sub' }, 'Get paired one-on-one with another real student on this site who clicked the same button and is waiting right now. Text chat over a direct browser-to-browser connection — no accounts, no bots.'));
  const box = el('div', { id: 'megl-box' });
  meglEl = box;
  wrap.append(box);
  meglRender();
  return wrap;
};

function meglRender() {
  if (!meglEl) return;
  clearInterval(meglUiTimer);
  clearInterval(meglCdTimer);
  meglCdTimer = null;
  clearTimeout(meglRetryId);
  const oldInp = $('#megl-input');
  const hadFocus = !!(oldInp && window.document.activeElement === oldInp);
  const keep = meglPhaseState === 'chatting' && oldInp ? oldInp.value : '';
  meglEl.innerHTML = '';
  if (meglPhaseState === 'idle') meglRenderIdle();
  else if (meglPhaseState === 'searching' || meglPhaseState === 'waiting') meglRenderSearching();
  else if (meglPhaseState === 'chatting') meglRenderChat();
  else if (meglPhaseState === 'error') meglRenderError();
  else if (meglPhaseState === 'report') meglRenderReport();
  else meglRenderEnded();
  if (meglPhaseState === 'chatting') {
    const inp = $('#megl-input');
    if (inp) {
      if (keep) inp.value = keep;
      if (hadFocus) { // restore typing position after quiz inserts etc.
        inp.focus();
        try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch {}
      }
    }
    const logEl = $('#megl-log');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
  }
}
function meglUpdateStatus() { const s = $('#megl-status'); if (s) s.textContent = meglStatus; }

/* append one bubble without a full re-render so typing is never interrupted */
function meglAppendMsg(m) {
  const log = $('#megl-log');
  if (!log) { meglRender(); return; }
  log.append(el('div', { class: 'megl-msg ' + m.who }, m.text));
  log.scrollTop = log.scrollHeight;
}

function meglRenderIdle() {
  meglEl.append(el('div', { class: 'card' },
    el('div', { style: 'display:flex;gap:16px;align-items:center;flex-wrap:wrap' },
      el('span', { style: 'font-size:3.4rem' }, '🤝'),
      el('div', { style: 'flex:1;min-width:240px' },
        el('h3', { style: 'margin:0 0 4px' }, 'Find a random study buddy'),
        el('p', { style: 'margin:0;color:var(--muted)' }, 'Real people only: you are connected straight to another visitor\'s browser (WebRTC). If nobody is waiting yet, you hold the queue spot until someone else taps 🤝.'))),
    el('div', { style: 'display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin-top:16px' },
      el('label', { style: 'display:grid;gap:4px;font-size:.8rem;font-weight:800;color:var(--muted)' }, 'Your nickname',
        el('input', { id: 'megl-nick', maxlength: '20', value: meglNickname(), style: 'padding:10px 12px;border:1.5px solid var(--line);border-radius:10px;font:inherit;width:200px',
          onchange: e => { const v = meglSanitizeNick(e.target.value); if (v) { S.nickname = v; save(); } e.target.value = S.nickname; } })),
      el('button', { class: 'btn gold big', id: 'megl-find-btn', disabled: meglVerified ? null : '', title: meglVerified ? '' : 'Solve the human check first', onclick: meglBegin }, '🔍 Find my study buddy')),
    meglVerified
      ? el('p', { style: 'margin:12px 0 0;font-weight:800;color:var(--green-dark)' }, '✅ Human check passed — you\'re good to go!')
      : el('div', { class: 'megl-captcha', id: 'megl-captcha-wrap' },
          el('div', { style: 'flex:1;min-width:200px' },
            el('strong', null, '🤖 Quick human check'),
            el('p', { style: 'margin:2px 0 0;font-size:.82rem;color:var(--muted)' }, 'Type the code below to unlock matchmaking. Required for everyone — no exceptions.')),
          el('canvas', { id: 'megl-captcha', width: '200', height: '64' }),
          el('button', { class: 'megl-emoji', title: 'New code', onclick: () => { meglDrawCaptcha(); const i = $('#megl-captcha-in'); if (i) { i.value = ''; i.focus(); } } }, '🔄'),
          el('input', { id: 'megl-captcha-in', maxlength: '5', placeholder: 'CODE', autocomplete: 'off', style: 'padding:10px 12px;border:1.5px solid var(--line);border-radius:10px;font:inherit;width:140px;letter-spacing:3px;text-transform:uppercase;font-weight:800',
            oninput: meglCaptchaInput })),
    el('div', { class: 'megl-steps' },
      el('div', { class: 'step' }, el('b', null, '1. Tap the button'), 'You enter the queue (or meet whoever is already waiting).'),
      el('div', { class: 'step' }, el('b', null, '2. Chat & quiz 🎲'), 'Say hi, trade study tips, and send each other civics questions.'),
      el('div', { class: 'step' }, el('b', null, '3. Leave anytime'), 'One tap ends the session and frees the queue for the next pair.')),
    el('p', { style: 'margin:14px 0 0;font-size:.85rem;color:var(--muted)' },
      '🛡️ Be kind. Never share personal info (real name, school, address, socials). Use Leave anytime — and tell a trusted adult if anything feels off. Messages send one every 5 seconds (anti-spam cooldown).')));
  if (!meglVerified) setTimeout(meglDrawCaptcha, 0); // canvas must be attached to the DOM first
}

function meglRenderSearching() {
  meglEl.append(el('div', { class: 'card', style: 'text-align:center' },
    el('div', { class: 'megl-radar' },
      el('span', { class: 'ring' }), el('span', { class: 'ring r2' }), el('span', { class: 'ring r3' }), el('span', { class: 'dot' })),
    el('h3', null, meglPhaseState === 'waiting' ? "You're in the queue! 🎉" : 'Searching for a study buddy…'),
    el('p', { style: 'color:var(--muted);font-weight:600', id: 'megl-status' }, meglStatus),
    el('p', { style: 'font-weight:800', id: 'megl-elapsed' }, fmtTime((Date.now() - meglStartTs) / 1000)),
    meglPhaseState === 'waiting'
      ? el('p', { style: 'color:var(--muted);font-size:.9rem' }, 'You hold the queue spot. The moment another student taps 🤝, you get paired automatically — keep this tab open!')
      : null,
    el('button', { class: 'btn ghost', onclick: meglCancel }, 'Cancel')));
  meglUiTimer = setInterval(() => {
    const t = $('#megl-elapsed');
    if (t) t.textContent = fmtTime((Date.now() - meglStartTs) / 1000);
  }, 500);
}

function meglRenderChat() {
  const b = meglSession.buddy;
  meglEl.append(el('div', { class: 'card' },
    el('div', { class: 'megl-buddy' },
      el('span', { class: 'megl-avatar' }, b.avatar),
      el('div', { style: 'flex:1;min-width:160px' },
        el('strong', { style: 'font-size:1.05rem' }, b.name),
        el('div', { style: 'color:var(--muted);font-size:.82rem;font-weight:700' },
          el('span', { class: 'live-dot' }), `Level ${b.level ?? '?'} · direct browser-to-browser`)),
      el('button', { class: 'megl-emoji', title: 'Report this buddy and end the chat', onclick: meglReport }, '🚩'),
      el('button', { class: 'btn red', onclick: meglLeave }, 'Leave')),
    meglQuiz ? meglQuizCard() : null,
    el('div', { class: 'megl-log', id: 'megl-log' },
      meglChat.map(m => el('div', { class: 'megl-msg ' + m.who }, m.text))),
    el('div', { id: 'megl-typing', style: 'margin:6px 2px 0;font-size:.8rem;color:var(--muted);font-weight:700', hidden: !meglSession.theirTyping },
      el('span', { class: 'typing-dots' }, el('i'), el('i'), el('i')), ` ${b.name} is typing…`),
    el('div', { class: 'megl-inputrow' },
      ['👍', '🔥', '😂', '🇺🇸', '🧠'].map(e2 => el('button', { class: 'megl-emoji', onclick: () => meglSendText(e2) }, e2)),
      el('button', { class: 'megl-emoji', title: 'Send a civics question for you both to answer', onclick: meglSendQuiz }, '🎲 Quiz them'),
      el('input', { id: 'megl-input', type: 'text', maxlength: '400', placeholder: 'Type a message… (Enter to send)',
        onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); meglSendFromInput(); } },
        oninput: meglTypingPing }),
      el('button', { class: 'btn', id: 'megl-send', onclick: meglSendFromInput }, 'Send')),
    el('p', { id: 'megl-cd-hint', class: 'megl-cd-hint', hidden: true })));
  meglCdStartTick();
  meglCdTick();
}

function meglRenderEnded() {
  meglEl.append(el('div', { class: 'card result-card' },
    el('span', { class: 'result-emoji' }, '👋'),
    el('h2', null, 'Session ended'),
    el('p', { style: 'color:var(--muted);font-weight:600' }, meglEndMsg || 'Your study session ended.'),
    el('div', { class: 'result-actions' },
      el('button', { class: 'btn gold', onclick: () => { meglPhaseState = 'idle'; meglRender(); } }, '🔍 Find another buddy'))));
}

function meglRenderError() {
  meglEl.append(el('div', { class: 'card result-card' },
    el('span', { class: 'result-emoji' }, '📡'),
    el('h2', null, 'Matchmaking unavailable'),
    el('p', { style: 'color:var(--muted);font-weight:600;max-width:34rem;margin:8px auto' }, meglEndMsg),
    el('div', { class: 'result-actions' },
      el('button', { class: 'btn gold', onclick: () => { meglBegin(); } }, '🔄 Try again'),
      el('button', { class: 'btn ghost', onclick: () => { meglPhaseState = 'idle'; meglRender(); } }, 'Back'))));
}

/* ---------------- networking ---------------- */
function meglBegin() {
  if (!meglVerified) {
    toast('🤖', 'Human check required', 'Type the code from the captcha to unlock matchmaking.');
    beep('wrong');
    const wrap = $('#megl-captcha-wrap');
    if (wrap) { wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake'); }
    const inp = $('#megl-captcha-in');
    if (inp) inp.focus();
    return;
  }
  meglEnsurePeerLib(() => {
    const nickInput = $('#megl-nick');
    if (nickInput) {
      const v = nickInput.value.trim().slice(0, 20);
      if (v) { S.nickname = v; save(); }
    }
    meglChat = []; meglQuiz = null;
    meglStatus = 'Connecting to matchmaking…';
    meglStartTs = Date.now();
    meglAttempts = 0;
    meglPhaseState = 'searching';
    meglRender();
    meglAttemptClaim();
  });
}

/* PeerJS is only needed for StudyMegl — load it on demand (~50 KB saved for
   everyone who never opens the Meet tab) */
function meglEnsurePeerLib(cb) {
  if (typeof Peer !== 'undefined') { cb(); return; }
  if (window.__peerLibLoading) {
    const iv = setInterval(() => {
      if (typeof Peer !== 'undefined') { clearInterval(iv); cb(); }
    }, 100);
    return;
  }
  window.__peerLibLoading = true;
  meglStatus = 'Loading the matchmaking library…';
  meglUpdateStatus();
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js';
  s.onload = () => { window.__peerLibLoading = false; cb(); };
  s.onerror = () => {
    window.__peerLibLoading = false;
    meglStatus = 'Could not load the matchmaking library. Check your internet and try again.';
    meglUpdateStatus();
    toast('😢', 'Matchmaking unavailable', 'The StudyMegl service could not load. Check your internet connection and refresh the page.');
  };
  document.head.append(s);
}

/* Map PeerJS error types to plain-English status messages */
function meglErrMessage(type) {
  switch (type) {
    case 'network':
    case 'socket-error':
    case 'socket-closed':
      return "Can't reach the matchmaking service (network) — retrying…";
    case 'server-error':
      return 'Matchmaking service trouble (server) — retrying…';
    case 'peer-unavailable':
      return 'They just got matched — keep looking…';
    case 'browser-incompatible':
      return 'This browser cannot run matchmaking (WebRTC missing).';
    default:
      return `Matchmaking hiccup (${type || 'unknown'}) — retrying…`;
  }
}

/*
  Claim-first flow: try to grab the lobby slot directly. Success = you are the
  waiter (only ONE signaling connection needed). If the slot is taken, tear the
  claim peer down and open a random-id peer to dial the holder instead.
  Attempts are capped with a growing delay so a blocked/down service can never
  cause an endless retry loop.
*/
function meglAttemptClaim() {
  if (meglPhaseState !== 'searching') return;
  meglStatus = meglAttempts === 0
    ? 'Checking the queue…'
    : `Reconnecting… (attempt ${meglAttempts}/${meglMaxAttempts})`;
  meglUpdateStatus();

  meglTeardownPeers();
  let settled = false;
  const lp = new Peer(LOBBY_ID, MEGL_OPTS());
  meglLobby = lp;
  meglPeer = lp;
  lp.on('open', () => {
    if (meglPhaseState !== 'searching' || meglLobby !== lp) { try { lp.destroy(); } catch {} return; }
    settled = true;
    meglPhaseState = 'waiting';
    meglStatus = "You're first in the queue!";
    meglRender();
  });
  lp.on('error', err => {
    if (settled) return;
    settled = true;
    if (meglLobby === lp) { meglLobby = null; }
    if (meglPeer === lp) { meglPeer = null; }
    try { lp.destroy(); } catch {}
    if (err && err.type === 'unavailable-id' && meglPhaseState === 'searching') {
      meglDialFlow();
    } else if (meglPhaseState === 'searching') {
      meglServiceFail(meglErrMessage(err && err.type));
    }
  });
  lp.on('disconnected', () => { try { lp.reconnect(); } catch {} });
  lp.on('connection', conn => meglOnIncoming(conn));
}

/* Slot was taken: create a fresh random-id peer and dial the holder */
function meglDialFlow() {
  if (meglPhaseState !== 'searching') return;
  meglStatus = 'Someone is waiting — connecting…';
  meglUpdateStatus();
  meglTeardownPeers();
  meglPeer = new Peer(MEGL_OPTS());
  meglPeer.on('open', () => { if (meglPhaseState === 'searching') meglDialWaiter(); });
  meglPeer.on('error', e => {
    if (meglPhaseState !== 'searching') return;
    meglServiceFail(meglErrMessage(e.type));
  });
  meglPeer.on('disconnected', () => { if (meglPeer) { try { meglPeer.reconnect(); } catch {} } });
}

function meglDialWaiter() {
  if (meglPhaseState !== 'searching' || !meglPeer) return;
  meglStatus = 'Connecting to the waiting buddy…';
  meglUpdateStatus();
  let done = false;
  const conn = meglPeer.connect(LOBBY_ID, { reliable: true });
  const failTimer = setTimeout(() => fail('Connection too slow — retrying…', 'dial'), meglDialTimeout);
  const fail = (msg, kind) => {
    if (done || meglPhaseState !== 'searching') return;
    done = true;
    clearTimeout(failTimer);
    try { conn.close(); } catch {}
    if (kind === 'busy') meglBusyRetry(msg);
    else meglDialFail(msg);
  };
  conn.on('data', d => {
    if (done) return;
    if (d && d.t === 'ready') {
      try { conn.send({ t: 'hello', name: meglNickname(), level: levelInfo().lvl }); } catch { fail('Connection lost — retrying…'); }
    } else if (d && d.t === 'match') {
      done = true;
      clearTimeout(failTimer);
      meglStartSession(conn, 'guest', { name: meglSanitizeNick(String(d.name || '')), level: +d.level || null, avatar: d.avatar });
    } else if (d && d.t === 'busy') {
      fail('Queue busy — retrying…', 'busy');
    }
  });
  conn.on('close', () => fail('They just got matched — keep looking…', 'dial'));
  conn.on('error', () => fail('Connection hiccup — retrying…', 'dial'));
}

function meglGiveUp() {
  meglCleanup();
  meglPhaseState = 'error';
  meglEndMsg = "Couldn't reach the matchmaking service. It may be temporarily down — or blocked on your network (some school and work Wi-Fi filters block it). You can try again in a few minutes!";
  meglRender();
  beep('wrong');
}

function meglOnIncoming(conn) {
  const busy = () => {
    try { conn.send({ t: 'busy' }); setTimeout(() => conn.close(), 300); } catch {}
  };
  if (meglPhaseState !== 'waiting' || !meglLobby) {
    conn.on('open', busy);
    return;
  }
  // NOTE: attach the data handler before 'open' — the peer may send its
  // hello the instant the channel opens, before an open-handler round-trip.
  conn.on('data', d => {
    if (d && d.t === 'hello' && meglPhaseState === 'waiting') {
      try { conn.send({ t: 'match', name: meglNickname(), level: levelInfo().lvl, avatar: meglAvatar() }); } catch {}
      meglStartSession(conn, 'host', { name: meglSanitizeNick(String(d.name || '')), level: +d.level || null });
    } else if (d && d.t === 'hello') {
      busy();
    }
  });
  conn.on('open', () => {
    if (meglPhaseState !== 'waiting') { busy(); return; }
    try { conn.send({ t: 'ready' }); } catch {}
  });
  conn.on('error', () => {});
}

function meglStartSession(conn, role, buddy) {
  clearTimeout(meglRetryId);
  clearInterval(meglUiTimer);
  meglSession = {
    conn, role,
    buddy: {
      name: buddy.name || 'Study buddy',
      level: buddy.level || null,
      avatar: buddy.avatar || meglAvatar()
    },
    theirTyping: false, hb: null, scoreMe: 0, scoreThem: 0
  };
  meglChat = [];
  meglQuiz = null;
  conn.on('data', d => meglOnData(d));
  conn.on('close', () => { if (meglPhaseState === 'chatting') meglEnded('Your buddy disconnected.'); });
  conn.on('error', () => { if (meglPhaseState === 'chatting') meglEnded('Connection problem.'); });
  meglSession.hb = setInterval(() => { try { conn.send({ t: 'ping' }); } catch {} }, 5000);
  meglAttempts = 0;
  meglDialFails = 0;
  meglPhaseState = 'chatting';
  meglChat.push({ who: 'sys', text: '🛡️ No personal info (real name, school, phone, socials). Be kind — use 🚩 to report anything that feels wrong.' });
  meglChat.push({ who: 'sys', text: `Matched with ${meglSession.buddy.name}! Say hi 👋 and try 🎲 Quiz them.` });
  meglRender();
  unlock('buddy1');
  confettiBurst(100);
  beep('level');
  if (currentView !== 'meet') toast('🤝', 'Matched with a study buddy!', 'Open the Meet tab to chat.');
}

/* ---------------- session data ---------------- */
function meglOnData(d) {
  if (!meglSession || !d || typeof d !== 'object') return;
  switch (d.t) {
    case 'ping':
      try { meglSession.conn.send({ t: 'pong' }); } catch {}
      break;
    case 'msg': {
      const text = meglMaskText(String(d.text || '').slice(0, 500));
      if (!text) break;
      meglChat.push({ who: 'them', text, ts: Date.now() });
      if (meglChat.length > 200) meglChat.shift();
      meglSession.theirTyping = false;
      const tEl = $('#megl-typing');
      if (tEl) tEl.hidden = true;
      meglAppendMsg(meglChat[meglChat.length - 1]); // targeted append — never steals input focus
      if (currentView !== 'meet') toast('💬', 'New message!', `${meglSession.buddy.name}: ${text.slice(0, 60)}`);
      beep('click');
      break;
    }
    case 'typing':
      meglSession.theirTyping = !!d.on;
      {
        const t = $('#megl-typing');
        if (t) t.hidden = !meglSession.theirTyping;
      }
      break;
    case 'quiz':
      meglQuiz = { q: d.q, myPick: null, theirPick: null, revealed: false };
      meglRender();
      toast('🎲', 'Quiz time!', `A ${d.q.bench || 'civics'} question from ${meglSession.buddy.name}`);
      beep('click');
      break;
    case 'quizAnswer':
      if (meglQuiz) { meglQuiz.theirPick = d.pick; meglMaybeReveal(); }
      break;
    case 'reveal':
      if (meglQuiz) meglApplyReveal(d.correctPos, d.explanation);
      break;
    case 'bye':
      meglEnded('Your buddy said goodbye. 👋');
      break;
    case 'flag':
      meglEnded('Your buddy flagged this chat and left. If anything felt wrong, tell a trusted adult — you did nothing wrong.');
      break;
  }
}

/* ---------------- safety: content filter & report ----------------
   Outgoing: block profanity and anything that looks like personal info
   (emails, phone numbers, links). Incoming: mask the same categories so a
   rule-bending buddy can't spray them into the chat. */
const MEGL_BANNED_WORDS = [
  'ass', 'arse', 'asshole', 'bastard', 'bitch', 'bollocks', 'boobs', 'bullshit',
  'cunt', 'dick', 'dumbass', 'fag', 'faggot', 'fuck', 'fucking', 'goddamn',
  'hell', 'hoe', 'horny', 'kys', 'nigga', 'nigger', 'penis', 'porn', 'pussy',
  'rape', 'retard', 'sex', 'shit', 'slut', 'twat', 'vagina', 'whore', 'wtf'
];
const MEGL_BANNED_RE = MEGL_BANNED_WORDS
  .map(w => new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i'));
const MEGL_PII_RE = [
  /[\w.+-]+@[\w-]+\.[\w.-]+/,                       // email
  /(https?:\/\/|www\.)\S*/i,                       // link (even a bare scheme)
  /\b[\w-]{2,}\.(com|net|org|edu|gov|io|link|xyz|me|gg)\b/i, // bare domain
  /\b\(?(\d{3})\)?[-. ]?(\d{3})[-. ]?(\d{4})\b/,    // phone number
  /\bsnap(chat)?\b|\binsta(gram)?\b|\bdiscord\b|\btiktok\b/i // social handles bait
];
const MEGL_PII_LABEL = '[hidden — no personal info]';

function meglCheckText(text) {
  const t = String(text || '');
  const pii = MEGL_PII_RE.some(re => re.test(t));
  const prof = MEGL_BANNED_RE.some(re => re.test(t));
  return { blocked: pii || prof, pii, prof };
}

function meglMaskText(text) {
  let t = String(text || '');
  MEGL_PII_RE.forEach(re => { t = t.replace(new RegExp(re.source, 'gi'), MEGL_PII_LABEL); });
  MEGL_BANNED_RE.forEach(re => { t = t.replace(new RegExp(re.source, 'gi'), m => '▅'.repeat(Math.max(3, m.length))); });
  return t;
}

function meglSanitizeNick(v) {
  let n = String(v || '').replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!n || MEGL_BANNED_RE.some(re => re.test(n))) n = meglRandomNick();
  return n;
}
function meglRandomNick() {
  return MEGL_NAME_ROOTS[Math.floor(Math.random() * MEGL_NAME_ROOTS.length)] + (10 + Math.floor(Math.random() * 90));
}

/* report flow: flag the chat, end it, and hand the student a summary to show
   a trusted adult */
let meglReportInfo = null;
function meglReport() {
  const buddy = meglSession ? meglSession.buddy.name : 'Unknown';
  const log = meglChat.slice(-30).map(m => `[${m.who === 'me' ? 'you' : m.who === 'them' ? 'them' : 'system'}] ${m.text}`).join('\n');
  if (meglSession) { try { meglSession.conn.send({ t: 'flag' }); } catch {} }
  meglReportInfo = { buddy, when: new Date().toLocaleString(), log };
  meglCleanup();
  meglPhaseState = 'report';
  meglRender();
  beep('wrong');
}

function meglRenderReport() {
  const r = meglReportInfo || { buddy: 'Unknown', when: '', log: '' };
  meglEl.append(el('div', { class: 'card result-card' },
    el('span', { class: 'result-emoji' }, '🚩'),
    el('h2', null, 'Report filed — chat ended'),
    el('p', { style: 'color:var(--muted);font-weight:600;max-width:36rem;margin:8px auto' },
      'You did the right thing by reporting. Now do one more: tell a trusted adult (a parent, teacher, or school counselor) today. You can show them this summary.'),
    el('div', { class: 'megl-report-box' },
      el('strong', null, `Buddy: ${r.buddy}`),
      el('div', { style: 'color:var(--muted);font-size:.82rem' }, `Ended: ${r.when}`),
      el('pre', null, r.log || '(no messages)')),
    el('p', { style: 'font-size:.85rem;color:var(--muted)' }, 'If anyone is pressuring you for personal info or making you uncomfortable online, you can also reach Kidsafe/Childhelp at 1-800-422-4453 (US).'),
    el('div', { class: 'result-actions' },
      el('button', { class: 'btn gold', onclick: () => { meglPhaseState = 'idle'; meglRender(); } }, '🔍 Find another buddy'),
      el('button', { class: 'btn ghost', onclick: () => { meglPhaseState = 'idle'; meglRender(); } }, 'Back'))));
}

/* ---------------- send cooldown (anti-spam) ----------------
   One message every meglCooldownMs. Enforced inside the send gate itself
   (not just the UI), with the deadline tracked in three places — a closure
   variable, save-state, and a dedicated storage key — so refreshing the
   page or clearing one of them can't reset it. Future-dated tampering is
   clamped so it can't extend the lock either. */
let meglCooldownMs = 5000;
let meglCdDeadline = 0;
let meglCdTimer = null;
const MEGL_CD_KEY = 'cq-megl-cd';

function meglCdBackup() {
  try {
    const v = parseFloat(localStorage.getItem(MEGL_CD_KEY));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch { return 0; }
}

function meglCooldownRemaining() {
  const now = Date.now();
  const cap = now + meglCooldownMs; // a tampered future date can't out-wait this
  const deadlines = [
    meglCdDeadline,
    (S.meglLastSend > 0 ? Math.min(S.meglLastSend, now) : 0) + meglCooldownMs,
    Math.min(meglCdBackup(), now) + meglCooldownMs
  ];
  return Math.max(0, ...deadlines.map(d => Math.min(d, cap) - now));
}

function meglStampCooldown() {
  const now = Date.now();
  meglCdDeadline = now + meglCooldownMs;
  S.meglLastSend = now;
  try { localStorage.setItem(MEGL_CD_KEY, String(now)); } catch {}
  save();
  meglCdStartTick();
}

function meglCdStartTick() {
  if (meglCdTimer) return;
  meglCdTimer = setInterval(meglCdTick, 100);
}

function meglCdTick() {
  if (meglPhaseState !== 'chatting') { clearInterval(meglCdTimer); meglCdTimer = null; return; }
  const rem = meglCooldownRemaining();
  const btn = $('#megl-send');
  const hint = $('#megl-cd-hint');
  if (rem > 0) {
    if (btn) { btn.disabled = true; btn.textContent = `⏳ ${(rem / 1000).toFixed(1)}s`; }
    if (hint) { hint.hidden = false; hint.textContent = `⏳ Anti-spam cooldown — next message in ${(rem / 1000).toFixed(1)}s`; }
  } else {
    if (btn) { btn.disabled = false; btn.textContent = 'Send'; }
    if (hint) hint.hidden = true;
  }
}

function meglShowCooldownBlock(rem) {
  const hint = $('#megl-cd-hint');
  if (hint) { hint.hidden = false; hint.textContent = `⏳ Cooldown active — wait ${(rem / 1000).toFixed(1)}s before sending again`; }
  const btn = $('#megl-send');
  if (btn) { btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake'); }
  beep('wrong');
}

function meglSendText(text) {
  if (!meglSession || !text) return false;
  const rem = meglCooldownRemaining();
  if (rem > 0) { meglShowCooldownBlock(rem); return false; }
  const t = String(text).slice(0, 400);
  const chk = meglCheckText(t);
  if (chk.blocked) {
    const hint = $('#megl-cd-hint');
    if (hint) {
      hint.hidden = false;
      hint.textContent = chk.pii
        ? '🛡️ Blocked: never send personal info (real name, school, phone, socials, links).'
        : '🛡️ Blocked: that word isn\'t allowed here. Keep it kind!';
    }
    const btn = $('#megl-send');
    if (btn) { btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake'); }
    beep('wrong');
    return false;
  }
  meglChat.push({ who: 'me', text: t });
  if (meglChat.length > 200) meglChat.shift();
  try { meglSession.conn.send({ t: 'msg', text: t }); } catch {}
  clearTimeout(meglTypingOff);
  try { meglSession.conn.send({ t: 'typing', on: false }); } catch {}
  meglStampCooldown();
  meglAppendMsg(meglChat[meglChat.length - 1]); // targeted append — keeps input focus & text
  beep('click');
  return true;
}
function meglSendFromInput() {
  const inp = $('#megl-input');
  if (inp && inp.value.trim()) {
    if (meglSendText(inp.value.trim())) inp.value = '';
  }
}

function meglTypingPing() {
  if (!meglSession) return;
  const now = Date.now();
  if (now - meglTypingSent > 1500) {
    meglTypingSent = now;
    try { meglSession.conn.send({ t: 'typing', on: true }); } catch {}
  }
  clearTimeout(meglTypingOff);
  meglTypingOff = setTimeout(() => {
    if (meglSession) { try { meglSession.conn.send({ t: 'typing', on: false }); } catch {} }
  }, 1800);
}

/* ---------------- quiz each other ---------------- */
function meglBuildQuestion() {
  const q = allQuestions[Math.floor(Math.random() * allQuestions.length)];
  const shuffled = shuffle(q.choices.map((text, i) => ({ text, i })));
  return {
    prompt: q.prompt,
    choices: shuffled.map(c => c.text),
    correctPos: shuffled.findIndex(c => c.i === q.answer),
    explanation: q.explanation,
    bench: q.bench ? q.bench.replace('SS.7.CG.', '') : ''
  };
}

/* ---------------- quiz each other ----------------
   Answer privacy: the sender transmits ONLY prompt + choices + bench.
   correctPos and the explanation stay local; once both players have picked,
   the sender grades locally and broadcasts the reveal. */
function meglBuildQuestion() {
  const q = allQuestions[Math.floor(Math.random() * allQuestions.length)];
  const shuffled = shuffle(q.choices.map((text, i) => ({ text, i })));
  return {
    prompt: q.prompt,
    choices: shuffled.map(c => c.text),
    correctPos: shuffled.findIndex(c => c.i === q.answer),
    explanation: q.explanation,
    bench: q.bench ? q.bench.replace('SS.7.CG.', '') : ''
  };
}

function meglSendQuiz() {
  if (!meglSession) return;
  const rem = meglCooldownRemaining();
  if (rem > 0) { meglShowCooldownBlock(rem); return; }
  const q = meglBuildQuestion();
  meglQuiz = { q, qLoc: { correctPos: q.correctPos, explanation: q.explanation }, myPick: null, theirPick: null, revealed: false };
  try { meglSession.conn.send({ t: 'quiz', q: { prompt: q.prompt, choices: q.choices, bench: q.bench } }); } catch {}
  meglStampCooldown();
  meglRender();
}

function meglPickAnswer(pos) {
  if (!meglQuiz || meglQuiz.myPick !== null) return;
  meglQuiz.myPick = pos;
  try { meglSession.conn.send({ t: 'quizAnswer', pick: pos }); } catch {}
  meglMaybeReveal();
}

function meglMaybeReveal() {
  if (!meglQuiz || meglQuiz.myPick === null || meglQuiz.theirPick === null) { meglRender(); return; }
  if (meglQuiz.qLoc) {
    // I sent this question — grade locally, then broadcast the answer
    const reveal = { t: 'reveal', correctPos: meglQuiz.qLoc.correctPos, explanation: meglQuiz.qLoc.explanation || '' };
    try { meglSession.conn.send(reveal); } catch {}
    meglApplyReveal(reveal.correctPos, reveal.explanation);
  } else {
    // I received this question — wait for the sender's reveal
    meglRender();
  }
}

function meglApplyReveal(correctPos, explanation) {
  if (!meglQuiz || meglQuiz.revealed) return;
  meglQuiz.q.correctPos = correctPos;
  meglQuiz.q.explanation = explanation || meglQuiz.q.explanation || '';
  meglQuiz.revealed = true;
  // NOTE: two independent checks — both players can be right on the same question,
  // and both sides must count the other's correct answer the same way.
  if (meglQuiz.myPick === meglQuiz.q.correctPos) {
    meglSession.scoreMe++;
    addXP(8);
    confettiBurst(40);
  }
  if (meglQuiz.theirPick === meglQuiz.q.correctPos) {
    meglSession.scoreThem++;
  }
  meglRender();
}

function meglQuizCard() {
  const q = meglQuiz.q;
  const card = el('div', { class: 'megl-quiz' });
  card.append(
    el('strong', null, `🎲 ${q.bench || 'Civics'} challenge — you vs ${meglSession.buddy.name}`),
    el('p', { style: 'font-weight:600;margin:8px 0' }, q.prompt));
  if (meglQuiz.revealed) {
    q.choices.forEach((c, i) => {
      const isCorrect = i === q.correctPos;
      const isMine = i === meglQuiz.myPick;
      const isTheirs = i === meglQuiz.theirPick;
      let label = c;
      if (isCorrect) {
        const pickers = [];
        if (isMine) pickers.push('you');
        if (isTheirs) pickers.push(meglSession.buddy.name);
        label += ' ✅ correct' + (pickers.length ? ` — ${pickers.join(' & ')} picked this` : '');
      } else {
        if (isMine) label += ' (you)';
        if (isTheirs) label += ` (${meglSession.buddy.name})`;
      }
      card.append(el('div', { class: 'choice ' + (isCorrect ? 'correct' : isMine ? 'wrong' : '') }, label));
    });
    if (q.explanation) card.append(el('p', { style: 'margin:8px 0 0;font-size:.9rem' }, q.explanation));
    card.append(el('p', { style: 'font-weight:800;margin:6px 0 0' },
      `Score — you: ${meglSession.scoreMe} · ${meglSession.buddy.name}: ${meglSession.scoreThem}`));
  } else {
    q.choices.forEach((c, i) => {
      const btn = el('button', { class: 'choice', disabled: meglQuiz.myPick !== null ? '' : null },
        el('span', { class: 'key' }, String(i + 1)), el('span', null, c));
      btn.addEventListener('click', () => meglPickAnswer(i));
      card.append(btn);
    });
    if (meglQuiz.myPick !== null) {
      card.append(el('p', { style: 'font-weight:700;color:var(--muted);margin:8px 0 0' }, 'Answer locked! Waiting for your buddy…'));
    }
  }
  return card;
}

/* ---------------- teardown ---------------- */
function meglTeardownPeers() {
  if (meglLobby) { try { meglLobby.destroy(); } catch {} meglLobby = null; }
  if (meglPeer) { try { meglPeer.destroy(); } catch {} meglPeer = null; }
}

function meglCleanup() {
  clearInterval(meglUiTimer);
  clearInterval(meglCdTimer);
  meglCdTimer = null;
  clearTimeout(meglRetryId);
  clearTimeout(meglTypingOff);
  if (meglSession) {
    clearInterval(meglSession.hb);
    try { meglSession.conn.close(); } catch {}
    meglSession = null;
  }
  meglTeardownPeers();
  meglQuiz = null;
}

function meglRetry(msg, delay) {
  if (meglPhaseState !== 'searching') return;
  meglStatus = `${msg || 'Searching…'} (attempt ${meglAttempts}/${meglMaxAttempts})`;
  meglUpdateStatus();
  clearTimeout(meglRetryId);
  // growing delay so a down/blocked service is never hammered in a tight loop
  const wait = Math.min(1500 * meglAttempts, 7000) + Math.random() * 1000;
  meglRetryId = setTimeout(meglAttemptClaim, wait);
}

/* a service-level failure (network / server down): counts toward the give-up cap */
function meglServiceFail(msg) {
  if (meglPhaseState !== 'searching') return;
  meglAttempts++;
  if (meglAttempts > meglMaxAttempts) { meglGiveUp(); return; }
  meglRetry(msg);
}

/* the holder's connection keeps failing (gone or a stuck ghost): capped */
function meglDialFail(msg) {
  if (meglPhaseState !== 'searching') return;
  meglDialFails++;
  if (meglDialFails >= 4) {
    meglCleanup();
    meglPhaseState = 'error';
    meglEndMsg = 'The queue seems stuck (the waiting buddy is not responding). This usually clears up in a minute — please try again!';
    meglRender();
    beep('wrong');
    return;
  }
  meglRetry(msg);
}

/* a live session is using the queue: keep waiting politely, forever if needed */
function meglBusyRetry(msg) {
  if (meglPhaseState !== 'searching') return;
  meglDialFails = 0;
  meglStatus = msg || 'Queue busy — waiting for the next free slot…';
  meglUpdateStatus();
  clearTimeout(meglRetryId);
  meglRetryId = setTimeout(meglAttemptClaim, meglBusyDelay + Math.random() * 2000);
}

function meglCancel() {
  meglCleanup();
  meglPhaseState = 'idle';
  meglRender();
}

function meglLeave() {
  if (meglSession) { try { meglSession.conn.send({ t: 'bye' }); } catch {} }
  meglEndMsg = 'You left the study session. 🤝';
  meglCleanup();
  meglPhaseState = 'ended';
  meglRender();
}

function meglEnded(msg) {
  meglEndMsg = msg;
  meglCleanup();
  meglPhaseState = 'ended';
  meglRender();
  beep('wrong');
}

/* =====================================================================
   KEYBOARD SHORTCUTS (quiz: 1-4 answer, Enter next)
   ===================================================================== */
document.addEventListener('keydown', e => {
  if (e.target.matches('input, textarea, select')) return;
  if (currentView === 'quiz' && quiz && quiz.live && !quiz.answered && /^[1-4]$/.test(e.key)) {
    const btn = $$('.choice', $('#app'))[+e.key - 1];
    if (btn && !btn.disabled) btn.click();
  } else if ((currentView === 'quiz' || currentView === 'boss') && e.key === 'Enter') {
    const nxt = $('#quiz-actions .btn.gold');
    if (nxt) nxt.click();
  }
});

/* =====================================================================
   BOOT
   ===================================================================== */
 (async function boot() {
  renderHUD();
  applyTheme();
  try {
    await loadData();
  } catch (err) {
    $('#app').append(el('div', { class: 'card', style: 'margin-top:20px;text-align:center' },
      el('span', { class: 'result-emoji' }, '🛠️'),
      el('h2', null, 'Something went wrong'),
      el('p', null, 'The quest could not load its materials. Check your internet connection, then refresh — it usually fixes itself.'),
      el('div', { class: 'result-actions', style: 'justify-content:center' },
        el('button', { class: 'btn gold', onclick: () => location.reload() }, '🔄 Refresh'))));
    return;
  }
  if (!AUTH_BYPASS) {
    const sess = currentEmail();
    if (sess) {
      const db = accountsDB();
      if (db[sess] && db[sess].state) S = Object.assign(defaultState(), db[sess].state);
      else { try { localStorage.removeItem(SESSION_KEY); } catch {} }
    }
    document.body.classList.toggle('logged-out', !currentEmail());
  }
  dataReady = true;
  touchDailyStreak();
  checkAchievements();
  spawnSnow();
  if (!AUTH_BYPASS && !currentEmail()) {
    document.body.classList.add('logged-out');
    showView('auth');
  } else if (location.hash && location.hash !== '#') applyHash();
  else showView('home');
})();

