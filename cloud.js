/* Cloud save: the signed-in player's profile is copied to the Supabase "saves" table (see supabase-setup.sql).
   LLM instruction: keep every new stat or unlock inside the profile object so it is saved automatically. */
import { supabase } from './supabase.js';

const META = 'blinkarcade.sync.v1';
let userId = null, key = null, rev = 0, ready = false, timer = null, queue = Promise.resolve();

const readMeta = () => { try { return JSON.parse(localStorage.getItem(META)) || {}; } catch (_) { return {}; } };
const hash = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; };
const remember = (newRev, profile) => {
  try { localStorage.setItem(META, JSON.stringify({ ...readMeta(), [key]: { rev: newRev, hash: hash(JSON.stringify(profile)) } })); } catch (_) { /* Storage blocked. */ }
};
const weight = (p) => ['wp', 'gwp', 'gbp', 'bj', 'bjp', 'splitCompleted', 'bucks'].reduce((sum, k) => sum + (Number(p?.[k]) || 0), 0) + (p?.activity?.length || 0);
const warn = (error) => {
  console.warn('BLINKARCADE cloud save:', error.message || error);
  window.showToast?.('Cloud save is not working. Progress stays on this device.');
};

export async function cloudStart(id, username) {
  userId = id; key = username.toLowerCase(); ready = false; rev = 0;
  try {
    const { data: row, error } = await supabase.from('saves').select('data, rev').eq('user_id', id).maybeSingle();
    if (error) throw error;
    if (row) {
      rev = Number(row.rev);
      const local = window.arcadeData.get(key);
      const seen = readMeta()[key];
      // Keep this device's copy only if it was built on the cloud version, or has never synced and holds more progress.
      const keepLocal = local && (seen ? seen.rev === rev : weight(local) > weight(row.data));
      if (!keepLocal) {
        if (local) try { localStorage.setItem(`blinkarcade.backup.${key}`, JSON.stringify(local)); } catch (_) { /* No room. */ }
        window.arcadeData.set(key, row.data);
        remember(rev, window.arcadeData.get(key));
      }
    }
    ready = true;
    push();
  } catch (error) {
    warn(error); // Never upload after a failed download: it could overwrite good cloud data.
  }
}

function push() {
  queue = queue.then(async () => {
    const profile = ready && window.arcadeData.get(key);
    if (!profile) return;
    const snapshot = JSON.parse(JSON.stringify(profile));
    const seen = readMeta()[key];
    if (rev && seen?.rev === rev && seen.hash === hash(JSON.stringify(snapshot))) return;
    const next = Date.now();
    const row = { data: snapshot, rev: next, updated_at: new Date().toISOString() };
    const table = supabase.from('saves');
    const { data, error } = rev
      ? await table.update(row).eq('user_id', userId).eq('rev', rev).select('rev')
      : await table.insert({ user_id: userId, ...row }).select('rev');
    if (error) throw error;
    if (!data.length) { ready = false; window.location.reload(); return; } // Another device saved first: load it.
    rev = next;
    remember(next, snapshot);
  }).catch(warn);
  return queue;
}

export async function cloudStop() {
  clearTimeout(timer);
  await push();
  ready = false;
}

window.addEventListener('blinkarcade:saved', () => { clearTimeout(timer); timer = setTimeout(push, 800); });
window.addEventListener('online', push);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') push(); });
