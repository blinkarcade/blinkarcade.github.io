/* v16: win sounds, mystery case, owner title, cheat menu, achievements, text fitting. Loads after app.js. */
'use strict';

/* One melody per event: [wave, semitones, gap, length, power 1-6] */
const WIN_SOUNDS = {
  classic: ['square', [19, 24], .06, .14, 1], buy: ['sine', [12, 12, 28], .09, .18, 1],
  wheel1: ['sine', [3, 7, 10], .1, .25, 2], claim1: ['triangle', [10, 5, 10, 17], .09, .25, 2],
  cards: ['triangle', [-2, 2, 5, 9], .045, .35, 2], wheel2: ['square', [0, 4, 7, 4, 12], .08, .2, 3],
  claim2: ['triangle', [5, 9, 12, 17, 16, 21], .085, .3, 3], split: ['square', [0, 0, 7, 12, 16, 19], .09, .3, 4],
  natural: ['sawtooth', [-5, 0, 4, 7, 12, 11, 16], .075, .3, 4], bjdone: ['triangle', [2, 6, 9, 14, 9, 14, 18, 21], .09, .35, 5],
  landIntro: ['sawtooth', [-24, -22, -20, -18, -16, -14], .35, .4, 3], land: ['square', [0, 3, 7, 12, 15, 19, 24], .07, .35, 5],
  claimIntro: ['square', [-12, -5, 0, -12, -5, 0, 4, 7], .25, .2, 3], claim: ['sawtooth', [0, 4, 7, 12, 7, 12, 16, 19, 24, 28], .08, .4, 6],
  shower: ['sine', [24, 28, 31], .05, .15, 1],trophy: ['sine', [21, 28, 33], .11, .5, 1],
  case0: ['sine', [5, 12], .12, .3, 1], case1: ['triangle', [7, 11, 14], .1, .3, 2], case2: ['square', [4, 8, 11, 16], .09, .3, 3],
  case3: ['sawtooth', [1, 5, 8, 13, 17, 20], .08, .35, 4], case4: ['triangle', [6, 10, 13, 18, 22, 25, 30], .08, .45, 6]
};
let lastWinAt = -1e4;
function winSound(name, shift = 0) {
  lastWinAt = performance.now();
  const ctx = gambleAudioContext();
  if (!ctx) return;
  const [type, notes, gap, len, power] = WIN_SOUNDS[name];
  const now = ctx.currentTime + .02;
  const play = (n, at, length, peak, wave = type, extra = {}) => gambleTone(ctx, 440 * 2 ** ((n + shift) / 12), now + at, length, { type: wave, peak, attack: .006, ...extra });
  const loud = type === 'sawtooth' || type === 'square' ? .055 : .11;
  notes.forEach((n, i) => {
    play(n, i * gap, len, loud);
    if (power >= 2) play(n + 12, i * gap + .015, len * .8, .025, 'sine');
  });
  const end = notes.length * gap;
  if (power >= 3) gambleTone(ctx, 130, now, .5, { type: 'sine', peak: .24, endFrequency: 45 });
  if (power >= 4) { gambleVictoryNoise(ctx, now + end); notes.slice(-3).forEach(n => play(n, end, .9, loud * .7)); }
  if (power >= 5) notes.forEach((n, i) => play(n + 12, end + .35 + i * .06, .25, loud * .6));
  if (power >= 6) { gambleVictoryNoise(ctx, now + end + 1); [-24, -12, 0].forEach(n => play(n + notes[0], end + 1, 1.6, .09, 'sawtooth')); }
}

/* Mystery case */
const RARITIES = [['Common', '#4b8bff', 40], ['Rare', '#9b59ff', 25], ['Epic', '#ff4fd8', 14], ['Legendary', '#ff4b4b', 6], ['Mythic', '#ffc933', 2]];
const itemInfo = id => TAGS[id] || SKINS[id];
const rarityOf = id => { const p = itemInfo(id)[1]; return p <= 10 ? 0 : p <= 25 ? 1 : p <= 50 ? 2 : p <= 100 ? 3 : 4; };
const allItems = () => [...Object.keys(TAGS), ...Object.keys(SKINS)];
function pickDrop(ids) {
  let roll = Math.random() * ids.reduce((s, id) => s + RARITIES[rarityOf(id)][2], 0);
  return ids.find(id => (roll -= RARITIES[rarityOf(id)][2]) < 0) || ids[ids.length - 1];
}
const itemLook = id => TAGS[id] ? `<span class="tag tag-${id}" style="--tag:${TAG_COLORS[id]}">[${itemInfo(id)[0]}]</span>` : `<span class="store-swatch" style="background:${itemInfo(id)[2]}"></span>`;
const itemCard = id => `<div class="reel-card" style="--r:${RARITIES[rarityOf(id)][1]}">${itemLook(id)}<b>${itemInfo(id)[0]}</b></div>`;

function lootShow(id, preview) {
  if (document.querySelector('.case-fx')) return;
  if (activeShow) activeShow.close();
  const WIN = 44, STEP = 128, r = rarityOf(id);
  const strip = Array.from({ length: 50 }, (_, i) => i === WIN ? id : pickDrop(allItems()));
  const el = document.createElement('div');
  el.className = 'case-fx rolling';
  el.setAttribute('role', 'dialog');
  el.style.setProperty('--r', RARITIES[r][1]);
  el.innerHTML = `<div class="reel-window"><div class="reel">${strip.map(itemCard).join('')}</div></div>
    <div class="case-result" hidden><small>${RARITIES[r][0]}</small>${itemCard(id)}<p>${preview ? 'Preview only' : 'Added to your collection'}</p><button type="button" class="button button-primary">Continue</button></div>`;
  document.body.append(el);
  const reel = el.querySelector('.reel');
  const target = WIN * STEP + 60 + (Math.random() - .5) * 90;
  const half = el.querySelector('.reel-window').clientWidth / 2;
  const start = performance.now();
  let last = -1;
  const frame = now => {
    const k = REDUCED_MOTION ? 1 : Math.min(1, (now - start) / 6500);
    const x = target * (1 - (1 - k) ** 4);
    reel.style.transform = `translateX(${half - x}px)`;
    const index = Math.floor(x / STEP);
    if (index !== last) { last = index; slotSound('tick'); }
    if (k < 1) return requestAnimationFrame(frame);
    setTimeout(() => {
      el.classList.remove('rolling');
      el.querySelector('.case-result').hidden = false;
      el.querySelector('button').focus();
      el.querySelector('button').onclick = () => el.remove();
      winSound(`case${r}`);
      if (r > 0) fxSpray(el, 'burst', r * 30, ['✦', '★', '●']);
      if (r > 2) fxSpray(el, 'fall', r * 25, ['✦', '▮']);
    }, 500);
  };
  requestAnimationFrame(frame);
}

/* Achievements: [id, trophy, name, description, test] */
const ACHIEVEMENTS = [
  ['buck', 'bronze', 'Pocket Change', 'Hold $1 in Blinkbucks', p => p.bucks >= 1],
  ['rich', 'gold', 'High Roller', 'Hold $100 in Blinkbucks', p => p.bucks >= 100],
  ['split1', 'bronze', 'First Run', 'Complete a Split Challenge', p => p.splitCompleted >= 1],
  ['split10', 'silver', 'Split Veteran', 'Complete 10 Split Challenges', p => p.splitCompleted >= 10],
  ['wheel', 'bronze', 'Spin Doctor', 'Bank a Wheel Point', p => p.wp >= 1],
  ['golden', 'gold', 'Golden Eye', 'Earn a Golden Wheel Point', p => p.gwp >= 1],
  ['gamble', 'bronze', 'Called It', 'Win Gamble Blinker', p => p.gbp >= 1],
  ['hand', 'bronze', 'Card Shark', 'Win a Blinkjack hand', p => p.bjp >= 1],
  ['bj', 'silver', 'Twenty One', 'Confirm a Blinkjack', p => p.bj >= 1],
  ['shop', 'bronze', 'First Purchase', 'Own a store item', p => (p.owned || []).length >= 1],
  ['hoard', 'gold', 'Collector', 'Own 8 store items', p => (p.owned || []).length >= 8]
];
ACHIEVEMENTS.push(['plat', 'platinum', 'Arcade Legend', 'Unlock every other achievement', p => ACHIEVEMENTS.slice(0, -1).every(a => (p.ach || []).includes(a[0]))]);
const trophyQueue = [];
let trophyBusy = false;
function nextTrophy() {
  if (trophyBusy || !trophyQueue.length) return;
  trophyBusy = true;
  const audio = gambleAudioContext();
  if (document.querySelector('.case-fx.rolling') || performance.now() - lastWinAt < 2500 || (audio && audio.state !== 'running')) { setTimeout(() => { trophyBusy = false; nextTrophy(); }, 700); return; }
  const [, grade, name] = trophyQueue.shift();
  const el = document.createElement('div');
  el.className = `trophy-pop ${grade}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `<i>${pixelCup(grade)}</i><span><small>You have earned a trophy.</small><strong>${name}</strong></span>`;
  document.body.append(el);
  trophySound();
  setTimeout(() => { el.remove(); trophyBusy = false; nextTrophy(); }, 4200);
}
window.addEventListener('blinkarcade:saved', () => {
  const p = getProfile();
  if (!p) return;
  const fresh = ACHIEVEMENTS.filter(a => !(p.ach || []).includes(a[0]) && !isBlocked(p, a[0]) && a[4](p));
  if (!fresh.length) return;
  p.ach = [...(p.ach || []), ...fresh.map(a => a[0])];
  p.achAt = { ...p.achAt, ...Object.fromEntries(fresh.map(a => [a[0], new Date().toISOString()])) };
  persistProfiles();
  trophyQueue.push(...fresh);
  nextTrophy();
});

/* Profile additions */
$('#page-profile .profile-storage-note').insertAdjacentHTML('beforebegin', `<div class="glass-card extra-card"><h3>Achievements</h3><div id="ach-list"></div></div>
  <details class="glass-card extra-card" id="cheat"><summary>I cheated :(</summary><p>Take points off your own scores. This cannot be undone.</p>
  <select id="cheat-stat" aria-label="Score">${[['wp', 'Wheel Points'], ['gwp', 'Golden Wheel Points'], ['gbp', 'Gamble Blinker Points'], ['bj', 'Blinkjacks (BJ)'], ['bjp', 'Blinkjack points (BJP)'], ['bucks', 'Blinkbucks'], ['splitCompleted', 'Split Challenges'], ['wheelSessionsCompleted', 'Wheel sessions'], ['peakBucks', 'Highest Blinkbucks'], ['bp', 'Classic Timer points (BP)']].map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
  <input id="cheat-amount" type="number" min="0" step="any" placeholder="Amount" aria-label="Amount"><button type="button" id="cheat-go" class="button button-outline">Subtract</button></details>`);
$('#cheat-go').addEventListener('click', () => {
  const p = getProfile();
  const stat = $('#cheat-stat').value;
  const amount = Number($('#cheat-amount').value);
  if (!p) return;
  if (!(amount > 0) || (!['bucks', 'peakBucks'].includes(stat) && !Number.isInteger(amount))) { showToast('Enter a positive amount.'); return; }
  const taken = Math.min(amount, stat === 'peakBucks' ? toCents(p.peakBucks - p.bucks) : p[stat]);
  if (!(taken > 0)) { showToast('That score cannot go any lower.'); return; }
  p[stat] = toCents(p[stat] - taken);
  addActivity(p, 'I cheated :(', `-${taken} ${$('#cheat-stat').selectedOptions[0].textContent}`);
  $('#cheat-amount').value = '';
  saveAndRenderProfile();
  showToast('Score lowered.');
});

/* Shrink text until it fits its box */
const FIT = '#header-username, #profile-username, .store-item h3, .store-item .button, .reel-card b, .profile-stat-card strong, .bucks-chip strong, .chip-btn, .trophy-pop strong';
function fitText() {
  requestAnimationFrame(() => $$('.tag').forEach(el => {
    el.style.fontSize = '';
    const box = el.closest('.store-item, .profile-identity');
    const max = box ? box.clientWidth - 30 : 160;
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (size > 7 && max > 0 && el.offsetWidth > max) el.style.fontSize = `${--size}px`;
  }));
  requestAnimationFrame(() => $$(FIT).forEach(el => {
    el.style.fontSize = '';
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (size > 7 && el.clientWidth && el.scrollWidth > el.clientWidth + 1) el.style.fontSize = `${--size}px`;
  }));
}
['resize', 'click', 'blinkarcade:language'].forEach(name => window.addEventListener(name, fitText));

const baseRenderExtras = renderExtras;
renderExtras = profile => {
  upgradeProfile(profile);
  baseRenderExtras(profile);
  $('#owner-badge').hidden = profile.username.toLowerCase() !== OWNER;
  const owned = profile.owned || [];
  const left = allItems().filter(id => !owned.includes(id));
  const total = left.reduce((s, id) => s + RARITIES[rarityOf(id)][2], 0);
  $('#store-list .mystery-item').insertAdjacentHTML('afterend', `<div class="case-contents">${allItems().sort((a, b) => rarityOf(a) - rarityOf(b)).map(id => `<div style="--r:${RARITIES[rarityOf(id)][1]}"><b>${itemInfo(id)[0]}</b><small>${owned.includes(id) ? 'Owned' : `${(RARITIES[rarityOf(id)][2] / total * 100).toFixed(1)}%`}</small></div>`).join('')}</div>`);
  $('#ach-list').innerHTML = achHtml(profile);
  $('#cheat-ach').innerHTML = (profile.ach || []).length ? ACHIEVEMENTS.filter(([id]) => profile.ach.includes(id)).map(([id, , name]) => `<option value="${id}">${name}</option>`).join('') + '<option value="all">All achievements</option>' : '<option value="">No achievements to remove</option>';
  $('#bp-tip').textContent = `${t('Classic Timer points (BP)')}: ${profile.bp}`;
  $('#profile-peak').textContent = `$${profile.peakBucks}`;
  $('#profile-hours').textContent = hoursOf(profile);
  $('#store-list .mystery-box').insertAdjacentHTML('beforeend', Array.from({ length: 12 }, (_, i) => `<i class="mote" style="left:${Math.random() * 180 - 50}%;animation-delay:${-i * .25}s">✦</i>`).join(''));
  fitText();
};

/* Chip hover sound */
$$('.chip-btn').forEach(chip => chip.addEventListener('pointerenter', event => {
  const ctx = event.pointerType === 'mouse' && gambleAudioContext();
  if (!ctx) return;
  [2100, 2900].forEach((f, i) => gambleTone(ctx, f + Number(chip.dataset.bet) * 90, ctx.currentTime + i * .035, .06, { peak: .05, attack: .003 }));
}));

/* Dev previews */
let devSound = 0;
[['Trophy popup', () => { trophyQueue.push(ACHIEVEMENTS[5]); nextTrophy(); }], ['Next win sound', () => { const names = Object.keys(WIN_SOUNDS); const n = names[devSound++ % names.length]; winSound(n); showToast(n); }]].forEach(([label, run]) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: run });
  $('#dev-menu').append(b);
});

/* v17 */
function trophySound() {
  const ctx = gambleAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + .03;
  gambleTone(ctx, 392, now, .5, { type: 'triangle', peak: .14, endFrequency: 784 });
  [[1047, 0, .2, .22], [1568, .11, 1.1, .28], [2093, .11, .9, .12], [3136, .15, .6, .06]].forEach(([f, at, len, peak]) => gambleTone(ctx, f, now + at, len, { type: 'sine', peak, attack: .005 }));
}
['pointerdown', 'keydown'].forEach(name => window.addEventListener(name, () => gambleAudioContext()));
function pixelCup(grade) {
  const color = { bronze: '#c87f45', silver: '#c3ced9', gold: '#ffc933', platinum: '#7fe3ff' }[grade];
  const art = ['..XXXXXXX..', 'XXXWXXXXSXX', 'X.XWXXXXS.X', 'X.XWXXXXS.X', '.XXXXXXXSX.', '...XXXXS...', '....XXS....', '.....X.....', '....XXS....', '..DDDDDDD..', '..DDDDDDD..'];
  const fill = { X: color, W: '#fff', S: `color-mix(in srgb, ${color} 60%, #000)`, D: '#5a3b22' };
  return `<svg viewBox="0 0 11 11" shape-rendering="crispEdges" aria-hidden="true">${art.map((row, y) => [...row].map((c, i) => fill[c] ? `<rect x="${i}" y="${y}" width="1" height="1" style="fill:${fill[c]}"/>` : '').join('')).join('')}</svg>`;
}
const hoursOf = p => `${((p.playSeconds || 0) / 3600).toFixed(1)}h`;
function upgradeProfile(p) {
  const before = JSON.stringify([p.peakBucks, p.ach, p.achAt, p.bpSeeded]);
  if (!p.bpSeeded) { p.bp = Math.max(p.bp || 0, p.activity.filter(a => a.title === 'Classic Blinker').length); p.bpSeeded = true; }
  p.peakBucks = Math.max(p.peakBucks || 0, p.bucks);
  const owner = p.username.toLowerCase() === OWNER;
  if (owner && !p.ownerGrant) { p.ach = ACHIEVEMENTS.map(a => a[0]); p.achAt = {}; p.ownerGrant = true; }
  (p.ach || []).forEach(id => { p.achAt = p.achAt || {}; p.achAt[id] = p.achAt[id] || (owner ? '2026-12-25T12:00:00' : new Date().toISOString()); });
  if (before !== JSON.stringify([p.peakBucks, p.ach, p.achAt, p.bpSeeded])) persistProfiles();
}
window.addEventListener('blinkarcade:saved', () => {
  const p = getProfile();
  if (p && p.bucks > (p.peakBucks || 0)) { p.peakBucks = p.bucks; persistProfiles(); }
});
setInterval(() => {
  const p = getProfile();
  if (!p || document.visibilityState !== 'visible') return;
  p.playSeconds = (p.playSeconds || 0) + 15;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles)); } catch (_) { return; }
  $('#profile-hours').textContent = hoursOf(p);
}, 15000);

/* Stats count up each time the profile opens */
$$('.profile-stat-card').forEach((card, i) => card.style.setProperty('--i', i));
const baseShowPage = showPage;
showPage = page => {
  baseShowPage(page);
  if (page !== 'profile' || REDUCED_MOTION) return;
  countUp($$('#page-profile .profile-stat-card strong'));
};
function countUp(els) {
  els.forEach(el => {
    const [, pre, num, post] = el.textContent.match(/^(\D*)([\d.]+)(.*)$/) || [];
    if (!num) return;
    const decimals = (num.split('.')[1] || '').length, start = performance.now();
    let shown = el.textContent;
    const step = now => {
      if (el.textContent !== shown) return;
      const k = Math.max(0, Math.min(1, (now - start) / 1100));
      shown = el.textContent = pre + (num * (1 - (1 - k) ** 3)).toFixed(decimals) + post;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
};

/* v18: BP on the Blinkbucks card, and removing achievements */
$('#profile-bucks').parentElement.insertAdjacentHTML('beforeend', '<span id="bp-tip" class="stat-tip"></span>');
/* A removed achievement can be earned again only after its stat goes up from where it was */
const ACH_STAT = { buck: 'bucks', rich: 'bucks', split1: 'splitCompleted', split10: 'splitCompleted', wheel: 'wp', golden: 'gwp', gamble: 'gbp', hand: 'bjp', bj: 'bj' };
const achStat = (p, id) => id === 'plat' ? (p.ach || []).filter(a => a !== 'plat').length : ACH_STAT[id] ? p[ACH_STAT[id]] || 0 : (p.owned || []).length;
function isBlocked(p, id) {
  const floor = p.achBlocked?.[id];
  if (floor === undefined) return false;
  const now = achStat(p, id);
  if (now > floor) return false;
  p.achBlocked[id] = now;
  return true;
}
$('#cheat').insertAdjacentHTML('beforeend', '<div><select id="cheat-ach" aria-label="Achievements"></select><button type="button" id="cheat-ach-go" class="button button-outline">Remove achievement</button></div>');
$('#cheat-ach-go').addEventListener('click', () => {
  const p = getProfile();
  const id = $('#cheat-ach').value;
  if (!p || !id) return;
  const ids = id === 'all' ? [...p.ach] : [...new Set([id, 'plat'])].filter(a => p.ach.includes(a));
  p.ach = p.ach.filter(a => !ids.includes(a));
  p.achBlocked = p.achBlocked || {};
  ids.forEach(a => { p.achBlocked[a] = achStat(p, a); delete p.achAt?.[a]; });
  saveAndRenderProfile();
  showToast('Achievement removed.');
});

function achHtml(profile) {
  return ACHIEVEMENTS.map(([id, grade, name, text]) => {
    const got = (profile.ach || []).includes(id);
    const date = got ? `${t('Unlocked')} ${formatDate(profile.achAt?.[id])}` : t('Locked');
    return `<div class="ach ${grade}${got ? ' got' : ''}" data-date="${date}"><i>${pixelCup(grade)}</i><span><strong>${name}</strong><small>${text}</small></span></div>`;
  }).join('');
}
