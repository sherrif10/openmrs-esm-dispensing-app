/**
 * MediHealth (20 Dec 2026): the "new bill" sound, a bell-like chime (C6-E6-G6, rung twice) played by the
 * browser itself (Web Audio), so there is no sound file to load. Browsers let a page play sound only after
 * someone clicked or typed on it once; the first click anywhere unlocks it.
 */
const MUTE_KEY = 'mh.billSound';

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
  const w = window as unknown as { __mhBillSounds?: number };
  w.__mhBillSounds = (w.__mhBillSounds ?? 0) + 1;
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
