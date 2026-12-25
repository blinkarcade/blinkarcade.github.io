<!-- LLM INSTRUCTION: Never use em dash characters anywhere in this project. Use commas, colons, parentheses, or a plain hyphen instead. -->
<!-- LLM INSTRUCTION: Whenever you add or change any visible text, update the Polish translation in i18n.js in the same change. Never translate game titles (Split Challenge, Hit Wheel, Gamble Blinker, Blinkjack, Classic Timer, BLINKARCADE) or currencies (Blinkbucks, WP, GWP, GBP, BJ, BJP). -->
<!-- LLM INSTRUCTION: Unique points (GWP, Blinkjacks) are always listed first. -->
# BLINKARCADE - After-hours Arcade

A browser-only arcade built with vanilla HTML, CSS and JavaScript. It has no build step, backend, database, paid API or third-party asset dependency, so the project can be hosted directly on GitHub Pages.

## Files

- `index.html` - page structure and accessible controls.
- `styles.css` - responsive visual system, motion, game layouts and reduced-motion support.
- `i18n.js` - English and Polish text and the language switch.
- `app.js` - username profiles, local persistence, game mechanics, timers and wheel geometry.

## Run locally

Open `index.html` in a modern browser. For local testing, you can also serve the folder with any static file server, for example:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Publish with GitHub Pages

1. Once only: run `supabase-setup.sql` in the Supabase SQL Editor (creates the cloud save table).
2. Upload ALL files in this folder to the repository root (`index.html`, `styles.css`, `app.js`, `i18n.js`, `auth.js`, `cloud.js`, `supabase.js`).
3. Settings → Pages → Deploy from a branch → `main`, `/ (root)`.

Updating the files later does not erase any player's progress.

## How data is stored

- `cloud.js` saves each signed-in profile to the Supabase `saves` table, so it follows the account to other devices and addresses. `localStorage` is the local copy.

- A player enters a username; an existing username in the same browser loads its profile, and a new one creates a profile.
- Profile records are stored in `localStorage` under `hitHoldArcade.profiles.v1`.
- The active username is stored separately under `hitHoldArcade.activeUser.v1`.
- Split Challenge history, WP, GWP, GBP, completed wheel sessions and recent activity are saved per username.
- An accepted Hit Wheel session is also persisted. If a timer is running and the page is refreshed, its saved deadline is used to resume the countdown accurately.
- An unfinished Split Challenge is intentionally not credited if the page is refreshed or the player switches accounts.

**Important:** this is a lightweight profile selector, not secure authentication. There is no password, server-side identity check or cloud sync. Anyone with access to the same browser profile can select a username. Clearing browser/site data removes the locally stored records; another browser or device will not have them.

## Game rules implemented

### Split Challenge

- Three integer HIT values add to exactly 10 seconds.
- Two independent HOLD break values are generated from 0–5, or 1–5 when **Remove zeros** is enabled.
- The option also prevents zero HIT values when enabled.
- HIT reels stop individually; HOLD values reveal after the HIT reels.
- The sequence runs HIT 1 → HOLD 1 → HIT 2 → HOLD 2 → HIT 3. Zero values are skipped.
- Timing uses monotonic deadlines and animation frames. A successful completion is saved once; a failed run is discarded and rolled again.
- The requested breath-holding disclaimer is displayed. The challenge is presented as a visual timing game, not a breathing exercise; breathe normally.

### Hit Wheel

- The wheel has 11 equal wedges: four `0`, four `+1`, two `+2` and exactly one `+3`.
- The reward is picked by these odds: `0` 39.832%, `+1` 39.832%, `+2` 19.916%, `+3` 0.420% (`WHEEL_ODDS` in `app.js`). The wheel then lands on a matching wedge, so wedge size does not show the odds. Hovering the reward board does.
- `0` grants no points. A declined reward grants no points.
- `+1`, `+2` and `+3` require one, two or three separately started 10-second timers.
- Giving up cancels the pending session. Points are granted once, only after every timer has completed.
- A completed `+3` awards `3 WP` and `1 GWP`.

### Classic Timer

- Independent 10-second timer with start, pause, resume and reset.
- Each confirmed run awards $1 Blinkbuck. The balance is shown in the top bar.
- It does not award WP or GWP.

### Blinkjack pauses

- The 21 second timer allows 3 pauses.
- Each pause must be ended within 21 seconds. Missing that costs one more pause and gives 21 more seconds.
- Missing it again, or having no pause left to lose, loses the Blinkjack.

## Customization notes

- Change the theme tokens near the top of `styles.css` (`--bg`, `--lime`, `--gold`, etc.).
- Change the physical wheel wedges in `WHEEL_SEGMENTS` near the top of `app.js`. Change the chances in `WHEEL_ODDS` (total 100).
- The profile object is created by `createProfile()` in `app.js`; that is the natural boundary for replacing local storage with an API/backend later.
- All assets are inline SVG, canvas or CSS. No image/font CDN is required.

## Browser support

Use a current version of Chrome, Edge, Firefox or Safari. The app uses `localStorage`, Canvas 2D, `requestAnimationFrame`, `performance.now()` and CSS custom properties. It also honors the operating system's reduced-motion preference.

## Gamble Blinker

The arcade also includes **Gamble Blinker**, a two-correct-predictions-in-a-row coin game. Choose HEADS or TAILS and watch the coin spin to its landed face. Each correct call unlocks a five-second visual timer with a separate start button. After the first timer, a red HOLD cue appears and the second call unlocks. `I FAILED` appears when the first timer starts and remains visible through the run. The fire indicator tracks consecutive correct calls. The final timer must also be started manually before the win is confirmed. A completed run awards 1 GBP and opens a full-screen victory scene with a synthesized arcade fanfare, a confetti burst and fall, and a clear +1 GBP profile reward. The profile keeps the GBP balance; the in-game balance is intentionally hidden. An incorrect call keeps the landed coin face visible and resets the run. Win and loss sounds are synthesized locally with the Web Audio API; no audio assets or network requests are needed. The timer is a visual game mechanic only: breathe normally and never hold your breath.

## Future game announcements

- Make important game announcements feel like part of the game world, not a small toast or side message.
- For major wins, use a focused celebration scene with strong headline hierarchy, animated reward reveal, particle or confetti effects, and a distinct original sound cue.
- Make the reward amount and where it was saved unmistakable. Keep rewards idempotent so animations or repeated clicks cannot grant points twice.
- Respect reduced-motion preferences and keep a clear, keyboard-accessible action to dismiss the celebration.

## BLINKARCADE online account setup

The project now includes a Supabase Auth username/password interface. It derives a private, synthetic email identifier from the exact username because Supabase password authentication uses an email identity internally. Players are not asked for a real email address.

Important limitations and setup requirements:
- In Supabase Authentication settings, the Email provider must be enabled and Confirm email must be OFF. New signups must receive a session immediately.
- The `profiles` table and `handle_new_user` trigger must already exist, with the trigger storing `raw_user_meta_data.username`.
- Password recovery is not implemented. Accounts without a real email or phone cannot use standard email/phone recovery. Do not promise players they can recover forgotten passwords.
- Existing game statistics and balances still use browser local storage. They are NOT yet synchronized across devices. The Supabase profile row currently stores the account username and GBP field, but game code has not been migrated to cloud persistence.
- The publishable key is intended for browser use. Never put a Supabase secret or service-role key in this project.


## Authentication safety note

BLINKARCADE only enters the arcade after Supabase returns a verified user and session for the submitted username and password. Failed login attempts clear the password field and keep the login screen visible. The login form also blocks native GET submission so credentials are not placed in the page URL. Password recovery is not implemented because accounts do not collect email addresses.
