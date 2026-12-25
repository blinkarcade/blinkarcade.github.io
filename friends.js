/* Player search, friend requests and profile inspection. Needs supabase-friends.sql. */
import { supabase } from './supabase.js';

const list = $('#player-list'), input = $('#player-search');
let ticket = 0, timer;
const myId = async () => (await supabase.auth.getSession()).data.session?.user.id;
const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const button = (label, run) => Object.assign(make('button', 'button button-outline button-small', label), { type: 'button', onclick: run });
const badge = rows => { $('#request-count').textContent = rows.filter(r => r.relation === 'incoming').length || ''; };

/* Everything from another player is untrusted: only textContent, checked images and numbers */
function identity(row) {
  const card = row.card || {};
  const wrap = make('div', 'player-id');
  const face = make('span', 'player-face', row.username.charAt(0).toUpperCase());
  if (String(card.avatar).startsWith('data:image/')) face.replaceChildren(Object.assign(new Image(), { src: card.avatar, alt: '' }));
  const name = make('strong', '', row.username);
  name.dataset.noI18n = '';
  const crown = ownerCrown(row.username);
  if (crown) name.prepend(crown);
  wrap.append(face, name);
  if (Object.hasOwn(TAGS, card.tag)) wrap.append(tagNode({ tagText: String(card.tagText || 'BLINK') }, card.tag));
  return wrap;
}

/* Another player's profile is built from a copy of your own profile page, so both look the same */
const view = make('div', 'peer');
view.hidden = true;
$('#page-players').append(view);
const searchParts = [$('#page-players .page-intro'), input, list];
let viewing = null;
function closeProfile() {
  viewing = null;
  view.hidden = true;
  view.replaceChildren();
  searchParts.forEach(el => { el.hidden = false; });
}
function copy(selector) {
  const node = $(`#page-profile ${selector}`).cloneNode(true);
  node.querySelectorAll('[id]').forEach(el => { el.dataset.id = el.id; el.removeAttribute('id'); });
  return node;
}
function inspect(row) {
  viewing = row;
  const card = row.card || {};
  const num = key => Math.max(0, Number(card[key]) || 0);
  view.replaceChildren(...['.page-intro', '.profile-banner', '.profile-stats-grid', '.extra-card'].map(copy));
  const part = id => view.querySelector(`[data-id="${id}"]`);
  view.querySelector('.page-intro .eyebrow').textContent = 'PLAYER HQ';
  view.querySelector('.profile-identity .eyebrow').textContent = 'PLAYER';

  view.querySelectorAll('.owner-crown').forEach(el => el.remove());
  part('avatar-remove').remove();
  part('avatar-input').remove();
  const avatar = part('avatar-button');
  avatar.removeAttribute('title');
  avatar.tabIndex = -1;
  const crown = ownerCrown(row.username);
  if (crown) view.querySelector('.avatar-wrap').prepend(crown);
  const picture = String(card.avatar).startsWith('data:image/');
  const image = part('avatar-image');
  image.hidden = !picture;
  if (picture) image.src = card.avatar; else image.removeAttribute('src');
  const initial = part('profile-initial');
  initial.hidden = picture;
  initial.textContent = row.username.charAt(0).toUpperCase();
  view.dataset.frame = ['neon', 'gold', 'rainbow'].includes(card.equip?.frame) ? card.equip.frame : '';

  const name = part('profile-username');
  name.textContent = row.username;
  name.dataset.noI18n = initial.dataset.noI18n = '';
  part('profile-tag').replaceChildren(...(Object.hasOwn(TAGS, card.tag) ? [tagNode({ tagText: String(card.tagText || 'BLINK') }, card.tag)] : []));
  part('owner-badge').hidden = row.username.toLowerCase() !== OWNER;
  part('profile-member-since').textContent = card.createdAt ? `PLAYER SINCE ${formatDate(card.createdAt).toUpperCase()}` : '';
  const back = part('profile-switch');
  back.textContent = 'BACK TO PLAYERS';
  back.onclick = closeProfile;

  [['gwp', 'gwp'], ['wp', 'wp'], ['wheel-sessions', 'wheelSessionsCompleted'], ['gbp', 'gbp'], ['splits', 'splitCompleted'], ['bj', 'bj'], ['bjp', 'bjp']].forEach(([id, key]) => { part(`profile-${id}`).textContent = num(key); });
  part('profile-bucks').textContent = `$${num('bucks')}`;
  part('profile-peak').textContent = `$${num('peakBucks')}`;
  part('profile-hours').textContent = hoursOf({ playSeconds: num('playSeconds') });
  part('bp-tip').textContent = `${t('Classic Timer points (BP)')}: ${num('bp')}`;
  part('ach-list').innerHTML = achHtml({ ach: Array.isArray(card.ach) ? card.ach : [], achAt: card.achAt });

  searchParts.forEach(el => { el.hidden = true; });
  view.hidden = false;
  if (!REDUCED_MOTION) countUp([...view.querySelectorAll('.profile-stat-card strong')]);
  fitText();
  window.scrollTo({ top: 0 });
}
window.addEventListener('blinkarcade:language', () => { if (viewing) inspect(viewing); });

async function act(row, action) {
  const me = await myId();
  if (!me) return;
  const table = supabase.from('friends');
  const { error } = action === 'add' ? await table.insert({ from_id: me, to_id: row.id })
    : action === 'accept' ? await table.update({ accepted: true }).eq('from_id', row.id).eq('to_id', me)
    : await table.delete().or(`and(from_id.eq.${me},to_id.eq.${row.id}),and(from_id.eq.${row.id},to_id.eq.${me})`);
  if (error) showToast('That did not work. Try again.');
  load();
}

async function load() {
  const mine = ++ticket;
  const q = input.value.trim();
  const { data, error } = await supabase.rpc('players', { q });
  if (mine !== ticket) return;
  if (error) { console.warn(error.message); list.replaceChildren(make('p', 'empty-state', 'Friends are not available right now.')); return; }
  if (q.length < 2) badge(data);
  list.replaceChildren(...data.map(row => {
    const item = make('article', 'player-row glass-card');
    const actions = make('div', 'player-actions');
    actions.append(button('View profile', () => inspect(row)));
    if (row.relation === 'none') actions.append(button('Add friend', () => act(row, 'add')));
    if (row.relation === 'outgoing') actions.append(button('Cancel request', () => act(row, 'remove')));
    if (row.relation === 'incoming') actions.append(button('Accept', () => act(row, 'accept')), button('Decline', () => act(row, 'remove')));
    if (row.relation === 'friend') {
      const remove = button('Remove friend', () => { if (remove.dataset.sure) return act(row, 'remove'); remove.dataset.sure = '1'; remove.textContent = 'Click again to remove'; });
      actions.append(remove);
    }
    const state = { friend: 'Friend', incoming: 'Wants to be friends', outgoing: 'Request sent' }[row.relation];
    item.append(identity(row), make('small', '', state || ''), actions);
    return item;
  }));
  if (!data.length) list.append(make('p', 'empty-state', q.length < 2 ? 'No friends yet. Search for a player above.' : 'No players found.'));
}

input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
document.addEventListener('click', event => {
  if (!event.target.closest('[data-nav="players"]')) return;
  closeProfile();
  input.value = '';
  list.replaceChildren();
  load();
});
async function checkRequests() {
  if (document.visibilityState !== 'visible' || !(await myId())) return badge([]);
  const { data } = await supabase.rpc('players', { q: '' });
  if (data) badge(data);
}
setTimeout(checkRequests, 2000);
setInterval(checkRequests, 60000);
