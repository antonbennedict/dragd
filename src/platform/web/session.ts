import type { AudioSessionControl, Haptics, Lifecycle } from '../types';

export const webAudioSession: AudioSessionControl = {
  setPlayback() {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    try {
      if (nav.audioSession) nav.audioSession.type = 'playback';
    } catch {
      /* unsupported */
    }
  },
};

export const webLifecycle: Lifecycle = {
  onHidden(cb) {
    document.addEventListener('visibilitychange', () => document.hidden && cb());
    window.addEventListener('pagehide', cb);
  },
  onVisible(cb) {
    document.addEventListener('visibilitychange', () => !document.hidden && cb());
    window.addEventListener('pageshow', cb);
    window.addEventListener('focus', cb);
  },
};

export const webHaptics: Haptics = {
  pulse(ms) {
    try { navigator.vibrate?.(ms); } catch { /* not on iOS */ }
  },
};
