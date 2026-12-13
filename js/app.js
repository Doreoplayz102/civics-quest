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
  mastery: {},              // benchmark -> { streak, done }
  knownCards: [],           // flashcard ids marked "got it"
  flashGot: 0, matchBest: null,
  ach: [],                  // achievement ids
  sound: true,
  bestQuizPct: 0, eocBestPct: 0, dailyDone: '',
  unitsVisited: [], dailyXP: 0, dailyDate: ''
});
let S = defaultState();
try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
  if (saved) S = Object.assign(defaultState(), saved);
} catch { /* fresh start */ }

function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch {} }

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
  level5:         { emoji: '🌟', name: 'Rising Star',       desc: 'Reach level 5' }
};

function unlock(id) {
  if (S.ach.includes(id)) return;
  S.ach.push(id);
  save();
  const a = ACHIEVEMENTS[id];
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
}

/* ---------------- daily streak ---------------- */
function touchDailyStreak() {
  const today = new Date().toDateString();
  if (S.lastActive === today) return;
  const yesterday = new Date(Date.now() - 864e5).toDateString();
  S.streakDays = S.lastActive === yesterday ? S.streakDays + 1 : 1;
  S.bestStreak = Math.max(S.bestStreak, S.streakDays);
  S.lastActive = today;
  if (S.streakDays > 1) toast('🔥', `${S.streakDays}-day streak!`, 'Come back tomorrow to keep it going.');
  save();
}

/* ---------------- XP ---------------- */
function addXP(amount, reason) {
  if (!amount) return;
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
  const t = el('div', { class: 'toast' + (gold ? ' gold' : '') },
    el('span', { class: 't-emoji' }, emoji),
    el('div', {}, el('strong', null, title), sub ? el('small', null, sub) : null));
  region.append(t);
  setTimeout(() => { t.classList.add('hide'); setTimeout(() => t.remove(), 350); }, 3400);
}

/* ================= DATA ================= */
let DATA = null;
const topicById = new Map();
let unitOfTopic = new Map();   // topic id -> unit index (0-based)
let benchByTopic = new Map();  // topic id -> benchmark code
let allQuestions = [];         // {prompt, choices, answer, explanation, topicId, bench, official}
let vocabAll = [];             // {term, def, topicId}

async function loadData() {
  const [study, practice, eoc] = await Promise.all([
    fetch('data/study.json').then(r => r.json()),
    fetch('data/practice.json').then(r => r.json()),
    fetch('data/eoc.json').then(r => r.json())
  ]);
  DATA = { study, practice, eoc };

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
function showView(name) {
  currentView = name;
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === name));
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
  scrollTo(0, 0);
  beep('click');
}
$$('.tab').forEach(t => t.addEventListener('click', () => showView(t.dataset.view)));
$('#brand-home').addEventListener('click', () => showView('home'));

/* ---------------- HUD ---------------- */
function renderHUD() {
  const lv = levelInfo();
  $('#hud-level-text').textContent = `Lv ${lv.lvl} · ${lv.title[0]}`;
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
VIEWS.home = () => {
  const lv = levelInfo();
  const wrap = el('div');

  const hero = el('div', { class: 'hero-grid' },
    el('div', { class: 'hero-card' },
      el('h1', null, 'Civics Quest'),
      el('p', null, `Welcome back, ${lv.title[0]}! Master all 40 civics benchmarks, earn XP, and become the Constitution Master.`),
      el('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' },
        el('button', { class: 'btn gold big', onclick: () => showView('quiz') }, '⚡ Play a Quiz'),
        el('button', { class: 'btn big ghost', style: 'background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.3)', onclick: () => showView('boss') }, '👑 Boss Battle'))
    ),
    el('div', { class: 'mascot-says' },
      el('span', { class: 'who' }, '🦅 Sam the Eagle says:'),
      el('p', { class: 'bubble' }, TIPS[Math.floor(Math.random() * TIPS.length)]),
      el('div', { class: 'stat-grid', style: 'margin-top:12px' },
        statTile('accent-gold', `Lv ${lv.lvl}`, 'Level'),
        statTile('accent-red', S.streakDays, 'Day streak'),
        statTile('accent-blue', S.totalCorrect, 'Correct'),
        statTile('accent-green', overallMasteryPct() + '%', 'Mastered'))
    ));

  const modes = el('div', { class: 'mode-grid' },
    modeCard('📚', 'Topic Explorer', 'Read summaries, examples & key vocabulary', () => showView('topics')),
    modeCard('🃏', 'Flashcards', 'Flip through vocabulary & big ideas', () => showView('flashcards')),
    modeCard('🧩', 'Match Game', 'Pair terms with definitions, race the clock', () => showView('match')),
    modeCard('⚡', 'Quiz Arena', 'Earn XP with streaks, combos & lives', () => showView('quiz')),
    modeCard('👑', 'Boss Battle', 'Beat all 40 benchmarks — 2 in a row wins', () => showView('boss')),
    modeCard('🥇', 'Official EOC', 'Real released test questions', () => { quizConfig = { scope: 'eoc', count: 10 }; showView('quiz'); }));

  const mastery = el('div', { class: 'card mastery-strip' },
    el('h2', { class: 'section-title', style: 'font-size:1.2rem' }, '🗺️ Your conquest map'),
    DATA.study.map((u, i) => {
      const pct = unitMasteryPct(i);
      return el('div', { class: 'mastery-row' },
        el('span', { class: 'name' }, u.title),
        el('div', { class: 'bar' }, el('div', { class: 'fill', style: `width:${pct}%` })),
        el('span', { class: 'pct' }, `${pct}%`));
    }));

  const achs = el('div', { class: 'card', style: 'margin-top:16px' },
    el('h2', { class: 'section-title', style: 'font-size:1.2rem' }, `🏆 Achievements (${S.ach.length}/${Object.keys(ACHIEVEMENTS).length})`),
    el('div', { class: 'ach-strip' },
      Object.entries(ACHIEVEMENTS).map(([id, a]) =>
        el('span', { class: 'ach-chip ' + (S.ach.includes(id) ? 'unlocked' : 'locked'), title: a.desc }, `${a.emoji} ${a.name}`))));

  wrap.append(hero, modes, mastery, achs);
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

  function renderUnits() {
    unitList.innerHTML = '';
    DATA.study.forEach((u, i) => {
      const b = el('button', { class: 'unit-btn' + (i === activeUnit ? ' active' : ''), onclick: () => { activeUnit = i; renderUnits(); renderGrid(); } },
        el('span', null, `${i + 1}. ${u.title}`),
        el('span', { class: 'badge' }, `${u.topics.length}`));
      unitList.append(b);
    });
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
        el('button', { onclick: e => {
          const existing = chip.querySelector('.vocab-def');
          if (existing) { existing.remove(); return; }
          beep('click');
          chip.append(el('div', { class: 'vocab-def' }, `${term}: ${def}`));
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
  setup.append(
    el('label', null, 'Deck', scopeSel),
    el('label', null, 'Card type', modeSel),
    el('button', { class: 'btn', onclick: () => { flashConfig = { scope: scopeSel.value === 'all' ? 'all' : 'unit', unit: +scopeSel.value, mode: modeSel.value }; startDeck(); } }, '🔄 New deck'));

  const stage = el('div', { class: 'flash-stage', id: 'flash-stage' });
  flashStageEl = stage;
  wrap.append(setup, stage);
  if (flashConfig.scope === 'topic' && flashConfig.topicId) {
    wrap.prepend(el('p', { style: 'font-weight:800;color:var(--blue-dark);margin:0 0 10px' },
      `🎯 Topic sprint: cards from "${(topicById.get(flashConfig.topicId) || {}).title}". Pick a different deck below.`));
  }
  if (flashDeck.length) renderFlashStage(); else startDeck();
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

function startDeck() {
  const pool = flashPool().filter(c => !S.knownCards.includes(c.id));
  flashDeck = shuffle(pool).slice(0, 20);
  flashIdx = 0; flashFlipped = false;
  renderFlashStage();
  if (!flashDeck.length) {
    flashStage().append(el('div', { class: 'card result-card' },
      el('span', { class: 'result-emoji' }, '🎉'),
      el('h2', null, 'Deck cleared!'),
      el('p', null, "You've mastered every card in this pool. Switch decks or pick 'Everything'.")));
  }
}

function renderFlashStage() {
  const stage = flashStage();
  if (!stage) return;
  stage.innerHTML = '';
  if (!flashDeck.length) return;
  const c = flashDeck[flashIdx];
  const known = S.knownCards.length;
  stage.append(
    el('div', { class: 'flash-meta' }, `Card ${flashIdx + 1} of ${flashDeck.length} · ${known} mastered total`),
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
  flashIdx++;
  flashFlipped = false;
  if (flashIdx >= flashDeck.length) {
    const stage = flashStage();
    stage.innerHTML = '';
    confettiBurst(90);
    stage.append(el('div', { class: 'card result-card' },
      el('span', { class: 'result-emoji' }, '🃏'),
      el('h2', null, 'Deck finished!'),
      el('p', null, `You mastered ${S.knownCards.length} cards so far. Shuffle a fresh deck?`),
      el('div', { class: 'result-actions' },
        el('button', { class: 'btn', onclick: () => startDeck() }, '🔄 Shuffle again'),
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
  const mkTile = (item, side) => {
    const tile = el('button', { class: 'match-tile', 'data-side': side, 'data-id': item.id },
      side === 'left' ? `📖 ${item.text}` : item.text);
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
    el('option', { value: 'daily' }, '📅 Daily Challenge (weakest benchmarks)'),
    el('option', { value: 'eoc' }, '🥇 Official EOC questions'),
    DATA.study.map((u, i) => el('option', { value: 'unit:' + i }, `Unit ${i + 1}: ${u.title}`)));
  scopeSel.value = quizConfig.scope;
  const countSel = el('select', null,
    [5, 10, 15, 20].map(n => el('option', { value: String(n) }, `${n} questions`)));
  countSel.value = String(quizConfig.count || 10);
  const heartsSel = el('select', null,
    el('option', { value: '3' }, '❤️❤️❤️ Classic (3 lives)'),
    el('option', { value: '1' }, '💀 Sudden death (1 life)'),
    el('option', { value: '99' }, '🌿 Zen (no lives)'));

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
        quizConfig.lives = +heartsSel.value;
        startQuiz();
      } }, '🚀 Start quiz')));

  if (S.bestQuizPct) wrap.append(el('p', { style: 'color:var(--muted);font-weight:700;margin-top:12px' },
    `Best quiz score: ${S.bestQuizPct}% · EOC best: ${S.eocBestPct || '—'}%`));
  wrap.append(setup);
  return wrap;
};

function buildPool(cfg) {
  let pool;
  if (cfg.scope === 'eoc') pool = allQuestions.filter(q => q.official);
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
    timerId: null, answered: false, daily: quizConfig.scope === 'daily'
  };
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
    quiz.lives < 99
      ? el('span', { class: 'pill lives' }, '❤️'.repeat(Math.max(0, quiz.lives)) + '🖤'.repeat(Math.max(0, 3 - quiz.lives)))
      : el('span', { class: 'pill' }, '🌿 Zen mode'),
    el('span', { class: 'pill' }, `⭐ ${quiz.correct} right`));

  const timer = el('div', { class: 'quiz-timer' }, el('div', { class: 'fill', id: 'timer-fill' }));

  const choices = el('div', { class: 'choices' });
  const card = el('div', { class: 'q-card' },
    el('span', { class: 'q-topic-chip' }, q.bench ? `SS.7.CG · ${q.bench.replace('SS.7.CG.', '')}` : 'Question'),
    el('p', { class: 'q-prompt' }, q.prompt),
    choices);

  wrap.append(hud, timer, card);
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
  quiz.timerId = setInterval(() => {
    const fill = $('#timer-fill');
    if (!fill || quiz.answered) return;
    const elapsed = (Date.now() - quiz.qStart) / 1000;
    const pct = Math.max(0, 100 - elapsed / 15 * 100);
    fill.style.width = pct + '%';
    fill.classList.toggle('low', pct < 30);
    if (elapsed >= 15) answerQuiz(null, -1, q);
  }, 100);
}

function answerQuiz(btn, choiceIdx, q) {
  if (quiz.answered) return;
  quiz.answered = true;
  clearInterval(quiz.timerId);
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
      if (m.streak >= 2 && !m.done) { m.done = true; toast('🛡️', `Benchmark mastered: ${q.bench}!`, '★★★ unlocked'); }
      S.mastery[q.bench] = m;
    }
    let xp = 10 + Math.min(quiz.combo, 5) * 2 + (secs < 6 ? 5 : 0);
    quiz.lastXP = xp;
    addXP(xp);
    beep('correct');
    if (quiz.combo >= 5) { confettiBurst(60); unlock('streak5'); }
    checkAchievements();
  } else {
    quiz.combo = 0;
    quiz.lives = quiz.lives >= 99 ? 99 : quiz.lives - 1;
    if (q.bench) {
      m.streak = 0;
      S.mastery[q.bench] = m;
    }
    beep('wrong');
  }
  save();

  const fb = el('div', { class: 'feedback ' + (good ? 'good' : 'bad') },
    el('strong', null, good
      ? `✅ Correct! +${quiz.lastXP} XP`
      : `❌ Not quite — the answer is: ${q.choices[q.answer]}`),
    q.explanation ? el('span', null, q.explanation) : null);

  const actions = $('#quiz-actions');
  actions.append(fb);
  const next = el('button', { class: 'btn gold', onclick: () => { quiz.idx++; renderQuizPlay(); } },
    quiz.idx + 1 >= quiz.pool.length || quiz.lives <= 0 ? 'See results 🏁' : 'Next question →');
  actions.append(next);
  next.focus();
}

function renderQuizResult(wrap) {
  quiz.live = false;
  const total = quiz.pool.length;
  const pct = Math.round(quiz.correct / total * 100);
  const secs = (Date.now() - quiz.t0) / 1000;
  if (pct > S.bestQuizPct && quiz.pool.every(q => !q.official)) { S.bestQuizPct = pct; }
  if (quizConfig.scope === 'eoc' && pct > S.eocBestPct) S.eocBestPct = pct;
  if (pct === 100) unlock('perfect');
  checkAchievements();
  save();

  const verdict = pct >= 90 ? ['🏆', 'Legendary!', 'gold'] : pct >= 70 ? ['🎉', 'Great job!', 'good'] : pct >= 50 ? ['💪', 'Good effort!', 'mid'] : ['📚', 'Keep studying!', 'low'];
  if (pct >= 70) confettiBurst(pct >= 90 ? 200 : 110);

  if (quiz.daily) {
    const today = new Date().toDateString();
    if (S.dailyDone !== today) {
      S.dailyDone = today;
      addXP(25);
      toast('📅', 'Daily Challenge complete!', '+25 XP bonus. See you tomorrow!');
    }
  }

  wrap.innerHTML = '';
  wrap.append(el('div', { class: 'card result-card' },
    el('span', { class: 'result-emoji' }, verdict[0]),
    el('h2', null, verdict[1]),
    el('p', { style: 'color:var(--muted);font-weight:700' },
      quiz.lives <= 0 ? 'Out of lives!' : quiz.daily ? 'Daily Challenge' : SCOPE_LABELS[quizConfig.scope] || 'Quiz'),
    el('div', { class: 'result-stats' },
      statTile('accent-blue', `${quiz.correct}/${total}`, 'Correct'),
      statTile('accent-gold', pct + '%', 'Score'),
      statTile('accent-red', quiz.bestCombo, 'Best combo'),
      statTile('accent-green', fmtTime(secs), 'Time')),
    el('div', { class: 'result-actions' },
      el('button', { class: 'btn gold', onclick: () => startQuiz() }, '🔁 Play again'),
      el('button', { class: 'btn', onclick: () => { quiz = null; showView('quiz'); } }, '⚙️ Change mode'),
      el('button', { class: 'btn ghost', onclick: () => showView('boss') }, '👑 Boss Battle'))));
  quiz = null;
}

/* =====================================================================
   VIEW: BOSS BATTLE (adaptive mastery)
   ===================================================================== */
let boss = null;
const BOSS_FACES = ['😤', '😟', '😌', '😎'];

VIEWS.boss = () => {
  const wrap = el('div');
  wrap.append(
    el('div', { class: 'boss-intro' },
      el('span', { class: 'boss-emoji' }, '👑'),
      el('h2', { class: 'section-title' }, 'Boss Battle: 40 Benchmarks'),
      el('p', { class: 'section-sub' }, 'Every civics benchmark is a mini-boss. Answer 2 questions in a row correctly to defeat it — one miss and the boss heals. Defeat all 40 to become the Constitution Master!')));

  const doneCount = Object.values(S.mastery).filter(m => m.done).length;
  wrap.append(el('p', { class: 'boss-progress', style: 'text-align:center' }, `Defeated: ${doneCount} / ${Object.keys(DATA.practice).length}`));

  const grid = el('div', { class: 'boss-grid' });
  Object.keys(DATA.practice).forEach(code => {
    const m = masteryOf(code);
    const face = m.done ? BOSS_FACES[3] : m.streak === 1 ? BOSS_FACES[2] : m.streak < 0 || (m.seen && !m.done) ? BOSS_FACES[1] : BOSS_FACES[0];
    grid.append(el('div', { class: 'boss-tile ' + (m.done ? 'mastered' : m.streak === 1 ? 'almost' : m.seen ? 'hurt' : '') },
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
  boss = { live: true, queue: shuffle(remaining.length ? remaining : all), current: null, answered: false };
  nextBossQuestion();
}

function nextBossQuestion() {
  if (!boss) return;
  const all = Object.keys(DATA.practice);
  boss.queue = boss.queue.filter(b => !masteryOf(b).done);
  if (!boss.queue.length) {
    boss.live = false;
    confettiBurst(250);
    toast('👑', 'ALL BENCHMARKS MASTERED!', 'You are the Constitution Master!', true);
    showView('boss');
    return;
  }
  boss.current = boss.queue[0];
  const list = DATA.practice[boss.current];
  boss.q = Object.assign({ bench: boss.current }, shuffle(list)[0]);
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
  wrap.append(
    el('div', { class: 'quiz-hud' },
      el('span', { class: 'pill combo' }, `⚔️ ${q.bench}`),
      el('span', { class: 'pill' }, `🛡️ ${remaining} bosses left`),
      masteryOf(q.bench).streak ? el('span', { class: 'pill' }, `🔥 streak ${masteryOf(q.bench).streak}/2`) : null));

  const choices = el('div', { class: 'choices' });
  wrap.append(el('div', { class: 'q-card' },
    el('span', { class: 'q-topic-chip' }, `Boss: ${q.bench}`),
    el('p', { class: 'q-prompt' }, q.prompt),
    choices),
    el('div', { class: 'quiz-actions', id: 'quiz-actions' }));
  app.append(wrap);

  q.shuffled = shuffle(q.choices.map((text, i) => ({ text, i })));
  q.shuffled.forEach((c, pos) => {
    const btn = el('button', { class: 'choice' },
      el('span', { class: 'key' }, String(pos + 1)), el('span', null, c.text));
    btn.addEventListener('click', () => answerBoss(btn, c.i, q));
    choices.append(btn);
  });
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
  if (good) {
    S.totalCorrect++;
    m.streak = (m.streak || 0) + 1;
    addXP(12 + (m.streak >= 2 ? 8 : 0));
    beep('correct');
    if (m.streak >= 2 && !m.done) {
      m.done = true;
      boss.queue.shift();
      toast('🛡️', `${q.bench} defeated!`, 'Boss down — next one incoming.');
      confettiBurst(80);
    }
  } else {
    m.streak = 0;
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
  next.focus();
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
  try {
    await loadData();
  } catch (err) {
    $('#app').append(el('div', { class: 'card', style: 'margin-top:20px' },
      el('h2', null, '⚠️ Could not load study data'),
      el('p', null, 'This app loads its question banks with fetch(), which needs a real web server. Open it on GitHub Pages (or run a local server, e.g. `python -m http.server`).'),
      el('pre', null, String(err))));
    return;
  }
  dataReady = true;
  touchDailyStreak();
  checkAchievements();
  showView(currentView);
})();

