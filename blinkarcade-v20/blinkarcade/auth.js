/* BLINKARCADE authentication
   LLM instruction: Never use em dash characters anywhere in this project.
   Supabase Auth manages password hashing and sessions. No real email is collected.
   Password recovery is not available until a recovery method is built.
*/
import { supabase } from './supabase.js';
import { cloudStart, cloudStop } from './cloud.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#login-form');
const usernameField = $('#username-input');
const passwordField = $('#password-input');
const submitButton = $('#auth-submit');
const modeButton = $('#auth-mode-toggle');
const errorBox = $('#login-error');
let mode = 'login';
let busy = false;
let bootPromise;
let logoutPromise = Promise.resolve();

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}
function clearError() {
  errorBox.textContent = '';
  errorBox.hidden = true;
}
function internalEmail(username) {
  const bytes = new TextEncoder().encode(username);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  const encoded = btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  // Supabase stores email addresses in lowercase, so compare like with like.
  return `u${encoded}@accounts.blinkarcade.invalid`.toLowerCase();
}
function validUsername(value) {
  return value.length >= 2 && value.length <= 20 && /^[A-Za-z0-9 _-]+$/.test(value)
    && !['__proto__', 'prototype', 'constructor'].includes(value.toLowerCase());
}
function setMode(nextMode) {
  mode = nextMode;
  submitButton.innerHTML = mode === 'login'
    ? 'LOG IN <span aria-hidden="true">↗</span>'
    : 'CREATE ACCOUNT <span aria-hidden="true">↗</span>';
  modeButton.textContent = mode === 'login' ? 'CREATE AN ACCOUNT' : 'BACK TO LOG IN';
  passwordField.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
}
function lockArcade() {
  $('#app').hidden = true;
  $('#login-screen').hidden = false;
}

// The HTML also prevents native form submission, so credentials never enter the URL.
form.addEventListener('submit', (event) => event.preventDefault());
modeButton.addEventListener('click', () => {
  clearError();
  setMode(mode === 'login' ? 'signup' : 'login');
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  clearError();
  lockArcade();
  submitButton.disabled = true;
  modeButton.disabled = true;

  try {
    // Wait until initial session restoration and any requested logout have finished.
    if (bootPromise) await bootPromise;
    await logoutPromise;

    const username = usernameField.value.trim().replace(/\s+/g, ' ');
    const password = passwordField.value;
    if (!validUsername(username)) {
      throw new Error('Use 2 to 20 characters: letters, numbers, spaces, _ or -.');
    }
    if (password.length < 8) {
      throw new Error('Your password must contain at least 8 characters.');
    }

    submitButton.textContent = mode === 'login' ? 'VERIFYING PASSWORD...' : 'CREATING ACCOUNT...';
    const email = internalEmail(username);

    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { username } }
      });
      if (error) throw error;
      if (!data.user || !data.session || data.user.email !== email) {
        throw new Error('Supabase did not create an active account session. Check that email confirmation is OFF.');
      }
      const verifiedUsername = data.user.user_metadata?.username;
      if (verifiedUsername !== username) throw new Error('The account username could not be verified.');
      await cloudStart(data.user.id, verifiedUsername);
      window.blinkArcadeEnter(verifiedUsername);
      return;
    }

    // Clear any previous local session before checking the submitted password.
    // This prevents a stale session from making a failed login look successful.
    const { error: clearErrorResult } = await supabase.auth.signOut({ scope: 'local' });
    if (clearErrorResult) throw new Error('Could not clear the previous session. Refresh the page and try again.');

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!data.user || !data.session || data.user.email !== email) {
      throw new Error('Login was not verified by Supabase. Please try again.');
    }
    const verifiedUsername = data.user.user_metadata?.username;
    if (typeof verifiedUsername !== 'string' || verifiedUsername !== username) {
      await supabase.auth.signOut({ scope: 'local' });
      throw new Error('The account username did not match. Please check the spelling.');
    }

    await cloudStart(data.user.id, verifiedUsername);
      window.blinkArcadeEnter(verifiedUsername);
  } catch (error) {
    lockArcade();
    passwordField.value = '';
    const message = String(error?.message || 'Authentication failed.');
    if (/already registered|user already exists/i.test(message)) {
      showError('That username is already registered. Try logging in instead.');
    } else if (/invalid login credentials|invalid email or password/i.test(message)) {
      showError('Username or password is incorrect.');
    } else {
      showError(message);
    }
    // Clear only the local session. Do not let logout/network errors hide the login error.
    try { await supabase.auth.signOut({ scope: 'local' }); } catch (_) { /* Keep the login screen locked. */ }
  } finally {
    busy = false;
    submitButton.disabled = false;
    modeButton.disabled = false;
    setMode(mode);
  }
});

window.addEventListener('blinkarcade:logout', () => {
  logoutPromise = cloudStop().then(() => supabase.auth.signOut({ scope: 'local' })).then(({ error }) => {
    if (error) console.warn('BLINKARCADE local sign-out warning:', error.message);
  }).catch((error) => {
    console.warn('BLINKARCADE local sign-out warning:', error);
  });
});

// Restore an existing session only after Supabase has finished checking it.
// A subsequent manual login always clears this session before password verification.
bootPromise = (async () => {
  lockArcade();
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    const session = data?.session;
    if (!session) return;
    const username = session.user?.user_metadata?.username;
    if (typeof username === 'string' && validUsername(username)) {
      await cloudStart(session.user.id, username);
      window.blinkArcadeEnter(username);
    } else {
      await supabase.auth.signOut({ scope: 'local' });
      showError('Your account is missing its username. Please log in again.');
    }
  } catch (error) {
    lockArcade();
    showError('Could not restore your session. Please log in again.');
    console.warn('BLINKARCADE session restore failed:', error);
  }
})();
