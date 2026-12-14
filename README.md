# 🦅 Civics Quest

A gamified study game for **Florida middle-school civics** (SS.7.CG benchmarks), built from
[Civics360](https://civics360.org/civics-topic-areas/) study materials. Instead of scrolling through
notes, you earn XP, build streaks, unlock achievements, and battle all 40 benchmarks.

**Play it:** enable GitHub Pages on this repo (Settings → Pages → deploy from `main`, root folder).

## 🎮 Game modes

| Mode | What you do |
|------|-------------|
| 📚 **Topic Explorer** | 12 units, 46 topic cards with summaries, real-life examples, key vocabulary and links to the original Civics360 readings |
| 🃏 **Flashcards** | Flip-card practice for vocabulary and "big idea" questions — "Got it" cards retire from the deck |
| 🧩 **Match Attack** | Race the clock pairing terms with definitions; flawless runs earn bonus XP |
| ⚡ **Quiz Arena** | Multiple-choice quizzes with XP, speed bonuses, combo multipliers, and lives (classic / sudden death / zen) |
| 👑 **Boss Battle** | Adaptive mastery mode: defeat each of the 40 benchmarks by answering **2 in a row** — a miss heals the boss |
| 🤝 **StudyMegl** | Get matched one-on-one with another real student on the site who is waiting in the queue — text chat over a direct browser-to-browser (WebRTC) connection, plus a "quiz each other" mode. No accounts, no bots. |
| 🥇 **Official EOC** | Practice with real released end-of-course exam questions |
| 📅 **Daily Challenge** | 5 questions a day targeting your weakest benchmarks, with a bonus XP payout |

## 🏅 Progression

- **XP & levels** — from New Citizen 🥚 all the way to Constitution Master 👑
- **🔥 Daily streaks** for checking in day after day
- **14 achievements** — streaks, perfect quizzes, speed runs, full mastery and more
- **Mastery stars** on every topic card, synced with Boss Battle progress
- Everything is saved locally in your browser (localStorage) — no account needed

## 🤝 How StudyMegl works (under the hood)

StudyMegl needs no backend. Visitors connect **directly, browser-to-browser over WebRTC**
(data channels via [PeerJS](https://peerjs.com/)); the free public PeerJS cloud server is
used only for signaling/handshaking — chat messages never touch a server.

- A well-known lobby peer ID acts as the rendezvous point: the first seeker claims it and waits;
  the next one dials it, they handshake (`ready` → `hello` → `match`), and a 1-on-1 session starts
- Extra seekers poll politely and receive `busy` until the current pair finishes
- Heartbeats keep the connection alive; closing the tab instantly frees the queue slot
- Safety: text only, no personal-info reminders in the UI, one-tap Leave, and a trusted-adult note

## 🕹️ Controls

- Click or tap answers — or use the **1–4** number keys in quizzes
- **Enter** advances to the next question
- Sound can be toggled from the top bar

## 📚 Content & sources

- Topic summaries, vocabulary, examples, and practice questions are adapted from
  [Civics360](https://civics360.org/civics-topic-areas/) (Florida Joint Legislative and Civic education materials)
- Official EOC practice questions come from the released 2024 Civics EOC item set
- Each topic card links back to the original Civics360 reading PDFs and verification sources
- This is a study aid — always confirm exam coverage with your teacher's review sheet

## 🛠️ Running locally

The app fetches its data files, so serve the folder over HTTP:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

## 🗂️ Project structure

```
index.html        # single-page app shell
css/styles.css    # game styling + animations
js/app.js         # game engine (views, XP, quizzes, boss battle, StudyMegl, achievements)
data/study.json   # units, topics, vocabulary, readings
data/practice.json# ~160 practice questions by benchmark
data/eoc.json     # 48 official EOC questions
```

No build step, no dependencies, no frameworks — plain HTML/CSS/JS, ready for GitHub Pages.
