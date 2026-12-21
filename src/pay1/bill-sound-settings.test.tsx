import React from 'react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openmrsFetch, showSnackbar } from '@openmrs/esm-framework';
import BillSoundSettings, { type BillSoundInfo, toBase64 } from './bill-sound-settings.component';
import BillSoundAdminCard from './bill-sound-admin-card.component';
import { decodeSound, playBillSound, playSoundBuffer, setBillSoundVersion } from './bill-sound';

vi.mock('react-i18next', () => {
  const t = (key: string, fallback?: unknown, values?: Record<string, unknown>) =>
    typeof fallback === 'string' ? fallback.replace(/{{\s*(\w+)\s*}}/g, (_, k) => String(values?.[k] ?? '')) : key;
  return { useTranslation: () => ({ t, i18n: {} }) };
});

vi.mock('./bill-sound', () => ({
  BILL_SOUND_URL: '/ws/rest/v1/billing/api/bill-alerts/sound',
  decodeSound: vi.fn(),
  playBillSound: vi.fn(() => true),
  playSoundBuffer: vi.fn(() => true),
  setBillSoundVersion: vi.fn(() => Promise.resolve()),
}));

const mockFetch = vi.mocked(openmrsFetch);
const mockDecode = vi.mocked(decodeSound);
const INFO_URL = '/ws/rest/v1/billing/api/bill-alerts/sound/info';
const SOUND_URL = '/ws/rest/v1/billing/api/bill-alerts/sound';

const builtIn: BillSoundInfo = {
  custom: false,
  name: null,
  type: null,
  size: null,
  uploadedBy: null,
  uploadedAt: null,
  version: null,
  maxBytes: 1048576,
  canChange: true,
};
const uploaded: BillSoundInfo = {
  ...builtIn,
  custom: true,
  name: 'till-bell.mp3',
  type: 'audio/mpeg',
  size: 40960,
  uploadedBy: 'Super User',
  uploadedAt: '2026-12-21T10:00:00+0000',
  version: 'abc123',
};

function soundFile(name = 'till-bell.mp3', bytes = 40960, type = 'audio/mpeg') {
  const f = new File([new Uint8Array(Math.min(bytes, 16))], name, { type });
  Object.defineProperty(f, 'size', { value: bytes });
  // "ID3" + version 4, then zeros: base64 SUQzBAAAAAAAAAAAAAAAAA==
  const raw = new Uint8Array(16);
  raw.set([0x49, 0x44, 0x33, 0x04]);
  Object.defineProperty(f, 'arrayBuffer', { value: async () => raw.slice().buffer });
  return f;
}

function serve(info: BillSoundInfo) {
  mockFetch.mockImplementation(((url: string, init?: { method?: string }) => {
    if (url === INFO_URL && !init?.method) {
      return Promise.resolve({ data: info });
    }
    if (url === SOUND_URL && init?.method === 'POST') {
      return Promise.resolve({ data: uploaded });
    }
    if (url === SOUND_URL && init?.method === 'DELETE') {
      return Promise.resolve({ data: builtIn });
    }
    return Promise.reject(new Error(`unexpected ${init?.method ?? 'GET'} ${url}`));
  }) as never);
}

const renderFresh = (ui: React.ReactElement) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>);

describe('System Administration > New bill sound', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockDecode.mockReset();
    mockDecode.mockResolvedValue({ duration: 1.5 } as AudioBuffer);
    vi.mocked(showSnackbar).mockClear();
    vi.mocked(setBillSoundVersion).mockClear();
    vi.mocked(playBillSound).mockClear();
    vi.mocked(playSoundBuffer).mockClear();
  });

  it('the admin uploads a sound for everyone', async () => {
    serve(builtIn);
    renderFresh(<BillSoundSettings />);
    expect(await screen.findByText('Built-in chime')).toBeInTheDocument();
    expect(screen.getByTestId('bill-sound-upload')).toBeDisabled();

    const file = soundFile();
    await userEvent.upload(screen.getByTestId('bill-sound-file'), file);
    expect(await screen.findByTestId('bill-sound-picked')).toHaveTextContent('till-bell.mp3 · 40 KB · 1.5 s');
    await userEvent.click(screen.getByTestId('bill-sound-play-picked'));
    expect(playSoundBuffer).toHaveBeenCalledWith({ duration: 1.5 });

    await userEvent.click(screen.getByTestId('bill-sound-upload'));
    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith(SOUND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { name: 'till-bell.mp3', data: 'SUQzBAAAAAAAAAAAAAAAAA==' },
      }),
    );
    expect(await screen.findByText('till-bell.mp3')).toBeInTheDocument();
    expect(screen.getByTestId('bill-sound-current')).toHaveAttribute('data-custom', 'true');
    expect(setBillSoundVersion).toHaveBeenCalledWith('abc123');
    expect(showSnackbar).toHaveBeenCalledWith(expect.objectContaining({ title: 'New bill sound changed' }));
  });

  it('refuses a file that is too big, too long or not a sound', async () => {
    serve(builtIn);
    renderFresh(<BillSoundSettings />);
    await screen.findByText('Built-in chime');

    await userEvent.upload(screen.getByTestId('bill-sound-file'), soundFile('song.mp3', 3 * 1048576));
    expect(await screen.findByTestId('bill-sound-problem')).toHaveTextContent('The sound is too big: 3072 KB');
    expect(mockDecode).not.toHaveBeenCalled();

    mockDecode.mockResolvedValueOnce({ duration: 42 } as AudioBuffer);
    await userEvent.upload(screen.getByTestId('bill-sound-file'), soundFile('long.mp3'));
    expect(await screen.findByTestId('bill-sound-problem')).toHaveTextContent('The sound is 42 seconds long');

    mockDecode.mockRejectedValueOnce(new Error('bad'));
    await userEvent.upload(screen.getByTestId('bill-sound-file'), soundFile('notes.mp3'));
    expect(await screen.findByTestId('bill-sound-problem')).toHaveTextContent('This is not a sound file');

    expect(screen.queryByTestId('bill-sound-picked')).not.toBeInTheDocument();
    expect(screen.getByTestId('bill-sound-upload')).toBeDisabled();
  });

  it('shows the server’s reason when it refuses the upload', async () => {
    serve(builtIn);
    renderFresh(<BillSoundSettings />);
    await screen.findByText('Built-in chime');
    await userEvent.upload(screen.getByTestId('bill-sound-file'), soundFile());
    await screen.findByTestId('bill-sound-picked');
    mockFetch.mockImplementationOnce((() =>
      Promise.reject({
        responseBody: { error: 'This is not a sound file we can play. Use an MP3, WAV, OGG or M4A file.' },
      })) as never);
    await userEvent.click(screen.getByTestId('bill-sound-upload'));
    expect(await screen.findByTestId('bill-sound-problem')).toHaveTextContent('This is not a sound file we can play');
  });

  it('goes back to the built-in chime', async () => {
    serve(uploaded);
    renderFresh(<BillSoundSettings />);
    expect(await screen.findByText('till-bell.mp3')).toBeInTheDocument();
    expect(screen.getByText(/Uploaded by Super User on /)).toBeInTheDocument();
    expect(screen.queryByText(/&#x2F;|&amp;/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('bill-sound-play'));
    expect(setBillSoundVersion).toHaveBeenCalledWith('abc123');
    expect(playBillSound).toHaveBeenCalledWith(true);

    await userEvent.click(screen.getByTestId('bill-sound-reset'));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith(SOUND_URL, { method: 'DELETE' }));
    expect(await screen.findByText('Built-in chime')).toBeInTheDocument();
    expect(setBillSoundVersion).toHaveBeenLastCalledWith(null);
    expect(screen.queryByTestId('bill-sound-reset')).not.toBeInTheDocument();
  });

  it('others can listen but not change it', async () => {
    serve({ ...uploaded, canChange: false });
    renderFresh(<BillSoundSettings />);
    expect(await screen.findByTestId('bill-sound-admin-only')).toHaveTextContent(
      'Only the system admin can change this sound.',
    );
    expect(screen.getByTestId('bill-sound-play')).toBeInTheDocument();
    expect(screen.queryByTestId('bill-sound-file')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bill-sound-upload')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bill-sound-reset')).not.toBeInTheDocument();
  });

  it('turns any file into base64 (big files too)', () => {
    expect(toBase64(new Uint8Array([0x49, 0x44, 0x33]))).toBe('SUQz');
    const big = new Uint8Array(100000).map((_, i) => i % 256);
    expect(atob(toBase64(big)).length).toBe(100000);
    expect(atob(toBase64(big)).charCodeAt(99999)).toBe(99999 % 256);
  });

  it('shows the System Administration card to the system admin only', async () => {
    serve(builtIn);
    const { unmount } = renderFresh(<BillSoundAdminCard />);
    expect(await screen.findByTestId('bill-sound-admin-card')).toHaveAttribute('href', expect.stringMatching(/bill-sound$/));
    unmount();

    serve({ ...builtIn, canChange: false });
    renderFresh(<BillSoundAdminCard />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(screen.queryByTestId('bill-sound-admin-card')).not.toBeInTheDocument();
  });
});
