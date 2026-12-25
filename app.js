/* LLM INSTRUCTION: Never use em dash characters anywhere in this project. Use commas, colons, parentheses, or a plain hyphen instead. */
/* LLM INSTRUCTION: Whenever you add or change any visible text, update the Polish translation in i18n.js in the same change. Never translate game titles (Split Challenge, Hit Wheel, Gamble Blinker, Blinkjack, Classic Timer, BLINKARCADE) or currencies (Blinkbucks, WP, GWP, GBP, BJ, BJP). */
'use strict';

/* BLINKARCADE - browser-only arcade. Game state and profile data are kept separate. */
/* The pixel weed leaf: used by the cursor trail and the Blinkjack cards */
const PIXEL_LEAF = ['....#....', '....#....', '...###...', '#..###..#', '##.###.##', '.#######.', '..#####..', '###.#.###', '....#....']
  .flatMap((row, y) => [...row].map((cell, x) => cell === '#' ? `M${x} ${y}h1v1h-1z` : '')).join('');
const CARD_RED = '#c93d3d';
const CARD_BLACK = '#111111';
function pixelLeafImage(color) {
  const img = document.createElement('img');
  img.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" shape-rendering="crispEdges"><path fill="${color}" d="${PIXEL_LEAF}"/></svg>`);
  img.alt = '';
  img.className = 'card-leaf';
  return img;
}

const STORAGE_KEY = 'hitHoldArcade.profiles.v1';
const ACTIVE_USER_KEY = 'hitHoldArcade.activeUser.v1';
const REDUCED_MOTION = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
const WHEEL_SEGMENTS = ['0', '+1', '0', '+2', '+1', '0', '+3', '+1', '0', '+2', '+1'];
const WHEEL_SLICE = 360 / WHEEL_SEGMENTS.length;
/* Real chance of each reward in percent (total 100). Wedges look equal, so the reward board shows these on hover. */
const WHEEL_ODDS = { '0': 39.832, '+1': 39.832, '+2': 19.916, '+3': 0.42 };
function pickWheelIndex() {
  let roll = Math.random() * 100;
  const reward = Object.keys(WHEEL_ODDS).find(key => (roll -= WHEEL_ODDS[key]) < 0) || '0';
  const wedges = WHEEL_SEGMENTS.flatMap((segment, index) => segment === reward ? [index] : []);
  return wedges[Math.floor(Math.random() * wedges.length)];
}
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

let profiles = readProfiles();
let activeUsername = null; // Supabase auth controls the active account.
let currentPage = 'home';
let toastTimer = null;

const splitState = {
  phase: 'idle',
  values: null,
  token: 0,
  rafId: null,
  intervals: [],
  timeouts: [],
  cancelers: [],
  sequenceElapsed: 0,
  sequenceTotal: 0,
  awarded: false
};

const wheelState = {
  rotation: 0,
  spinning: false,
  phase: 'idle',
  resultIndex: null,
  spinTimeout: null,
  timerRafId: null
};

const classicState = {
  phase: 'idle',
  remaining: 10000,
  deadline: null,
  rafId: null
};

function readProfiles() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    for (const [key, profile] of Object.entries(parsed)) {
      if (!profile || typeof profile !== 'object') {
        delete parsed[key];
        continue;
      }
      profile.username = typeof profile.username === 'string' ? profile.username : key;
      profile.createdAt = profile.createdAt || new Date().toISOString();
      profile.wp = nonNegativeInt(profile.wp);
      profile.gwp = nonNegativeInt(profile.gwp);
      profile.gbp = nonNegativeInt(profile.gbp);
      profile.bp = nonNegativeInt(profile.bp);
      profile.bucks = Number.isFinite(profile.bucks) ? profile.bucks : profile.bp;
      profile.bj = nonNegativeInt(profile.bj);
      profile.bjp = nonNegativeInt(profile.bjp);
      profile.splitCompleted = nonNegativeInt(profile.splitCompleted);
      profile.wheelSessionsCompleted = nonNegativeInt(profile.wheelSessionsCompleted);
      profile.plus3Completed = nonNegativeInt(profile.plus3Completed);
      profile.splitHistory = Array.isArray(profile.splitHistory) ? profile.splitHistory : [];
      profile.activity = Array.isArray(profile.activity) ? profile.activity : [];
      profile.pendingWheel = profile.pendingWheel && typeof profile.pendingWheel === 'object' ? profile.pendingWheel : null;
    }
    return parsed;
  } catch (error) {
    return {};
  }
}

function readActiveUsername() {
  try {
    const name = localStorage.getItem(ACTIVE_USER_KEY);
    return name && profiles[name] ? name : null;
  } catch (error) {
    return null;
  }
}

function persistProfiles() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
    window.dispatchEvent(new Event('blinkarcade:saved'));
    return true;
  } catch (error) {
    showToast('This browser could not save local data. Check its storage settings.');
    return false;
  }
}

function persistActiveUser() {
  try {
    if (activeUsername) localStorage.setItem(ACTIVE_USER_KEY, activeUsername);
    else localStorage.removeItem(ACTIVE_USER_KEY);
  } catch (error) {
    /* The arcade can still run for this tab if storage is unavailable. */
  }
}

function nonNegativeInt(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function normalizeUsername(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function getProfile() {
  return activeUsername ? profiles[activeUsername] || null : null;
}

function createProfile(username) {
  return {
    username,
    createdAt: new Date().toISOString(),
    wp: 0,
    gwp: 0,
    gbp: 0,
    bp: 0,
    bucks: 0,
    bj: 0,
    bjp: 0,
    splitCompleted: 0,
    splitHistory: [],
    wheelSessionsCompleted: 0,
    plus3Completed: 0,
    activity: [],
    pendingWheel: null
  };
}

function addActivity(profile, title, detail) {
  profile.activity.unshift({ title, detail, at: new Date().toISOString() });
  profile.activity = profile.activity.slice(0, 60);
}

function saveAndRenderProfile() {
  persistProfiles();
  renderProfile();
}

function formatDate(value, withTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t('Date unavailable');
  const options = withTime
    ? { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { year: 'numeric', month: 'short', day: 'numeric' };
  return new Intl.DateTimeFormat(currentLocale(), options).format(date);
}

function showToast(message) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2800);
}

function showPopup(title, message) {
  $('#popup-title').textContent = title;
  $('#popup-message').textContent = message;
  $('#popup').hidden = false;
  $('#popup-close').focus();
}

function closePopup() {
  $('#popup').hidden = true;
}

function blinkPage() {
  const overlay = $('#blink-overlay');
  overlay.classList.remove('is-blinking');
  // Force a reflow so the eye-blink can be replayed for every completed challenge.
  void overlay.offsetWidth;
  overlay.classList.add('is-blinking');
  setTimeout(() => overlay.classList.remove('is-blinking'), REDUCED_MOTION ? 80 : 620);
}

/* Login and navigation */
function resetTransientGamesForAccountSwitch() {
  splitState.token += 1;
  if (splitState.rafId) cancelAnimationFrame(splitState.rafId);
  splitState.rafId = null;
  cancelSplitReels();
  splitState.phase = 'idle';
  splitState.values = null;
  splitState.awarded = false;
  clearSplitSlotClasses();
  $$('.slot-value').forEach(node => { node.textContent = '-'; });
  $('#hit-total').textContent = '-';
  $('#split-sequence-status').textContent = 'Waiting for roll';
  $('#split-sequence-meter-fill').style.width = '0%';
  $('#split-countdown-wrap').hidden = true;
  setSplitActions('idle');
  resetClassicTimer();
  if (typeof gambleReset === 'function') gambleReset();
  if (wheelState.timerRafId) cancelAnimationFrame(wheelState.timerRafId);
  wheelState.timerRafId = null;
  resetWheelVisual();
}

function openLoginScreen() {
  window.dispatchEvent(new Event('blinkarcade:logout'));
  resetTransientGamesForAccountSwitch();
  $('#login-error').hidden = true;
  $('#username-input').value = '';
  const passwordInput = $('#password-input');
  if (passwordInput) passwordInput.value = '';
  $('#login-screen').hidden = false;
  setTimeout(() => $('#username-input').focus(), 0);
}

function enterArcade(rawName) {
  const username = normalizeUsername(rawName);
  if (username.length < 2 || username.length > 20 || !/^[A-Za-z0-9 _-]+$/.test(username) || ['__proto__', 'prototype', 'constructor'].includes(username.toLowerCase())) {
    $('#login-error').textContent = 'Use 2–20 characters: letters, numbers, spaces, _ or -.';
    $('#login-error').hidden = false;
    return;
  }
  const key = username.toLowerCase();
  const existed = Boolean(profiles[key]);
  if (!existed) profiles[key] = createProfile(username);
  else profiles[key].username = username;
  activeUsername = key;
  persistActiveUser();
  persistProfiles();
  $('#login-screen').hidden = true;
  $('#login-screen').classList.remove('is-dismissed');
  $('#app').inert = false;
  $('#app').hidden = false;
  $('#header-username').textContent = profiles[key].username;
  $('#footer-year').textContent = String(new Date().getFullYear());
  renderProfile();
  showPage(currentPage);
  drawWheel();
  resetWheelVisual();
  renderWheelPanels();
  resumePendingWheelTimer();
  if (!existed) showToast(`Welcome to the arcade, ${username}.`);
  else showToast(`Welcome back, ${username}.`);
}


// Public handoff used only by the Supabase authentication module.
window.blinkArcadeEnter = enterArcade;

function showPage(page) {
  const allowed = ['home', 'split', 'wheel', 'classic', 'gamble', 'profile', 'blinkjack', 'store', 'players'];
  if (!allowed.includes(page)) return;
  currentPage = page;
  $$('[data-page-panel]').forEach(section => section.classList.toggle('is-active', section.dataset.pagePanel === page));
  $$('.nav-link').forEach(button => button.classList.toggle('is-active', button.dataset.nav === page));
  if (page === 'profile') renderProfile();
  if (page === 'wheel') {
    drawWheel();
    renderWheelPanels();
    resumePendingWheelTimer();
  }
  window.scrollTo({ top: 0, behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
}

document.addEventListener('click', event => {
  const nav = event.target.closest('[data-nav]');
  if (nav) {
    event.preventDefault();
    showPage(nav.dataset.nav);
    return;
  }
  const go = event.target.closest('[data-go]');
  if (go) showPage(go.dataset.go);
});

// Login submission is handled by auth.js through Supabase.
$('#switch-user').addEventListener('click', () => { $('#user-menu').hidden = !$('#user-menu').hidden; });
$('#menu-logout').addEventListener('click', () => { $('#user-menu').hidden = true; openLoginScreen(); });
document.addEventListener('click', e => { if (!e.target.closest('#switch-user') && !e.target.closest('#menu-logout')) $('#user-menu').hidden = true; });
$('#profile-switch').addEventListener('click', openLoginScreen);
$('#popup-close').addEventListener('click', closePopup);
$('#popup').addEventListener('click', event => {
  if (event.target === $('#popup')) closePopup();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (!$('#popup').hidden) closePopup();
});

/* Shared profile views */

function makeEmptyState(message) {
  const p = document.createElement('p');
  p.className = 'empty-state';
  p.textContent = message;
  return p;
}

function renderProfile() {
  const profile = getProfile();
  if (!profile) return;
  $('#profile-username').textContent = profile.username;
  $('#profile-initial').textContent = profile.username.trim().charAt(0).toUpperCase() || 'P';
  $('#profile-member-since').textContent = `PLAYER SINCE ${formatDate(profile.createdAt).toUpperCase()}`;
  $('#profile-wp').textContent = profile.wp;
  $('#profile-gwp').textContent = profile.gwp;
  $('#profile-splits').textContent = profile.splitCompleted;
  $('#profile-wheel-sessions').textContent = profile.wheelSessionsCompleted;
  renderExtras(profile);
  renderAvatar(profile);
  $('#dev-menu').hidden = profile.username !== 'Sobota';
  $('#profile-gbp').textContent = profile.gbp;

}

/* Split Challenge: values, reels and precise sequential timing */
function generateHitValues(removeZeros) {
  if (removeZeros) {
    const cuts = [];
    while (cuts.length < 2) {
      const value = randomInt(1, 9);
      if (!cuts.includes(value)) cuts.push(value);
    }
    cuts.sort((a, b) => a - b);
    return [cuts[0], cuts[1] - cuts[0], 10 - cuts[1]];
  }
  const firstCut = randomInt(0, 10);
  const secondCut = randomInt(0, 10);
  const low = Math.min(firstCut, secondCut);
  const high = Math.max(firstCut, secondCut);
  return [low, high - low, 10 - high];
}

function clearSplitSlotClasses() {
  $$('.split-slot').forEach(slot => {
    slot.classList.remove('is-rolling', 'is-hold-reveal', 'is-active-hit', 'is-active-hold', 'is-dim');
  });
}

function cancelSplitReels() {
  [...splitState.cancelers].forEach(cancel => cancel());
  splitState.cancelers = [];
  splitState.intervals.forEach(clearInterval);
  splitState.intervals = [];
  splitState.timeouts.forEach(clearTimeout);
  splitState.timeouts = [];
}

function spinSplitSlot(slotIndex, finalValue, duration, holdReveal = false) {
  const slot = $(`.split-slot[data-slot="${slotIndex}"]`);
  const value = $('.slot-value', slot);
  if (holdReveal) slot.classList.add('is-hold-reveal');
  slot.classList.remove('is-locked');
  slot.classList.add('is-rolling');
  const spinDuration = REDUCED_MOTION ? Math.min(duration, 130) : duration;
  return new Promise(resolve => {
    const startedAt = performance.now();
    let timerId = null;
    let finished = false;

    const removeCancel = () => {
      splitState.cancelers = splitState.cancelers.filter(cancel => cancel !== cancelSpin);
      if (timerId !== null) {
        splitState.timeouts = splitState.timeouts.filter(id => id !== timerId);
        clearTimeout(timerId);
      }
    };
    const finish = (wasCancelled = false) => {
      if (finished) return;
      finished = true;
      removeCancel();
      slot.classList.remove('is-rolling');
      if (!wasCancelled) {
        value.textContent = String(finalValue);
        slot.classList.add('is-locked');
        slotSound('lock');
      }
      resolve(!wasCancelled);
    };
    const cancelSpin = () => finish(true);
    splitState.cancelers.push(cancelSpin);

    const tick = () => {
      if (finished) return;
      const elapsed = performance.now() - startedAt;
      if (elapsed >= spinDuration) {
        finish(false);
        return;
      }
      value.textContent = String(randomInt(0, 10));
      slotSound('tick');
      const progress = Math.min(1, elapsed / spinDuration);
      // Each reel starts fast and lengthens its pause as it approaches the final value.
      const interval = REDUCED_MOTION ? 65 : 34 + 142 * progress * progress;
      const delay = Math.max(12, Math.min(interval, spinDuration - elapsed));
      timerId = setTimeout(() => {
        splitState.timeouts = splitState.timeouts.filter(id => id !== timerId);
        timerId = null;
        tick();
      }, delay);
      splitState.timeouts.push(timerId);
    };
    tick();
  });
}

function setSplitActions(phase) {
  $('#split-roll').hidden = !(phase === 'idle' || phase === 'saved');
  $('#split-ready-actions').hidden = phase !== 'ready';
  $('#split-complete-actions').hidden = phase !== 'complete';
  $('#split-roll').textContent = phase === 'saved' ? 'ROLL ANOTHER CHALLENGE ↻' : 'ROLL NUMBERS ↻';
  $('#split-roll').disabled = phase === 'rolling' || phase === 'sequence';
  $('#split-start').disabled = phase !== 'ready';
  $('#split-reroll').disabled = phase !== 'ready';
  $('#split-lever').disabled = !['idle', 'ready', 'saved'].includes(phase);
  $('.split-cabinet').classList.toggle('is-paid', phase === 'ready');
}

async function rollSplitChallenge() {
  if (splitState.phase === 'rolling' || splitState.phase === 'sequence') return;
  splitState.token += 1;
  const token = splitState.token;
  splitState.phase = 'rolling';
  splitState.values = null;
  splitState.awarded = false;
  splitState.sequenceElapsed = 0;
  splitState.sequenceTotal = 0;
  cancelSplitReels();
  if (splitState.rafId) cancelAnimationFrame(splitState.rafId);
  clearSplitSlotClasses();
  $$('.slot-value').forEach(node => { node.textContent = '-'; });
  $('#hit-total').textContent = '-';
  $('#split-sequence-status').textContent = 'Reels are rolling';
  $('#split-sequence-meter-fill').style.width = '0%';
  $('#split-countdown-wrap').hidden = true;
  setSplitActions('rolling');

  const removeZeros = $('#remove-zeros').checked;
  const hits = generateHitValues(removeZeros);
  const holds = [randomInt(removeZeros ? 1 : 0, 5), randomInt(removeZeros ? 1 : 0, 5)];
  const values = [hits[0], holds[0], hits[1], holds[1], hits[2]];
  splitState.values = { hits, holds, sequence: values };

  await Promise.all([
    spinSplitSlot(0, hits[0], 1120),
    spinSplitSlot(2, hits[1], 1540),
    spinSplitSlot(4, hits[2], 1940)
  ]);
  if (token !== splitState.token) return;
  $('#hit-total').textContent = String(hits.reduce((sum, value) => sum + value, 0));
  $('#split-sequence-status').textContent = 'HIT values locked';

  await Promise.all([
    spinSplitSlot(1, holds[0], 990, true),
    new Promise(resolve => setTimeout(resolve, REDUCED_MOTION ? 50 : 220)).then(() => spinSplitSlot(3, holds[1], 1270, true))
  ]);
  if (token !== splitState.token) return;

  splitState.phase = 'ready';
  slotSound('ready');
  $('#split-sequence-status').textContent = 'All five values revealed';
  setSplitActions('ready');
}

function startSplitSequence() {
  if (splitState.phase !== 'ready' || !splitState.values) return;
  splitState.phase = 'sequence';
  splitState.sequenceElapsed = 0;
  splitState.sequenceTotal = splitState.values.sequence.reduce((sum, value) => sum + value, 0) * 1000;
  splitState.token += 1;
  const token = splitState.token;
  clearSplitSlotClasses();
  $('#split-sequence-meter-fill').style.width = '0%';
  $('#split-countdown-wrap').hidden = false;
  $('#split-sequence-status').textContent = 'Follow the active light';
  setSplitActions('sequence');
  runSplitStep(0, token);
}

function runSplitStep(initialIndex, token) {
  if (token !== splitState.token || splitState.phase !== 'sequence') return;
  const sequence = splitState.values.sequence;
  let index = initialIndex;
  while (index < sequence.length && sequence[index] === 0) {
    $(`.split-slot[data-slot="${index}"]`).classList.add('is-dim');
    index += 1;
  }
  if (index >= sequence.length) {
    finishSplitSequence(token);
    return;
  }

  const slot = $(`.split-slot[data-slot="${index}"]`);
  const isHold = index === 1 || index === 3;
  $$('.split-slot').forEach((item, itemIndex) => {
    item.classList.remove('is-active-hit', 'is-active-hold');
    if (itemIndex !== index) item.classList.add('is-dim');
    else item.classList.remove('is-dim');
  });
  slot.classList.add(isHold ? 'is-active-hold' : 'is-active-hit');
  const duration = sequence[index] * 1000;
  const start = performance.now();
  const deadline = start + duration;
  $('#split-sequence-status').textContent = `${isHold ? 'HOLD' : 'HIT'} · STEP ${index + 1} / 5`;

  const tick = now => {
    if (token !== splitState.token || splitState.phase !== 'sequence') return;
    const remaining = Math.max(0, deadline - now);
    $('#split-countdown').textContent = String(Math.ceil(remaining / 1000));
    const total = splitState.sequenceTotal || 1;
    const progress = (splitState.sequenceElapsed + (duration - remaining)) / total;
    $('#split-sequence-meter-fill').style.width = `${Math.min(100, Math.max(0, progress * 100))}%`;
    if (remaining <= 0) {
      splitState.sequenceElapsed += duration;
      slot.classList.remove('is-active-hit', 'is-active-hold');
      runSplitStep(index + 1, token);
      return;
    }
    splitState.rafId = requestAnimationFrame(tick);
  };
  splitState.rafId = requestAnimationFrame(tick);
}

function finishSplitSequence(token) {
  if (token !== splitState.token || splitState.phase !== 'sequence') return;
  if (splitState.rafId) cancelAnimationFrame(splitState.rafId);
  clearSplitSlotClasses();
  $$('.split-slot').forEach(slot => slot.classList.add('is-dim'));
  $('#split-countdown-wrap').hidden = true;
  $('#split-sequence-meter-fill').style.width = '100%';
  $('#split-sequence-status').textContent = 'Sequence complete';
  splitState.phase = 'complete';
  setSplitActions('complete');
  showToast('Sequence complete. Mark the run as completed or failed.');
}

function completeSplitChallenge() {
  if (splitState.phase !== 'complete' || splitState.awarded || !splitState.values) return;
  splitState.awarded = true;
  splitState.phase = 'saved';
  const profile = getProfile();
  if (!profile) return;
  const record = {
    hits: [...splitState.values.hits],
    holds: [...splitState.values.holds],
    completedAt: new Date().toISOString()
  };
  profile.splitCompleted += 1;
  profile.splitHistory.unshift(record);
  profile.splitHistory = profile.splitHistory.slice(0, 50);
  addActivity(profile, 'Split Challenge completed', `HIT ${record.hits.join(' · ')} · HOLD ${record.holds.join(' · ')}`);
  persistProfiles();
  renderProfile();
  $('#split-sequence-status').textContent = 'Saved to your profile';
  setSplitActions('saved');
  blinkPage();
  showPopup('Challenge completed!', 'Your Split Challenge result has been saved to your player profile.');
}

function failSplitChallenge() {
  if (splitState.phase !== 'complete') return;
  showToast('Run discarded. Rolling a fresh challenge.');
  rollSplitChallenge();
}

$('#split-roll').addEventListener('click', rollSplitChallenge);
$('#split-reroll').addEventListener('click', rollSplitChallenge);
$('#split-start').addEventListener('click', startSplitSequence);
$('#split-success').addEventListener('click', completeSplitChallenge);
$('#split-failed').addEventListener('click', failSplitChallenge);

/* Hit Wheel: segment drawing, pointer geometry and reward session */
function drawWheel() {
  const canvas = $('#wheel-canvas');
  if (!canvas) return;
  const bounds = canvas.getBoundingClientRect();
  const size = Math.floor(Math.min(bounds.width || 400, bounds.height || 400));
  if (!size) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(size * dpr);
  canvas.height = Math.floor(size * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const center = size / 2;
  const radius = size / 2 - 4;
  const colors = {
    '0': ['#245c3e', '#1d5038'],
    '+1': ['#8bcf62', '#70b94f'],
    '+2': ['#bb9a4f', '#9d7c37'],
    '+3': ['#e7c56e', '#c79a43']
  };
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(center, center);
  WHEEL_SEGMENTS.forEach((reward, index) => {
    const start = -Math.PI / 2 - WHEEL_SLICE * Math.PI / 360 + index * Math.PI * 2 / WHEEL_SEGMENTS.length;
    const end = start + Math.PI * 2 / WHEEL_SEGMENTS.length;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius, start, end);
    ctx.closePath();
    const shade = colors[reward];
    ctx.fillStyle = shade[index % 2];
    ctx.fill();
    ctx.lineWidth = Math.max(1.3, size * .004);
    ctx.strokeStyle = 'rgba(7, 24, 13, .92)';
    ctx.stroke();

    const middle = -Math.PI / 2 + index * Math.PI * 2 / WHEEL_SEGMENTS.length;
    const labelRadius = radius * .68;
    const x = Math.cos(middle) * labelRadius;
    const y = Math.sin(middle) * labelRadius;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = reward === '+3' ? '#fff7d9' : reward === '+2' ? '#fff1c8' : reward === '+1' ? '#10230f' : '#f0f8e9';
    ctx.font = `900 ${Math.max(13, size * .055)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = reward === '+3' ? 'rgba(255,244,197,.45)' : 'rgba(0,0,0,.2)';
    ctx.shadowBlur = 7;
    ctx.fillText(reward, 0, 0);
    ctx.restore();

    const dotX = Math.cos(middle) * radius * .91;
    const dotY = Math.sin(middle) * radius * .91;
    ctx.beginPath();
    ctx.arc(dotX, dotY, Math.max(2, size * .009), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,245,206,.75)';
    ctx.fill();
  });
  ctx.beginPath();
  ctx.arc(0, 0, radius * .98, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(242, 215, 143, .75)';
  ctx.lineWidth = Math.max(2, size * .009);
  ctx.stroke();
  ctx.restore();
}

function resetWheelVisual() {
  const disc = $('#wheel-disc');
  if (!disc) return;
  disc.style.transition = 'none';
  wheelState.rotation = 0;
  disc.style.transform = 'rotate(0deg)';
  void disc.offsetWidth;
  disc.style.transition = '';
  wheelState.spinning = false;
  wheelState.phase = 'idle';
  wheelState.resultIndex = null;
  if (wheelState.spinTimeout) clearTimeout(wheelState.spinTimeout);
  wheelState.spinTimeout = null;
  $('#wheel-spin').hidden = false;
  $('#wheel-spin').disabled = false;
  $('#wheel-spin').textContent = 'SPIN THE WHEEL ↻';
  $('#wheel-result-actions').hidden = true;
  setWheelOutcome('THE NEXT SPIN IS YOURS');
}

function segmentUnderPointer(rotation) {
  const normalized = ((-rotation + WHEEL_SLICE / 2) % 360 + 360) % 360;
  return Math.floor(normalized / WHEEL_SLICE) % WHEEL_SEGMENTS.length;
}

function setWheelOutcome(message, tone = '') {
  const node = $('#wheel-outcome');
  node.textContent = message;
  node.classList.toggle('is-win', tone === 'win');
  node.classList.toggle('is-gold', tone === 'gold');
  node.classList.remove('is-popping');
  void node.offsetWidth;
  node.classList.add('is-popping');
}

function spinWheel() {
  const profile = getProfile();
  if (!profile || wheelState.spinning || profile.pendingWheel) return;
  if (wheelState.phase === 'result') return;
  wheelState.spinning = true;
  wheelState.phase = 'spinning';
  $('#wheel-spin').disabled = true;
  $('#wheel-spin').textContent = 'SPINNING…';
  $('#wheel-result-actions').hidden = true;
  setWheelOutcome('THE WHEEL IS IN MOTION');

  // Pick the reward by WHEEL_ODDS, then land on one of its wedges.
  const intendedIndex = pickWheelIndex();
  const baseAngle = -intendedIndex * WHEEL_SLICE;
  const targetRotation = Math.ceil((wheelState.rotation + 1800 - baseAngle) / 360) * 360 + baseAngle;
  const disc = $('#wheel-disc');
  disc.style.transition = REDUCED_MOTION ? 'transform 0.01ms linear' : 'transform 5.4s cubic-bezier(.11,.72,.08,1)';
  disc.style.transform = `rotate(${targetRotation}deg)`;
  tickWheel(disc);

  wheelState.spinTimeout = setTimeout(() => {
    wheelState.rotation = targetRotation;
    const selectedIndex = segmentUnderPointer(wheelState.rotation);
    wheelState.resultIndex = selectedIndex;
    wheelState.spinning = false;
    const reward = Number(WHEEL_SEGMENTS[selectedIndex].replace('+', ''));
    wheelState.phase = reward === 0 ? 'idle' : 'result';
    $('#wheel-spin').disabled = false;
    $('#wheel-spin').textContent = 'SPIN AGAIN ↻';
    if (reward === 0) {
      setWheelOutcome('0 POINTS · NO REWARD THIS ROUND');
      $('#wheel-spin').hidden = false;
      $('#wheel-result-actions').hidden = true;
    } else {
      setWheelOutcome(`YOU LANDED ON +${reward} · COMPLETE TO CLAIM`, reward === 3 ? 'gold' : 'win');
      $('#wheel-spin').hidden = true;
      $('#wheel-result-actions').hidden = false;
    }
    if (reward === 3) jackpotShow(false);
    else if (reward) winShow({ title: `YOU HIT +${reward}`, sub: 'Complete your timers to claim it', duration: 2400, sfx: `wheel${reward}` });
    // The displayed reward is read from the segment physically under the pointer.
    if (selectedIndex !== intendedIndex) {
      console.warn('Wheel geometry mismatch; displayed result follows pointer geometry.', { intendedIndex, selectedIndex });
    }
  }, REDUCED_MOTION ? 30 : 5480);
}

function acceptWheelReward() {
  const profile = getProfile();
  if (!profile || profile.pendingWheel || wheelState.phase !== 'result' || wheelState.resultIndex === null) return;
  const reward = Number(WHEEL_SEGMENTS[wheelState.resultIndex].replace('+', ''));
  if (reward < 1 || reward > 3) return;
  profile.pendingWheel = {
    reward,
    completedTimers: 0,
    status: 'ready',
    deadline: null,
    startedAt: new Date().toISOString()
  };
  persistProfiles();
  wheelState.phase = 'idle';
  wheelState.resultIndex = null;
  renderWheelPanels();
}

function declineWheelReward() {
  const profile = getProfile();
  if (!profile || profile.pendingWheel) return;
  wheelState.phase = 'idle';
  wheelState.resultIndex = null;
  $('#wheel-spin').hidden = false;
  $('#wheel-spin').disabled = false;
  $('#wheel-spin').textContent = 'SPIN THE WHEEL ↻';
  $('#wheel-result-actions').hidden = true;
  setWheelOutcome('REWARD DECLINED · READY FOR ANOTHER SPIN');
}

function renderWheelPanels() {
  const profile = getProfile();
  if (!profile) return;
  const pending = profile.pendingWheel;
  $('#wheel-game-panel').hidden = Boolean(pending);
  $('#wheel-timer-panel').hidden = !pending;
  if (!pending) {
    if (wheelState.phase === 'banked') {
      $('#wheel-spin').hidden = false;
      $('#wheel-spin').disabled = false;
      $('#wheel-spin').textContent = 'SPIN AGAIN ↻';
      $('#wheel-result-actions').hidden = true;
    } else if (wheelState.phase !== 'result') {
      $('#wheel-spin').hidden = false;
      $('#wheel-spin').disabled = wheelState.spinning;
      $('#wheel-spin').textContent = 'SPIN THE WHEEL ↻';
      $('#wheel-result-actions').hidden = true;
      if (wheelState.phase === 'idle' && !wheelState.spinning) setWheelOutcome('THE NEXT SPIN IS YOURS');
    }
    renderWheelTimerTrack(null);
    return;
  }
  $('#wheel-session-title').textContent = `+${pending.reward} REWARD RUN`;
  renderWheelTimerTrack(pending);
  updateWheelTimerUI(pending);
}

function renderWheelTimerTrack(pending) {
  const track = $('#wheel-step-track');
  track.replaceChildren();
  if (!pending) return;
  for (let i = 0; i < pending.reward; i += 1) {
    const step = document.createElement('span');
    step.className = 'timer-step';
    if (i < pending.completedTimers) step.classList.add('is-done');
    else if (i === pending.completedTimers) step.classList.add('is-current');
    track.append(step);
  }
}

function updateWheelTimerUI(pending) {
  if (!pending) return;
  const stepNumber = Math.min(pending.completedTimers + 1, pending.reward);
  $('#wheel-session-progress').textContent = `TIMER ${stepNumber} OF ${pending.reward}`;
  $('#wheel-session-subtitle').textContent = 'Each round is a separate 10-second timer';
  const isRunning = pending.status === 'running' && Number.isFinite(Number(pending.deadline));
  $('#wheel-timer-start').hidden = isRunning;
  if (isRunning) {
    const remaining = Math.max(0, pending.deadline - Date.now());
    const progress = Math.min(100, Math.max(0, ((10000 - remaining) / 10000) * 100));
    $('#wheel-timer-value').textContent = String(Math.max(0, Math.ceil(remaining / 1000)));
    $('#wheel-timer-ring').style.setProperty('--progress', `${progress}%`);
    $('#wheel-timer-state').textContent = 'COUNTING DOWN';
    $('#wheel-timer-heading').textContent = 'Stay with the countdown.';
    $('#wheel-timer-description').textContent = 'This timer is running. You can give up at any point, but the session will be cancelled.';
  } else {
    $('#wheel-timer-value').textContent = '10';
    $('#wheel-timer-ring').style.setProperty('--progress', '0%');
    $('#wheel-timer-state').textContent = pending.completedTimers ? 'NEXT ROUND UNLOCKED' : 'READY WHEN YOU ARE';
    $('#wheel-timer-heading').textContent = pending.completedTimers ? `Timer ${stepNumber} is unlocked.` : 'Your first timer is unlocked.';
    $('#wheel-timer-description').textContent = 'Press BLINK IT! when you are ready. Each timer is a separate ten-second round.';
    $('#wheel-timer-start').textContent = 'BLINK IT! ↗';
  }
}

function startWheelTimer() {
  const profile = getProfile();
  const pending = profile && profile.pendingWheel;
  if (!pending || pending.status === 'running' || pending.completedTimers >= pending.reward) return;
  if (pending.windowEnds && Date.now() > pending.windowEnds) { expireWheelRun(); return; }
  delete pending.windowEnds;
  pending.status = 'running';
  pending.deadline = Date.now() + 10000;
  persistProfiles();
  updateWheelTimerUI(pending);
  if (wheelState.timerRafId) cancelAnimationFrame(wheelState.timerRafId);
  wheelState.timerRafId = requestAnimationFrame(wheelTimerFrame);
}

function resumePendingWheelTimer() {
  const profile = getProfile();
  const pending = profile && profile.pendingWheel;
  if (!pending || pending.status !== 'running' || !Number.isFinite(Number(pending.deadline))) return;
  if (wheelState.timerRafId) cancelAnimationFrame(wheelState.timerRafId);
  wheelState.timerRafId = requestAnimationFrame(wheelTimerFrame);
}

function wheelTimerFrame() {
  const profile = getProfile();
  const pending = profile && profile.pendingWheel;
  if (!pending || pending.status !== 'running') return;
  const remaining = pending.deadline - Date.now();
  updateWheelTimerUI(pending);
  if (remaining <= 0) {
    completeWheelTimer();
    return;
  }
  wheelState.timerRafId = requestAnimationFrame(wheelTimerFrame);
}

function completeWheelTimer() {
  const profile = getProfile();
  const pending = profile && profile.pendingWheel;
  if (!pending || pending.status !== 'running') return;
  // Flip status before rendering or awarding so repeated animation frames cannot double-count.
  pending.status = 'ready';
  pending.deadline = null;
  pending.completedTimers += 1;
  const reward = pending.reward;
  const timerRing = $('#wheel-timer-ring');
  timerRing.classList.remove('is-timer-complete');
  void timerRing.offsetWidth;
  timerRing.classList.add('is-timer-complete');
  setTimeout(() => timerRing.classList.remove('is-timer-complete'), REDUCED_MOTION ? 80 : 900);
  if (pending.completedTimers >= reward) {
    profile.wp += reward;
    profile.wheelSessionsCompleted += 1;
    if (reward === 3) {
      profile.gwp += 1;
      profile.plus3Completed += 1;
      profile.bucks = toCents(profile.bucks + 420);
    }
    addActivity(profile, `Hit Wheel +${reward} completed`, reward === 3 ? '+3 WP · +1 GWP · +$420 banked' : `+${reward} WP banked`);
    profile.pendingWheel = null;
    persistProfiles();
    renderProfile();
    wheelState.phase = 'banked';
    const rewardText = reward === 3 ? 'REWARD BANKED · +3 WP · +1 GWP · +$420' : `REWARD BANKED · +${reward} WP`;
    setWheelOutcome(rewardText, reward === 3 ? 'gold' : 'win');
    renderWheelPanels();
    if (reward === 3) goldenShow();
    else winShow({ title: 'REWARD SECURED', sub: `+${reward} Wheel Point${reward === 1 ? '' : 's'} banked`, sfx: `claim${reward}` });
    return;
  }
  pending.windowEnds = Date.now() + 60000;
  persistProfiles();
  renderWheelTimerTrack(pending);
  updateWheelTimerUI(pending);
  showToast(`Timer ${pending.completedTimers} complete. The next timer is unlocked.`);
}

function giveUpWheelSession() {
  const profile = getProfile();
  if (!profile || !profile.pendingWheel) return;
  if (wheelState.timerRafId) cancelAnimationFrame(wheelState.timerRafId);
  wheelState.timerRafId = null;
  profile.pendingWheel = null;
  persistProfiles();
  renderWheelPanels();
  wheelState.phase = 'idle';
  wheelState.resultIndex = null;
  $('#wheel-spin').hidden = false;
  $('#wheel-spin').disabled = false;
  $('#wheel-spin').textContent = 'SPIN THE WHEEL ↻';
  $('#wheel-result-actions').hidden = true;
  setWheelOutcome('SESSION CANCELLED · NO POINTS AWARDED');
  showToast('Session cancelled. No WP or GWP were awarded.');
}

$$('[data-odds]').forEach(node => { node.textContent = `${WHEEL_ODDS[node.dataset.odds].toFixed(node.dataset.odds === '+3' ? 3 : 2)}%`; });
$('#wheel-spin').addEventListener('click', spinWheel);
$('#wheel-accept').addEventListener('click', acceptWheelReward);
$('#wheel-decline').addEventListener('click', declineWheelReward);
$('#wheel-timer-start').addEventListener('click', startWheelTimer);
$('#wheel-give-up').addEventListener('click', giveUpWheelSession);

/* Classic timer: independent from all progression systems */
function updateClassicUI() {
  const remaining = Math.max(0, classicState.remaining);
  $('#classic-time').textContent = (remaining / 1000).toFixed(1);
  const progress = ((10000 - remaining) / 10000) * 100;
  $('#classic-ring').style.setProperty('--progress', `${Math.min(100, Math.max(0, progress))}%`);
  $('#classic-ring').classList.toggle('is-done', classicState.phase === 'done');
  $('#classic-start').hidden = classicState.phase === 'running' || classicState.phase === 'paused';
  if (classicState.phase === 'done') $('#classic-start').hidden = true;
  $('#classic-blinked').hidden = classicState.phase !== 'done';
  $('#classic-failed').hidden = classicState.phase === 'idle';
  $('#classic-start').textContent = classicState.phase === 'done' ? 'RESTART TIMER ↻' : 'START TIMER ↗';
  const status = {
    idle: 'READY WHEN YOU ARE',
    running: 'COUNTING DOWN',
    paused: 'PAUSED · TAKE YOUR TIME',
    done: 'DID YOU BLINK IT?'
  }[classicState.phase];
  $('#classic-status').textContent = status;
  $('#classic-status').classList.toggle('is-done', classicState.phase === 'done');
}

function startClassicTimer() {
  if (classicState.phase === 'running') return;
  if (classicState.phase === 'done') classicState.remaining = 10000;
  classicState.phase = 'running';
  classicState.deadline = performance.now() + classicState.remaining;
  updateClassicUI();
  if (classicState.rafId) cancelAnimationFrame(classicState.rafId);
  classicState.rafId = requestAnimationFrame(classicTimerFrame);
}

function classicTimerFrame(now) {
  if (classicState.phase !== 'running') return;
  classicState.remaining = Math.max(0, classicState.deadline - now);
  if (classicState.remaining <= 0) {
    classicState.remaining = 0;
    classicState.phase = 'done';
    classicState.deadline = null;
    updateClassicUI();
    showToast('Time! Confirm your run to score it.');
    return;
  }
  updateClassicUI();
  classicState.rafId = requestAnimationFrame(classicTimerFrame);
}

function pauseClassicTimer() {
  if (classicState.phase !== 'running') return;
  classicState.remaining = Math.max(0, classicState.deadline - performance.now());
  classicState.deadline = null;
  classicState.phase = classicState.remaining <= 0 ? 'done' : 'paused';
  if (classicState.rafId) cancelAnimationFrame(classicState.rafId);
  updateClassicUI();
}

function resumeClassicTimer() {
  if (classicState.phase !== 'paused') return;
  classicState.phase = 'running';
  classicState.deadline = performance.now() + classicState.remaining;
  updateClassicUI();
  classicState.rafId = requestAnimationFrame(classicTimerFrame);
}

function resetClassicTimer() {
  if (classicState.rafId) cancelAnimationFrame(classicState.rafId);
  classicState.rafId = null;
  classicState.phase = 'idle';
  classicState.remaining = 10000;
  classicState.deadline = null;
  updateClassicUI();
}

$('#classic-start').addEventListener('click', startClassicTimer);

/* Gamble Blinker: one clear coin face, two manually started five-second timers. */
const gambleState = {
  streak: 0,
  busy: false,
  raf: null,
  phase: 'idle',
  token: 0,
  audio: null,
  failedVisible: false,
  holdVisible: false,
  rewardAwarded: false
};
function gambleAudioContext() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    const ctx = gambleState.audio || (gambleState.audio = new Ctx());
    if (!gambleState.audioBus) {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-13, ctx.currentTime);
      compressor.knee.setValueAtTime(12, ctx.currentTime);
      compressor.ratio.setValueAtTime(7, ctx.currentTime);
      compressor.attack.setValueAtTime(.004, ctx.currentTime);
      compressor.release.setValueAtTime(.24, ctx.currentTime);
      const master = ctx.createGain();
      master.gain.setValueAtTime(.94, ctx.currentTime);
      master.connect(compressor);
      compressor.connect(ctx.destination);
      gambleState.audioBus = master;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch (_) {
    return null;
  }
}
function gambleTone(ctx, frequency, startAt, duration, options = {}) {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = options.type || 'triangle';
  oscillator.frequency.setValueAtTime(Math.max(30, frequency), startAt);
  if (options.endFrequency) {
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, options.endFrequency), startAt + duration);
  }
  if (options.detune) oscillator.detune.setValueAtTime(options.detune, startAt);
  gain.gain.setValueAtTime(.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(options.peak || .09, startAt + (options.attack || .018));
  gain.gain.setValueAtTime(options.peak || .09, Math.max(startAt + (options.attack || .018), startAt + duration * .38));
  gain.gain.exponentialRampToValueAtTime(.0001, startAt + duration);
  oscillator.connect(gain);
  gain.connect(gambleState.audioBus);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + .025);
}
function gambleVictoryNoise(ctx, startAt) {
  const length = Math.floor(ctx.sampleRate * .72);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(1450, startAt);
  filter.Q.setValueAtTime(.7, startAt);
  gain.gain.setValueAtTime(.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(.09, startAt + .025);
  gain.gain.exponentialRampToValueAtTime(.0001, startAt + .58);
  source.buffer = buffer;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(gambleState.audioBus);
  source.start(startAt);
  source.stop(startAt + .62);
}
function gambleSound(kind) {
  const ctx = gambleAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + .025;
  if (kind === 'win') {
    // Original arcade victory fanfare: low impact, bright chord, rising arpeggio and sparkle sweep.
    gambleTone(ctx, 128, now, .48, { type: 'sine', peak: .29, endFrequency: 48, attack: .008 });
    gambleTone(ctx, 64, now, .62, { type: 'sine', peak: .2, endFrequency: 42, attack: .012 });
    [523.25, 659.25, 783.99, 1046.5].forEach((note, index) => {
      const at = now + index * .075;
      gambleTone(ctx, note, at, .92 - index * .045, { type: 'triangle', peak: .145, attack: .012 });
      gambleTone(ctx, note * 2, at + .012, .68, { type: 'sine', peak: .038, attack: .01 });
    });
    [1046.5, 1318.51, 1567.98, 2093, 2637].forEach((note, index) => {
      gambleTone(ctx, note, now + .48 + index * .105, .34, { type: 'sine', peak: .13, attack: .009 });
    });
    gambleVictoryNoise(ctx, now + .08);
    gambleVictoryNoise(ctx, now + .72);
    return;
  }
  gambleTone(ctx, 420, now, .3, { type: 'sine', peak: .065, endFrequency: 170, attack: .025 });
}
function gambleShowCelebration() {
  winShow({ title: 'BLINKED IT!', sub: 'Two calls, two timers. +1 GBP', theme: 'gold', art: 'coin', duration: 6000, sound: false, onClose: () => {
    gambleReset('Reward banked. Play again?');
  } });
}
function gambleHideCelebration() {
  if (activeShow?.art === 'coin') activeShow.close(true);
}
function awardGamblePoint() {
  if (gambleState.rewardAwarded) return;
  gambleState.rewardAwarded = true;
  const profile = getProfile();
  if (!profile) return;
  profile.gbp = nonNegativeInt(profile.gbp) + 1;
  addActivity(profile, 'Gamble Blinker', '+1 GBP');
  saveAndRenderProfile();
}
function gambleClearTimer() {
  if (gambleState.raf) cancelAnimationFrame(gambleState.raf);
  gambleState.raf = null;
}
function gambleSetTimerProgress(progress) {
  $('#gamble-timer-ring').style.setProperty('--timer-progress', `${Math.max(0, Math.min(100, progress))}%`);
}
function gambleSetCoinSide(side) {
  const coin = $('#gamble-coin');
  coin.classList.remove('show-heads', 'show-tails');
  coin.classList.add(side === 'tails' ? 'show-tails' : 'show-heads');
  $('#gamble-coin-side').textContent = side.toUpperCase();
  coin.setAttribute('aria-label', `Cannabis coin showing ${side}`);
}
function gambleReset(message = 'Pick a side.') {
  gambleState.token++;
  gambleClearTimer();
  gambleState.streak = 0;
  gambleState.busy = false;
  gambleState.phase = 'idle';
  gambleState.failedVisible = false;
  gambleState.holdVisible = false;
  gambleState.rewardAwarded = false;
  $('#gamble-streak').textContent = '🔥 0 / 2';
  $('.gamble-picks').hidden = false;
  $('#gamble-message').textContent = message;
  const coin = $('#gamble-coin');
  coin.classList.remove('is-flipping');
  gambleSetCoinSide('heads');
  $('#gamble-timer-panel').hidden = true;
  $('#gamble-hold').hidden = true;
  $('#gamble-failed').hidden = true;
  gambleHideCelebration();
  $('#gamble-timer-start').disabled = false;
  $('#gamble-timer-start').textContent = 'START TIMER ↗';
  $('#gamble-timer').textContent = '05';
  gambleSetTimerProgress(0);
  $('#gamble-heads').disabled = false;
  $('#gamble-tails').disabled = false;
}
function gamblePrepareTimer() {
  const firstWindow = gambleState.streak === 1;
  gambleState.phase = 'timer-ready';
  gambleState.busy = false;
  $('#gamble-timer-panel').hidden = false;
  $('#gamble-timer').textContent = '05';
  gambleSetTimerProgress(0);
  const start = $('#gamble-timer-start');
  start.disabled = false;
  start.textContent = 'START TIMER ↗';
  $('#gamble-failed').hidden = !gambleState.failedVisible;
  $('#gamble-hold').hidden = !gambleState.holdVisible;
  gambleHideCelebration();
  $('#gamble-heads').disabled = true;
  $('#gamble-tails').disabled = true;
  $('.gamble-picks').hidden = true;
  $('#gamble-message').textContent = 'Correct! Start the timer.';
}
function gambleStartFiveSecondBeat() {
  gambleAudioContext();
  if (gambleState.phase !== 'timer-ready' || gambleState.busy) return;
  const token = gambleState.token;
  const firstWindow = gambleState.streak === 1;
  gambleState.phase = 'timer-running';
  gambleState.busy = true;
  if (firstWindow) gambleState.failedVisible = true;
  $('#gamble-failed').hidden = !gambleState.failedVisible;
  $('#gamble-timer-start').disabled = true;
  $('#gamble-timer-start').textContent = 'TIMER RUNNING...';
  $('#gamble-message').textContent = 'Timer running...';

  const duration = 5000;
  const end = performance.now() + duration;
  const frame = () => {
    if (token !== gambleState.token) return;
    const left = Math.max(0, end - performance.now());
    const elapsed = duration - left;
    $('#gamble-timer').textContent = String(Math.ceil(left / 1000)).padStart(2, '0');
    gambleSetTimerProgress((elapsed / duration) * 100);
    if (left > 0) {
      gambleState.raf = requestAnimationFrame(frame);
      return;
    }

    gambleState.raf = null;
    gambleState.busy = false;
    $('#gamble-timer-panel').hidden = true;
    if (firstWindow) {
      gambleState.phase = 'ready-second';
      gambleState.holdVisible = true;
      $('#gamble-hold').hidden = false;
      $('#gamble-failed').hidden = !gambleState.failedVisible;
      $('#gamble-message').textContent = 'HOLD, then pick again.';
      $('.gamble-picks').hidden = false;
      $('#gamble-heads').disabled = false;
      $('#gamble-tails').disabled = false;
    } else {
      gambleState.phase = 'won';
      gambleState.holdVisible = false;
      $('#gamble-hold').hidden = true;
      $('#gamble-failed').hidden = !gambleState.failedVisible;
      $('#gamble-message').textContent = 'You blinked it!';
      awardGamblePoint();
      gambleSound('win');
      gambleShowCelebration();
    }
  };
  gambleState.raf = requestAnimationFrame(frame);
}
function gambleMiss(result) {
  gambleState.streak = 0;
  gambleState.busy = false;
  gambleState.phase = 'missed';
  gambleState.failedVisible = false;
  gambleState.holdVisible = false;
  $('#gamble-streak').textContent = '🔥 0 / 2';
  $('.gamble-picks').hidden = false;
  $('#gamble-message').textContent = `It landed ${result.toUpperCase()}. Try again.`;
  $('#gamble-timer-panel').hidden = true;
  $('#gamble-hold').hidden = true;
  gambleHideCelebration();
  $('#gamble-failed').hidden = true;
  $('#gamble-heads').disabled = false;
  $('#gamble-tails').disabled = false;
  gambleSound('loss');
}
function gamblePick(prediction) {
  gambleAudioContext();
  if (gambleState.busy || gambleState.phase === 'won' || gambleState.phase === 'timer-ready' || gambleState.phase === 'timer-running') return;
  const token = ++gambleState.token;
  gambleClearTimer();
  gambleState.busy = true;
  gambleState.phase = 'flipping';
  $('#gamble-heads').disabled = true;
  $('#gamble-tails').disabled = true;
  $('#gamble-message').textContent = 'Flipping...';

  const result = Math.random() < .5 ? 'heads' : 'tails';
  const coin = $('#gamble-coin');
  coin.classList.remove('is-flipping');
  void coin.offsetWidth;
  coin.classList.add('is-flipping');
  coinSound('flip');

  const flipDuration = REDUCED_MOTION ? 120 : 1100;
  const swapDelay = REDUCED_MOTION ? 60 : 550;
  window.setTimeout(() => {
    if (token !== gambleState.token) return;
    gambleSetCoinSide(result);
  }, swapDelay);
  window.setTimeout(() => {
    if (token !== gambleState.token) return;
    coin.classList.remove('is-flipping');
    coinSound(prediction === result ? 'hit' : 'miss');
    if (prediction === result) {
      gambleState.streak++;
      $('#gamble-streak').textContent = `🔥 ${gambleState.streak} / 2`;
      gamblePrepareTimer();
    } else {
      gambleMiss(result);
    }
  }, flipDuration);
}
$('#gamble-heads').addEventListener('click', () => gamblePick('heads'));
$('#gamble-tails').addEventListener('click', () => gamblePick('tails'));
$('#gamble-timer-start').addEventListener('click', gambleStartFiveSecondBeat);
$('#gamble-failed').addEventListener('click', () => {
  if (!gambleState.failedVisible) return;
  gambleSound('loss');
  gambleReset('Run ended. Try again.');
});

/* Resize / visibility recovery */
let resizeFrame = null;
window.addEventListener('resize', () => {
  if (resizeFrame) cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    drawWheel();
    resizeFrame = null;
  });
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    resumePendingWheelTimer();
    if (classicState.phase === 'running') {
      // A throttled animation frame catches up against the original monotonic deadline.
      if (!classicState.rafId) classicState.rafId = requestAnimationFrame(classicTimerFrame);
    }
  }
});

/* First paint */
$('#footer-year').textContent = String(new Date().getFullYear());
updateClassicUI();
$('#app').hidden = true;
$('#login-screen').hidden = false;
setTimeout(() => $('#username-input').focus(), 0);

/* Slot bonus for landing +3: thump, rising siren, climbing bells, coin shower, big chord */
function bonusSound() {
  const ctx = gambleAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + .02;
  const play = (note, at, length, options) => gambleTone(ctx, note, now + at, length, options);
  play(180, 0, .5, { type: 'sine', endFrequency: 45, peak: .3, attack: .005 });
  play(300, .05, .55, { type: 'sawtooth', endFrequency: 1700, peak: .05 });
  for (let run = 0; run < 4; run++) {
    [523, 659, 784, 1047].forEach((note, i) => play(note * 2 ** (run * 2 / 12), .55 + run * .32 + i * .08, .16, { type: 'square', peak: .045, attack: .003 }));
  }
  for (let i = 0; i < 30; i++) play(i % 2 ? 2637 : 1976, .7 + i * .065, .09, { peak: .04, attack: .002 });
  [523, 659, 784, 1047, 1319].forEach(note => {
    play(note, 1.95, 1.3, { peak: .065 });
    play(note, 1.95, 1.3, { peak: .03, detune: 9, type: 'square' });
  });
  gambleVictoryNoise(ctx, now + .55);
  gambleVictoryNoise(ctx, now + 1.95);
}

/* Split Challenge sounds, synthesized locally */
function slotSound(kind) {
  const ctx = gambleAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = { tick: [1250], lock: [220, 660], ready: [523, 659, 784, 1047, 784, 1047], lever: [180, 110, 330], win: [523, 659, 784, 1047, 1319] }[kind];
  notes.forEach((note, i) => {
    const gap = kind === 'lock' ? 0.025 : 0.08;
    gambleTone(ctx, note, now + i * gap, kind === 'tick' ? 0.035 : 0.2, { peak: kind === 'tick' ? 0.018 : 0.08, attack: 0.004 });
  });
}
$('#split-success').addEventListener('click', () => {
  if (splitState.phase !== 'saved' || !splitState.values) return;
  closePopup();
  splitShow(splitState.values.sequence);
});

/* Classic Blinker Points: one point per finished and confirmed run */
$('#classic-blinked').addEventListener('click', () => {
  const profile = getProfile();
  if (!profile || classicState.phase !== 'done') return;
  resetClassicTimer();
  profile.bucks += 1;
  profile.bp += 1;
  addActivity(profile, 'Classic Blinker', '+$1');
  saveAndRenderProfile();
  winSound('classic');
  showToast(`+$1. You have $${profile.bucks}.`);
});
$('#classic-failed').addEventListener('click', () => {
  resetClassicTimer();
  showToast('Ahh, almost almost.');
});

/* Profile picture, stored with the local profile */
function renderAvatar(profile) {
  const has = typeof profile.avatar === 'string' && profile.avatar.startsWith('data:image/');
  ['#avatar-image', '#header-avatar'].forEach(id => {
    const img = $(id);
    img.hidden = !has;
    if (has) img.src = profile.avatar; else img.removeAttribute('src');
  });
  $('#profile-initial').hidden = has;
  $('#avatar-remove').hidden = !has;
}
$('#avatar-button').addEventListener('click', () => $('#avatar-input').click());
$('#avatar-input').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  const owner = getProfile();
  if (!file || !owner) return;
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 192, 192);
    owner.avatar = canvas.toDataURL('image/jpeg', 0.85);
    saveAndRenderProfile();
  } catch (error) {
    showToast('That file could not be read as a picture. Try a JPG or PNG.');
  }
});
$('#avatar-remove').addEventListener('click', () => {
  const profile = getProfile();
  if (!profile) return;
  delete profile.avatar;
  saveAndRenderProfile();
});

/* Shared win show: every game except the Golden Wheel Point uses this.
   Click or Escape closes it. All text is measured so it always fits the screen. */
let activeShow = null;
const WIN_THEMES = {
  green: { main: '#d9ffbd', glow: '#7dff55', colors: ['#a4ff64', '#65d88d', '#f5ce71', '#ffffff'], hue: 105 },
  gold: { main: '#ffe9a3', glow: '#ffb300', colors: ['#f5ce71', '#fff3a0', '#ffffff', '#a4ff64'], hue: 43 },
  mega: { main: '#ffffff', glow: '#ff3d9a', colors: ['#ff4d6d', '#ffd23f', '#7dff6b', '#4dd2ff', '#c77dff'], hue: 0 }
};

function drawLeaf(g, size, color) {
  g.fillStyle = color;
  [[0, 1], [-.62, .86], [.62, .86], [-1.25, .66], [1.25, .66], [-1.9, .38], [1.9, .38]].forEach(([angle, length]) => {
    const l = size * length;
    g.save();
    g.rotate(angle);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(l * .24, -l * .45, 0, -l);
    g.quadraticCurveTo(-l * .24, -l * .45, 0, 0);
    g.fill();
    g.restore();
  });
  g.fillRect(-size * .025, 0, size * .05, size * .32);
}

function drawPlayingCard(g, w, rank, color) {
  const h = w * 1.42;
  g.fillStyle = '#f6fced'; g.strokeStyle = '#f5ce71'; g.lineWidth = w * .045;
  g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, w * .1); g.fill(); g.stroke();
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${w * .24}px system-ui, sans-serif`;
  g.fillText(rank, -w * .3, -h * .36);
  g.save();
  g.translate(-w * .27, -h * .13);
  g.scale(w * .06, w * .06);
  g.fill(new Path2D(PIXEL_LEAF));
  g.restore();
}

function winShow({ title, sub = '', theme = 'green', art = 'leaf', duration = 4200, sound = true, sfx = 'cards', onClose = null }) {
  if (activeShow) activeShow.close();
  title = t(title);
  sub = t(sub);
  const look = WIN_THEMES[theme];
  const mega = theme === 'mega';
  const overlay = document.createElement('button');
  overlay.type = 'button';
  overlay.className = 'win-show';
  overlay.setAttribute('aria-label', `${title}. ${sub}. Close`);
  const canvas = document.createElement('canvas');
  overlay.append(canvas);
  document.body.append(overlay);
  overlay.focus({ preventScroll: true });
  const g = canvas.getContext('2d');
  let W = 0, H = 0;
  const size = () => { W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; };
  size();
  if (sound) winSound(sfx);
  if (mega) {
    const ctx = gambleAudioContext();
    if (ctx) {
      const t = ctx.currentTime + .02;
      const play = (note, at, length, peak, end, type = 'triangle') => gambleTone(ctx, note, t + at, length, { peak, type, endFrequency: end, attack: .015 });
      play(90, 0, .7, .12, 700, 'sawtooth');
      play(130, .7, 1.1, .34, 35, 'sine');
      [523, 784, 1047, 1319, 1047, 1319, 1568, 2093].forEach((note, i) => play(note, .9 + i * .12, i === 7 ? 1.4 : .25, .12));
      gambleVictoryNoise(ctx, t + .7);
      gambleVictoryNoise(ctx, t + 2);
    }
  }

  const impact = mega ? 700 : 0;
  const bits = [];
  const burst = (x, y, count, power = 10) => {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * 6.283, v = 2 + Math.random() * power;
      bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, life: 1.4, s: 5 + Math.random() * 9, r: a, spin: Math.random() * .3 - .15, leaf: i % 6 === 0, c: look.colors[i % look.colors.length] });
    }
  };
  const fit = (text, y, wanted, color, scale = 1) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${wanted}px system-ui, sans-serif`;
    const px = wanted * Math.min(1, W * .86 / g.measureText(text).width);
    g.font = `900 ${px * scale}px system-ui, sans-serif`;
    g.lineJoin = 'round'; g.lineWidth = px * .12; g.strokeStyle = '#04100a';
    g.strokeText(text, W / 2, y);
    g.shadowColor = look.glow; g.shadowBlur = 28; g.fillStyle = color;
    g.fillText(text, W / 2, y);
    g.shadowBlur = 0;
  };

  const centre = (t, x, y, R) => {
    const k = bounce((t - impact) / 800);
    g.save();
    g.translate(x, y);
    if (mega) {
      /* Two cards fly in from the sides and slam together */
      const p = Math.min(1, t / impact) ** 3;
      [['A', CARD_BLACK, -1], ['J', CARD_RED, 1]].forEach(([rank, color, side]) => {
        g.save();
        g.translate(side * (R * .55 + (1 - p) * W), Math.sin(t / 180 + side) * 6);
        g.rotate(side * (.2 + (1 - p) * 6));
        g.shadowColor = `hsl(${t / 4},100%,60%)`; g.shadowBlur = 40;
        drawPlayingCard(g, R * 1.05, rank, color);
        g.restore();
      });
    } else if (art === 'coin') {
      g.scale(k * Math.max(.08, Math.abs(Math.cos(Math.min(t, 1600) / 1600 * Math.PI * 6))), k);
      g.fillStyle = '#c99a45'; g.strokeStyle = '#fff0b5'; g.lineWidth = R * .09;
      g.shadowColor = look.glow; g.shadowBlur = 40;
      g.beginPath(); g.arc(0, 0, R * .8, 0, 6.283); g.fill(); g.stroke();
      g.shadowBlur = 0; g.translate(0, R * .2); drawLeaf(g, R * .72, '#244322');
    } else if (art === 'cards') {
      g.scale(k, k);
      [['A', CARD_BLACK, -1], ['J', CARD_RED, 1]].forEach(([rank, color, side]) => {
        g.save(); g.translate(side * R * .34, 0); g.rotate(side * .22); drawPlayingCard(g, R * .82, rank, color); g.restore();
      });
    } else {
      g.scale(k, k);
      g.rotate(Math.sin(t / 420) * .08);
      g.translate(0, R * .35);
      g.shadowColor = look.glow; g.shadowBlur = 45;
      drawLeaf(g, R * 1.15, look.colors[0]);
    }
    g.restore();
  };

  let started = null, popped = false, nextBurst = impact + 700, frameId = 0;
  const frame = now => {
    if (!overlay.isConnected) return;
    if (started === null) started = now;
    const t = REDUCED_MOTION ? 2600 : now - started;
    const cx = W / 2, cy = H * .34, R = Math.min(W * .24, H * .17);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, W, H);
    const shade = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H));
    shade.addColorStop(0, `hsla(${look.hue},55%,18%,.96)`);
    shade.addColorStop(1, 'rgba(2,8,4,.96)');
    g.fillStyle = shade;
    g.fillRect(0, 0, W, H);

    if (t >= impact) {
      for (let i = 0; i < 16; i += 1) {
        const a = i * .3927 + (REDUCED_MOTION ? 0 : t / (mega ? 1400 : 3500));
        g.fillStyle = `hsla(${mega ? i * 22.5 + t / 6 : look.hue},100%,62%,${mega ? .2 : .09})`;
        g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, W + H, a, a + .17); g.fill();
      }
    }
    const shake = mega && !REDUCED_MOTION && t > impact && t < impact + 700 ? (impact + 700 - t) / 25 : 0;
    g.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake);

    if (!REDUCED_MOTION) {
      if (!popped && t >= impact) { popped = true; burst(cx, cy, mega ? 260 : 110, mega ? 17 : 11); }
      if (mega && t > nextBurst && t < duration - 1500) { burst(Math.random() * W, Math.random() * H * .6, 55); nextBurst += 380; }
      if (mega && t > impact && t < duration - 1500) {
        for (const side of [0, W]) bits.push({ x: side, y: H, vx: (side ? -1 : 1) * (3 + Math.random() * 9), vy: -12 - Math.random() * 12, life: 1.6, s: 14, r: 0, spin: .15, leaf: true, c: look.colors[bits.length % 5] });
      }
      for (let i = 0; i < 3; i += 1) {
        const radius = (t - impact - i * 190) * .9;
        if (radius > 0 && radius < W + H) {
          g.strokeStyle = look.main; g.globalAlpha = .7; g.lineWidth = mega ? 9 : 4;
          g.beginPath(); g.arc(cx, cy, radius, 0, 6.283); g.stroke(); g.globalAlpha = 1;
        }
      }
    }

    centre(t, cx, cy, R);

    for (let i = bits.length - 1; i >= 0; i -= 1) {
      const p = bits[i];
      p.x += p.vx; p.y += p.vy; p.vx *= .99; p.vy += .22; p.r += p.spin; p.life -= .011;
      if (p.life <= 0 || p.y > H + 40) { bits.splice(i, 1); continue; }
      g.save(); g.globalAlpha = Math.min(1, p.life); g.translate(p.x, p.y); g.rotate(p.r);
      if (p.leaf) drawLeaf(g, p.s * 1.6, p.c);
      else { g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      g.restore();
    }

    if (mega && t > impact) {
      /* Letters drop in one at a time, each in its own colour */
      const word = title.toUpperCase();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 100px system-ui, sans-serif';
      const px = Math.min(H * .17, 100 * W * .86 / g.measureText(word).width);
      g.font = `900 ${px}px system-ui, sans-serif`;
      let x = cx - g.measureText(word).width / 2;
      [...word].forEach((letter, i) => {
        const w = g.measureText(letter).width;
        const at = impact + 150 + i * 70;
        if (t > at) {
          const y = H * .66 - (1 - bounce((t - at) / 700)) * H * .3 + Math.sin(t / 130 + i * .7) * 8;
          g.lineJoin = 'round'; g.lineWidth = px * .14; g.strokeStyle = '#fff';
          g.strokeText(letter, x + w / 2, y);
          g.fillStyle = `hsl(${t / 4 + i * 36},100%,52%)`;
          g.fillText(letter, x + w / 2, y);
        }
        x += w;
      });
      if (t > impact + 1100) fit(sub, H * .84, Math.min(56, H * .08), '#ffe9a3', bounce((t - impact - 1100) / 700));
    } else if (!mega) {
      if (t > 250) fit(title, H * .66, Math.min(96, H * .12), look.main, bounce((t - 250) / 700));
      if (t > 650) fit(sub, H * .79, Math.min(34, H * .05), '#f5ce71', Math.min(1, bounce((t - 650) / 600)));
    }
    if (mega && t > impact && t < impact + 300) {
      g.fillStyle = `rgba(255,255,255,${1 - (t - impact) / 300})`;
      g.fillRect(-50, -50, W + 100, H + 100);
    }
    if (!REDUCED_MOTION) frameId = requestAnimationFrame(frame);
  };
  frameId = requestAnimationFrame(frame);

  const opened = performance.now();
  const onKey = event => { if (event.key === 'Escape') show.close(); };
  const onResize = () => { size(); if (REDUCED_MOTION) frameId = requestAnimationFrame(frame); };
  const show = {
    art,
    close(silent = false) {
      if (activeShow !== show) return;
      activeShow = null;
      clearTimeout(timeout);
      cancelAnimationFrame(frameId);
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      if (!silent && onClose) onClose();
    }
  };
  const timeout = setTimeout(() => show.close(), duration);
  overlay.addEventListener('click', () => { if (performance.now() - opened > 600) show.close(); });
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  activeShow = show;
  return show;
}
window.addEventListener('blinkarcade:logout', () => activeShow?.close(true));

/* Faint smoke that rises along the left and right edges only. Off on mobile. Never blocks clicks. */
(() => {
  const canvas = $('#smoke');
  if (!canvas || REDUCED_MOTION) return;
  const g = canvas.getContext('2d');
  /* A lumpy puff made of several soft blobs, so its turning can be seen */
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 128;
  const s = sprite.getContext('2d');
  [[64, 64, 46], [44, 52, 30], [82, 48, 26], [78, 82, 32], [46, 80, 24]].forEach(([x, y, r]) => {
    const fade = s.createRadialGradient(x, y, 0, x, y, r);
    fade.addColorStop(0, 'rgba(218,240,222,.38)');
    fade.addColorStop(1, 'rgba(218,240,222,0)');
    s.fillStyle = fade;
    s.fillRect(0, 0, 128, 128);
  });
  const SCALE = .5; /* drawn at half size: cheaper, and softer */
  let W = 0, H = 0, puffs = [], last = 0;
  const mobile = window.matchMedia('(max-width: 700px), (hover: none) and (pointer: coarse)');
  const make = age => ({
    x: Math.random() < .5 ? Math.random() * W * .09 : W - Math.random() * W * .09, age, life: 11 + Math.random() * 8, size: 80 + Math.random() * 110,
    drift: Math.random() * 8 - 4, phase: Math.random() * 6.283, sway: 15 + Math.random() * 35,
    turn: (.2 + Math.random() * .5) * (Math.random() < .5 ? -1 : 1), stretch: 1 + Math.random() * .7
  });
  const size = () => {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * SCALE);
    canvas.height = Math.round(H * SCALE);
    const count = Math.min(90, Math.max(30, Math.round(W * H / 14000)));
    puffs = Array.from({ length: count }, () => make(Math.random() * 15));
  };
  const frame = now => {
    const step = Math.min(.05, (now - last) / 1000);
    last = now;
    if (mobile.matches) { requestAnimationFrame(frame); return; }
    g.globalCompositeOperation = 'source-over';
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    puffs.forEach((p, i) => {
      p.age += step;
      if (p.age > p.life) { puffs[i] = make(0); return; }
      const k = p.age / p.life;
      const d = p.size * (.6 + k);
      /* Two waves of different speeds make the path curl instead of swinging evenly */
      const x = p.x + p.drift * p.age + Math.sin(p.age * .9 + p.phase) * p.sway * k + Math.sin(p.age * 2.1 + p.phase * 2) * 18;
      const y = H + 80 - k * (H + 200) + Math.cos(p.age * 1.3 + p.phase) * 24;
      g.setTransform(SCALE, 0, 0, SCALE, x * SCALE, y * SCALE);
      g.rotate(p.phase + p.age * p.turn);
      g.globalAlpha = Math.sin(Math.PI * k) * .11;
      g.drawImage(sprite, -d * p.stretch / 2, -d / 2, d * p.stretch, d);
    });
    /* Fade out everything towards the middle so the content stays clear */
    const sides = g.createLinearGradient(0, 0, canvas.width, 0);
    [[0, 1], [.2, 0], [.8, 0], [1, 1]].forEach(([stop, alpha]) => sides.addColorStop(stop, `rgba(0,0,0,${alpha})`));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = sides;
    g.fillRect(0, 0, canvas.width, canvas.height);
    requestAnimationFrame(frame);
  };
  size();
  window.addEventListener('resize', size);
  requestAnimationFrame(frame);
})();

/* Click each time a new wedge passes the pointer, and light up the rim */
function tickWheel(disc) {
  const shell = $('.wheel-shell');
  let last = null;
  shell.classList.add('is-spinning');
  const frame = () => {
    if (!wheelState.spinning) { shell.classList.remove('is-spinning'); return; }
    const matrix = getComputedStyle(disc).transform;
    if (matrix !== 'none') {
      const m = new DOMMatrix(matrix);
      const wedge = Math.floor(((Math.atan2(m.b, m.a) * 180 / Math.PI) + 360 + WHEEL_SLICE / 2) % 360 / WHEEL_SLICE);
      if (wedge !== last) { slotSound('tick'); last = wedge; }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* Pixel leaves that fall from the mouse cursor. Desktop only. */
if (window.matchMedia('(hover: hover) and (pointer: fine)').matches && !REDUCED_MOTION) {
  const leaf = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" shape-rendering="crispEdges"><path fill="#7ddc4f" d="${PIXEL_LEAF}"/></svg>`);
  let lastX = 0;
  let lastY = 0;
  window.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || Math.hypot(event.clientX - lastX, event.clientY - lastY) < 30) return;
    lastX = event.clientX;
    lastY = event.clientY;
    const img = document.createElement('img');
    img.src = leaf;
    img.alt = '';
    img.className = 'leaf-drop';
    const size = 10 + Math.random() * 10;
    img.style.cssText = `left:${lastX}px;top:${lastY}px;width:${size}px`;
    document.body.append(img);
    img.animate([
      { transform: 'translate(-50%, 0) rotate(0deg)', opacity: .95 },
      { transform: `translate(${Math.random() * 60 - 30}px, ${60 + Math.random() * 60}px) rotate(${Math.random() * 240 - 120}deg)`, opacity: 0 }
    ], { duration: 900 + Math.random() * 500, easing: 'ease-in' }).onfinish = () => img.remove();
  });
}

/* One minute to start each following wheel timer */
function expireWheelRun() {
  giveUpWheelSession();
  setWheelOutcome('TIME UP · RUN LOST');
  showToast('The minute ran out. No points this time.');
  coinSound('miss');
}
setInterval(() => {
  const pending = getProfile()?.pendingWheel;
  if (!pending || pending.status !== 'ready' || !pending.windowEnds) return;
  const left = Math.ceil((pending.windowEnds - Date.now()) / 1000);
  if (left <= 0) expireWheelRun();
  else $('#wheel-timer-state').textContent = `PRESS BLINK IT WITHIN ${left}s`;
}, 250);

function coinSound(kind) {
  const ctx = gambleAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + 0.01;
  const play = (note, at, length, peak, type = 'triangle') => gambleTone(ctx, note, now + at, length, { peak, type, attack: 0.004 });
  if (kind === 'flip') {
    for (let i = 0; i < 12; i += 1) play(i % 2 ? 2600 : 3300, i * 0.085, 0.05, 0.045);
    return;
  }
  play(1900, 0, 0.12, 0.1); play(2850, 0.02, 0.2, 0.06);
  if (kind === 'hit') [659, 880, 1319].forEach((note, i) => play(note, 0.14 + i * 0.09, 0.28, 0.12));
  else [220, 165, 110].forEach((note, i) => play(note, 0.14 + i * 0.14, 0.24, 0.11, 'sawtooth'));
}

/* The Golden Wheel Point show: charge, the golden eye opens, then fireworks */
/* Shared full screen effects: split win, +3 jackpot, mystery box */
let fxClose = null;
function fxShow(className, html, duration) {
  if (fxClose) fxClose();
  if (activeShow) activeShow.close();
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `fx ${className}`;
  el.innerHTML = html;
  const timers = [];
  const after = (ms, fn) => timers.push(setTimeout(fn, REDUCED_MOTION ? 0 : ms));
  const close = () => { timers.forEach(clearTimeout); el.remove(); fxClose = null; };
  const born = performance.now();
  el.addEventListener('click', () => { if (performance.now() - born > 1200) close(); });
  document.body.append(el);
  el.focus({ preventScroll: true });
  timers.push(setTimeout(close, duration));
  fxClose = close;
  return { el, after };
}
/* kind: fall (rain), burst (explode from a point) */
function fxSpray(el, kind, count, glyphs, x = 50, y = 50) {
  if (REDUCED_MOTION) return;
  const colors = ['#f5ce71', '#fff3a0', '#7dff55', '#4dd2ff', '#ff4d9a', '#fff'];
  for (let i = 0; i < count; i++) {
    const bit = document.createElement('i');
    const angle = Math.random() * 6.283, reach = 15 + Math.random() * 50;
    bit.className = `bit ${kind}`;
    bit.textContent = glyphs[i % glyphs.length];
    bit.style.cssText = `left:${kind === 'fall' ? Math.random() * 100 : x}%;top:${kind === 'fall' ? -8 : y}%;color:${colors[i % colors.length]};font-size:${12 + Math.random() * 30}px;--x:${Math.cos(angle) * reach}vmax;--y:${Math.sin(angle) * reach}vmax;animation-delay:${Math.random() * (kind === 'fall' ? 2.5 : .15)}s;animation-duration:${1.2 + Math.random() * 1.6}s`;
    el.append(bit);
    bit.addEventListener('animationend', () => bit.remove());
  }
}
function splitShow(values) {
  const tiles = values.map((v, i) => `<b class="${i % 2 ? 'hold' : ''}" style="animation-delay:${i * .22}s">${v}</b>`).join('');
  const { el, after } = fxShow('split-fx', `<span class="rays"></span><span class="tiles">${tiles}</span><strong class="fx-title">${t('CHALLENGE CLEARED')}</strong>`, 5200);
  values.forEach((v, i) => after(i * 220 + 200, () => slotSound('lock')));
  after(1300, () => { winSound('split'); el.classList.add('is-lit'); fxSpray(el, 'burst', 70, ['★', '●', '✦']); fxSpray(el, 'fall', 50, ['▮', '●']); });
  after(2100, () => fxSpray(el, 'burst', 40, ['✦'], 20, 30));
  after(2500, () => fxSpray(el, 'burst', 40, ['✦'], 80, 30));
}
/* The rarest moment on the site. claimed=false: landed on +3. claimed=true: paid out. */
function jackpotShow(claimed) {
  const { el, after } = fxShow('jp', `<span class="rays"></span><span class="jp-panel">
    <small>${t('RAREST ON THE SITE · 0.420%')}</small><strong>JACKPOT</strong>
    ${claimed ? '<span class="jp-prize">+$<em>0</em></span><span class="jp-chips"><b>+3 WP</b><b>+1 GWP</b></span>' : `<span class="jp-reels"><b>?</b><b>?</b><b>?</b></span><span>${t('Complete your timers to claim it')}</span>`}
    <small class="jp-close">${t('Tap to close')}</small></span>`, claimed ? 9000 : 7000);
  winSound(claimed ? 'claimIntro' : 'landIntro');
  el.querySelectorAll('.jp-reels b').forEach((reel, i) => after(500 + i * 450, () => { reel.textContent = '3'; reel.classList.add('is-set'); slotSound('lock'); }));
  after(claimed ? 1600 : 1900, () => {
    el.classList.add('is-boom');
    winSound(claimed ? 'claim' : 'land');
    fxSpray(el, 'burst', 40, ['✦', '●']);
    fxSpray(el, 'fall', claimed ? 40 : 20, ['✦', '▮']);
    const counter = el.querySelector('.jp-prize em');
    if (!counter) return;
    const start = performance.now();
    const count = now => {
      const k = REDUCED_MOTION ? 1 : Math.max(0, Math.min(1, (now - start) / 2000));
      counter.textContent = String(Math.round(420 * (1 - (1 - k) ** 3)));
      if (k < 1 && counter.isConnected) requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
  });
}
function goldenShow() { jackpotShow(true); }
const CHEST = '<span class="chest"><span class="lid"></span><span class="base"></span></span>';
/* Owner crown.
   TODO (friends and player search): call ownerCrown(username) next to EVERY place another player's name or
   profile is shown, so everyone can see the owner's crown. It depends only on the username, not on who is
   logged in. */
const OWNER = 'sobota';
function ownerCrown(username) {
  if (String(username).toLowerCase() !== OWNER) return null;
  const crown = document.createElement('span');
  crown.className = 'owner-crown';
  crown.title = 'Site owner';
  crown.innerHTML = '<svg viewBox="0 0 32 24" aria-hidden="true"><path d="M2 21L1 5l8 7 7-11 7 11 8-7-1 16z" fill="#f5ce71" stroke="#fff3c4" stroke-width="1.500" stroke-linejoin="round"/></svg>';
  return crown;
}

/* Dev previews for Sobota. Visual and sound only, nothing is saved. */
$$('[data-dev]').forEach(button => button.addEventListener('click', () => {
  if (getProfile()?.username !== 'Sobota') return;
  $('#dev-menu').open = false;
  ({
    gwp: goldenShow,
    split: () => splitShow([3, 2, 4, 1, 3]),
    jackpot: () => jackpotShow(false),
    box: () => { const all = [...Object.keys(TAGS), ...Object.keys(SKINS)]; lootShow(all[randomInt(0, all.length - 1)], true); },
    wheel: () => winShow({ title: 'REWARD SECURED', sub: 'Preview only' }),
    gamble: () => { gambleSound('win'); winShow({ title: 'BLINKED IT!', sub: 'Preview only', theme: 'gold', art: 'coin', sound: false }); },
    bjfree: startFreeHand,
    bjanim: () => blinkjackShow('Preview only'),
    coin: () => { coinSound('flip'); setTimeout(() => coinSound('hit'), 1100); setTimeout(() => coinSound('miss'), 2000); }
  })[button.dataset.dev]();
}));

function bounce(x) {
  if (x <= 0) return 0.01;
  return x >= 1 ? 1 : 1 + Math.pow(2, -9 * x) * Math.sin((x * 10 - 0.75) * 2.094);
}

/* Store tags: [TEXT] next to the username */
const TAGS = { sprout: ['Sprout', 3], toker: ['Toker', 10], haze: ['Haze', 25], king: ['Kush King', 50], clover: ['Lucky Seven', 75], ghost: ['Ghost', 100], legend: ['Legend', 150] };
/* Cosmetics: id is "slot:name", value is [label, price, preview background] */
const SKINS = {
  'coin:ruby': ['Ruby coin', 8, 'radial-gradient(circle,#ff8a8a,#8d1024)'],
  'coin:ice': ['Ice coin', 8, 'radial-gradient(circle,#e8fbff,#2a7fb8)'],
  'coin:void': ['Void coin', 30, 'radial-gradient(circle,#8b5cf6,#07030f)'],
  'reels:vegas': ['Vegas machine', 15, 'linear-gradient(#b3122f,#fff3d6 35%,#fff3d6 65%,#b3122f)'],
  'reels:candy': ['Candy machine', 25, 'linear-gradient(135deg,#ff5fb7,#6ee7ff)'],
  'frame:neon': ['Neon frame', 10, 'radial-gradient(circle,#07150c 52%,#a4ff64 56%,transparent 72%)'],
  'frame:gold': ['Gold frame', 35, 'radial-gradient(circle,#07150c 52%,#f5ce71 56% 70%,transparent 72%)'],
  'frame:rainbow': ['Rainbow frame', 60, 'conic-gradient(#ff4d6d,#ffd23f,#7dff6b,#4dd2ff,#c77dff,#ff4d6d)']
};
const BOX_PRICE = 20;
function equip(profile, id) {
  if (TAGS[id]) { profile.tag = id; return; }
  const [slot, name] = id.split(':');
  profile.equip = { ...profile.equip, [slot]: name };
}
const TAG_COLORS = { sprout: '#a4ff64', toker: '#65d88d', haze: '#c77dff', king: '#ffd23f', clover: '#5dff7a', ghost: '#9fe8ff', legend: '#ff8a00' };
function tagNode(profile, id) {
  const span = document.createElement('span');
  span.className = `tag tag-${id}`;
  span.style.setProperty('--tag', TAG_COLORS[id]);
  span.textContent = `[${(profile.tagText || 'BLINK').slice(0, 10)}]`;
  return span;
}
function renderExtras(profile) {
  $('#profile-bucks').textContent = `$${profile.bucks}`;
  $('#profile-bj').textContent = profile.bj;
  $('#profile-bjp').textContent = profile.bjp;
  $('#bj-wallet').textContent = `$${profile.bucks}`;
  $('#store-wallet').textContent = `$${profile.bucks}`;
  $('#header-bucks').textContent = `$${profile.bucks}`;
  ['#header-tag', '#profile-tag'].forEach(id => $(id).replaceChildren(...(TAGS[profile.tag] ? [tagNode(profile, profile.tag)] : [])));
  $('#tag-text').value = profile.tagText || 'BLINK';
  renderStore(profile);
  $$('.owner-crown').forEach(node => node.remove());
  ['.avatar-wrap', '.user-chip'].forEach(selector => { const crown = ownerCrown(profile.username); if (crown) $(selector).prepend(crown); });
}
function renderStore(profile) {
  const owned = profile.owned || [];
  const worn = profile.equip || {};
  ['coin', 'reels', 'frame'].forEach(slot => { document.documentElement.dataset[slot] = worn[slot] || ''; });
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const item = (preview, name, label, disabled, onClick) => {
    const card = make('article', 'glass-card store-item');
    const button = make('button', 'button button-primary', label);
    button.type = 'button';
    button.disabled = disabled;
    button.addEventListener('click', () => { onClick(); saveAndRenderProfile(); });
    card.append(preview, make('h3', '', name), button);
    return card;
  };
  const buy = (id, price) => { profile.bucks = toCents(profile.bucks - price); profile.owned = [...owned, id]; equip(profile, id); };
  const goods = (id, preview, name, price) => {
    const [slot, skin] = id.split(':');
    const has = owned.includes(id);
    const on = TAGS[id] ? profile.tag === id : worn[slot] === skin;
    return item(preview, name, on ? 'Unequip' : has ? 'Equip' : `Buy $${price}`, !has && profile.bucks < price, () => {
      if (!has) { buy(id, price); winSound('buy'); }
      else if (!on) equip(profile, id);
      else if (TAGS[id]) profile.tag = null;
      else profile.equip = { ...worn, [slot]: null };
    });
  };
  const catalog = [...Object.entries(TAGS).map(([id, [, price]]) => [id, price]), ...Object.entries(SKINS).map(([id, [, price]]) => [id, price])];
  const left = catalog.filter(([id]) => !owned.includes(id));
  const box = item(Object.assign(make('div', 'mystery-box'), { innerHTML: CHEST }), 'Mystery box', left.length ? `Open $${BOX_PRICE}` : 'All collected', !left.length || profile.bucks < BOX_PRICE, () => {
    const id = pickDrop(left.map(([key]) => key));
    buy(id, BOX_PRICE);
    lootShow(id, false);
  });
  box.classList.add('mystery-item');
  box.querySelector('h3').after(make('p', '', 'One random item you do not own yet, up to $150 in value.'));
  const nodes = [box, make('h2', 'store-heading', 'Tags'), ...Object.entries(TAGS).map(([id, [name, price]]) => goods(id, tagNode(profile, id), name, price))];
  [['coin', 'Coin skins'], ['reels', 'Slot machine skins'], ['frame', 'Avatar frames']].forEach(([slot, heading]) => {
    nodes.push(make('h2', 'store-heading', heading));
    Object.entries(SKINS).filter(([id]) => id.startsWith(`${slot}:`)).forEach(([id, [name, price, look]]) => {
      const swatch = make('div', `store-swatch swatch-${slot}`);
      swatch.style.background = look;
      nodes.push(goods(id, swatch, name, price));
    });
  });
  $('#store-list').replaceChildren(...nodes);
}
['#tag-text'].forEach(id => $(id).addEventListener('change', () => {
  const profile = getProfile();
  if (!profile) return;
  profile.tagText = $('#tag-text').value.replace(/[\[\]]/g, '').trim();
  saveAndRenderProfile();
}));

/* Blinkjack */
const toCents = amount => Math.round(amount * 100) / 100;
const bj = { deck: [], player: [], dealer: [], bet: 0, live: false, pending: false, left: 21000, pauses: 3, paused: false, pauseEnds: 0, missed: false, last: 0, free: false, showing: false, started: false };
/* Blinkjack pauses: 3 per timer. Each pause must be ended within 21 seconds. Missing that costs one more pause and
   gives 21 more seconds. Missing it again (or having no pause left to lose) loses the Blinkjack. */
const BJ_PAUSES = 3;
const BJ_UNPAUSE_MS = 21000;
const freshBjTimer = () => ({ started: false, left: 21000, pauses: BJ_PAUSES, paused: false, pauseEnds: 0, missed: false });
const value = cards => {
  let total = cards.reduce((sum, c) => sum + c.points, 0);
  let aces = cards.filter(c => c.rank === 'A').length;
  while (total > 21 && aces) { total -= 10; aces -= 1; }
  return total;
};
function draw(hand) {
  if (!bj.deck.length) {
    for (const suit of [CARD_RED, CARD_BLACK, CARD_RED, CARD_BLACK]) for (const rank of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']) bj.deck.push({ rank, suit, points: rank === 'A' ? 11 : Number(rank) || 10 });
  }
  hand.push(bj.deck.splice(randomInt(0, bj.deck.length - 1), 1)[0]);
  slotSound('tick');
}
function renderTable(message) {
  const show = (id, cards, hide) => $(id).replaceChildren(...cards.map((c, i) => {
    const el = document.createElement('div');
    el.className = hide && i ? 'card back' : 'card';
    if (hide && i) el.append(pixelLeafImage('#a4ff64'));
    else {
      el.style.color = c.suit;
      el.append(c.rank, pixelLeafImage(c.suit));
    }
    return el;
  }));
  show('#bj-dealer', bj.dealer, bj.live);
  show('#bj-player', bj.player, false);
  $('#bj-total').textContent = bj.player.length ? value(bj.player) : '';
  if (message) $('#bj-message').textContent = message;
  $('#bj-bets').hidden = bj.live || bj.pending;
  $('#bj-actions').hidden = !bj.live;
  $('#bj-timer').hidden = !bj.pending;
  if (bj.pending) renderTimer();
}
function settle() {
  const profile = getProfile();
  if (!profile || !bj.live) return;
  bj.live = false;
  const mine = value(bj.player);
  const natural = mine === 21 && bj.player.length === 2;
  const dealerNatural = value(bj.dealer) === 21 && bj.dealer.length === 2;
  if (mine <= 21 && !natural && !dealerNatural) while (value(bj.dealer) < 17) draw(bj.dealer);
  const house = value(bj.dealer);
  let pay = 0;
  let text = 'Dealer wins.';
  if (mine > 21) text = 'Bust. Dealer wins.';
  else if (natural && !dealerNatural) { pay = toCents(bj.bet * 2.5); text = `Natural! Paid 3:2, +$${toCents(pay - bj.bet)}`; }
  else if (dealerNatural && !natural) text = 'Dealer has Blinkjack.';
  else if (house > 21 || mine > house) { pay = bj.bet * 2; text = `You win +$${bj.bet}`; }
  else if (mine === house) { pay = bj.bet; text = 'Push. Bet returned.'; }
  const won = mine <= 21 && !(dealerNatural && !natural) && (natural && !dealerNatural || house > 21 || mine > house);
  if (bj.free) text = `Practice hand: ${won ? 'you win!' : mine === house && mine <= 21 ? 'push.' : 'dealer wins.'} Nothing is saved.`;
  else {
    profile.bucks = toCents(profile.bucks + pay);
    if (won) profile.bjp += 1;
  }
  if (mine === 21) Object.assign(bj, { pending: true }, freshBjTimer());
  saveAndRenderProfile();
  renderTable(text);
  if (mine === 21) {
    bj.showing = true;
    blinkjackShow('Now finish the 21 second timer', () => { bj.showing = false; bj.last = Date.now(); });
  } else if (won) winShow({ title: 'YOU WIN', sub: bj.free ? 'Practice hand, nothing saved' : `+$${toCents(pay - bj.bet)} Blinkbucks`, art: 'cards', duration: 3000 });
}
function blinkjackShow(sub, onClose) {
  winShow({ title: 'BLINKJACK!', sub, theme: 'mega', duration: 6500, sfx: 'natural', onClose });
}
function dealHand(message) {
  Object.assign(bj, { live: true, player: [], dealer: [] });
  draw(bj.player); draw(bj.dealer); draw(bj.player); draw(bj.dealer);
  renderTable(message);
  if (value(bj.player) === 21 || value(bj.dealer) === 21) settle();
}
/* Dev practice hand: no bet, and nothing is written to the profile */
function startFreeHand() {
  if ((bj.live || bj.pending) && !bj.free) { showToast('Finish your current hand first.'); return; }
  Object.assign(bj, { free: true, bet: 0, pending: false });
  showPage('blinkjack');
  dealHand('Practice hand. Hit or stand?');
}
$$('[data-bet]').forEach(button => button.addEventListener('click', () => {
  const profile = getProfile();
  const bet = Number(button.dataset.bet);
  if (!profile || bj.live || bj.pending) return;
  if (profile.bucks < bet) { showToast('Not enough Blinkbucks. Win some on the Classic Timer.'); return; }
  profile.bucks = toCents(profile.bucks - bet);
  Object.assign(bj, { bet, free: false });
  saveAndRenderProfile();
  dealHand(`Bet $${bet}. Hit or stand?`);
}));
$('#bj-hit').addEventListener('click', () => {
  if (!bj.live) return;
  draw(bj.player);
  renderTable();
  if (value(bj.player) >= 21) settle();
});
$('#bj-stand').addEventListener('click', settle);
function renderTimer() {
  $('#bj-count').textContent = Math.ceil(bj.left / 1000);
  const unpauseIn = Math.max(0, Math.ceil((bj.pauseEnds - Date.now()) / 1000));
  $('#bj-pause').textContent = bj.paused ? 'Unpause' : `Pause (${bj.pauses} of ${BJ_PAUSES} left)`;
  const warning = $('#bj-pause-warning');
  warning.hidden = !bj.paused;
  if (bj.paused) {
    const text = bj.missed ? `One pause lost! Unpause within ${unpauseIn}s or the Blinkjack is lost.`
      : bj.pauses ? `Unpause within ${unpauseIn}s or you lose a pause.`
        : `Last pause! Unpause within ${unpauseIn}s or the Blinkjack is lost.`;
    if (warning.dataset.source !== text) { warning.dataset.source = text; warning.textContent = text; }
  }
  $('#bj-pause').disabled = !bj.left || (!bj.paused && !bj.pauses);
  $('#bj-confirm').hidden = bj.left > 0;
  $('#bj-start').hidden = bj.started;
  $('#bj-pause').hidden = !bj.started;
  $('#bj-again').hidden = !bj.started;
}
/* Uses the clock, so a background tab cannot stretch the unpause window */
function checkPauseDeadline(now) {
  while (bj.pending && bj.paused && now >= bj.pauseEnds) {
    if (!bj.missed && bj.pauses > 0) {
      bj.pauses -= 1;
      bj.missed = true;
      bj.pauseEnds += BJ_UNPAUSE_MS;
    } else {
      Object.assign(bj, { pending: false, paused: false });
      renderTable('You did not unpause in time. Blinkjack lost.');
      showToast('You did not unpause in time. Blinkjack lost.');
      coinSound('miss');
    }
  }
}
setInterval(() => {
  if (!bj.pending) return;
  const now = Date.now();
  checkPauseDeadline(now);
  if (!bj.pending) return;
  if (bj.started && !bj.paused && !bj.showing) bj.left = Math.max(0, bj.left - (now - bj.last));
  bj.last = now;
  renderTimer();
}, 100);
$('#bj-pause').addEventListener('click', () => {
  checkPauseDeadline(Date.now());
  if (!bj.pending) return;
  if (!bj.paused) {
    if (!bj.pauses) return;
    bj.pauses -= 1;
    Object.assign(bj, { pauseEnds: Date.now() + BJ_UNPAUSE_MS, missed: false });
  }
  bj.paused = !bj.paused;
  bj.last = Date.now();
  renderTimer();
});
$('#bj-start').addEventListener('click', () => { Object.assign(bj, { started: true, last: Date.now() }); renderTimer(); });
$('#bj-again').addEventListener('click', () => { Object.assign(bj, freshBjTimer()); renderTimer(); });
$('#bj-giveup').addEventListener('click', () => { bj.pending = false; renderTable('No Blinkjack counted. Deal again whenever you like.'); });
$('#bj-confirm').addEventListener('click', () => {
  const profile = getProfile();
  if (!profile || !bj.pending || bj.left > 0) return;
  bj.pending = false;
  if (!bj.free) profile.bj += 1;
  saveAndRenderProfile();
  renderTable(bj.free ? 'Practice Blinkjack done. Nothing was saved.' : '');
  winShow({ title: 'BLINKJACKED', sub: bj.free ? 'Practice hand, nothing saved' : '+1 BJ', art: 'cards', sfx: 'bjdone' });
});
window.addEventListener('blinkarcade:logout', () => { Object.assign(bj, { live: false, pending: false, free: false, showing: false, player: [], dealer: [] }); renderTable('Place a bet to deal.'); });

/* Login card: tap the empty sides to tuck it away, tap again to bring it back */
$('#login-screen').addEventListener('click', event => {
  const screen = $('#login-screen');
  if (screen.classList.contains('is-dismissed')) screen.classList.remove('is-dismissed');
  else if (event.target === screen) screen.classList.add('is-dismissed');
  $('#app').inert = screen.classList.contains('is-dismissed');
});

/* Dates follow the chosen language */
window.addEventListener('blinkarcade:language', () => { if (getProfile()) renderProfile(); });

/* Split lever and the Remove zeros explanation */
$('#split-lever').addEventListener('click', event => {
  const lever = event.currentTarget;
  lever.classList.remove('is-pulled');
  void lever.offsetWidth;
  lever.classList.add('is-pulled');
  slotSound('lever');
  rollSplitChallenge();
});
document.addEventListener('click', event => {
  const button = $('#zero-info');
  const open = event.target.closest('#zero-info') !== null && button.getAttribute('aria-expanded') !== 'true';
  button.setAttribute('aria-expanded', String(open));
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') $('#zero-info').setAttribute('aria-expanded', 'false'); });

/* Used by cloud.js and by the backup buttons */
window.arcadeData = {
  get: key => profiles[key] || null,
  set(key, data) {
    if (!data || typeof data !== 'object') return;
    profiles[key] = data;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles)); } catch (_) { return; }
    profiles = readProfiles();
  }
};
$('#backup-save').addEventListener('click', () => {
  const profile = getProfile();
  if (!profile) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ blinkarcade: 1, profile })], { type: 'application/json' }));
  link.download = `blinkarcade-${activeUsername}-backup.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
$('#backup-load').addEventListener('click', () => $('#backup-file').click());
$('#backup-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  const current = getProfile();
  if (!file || !current) return;
  try {
    const saved = JSON.parse(await file.text());
    if (saved.blinkarcade !== 1 || !saved.profile) throw new Error('Not a backup');
    if (!window.confirm(t('Replace your current progress with this backup?'))) return;
    window.arcadeData.set(activeUsername, { ...saved.profile, username: current.username });
    persistProfiles();
    window.location.reload();
  } catch (_) {
    showToast('That file is not a BLINKARCADE backup.');
  }
});
