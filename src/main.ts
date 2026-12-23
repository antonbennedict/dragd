import './ui/style.css';
import { applyOrientation } from './platform/web/view';
import { GameAudio } from './audio/audio';
import { Game } from './game/game';
import { IdbStore } from './platform/web/storage';
import { webAudioSession, webLifecycle } from './platform/web/session';
import { bootScreen } from './ui/screens';

// No pinch-zoom, no double-tap zoom, no page bounce (iOS ignores user-scalable=no on its own).
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
// Block page drags everywhere except inside panels that scroll (lists, sheets, the timeslip),
// and inside a scroller only when it really has something to scroll in that direction.
const SCROLLERS = '.pbody, .sheet, .slip, .chips';
document.addEventListener('touchmove', (e) => {
  let el = (e.target as Element | null)?.closest?.(SCROLLERS) as HTMLElement | null;
  while (el) {
    if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) return;
    el = el.parentElement?.closest(SCROLLERS) as HTMLElement | null;
  }
  e.preventDefault();
}, { passive: false });

// Always landscape: rotate the page when the phone is held upright (iOS ignores the manifest lock).
applyOrientation();
window.addEventListener('resize', applyOrientation);
window.addEventListener('orientationchange', applyOrientation);

const store = new IdbStore();
const audio = new GameAudio(webAudioSession);
const game = new Game(store, webLifecycle, audio);
const ui = document.getElementById('ui')!;
// Test hook for automated screenshots: only with ?debug in the URL.
if (location.search.includes('debug')) (window as unknown as { __dd: Game }).__dd = game;

// iOS only lets audio start inside certain gestures (touchend, click). Try on each until it runs.
const unlockAudio = () => { if (!audio.running) void audio.unlock(); };
for (const ev of ['touchend', 'click', 'pointerup', 'keydown']) document.addEventListener(ev, unlockAudio, { capture: true, passive: true });
// A short tick on every button press.
document.addEventListener('click', (e) => {
  const b = (e.target as Element | null)?.closest?.('button');
  if (b && !b.closest('.hud')) audio.click(b.classList.contains('primary') || b.classList.contains('mitem'));
}, { capture: true });

const boot = bootScreen(() => {
  // Inside the tap: start the audio unlock (iOS rule) and ask to keep our storage.
  // Never wait on audio before showing the game: a stuck audio context must not block play.
  void audio.unlock();
  void store.persist();
  game.showMenu();
});
ui.replaceChildren(boot.el);

game.init((p, label) => boot.setProgress(p, label)).then(() => boot.ready()).catch((e) => {
  console.error(e);
  boot.setProgress(1, `Could not start: ${(e as Error).message}`);
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  // Tell the player once the whole game is stored on the phone.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if ((e.data as { type?: string } | null)?.type !== 'offline-ready') return;
    const t = document.createElement('div');
    t.className = 'toast show';
    t.setAttribute('role', 'status');
    t.textContent = 'Ready to play offline';
    document.body.append(t);
    setTimeout(() => t.remove(), 3500);
  });
}
