import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as sound from './bill-sound';

vi.mock('@openmrs/esm-framework', () => ({
  restBaseUrl: '/ws/rest/v1',
  makeUrl: (path: string) => `/openmrs${path}`,
}));

/** A browser with sound: just enough of Web Audio to see what plays. */
class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  destination = {};
  static oscillators = 0;
  static sources: Array<{ buffer: unknown; start: ReturnType<typeof vi.fn> }> = [];
  static decodeFails = false;
  resume = vi.fn(() => Promise.resolve());
  createGain() {
    return {
      gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
      connect: vi.fn(),
    };
  }
  createOscillator() {
    FakeAudioContext.oscillators++;
    return { type: 'sine', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  }
  createBufferSource() {
    const s = { buffer: null as unknown, connect: vi.fn(), start: vi.fn() };
    FakeAudioContext.sources.push(s);
    return s;
  }
  decodeAudioData(_data: ArrayBuffer) {
    return FakeAudioContext.decodeFails
      ? Promise.reject(new Error('not a sound'))
      : Promise.resolve({ duration: 1.5, label: 'uploaded' });
  }
}

const fetchMock = vi.fn();

describe('bill sound: the system admin’s own sound', () => {
  beforeAll(() => {
    // before the first sound: the player makes its audio context on first use
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterAll(() => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    vi.unstubAllGlobals();
  });
  beforeEach(async () => {
    window.localStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) });
    FakeAudioContext.oscillators = 0;
    FakeAudioContext.sources = [];
    FakeAudioContext.decodeFails = false;
    await sound.setBillSoundVersion(null);
  });

  it('rings the built-in chime when no sound was uploaded', () => {
    expect(sound.playBillSound()).toBe(true);
    expect(sound.billSoundInUse()).toBe('chime');
    expect(FakeAudioContext.oscillators).toBeGreaterThan(0);
    expect(FakeAudioContext.sources).toHaveLength(0);
    expect((window as unknown as { __mhBillSoundLast?: string }).__mhBillSoundLast).toBe('chime');
  });

  it('downloads the uploaded sound once and plays it instead of the chime', async () => {
    await sound.setBillSoundVersion('abc123');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/openmrs/ws/rest/v1/billing/api/bill-alerts/sound?v=abc123', {
      credentials: 'same-origin',
    });
    await sound.setBillSoundVersion('abc123'); // the same version again: no new download
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(sound.playBillSound()).toBe(true);
    expect(sound.billSoundInUse()).toBe('custom:abc123');
    expect(FakeAudioContext.oscillators).toBe(0);
    expect(FakeAudioContext.sources).toHaveLength(1);
    expect(FakeAudioContext.sources[0].buffer).toEqual({ duration: 1.5, label: 'uploaded' });
    expect(FakeAudioContext.sources[0].start).toHaveBeenCalled();
    expect((window as unknown as { __mhBillSoundLast?: string }).__mhBillSoundLast).toBe('custom:abc123');
  });

  it('a new upload is downloaded again; back to the chime when the admin removes it', async () => {
    await sound.setBillSoundVersion('v1');
    await sound.setBillSoundVersion('v2');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sound.billSoundInUse()).toBe('custom:v2');
    await sound.setBillSoundVersion(null);
    sound.playBillSound();
    expect(sound.billSoundInUse()).toBe('chime');
    expect(FakeAudioContext.oscillators).toBeGreaterThan(0);
  });

  it('rings the chime when the uploaded sound cannot be downloaded or played', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
    await sound.setBillSoundVersion('gone');
    sound.playBillSound();
    expect(sound.billSoundInUse()).toBe('chime');
    expect(FakeAudioContext.oscillators).toBeGreaterThan(0);

    FakeAudioContext.decodeFails = true;
    await sound.setBillSoundVersion('broken');
    sound.playBillSound();
    expect(sound.billSoundInUse()).toBe('chime');
    expect(FakeAudioContext.sources).toHaveLength(0);
  });

  it('stays silent when the user turned the sound off', async () => {
    await sound.setBillSoundVersion('abc123');
    sound.setBillSoundMuted(true);
    expect(sound.playBillSound()).toBe(false);
    expect(FakeAudioContext.sources).toHaveLength(0);
    expect(sound.playBillSound(true)).toBe(true); // the settings page "Play" still plays it
    expect(FakeAudioContext.sources).toHaveLength(1);
  });
});
