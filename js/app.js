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
  notes: {},                // topicId -> note text
  knownCards: [],           // flashcard ids marked "got it"
  flashGot: 0, matchBest: null,
  ach: [],                  // achievement ids
  sound: true,
  nickname: '',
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
  level5:         { emoji: '🌟', name: 'Rising Star',       desc: 'Reach level 5' },
  buddy1:         { emoji: '🤝', name: 'Wingman',           desc: 'Match with a StudyMegl study buddy' }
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
      el('span', { class: 'overline' }, 'Florida Middle-School Civics'),
      el('h1', null, 'Civics ', el('em', null, 'Quest')),
      el('p', null, `Welcome back, ${lv.title[0]}. Master all 40 benchmarks, earn your ranks, and become the Constitution Master.`),
      el('div', { class: 'hero-actions' },
        el('button', { class: 'btn gold big', onclick: () => showView('quiz') }, '⚡ Play a Quiz'),
        el('button', { class: 'hero-ghost', onclick: () => showView('boss') }, '👑 Boss Battle'))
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
    modeCard('🎬', 'Video Library', 'YouTube lessons for every unit', () => showView('videos')),
    modeCard('📝', 'Note Studio', 'Guided note-taking per topic, autosaved', () => showView('notes')),
    modeCard('🃏', 'Flashcards', 'Flip through vocabulary & big ideas', () => showView('flashcards')),
    modeCard('🧩', 'Match Game', 'Pair terms with definitions, race the clock', () => showView('match')),
    modeCard('⚡', 'Quiz Arena', 'Earn XP with streaks, combos & lives', () => showView('quiz')),
    modeCard('👑', 'Boss Battle', 'Beat all 40 benchmarks — 2 in a row wins', () => showView('boss')),
    modeCard('🤝', 'StudyMegl', 'Match with a real study buddy & chat', () => showView('meet')));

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
  flashDeck = shuffle(pool).slice(0, 20);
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
  stage.append(
    el('div', { class: 'flash-meta' }, `${flashReviewRun ? '🔁 Review run · ' : ''}Card ${flashIdx + 1} of ${flashDeck.length} · ${known} mastered total`),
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
    S.nickname = MEGL_NAME_ROOTS[Math.floor(Math.random() * MEGL_NAME_ROOTS.length)] + (10 + Math.floor(Math.random() * 90));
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
          onchange: e => { const v = e.target.value.trim().slice(0, 20); if (v) { S.nickname = v; save(); } else e.target.value = meglNickname(); } })),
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
  if (typeof Peer === 'undefined') {
    toast('😢', 'Matchmaking unavailable', 'The StudyMegl service could not load. Check your internet connection and refresh the page.');
    return;
  }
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
      meglStartSession(conn, 'guest', { name: String(d.name || 'Study buddy').slice(0, 20), level: +d.level || null, avatar: d.avatar });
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
      meglStartSession(conn, 'host', { name: String(d.name || 'Study buddy').slice(0, 20), level: +d.level || null });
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
      const text = String(d.text || '').slice(0, 500);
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
      if (meglQuiz) { meglQuiz.theirPick = d.pick; meglReveal(); }
      break;
    case 'bye':
      meglEnded('Your buddy said goodbye. 👋');
      break;
  }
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

function meglSendQuiz() {
  if (!meglSession) return;
  const rem = meglCooldownRemaining();
  if (rem > 0) { meglShowCooldownBlock(rem); return; }
  const q = meglBuildQuestion();
  meglQuiz = { q, myPick: null, theirPick: null, revealed: false };
  try { meglSession.conn.send({ t: 'quiz', q }); } catch {}
  meglStampCooldown();
  meglRender();
}

function meglPickAnswer(pos) {
  if (!meglQuiz || meglQuiz.myPick !== null) return;
  meglQuiz.myPick = pos;
  try { meglSession.conn.send({ t: 'quizAnswer', pick: pos }); } catch {}
  meglReveal();
}

function meglReveal() {
  if (!meglQuiz || meglQuiz.revealed) return;
  if (meglQuiz.myPick === null || meglQuiz.theirPick === null) { meglRender(); return; }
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

