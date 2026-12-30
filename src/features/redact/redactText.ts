import type { TFunction } from 'i18next';
import { ApiClientError, apiErrorMessage } from '@/api/client';
import { NoZmNextError, type Cover, type CoverStyle } from '@/api/redactions';

/** Everything zm-api can cover, in the order the form asks. */
export const COVERS: readonly Cover[] = ['people', 'faces', 'plates', 'vehicles'];

export function coverLabel(t: TFunction, cover: Cover): string {
  switch (cover) {
    case 'people': return t('People');
    case 'faces': return t('Faces');
    case 'plates': return t('Number plates');
    case 'vehicles': return t('Vehicles');
    default: return cover;
  }
}

export function styleLabel(t: TFunction, style: CoverStyle): string {
  return style === 'pixelate' ? t('Large blocks') : t('Solid black');
}

export function kindLabel(t: TFunction, kind: string): string {
  switch (kind) {
    case 'person': return t('Person');
    case 'vehicle': return t('Vehicle');
    case 'cycle': return t('Bicycle or motorbike');
    default: return kind;
  }
}

export function stageLabel(t: TFunction, stage: string | undefined): string {
  switch (stage) {
    case 'scan': return t('Looking at the whole recording');
    case 'preview': return t('Taking the pictures');
    case 'mask': return t('Covering');
    case 'write': return t('Saving');
    case 'verify': return t('Checking the copy');
    default: return t('Getting ready');
  }
}

/** A place in the recording, as minutes and seconds. */
export function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Why the server would not take a preview or a copy. */
export function requestError(t: TFunction, error: unknown): string {
  if (error instanceof NoZmNextError) {
    return t('Redacted copies need zm-next, and zm-next isn\'t installed on this server. An administrator can install it.');
  }
  if (error instanceof ApiClientError) {
    if (error.status === 409 && /still being recorded/.test(error.message)) return stillRecording(t);
    if (error.status === 409 && /jobs waiting/.test(error.message)) {
      return t('You have too many videos waiting. Try again when one of them is finished.');
    }
    if (error.isNotFound) return t('The event or its pictures have expired or were deleted. Find who is in it again.');
  }
  return apiErrorMessage(error);
}

export function stillRecording(t: TFunction): string {
  return t('This event is still being recorded. You can make a copy when it has ended.');
}

/** Why a job failed. `raw` is the server's own text when there are no better words for it. */
export function jobFailure(t: TFunction, error: string | null | undefined): { text: string; raw: string | null } {
  const plain = (text: string) => ({ text, raw: null });
  const why = error ?? '';
  if (/nothing to cover was found/.test(why)) {
    return plain(t('Nothing to cover was found in the recording, so there is no copy. The software may have missed someone.'));
  }
  if (/make a new preview|changed since/.test(why)) {
    return plain(t('The pictures no longer fit the recording. Find who is in it again.'));
  }
  if (/turns this recording/.test(why)) {
    return plain(t('This recording is stored turned on its side. The server can\'t cover those yet.'));
  }
  if (/\bmodel\b/.test(why)) {
    return plain(t('The server\'s detection model is missing or doesn\'t work. An administrator can check it.'));
  }
  if (/read to its end|can be decoded|no decoder|has no video/.test(why)) {
    return plain(t('Part of the recording is damaged and can\'t be read, so there is no copy.'));
  }
  return { text: t('Something went wrong on the server.'), raw: error || null };
}
