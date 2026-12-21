import { makeUrl, restBaseUrl } from '@openmrs/esm-framework';

/**
 * MediHealth (20 Dec 2026): the "new bill" sound, a bell-like chime (C6-E6-G6, rung twice) played by the
 * browser itself (Web Audio), so there is no sound file to load. Browsers let a page play sound only after
 * someone clicked or typed on it once; the first click anywhere unlocks it.
 *
 * 21 Dec 2026: the system admin can upload their own sound for everyone (System Administration > New bill
 * sound). The bill feed says which one is in use; it is loaded once and played instead of the chime. If it
 * can't be loaded or played, the chime rings.
 */
const MUTE_KEY = 'mh.billSound';
export const BILL_SOUND_URL = `${restBaseUrl}/billing/api/bill-alerts/sound`;

let ctx: AudioContext | null = null;
let unlockInstalled = false;

function audioContext(): AudioContext | null {
  if (ctx) {
    return ctx;
  }
  const Ctor: typeof AudioContext | undefined =
    typeof window !== 'undefined'
      ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!Ctor) {
    return null;
  }
  ctx = new Ctor();
  return ctx;
}

/** Wakes the sound up on the user's first click or key press (browsers' autoplay rule). */
export function installSoundUnlock() {
  if (unlockInstalled || typeof window === 'undefined') {
    return;
  }
  unlockInstalled = true;
  const unlock = () => {
    const c = audioContext();
    if (c && c.state === 'suspended') {
      c.resume().catch(() => undefined);
    }
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach((e) =>
    window.addEventListener(e, unlock, { capture: true, passive: true }),
  );
}

export function isBillSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === 'off';
  } catch {
    return false;
  }
}

export function setBillSoundMuted(muted: boolean) {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? 'off' : 'on');
  } catch {
    // private mode: the setting lasts for this page only
  }
}

const ownBills = new Set<string>();

/** A bill this tab just made (it already rang and said so): the bell does not ring for it again. */
export function markOwnBill(uuid: string | null | undefined) {
  if (uuid) {
    ownBills.add(uuid);
  }
}

export function isOwnBill(uuid: string | null | undefined): boolean {
  return Boolean(uuid && ownBills.has(uuid));
}

/** How many times the chime was played on this page (for tests). */
export function billSoundCount(): number {
  return Number((window as unknown as { __mhBillSounds?: number }).__mhBillSounds ?? 0);
}

/** The uploaded sound in use: its version, and the sound once loaded (null while loading or if it failed). */
let custom: { version: string; buffer: AudioBuffer | null } | null = null;

/** Turns sound file bytes into something the browser can play (throws if it is not a sound it can play). */
export function decodeSound(data: ArrayBuffer): Promise<AudioBuffer> {
  const c = audioContext();
  if (!c) {
    return Promise.reject(new Error('This browser cannot play sounds'));
  }
  return new Promise<AudioBuffer>((resolve, reject) => {
    // older Safari only has the callback form
    const p = c.decodeAudioData(data, resolve, reject);
    if (p && typeof (p as Promise<AudioBuffer>).then === 'function') {
      (p as Promise<AudioBuffer>).then(resolve, reject);
    }
  });
}

/**
 * Which sound to ring: the uploaded one's version from the bill feed, or null for the built-in chime.
 * A new version is downloaded once; until it is ready, or if it fails, the chime rings.
 */
export async function setBillSoundVersion(version: string | null | undefined): Promise<void> {
  if (!version) {
    custom = null;
    return;
  }
  if (custom?.version === version) {
    return;
  }
  const mine = { version, buffer: null as AudioBuffer | null };
  custom = mine;
  try {
    const res = await fetch(makeUrl(`${BILL_SOUND_URL}?v=${encodeURIComponent(version)}`), {
      credentials: 'same-origin',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const buffer = await decodeSound(await res.arrayBuffer());
    if (custom === mine) {
      mine.buffer = buffer;
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('New bill sound: the uploaded sound could not be loaded, the built-in chime rings instead', e);
  }
}

/** Plays a loaded sound once. */
export function playSoundBuffer(buffer: AudioBuffer): boolean {
  const c = audioContext();
  if (!c) {
    return false;
  }
  if (c.state === 'suspended') {
    c.resume().catch(() => undefined);
  }
  const source = c.createBufferSource();
  source.buffer = buffer;
  source.connect(c.destination);
  source.start(c.currentTime + 0.05);
  return c.state !== 'closed';
}

/** Which sound rings now: 'chime', or 'custom:<version>' (for tests and the settings page). */
export function billSoundInUse(): string {
  return custom?.buffer ? `custom:${custom.version}` : 'chime';
}

/** Rings the chime (unless muted, or `force`). Returns false when the browser cannot play it. */
export function playBillSound(force = false): boolean {
  if (!force && isBillSoundMuted()) {
    return false;
  }
  const c = audioContext();
  if (!c) {
    return false;
  }
  if (c.state === 'suspended') {
    c.resume().catch(() => undefined);
  }
  const w = window as unknown as { __mhBillSounds?: number; __mhBillSoundLast?: string };
  w.__mhBillSounds = (w.__mhBillSounds ?? 0) + 1;
  w.__mhBillSoundLast = billSoundInUse();
  if (custom?.buffer) {
    try {
      return playSoundBuffer(custom.buffer);
    } catch {
      w.__mhBillSoundLast = 'chime';
      // fall through to the chime
    }
  }
  return playChime(c);
}

/** The built-in chime. */
function playChime(c: AudioContext): boolean {
  const start = c.currentTime + 0.05;
  const master = c.createGain();
  master.gain.value = 0.5;
  master.connect(c.destination);
  // partials of a small bell: [frequency multiple, loudness, decay per second]
  const partials: Array<[number, number, number]> = [
    [1, 1, 3.2],
    [2, 0.35, 4.5],
    [3, 0.12, 6],
    [4.2, 0.05, 8],
  ];
  for (const ring of [0, 1.05]) {
    [1046.5, 1318.5, 1568].forEach((freq, i) => {
      const t0 = start + ring + i * 0.13;
      for (const [mult, loud, decay] of partials) {
        const osc = c.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq * mult;
        const gain = c.createGain();
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(0.28 * loud, t0 + 0.004);
        gain.gain.setTargetAtTime(0.0001, t0 + 0.004, 1 / decay);
        osc.connect(gain);
        gain.connect(master);
        osc.start(t0);
        osc.stop(t0 + 2.6);
      }
    });
  }
  return c.state !== 'closed';
}
