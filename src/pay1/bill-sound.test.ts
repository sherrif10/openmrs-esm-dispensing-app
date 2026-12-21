import { beforeEach, describe, expect, it } from 'vitest';
import { isBillSoundMuted, isOwnBill, markOwnBill, playBillSound, setBillSoundMuted } from './bill-sound';

describe('bill sound', () => {
  beforeEach(() => window.localStorage.clear());

  it('is on by default and remembers off/on in this browser', () => {
    expect(isBillSoundMuted()).toBe(false);
    setBillSoundMuted(true);
    expect(isBillSoundMuted()).toBe(true);
    setBillSoundMuted(false);
    expect(isBillSoundMuted()).toBe(false);
  });

  it('remembers the bills this tab made, so they do not ring twice', () => {
    expect(isOwnBill('b1')).toBe(false);
    markOwnBill('b1');
    markOwnBill(null);
    expect(isOwnBill('b1')).toBe(true);
    expect(isOwnBill(undefined)).toBe(false);
  });

  it('stays silent when muted, or when the browser has no audio', () => {
    setBillSoundMuted(true);
    expect(playBillSound()).toBe(false);
    setBillSoundMuted(false);
    expect(playBillSound()).toBe(typeof window.AudioContext !== 'undefined');
  });
});
