import React, { useRef, useState } from 'react';
import useSWR from 'swr';
import { Button, InlineLoading, InlineNotification, Tile } from '@carbon/react';
import { PlayFilledAlt, Reset, Upload } from '@carbon/react/icons';
import { useTranslation } from 'react-i18next';
import { openmrsFetch, showSnackbar } from '@openmrs/esm-framework';
import { BILL_SOUND_URL, decodeSound, playBillSound, playSoundBuffer, setBillSoundVersion } from './bill-sound';
import styles from './bill-sound-settings.scss';

/**
 * MediHealth (21 Dec 2026): System Administration > New bill sound. The system admin uploads the sound that
 * everyone who handles bills hears when a new bill is made, at every PHC, or goes back to the built-in chime.
 * Others can only listen to it.
 */
export interface BillSoundInfo {
  custom: boolean;
  name: string | null;
  type: string | null;
  size: number | null;
  uploadedBy: string | null;
  uploadedAt: string | null;
  version: string | null;
  maxBytes: number;
  canChange: boolean;
}

export const BILL_SOUND_INFO_URL = `${BILL_SOUND_URL}/info`;
export const MAX_SECONDS = 10;

export function useBillSoundInfo() {
  const { data, error, isLoading, mutate } = useSWR<{ data: BillSoundInfo }>(BILL_SOUND_INFO_URL, openmrsFetch);
  return { info: data?.data, error, isLoading, mutate };
}

/** The file in base64: the server takes the sound as JSON (its XSS filter would spoil a raw file). */
export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  }
  return btoa(text);
}

// React escapes text itself; i18next escaping too would show "/" in a date as "&#x2F;"
const raw = { interpolation: { escapeValue: false } };

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

function problemOf(e: unknown, fallback: string): string {
  const body = (e as { responseBody?: { error?: unknown } })?.responseBody;
  const text = typeof body?.error === 'string' ? body.error : (body?.error as { message?: string })?.message;
  return text || fallback;
}

const BillSoundSettings: React.FC = () => {
  const { t } = useTranslation();
  const { info, error, isLoading, mutate } = useBillSoundInfo();
  const fileInput = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ file: File; buffer: AudioBuffer } | null>(null);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const maxBytes = info?.maxBytes ?? 1024 * 1024;

  const playCurrent = async () => {
    await setBillSoundVersion(info?.custom ? info.version : null);
    playBillSound(true);
  };

  const onPick = async (file: File | undefined) => {
    setPicked(null);
    setProblem(null);
    if (!file) {
      return;
    }
    if (file.size > maxBytes) {
      setProblem(
        t('billSoundTooBig', 'The sound is too big: {{size}}. Use a short sound of up to {{max}}.', {
          size: kb(file.size),
          max: kb(maxBytes),
          ...raw,
        }),
      );
      return;
    }
    setChecking(true);
    try {
      const buffer = await decodeSound(await file.arrayBuffer());
      if (buffer.duration > MAX_SECONDS) {
        setProblem(
          t('billSoundTooLong', 'The sound is {{seconds}} seconds long. Use one of up to {{max}} seconds.', {
            seconds: Math.round(buffer.duration),
            max: MAX_SECONDS,
            ...raw,
          }),
        );
        return;
      }
      setPicked({ file, buffer });
    } catch {
      setProblem(
        t('billSoundNotSound', 'This is not a sound file the browser can play. Use an MP3, WAV, OGG or M4A file.'),
      );
    } finally {
      setChecking(false);
      if (fileInput.current) {
        fileInput.current.value = '';
      }
    }
  };

  const upload = async () => {
    if (!picked) {
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const data = toBase64(new Uint8Array(await picked.file.arrayBuffer()));
      const res = await openmrsFetch<BillSoundInfo>(BILL_SOUND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { name: picked.file.name, data },
      });
      setPicked(null);
      await mutate({ data: res.data }, { revalidate: false });
      setBillSoundVersion(res.data?.version);
      showSnackbar({
        kind: 'success',
        title: t('billSoundSaved', 'New bill sound changed'),
        subtitle: t('billSoundSavedHint', 'Staff hear "{{name}}" for new bills from now on (open pages within a minute).', {
          name: res.data?.name ?? picked.file.name,
          ...raw,
        }),
        timeoutInMs: 8000,
      });
    } catch (e) {
      setProblem(problemOf(e, t('billSoundUploadFailed', 'The sound could not be saved. Try again.')));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await openmrsFetch<BillSoundInfo>(BILL_SOUND_URL, { method: 'DELETE' });
      await mutate({ data: res.data }, { revalidate: false });
      setBillSoundVersion(null);
      showSnackbar({
        kind: 'success',
        title: t('billSoundResetDone', 'Back to the built-in chime'),
        subtitle: t('billSoundResetHint', 'Staff hear the built-in chime for new bills again.'),
        timeoutInMs: 8000,
      });
    } catch (e) {
      setProblem(problemOf(e, t('billSoundResetFailed', 'Could not go back to the built-in chime. Try again.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.page} data-testid="bill-sound-settings">
      <h3 className={styles.title}>{t('billSoundPageTitle', 'New bill sound')}</h3>
      <p className={styles.intro}>
        {t(
          'billSoundPageIntro',
          'Everyone who handles bills, at every PHC, hears this sound when a new bill is made (lab, drugs, fees, any service). Each person can still turn it off with the bell in the top bar.',
        )}
      </p>

      {isLoading ? (
        <InlineLoading description={t('loading', 'Loading')} />
      ) : error || !info ? (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title={t('billSoundLoadFailed', 'Could not load the sound settings')}
          subtitle={problemOf(error, t('billSoundLoadFailedHint', 'Reload the page and try again.'))}
        />
      ) : (
        <>
          <Tile className={styles.current} data-testid="bill-sound-current" data-custom={info.custom ? 'true' : 'false'}>
            <div>
              <div className={styles.label}>{t('billSoundNow', 'Sound now')}</div>
              <div className={styles.value}>
                {info.custom ? info.name : t('billSoundBuiltIn', 'Built-in chime')}
                {info.custom && info.size ? <span className={styles.muted}> · {kb(info.size)}</span> : null}
              </div>
              {info.custom && (info.uploadedBy || info.uploadedAt) ? (
                <div className={styles.muted}>
                  {t('billSoundUploadedBy', 'Uploaded by {{who}} on {{when}}', {
                    who: info.uploadedBy ?? '?',
                    when: info.uploadedAt ? new Date(info.uploadedAt).toLocaleString() : '?',
                    ...raw,
                  })}
                </div>
              ) : null}
            </div>
            <Button
              kind="secondary"
              size="sm"
              renderIcon={PlayFilledAlt}
              onClick={playCurrent}
              data-testid="bill-sound-play">
              {t('billSoundPlay', 'Play')}
            </Button>
          </Tile>

          {info.canChange ? (
            <section className={styles.change}>
              <h4 className={styles.subtitle}>{t('billSoundUseOwn', 'Use your own sound')}</h4>
              <p className={styles.muted}>
                {t(
                  'billSoundRules',
                  'MP3, WAV, OGG or M4A, up to {{max}} and {{seconds}} seconds. A short sound of 1 to 3 seconds works best.',
                  { max: kb(maxBytes), seconds: MAX_SECONDS, ...raw },
                )}
              </p>
              <input
                ref={fileInput}
                type="file"
                accept=".mp3,.wav,.ogg,.m4a,audio/mpeg,audio/wav,audio/ogg,audio/mp4"
                className={styles.hiddenInput}
                data-testid="bill-sound-file"
                onChange={(e) => onPick(e.target.files?.[0])}
              />
              <div className={styles.row}>
                <Button
                  kind="tertiary"
                  size="md"
                  renderIcon={Upload}
                  disabled={busy || checking}
                  onClick={() => fileInput.current?.click()}
                  data-testid="bill-sound-choose">
                  {t('billSoundChoose', 'Choose sound file')}
                </Button>
                {checking ? <InlineLoading description={t('billSoundChecking', 'Checking the sound…')} /> : null}
              </div>

              {picked ? (
                <div className={styles.picked} data-testid="bill-sound-picked">
                  <span>
                    {picked.file.name} · {kb(picked.file.size)} ·{' '}
                    {t('billSoundSeconds', '{{seconds}} s', { seconds: picked.buffer.duration.toFixed(1) })}
                  </span>
                  <Button
                    kind="ghost"
                    size="sm"
                    renderIcon={PlayFilledAlt}
                    onClick={() => playSoundBuffer(picked.buffer)}
                    data-testid="bill-sound-play-picked">
                    {t('billSoundPlayPicked', 'Play it')}
                  </Button>
                </div>
              ) : null}

              {problem ? (
                <InlineNotification
                  kind="error"
                  lowContrast
                  hideCloseButton
                  title={problem}
                  className={styles.problem}
                  data-testid="bill-sound-problem"
                />
              ) : null}

              <div className={styles.row}>
                <Button
                  kind="primary"
                  disabled={!picked || busy}
                  onClick={upload}
                  data-testid="bill-sound-upload">
                  {busy && picked ? (
                    <InlineLoading description={t('billSoundSaving', 'Saving…')} />
                  ) : (
                    t('billSoundUseForEveryone', 'Use this sound for everyone')
                  )}
                </Button>
                {info.custom ? (
                  <Button kind="ghost" renderIcon={Reset} disabled={busy} onClick={reset} data-testid="bill-sound-reset">
                    {t('billSoundReset', 'Go back to the built-in chime')}
                  </Button>
                ) : null}
              </div>
            </section>
          ) : (
            <InlineNotification
              kind="info"
              lowContrast
              hideCloseButton
              title={t('billSoundAdminOnly', 'Only the system admin can change this sound.')}
              data-testid="bill-sound-admin-only"
            />
          )}
        </>
      )}
    </div>
  );
};

export default BillSoundSettings;
