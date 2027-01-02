import { describe, expect, it } from 'vitest';
import i18next from '@/i18n';
import { NoZmNextError } from '@/api/redactions';
import { ApiClientError } from '@/api/client';
import { clock, jobFailure, requestError } from './redactText';

const t = i18next.t.bind(i18next);
const error = (status: number, message: string) => new ApiClientError(message, status);

describe('requestError', () => {
  it.each([
    ['not installed', new NoZmNextError('a redacted copy needs zm-next with zm-redact installed on this server'), 'zm-next isn\'t installed on this server'],
    ['still recording', error(409, 'the event is still being recorded'), 'still being recorded'],
    ['too many jobs', error(409, 'you have 4 jobs waiting; wait for one to finish'), 'too many videos waiting'],
    ['expired pictures', error(404, 'FILE not found'), 'expired or were deleted'],
    ['a number the preview lacks', error(400, 'the preview has no number 9'), 'the preview has no number 9'],
    ['not allowed', error(403, 'x'), 'You do not have permission to do this.'],
    ['no network', error(0, 'x'), 'Cannot reach the server.'],
    ['another 503', error(503, 'the database schema is behind'), 'the database schema is behind'],
  ])('says it in plain words: %s', (_name, err, words) => {
    expect(requestError(t, err)).toContain(words);
  });
});

describe('jobFailure', () => {
  it.each([
    ['nothing to cover was found in the recording, so there is no copy', 'Nothing to cover was found'],
    ['the recording changed since the preview; make a new preview', 'Find who is in it again'],
    ['the preview is from another version; make a new preview', 'Find who is in it again'],
    ['a player turns this recording before it shows it, which can\'t be redacted yet', 'turned on its side'],
    ['no object detection model is set', 'detection model'],
    ['the model yolox_s.onnx can\'t be read', 'detection model'],
    ['detect_onnx looked at none of the pictures; check its model', 'detection model'],
  ])('puts "%s" in plain words', (raw, words) => {
    const { text, raw: shown } = jobFailure(t, raw);
    expect(text).toContain(words);
    expect(shown).toBeNull();
  });

  it('gives the server\'s words when it has none of its own', () => {
    expect(jobFailure(t, 'av_read_frame: Input/output error')).toEqual({
      text: 'Something went wrong on the server.', raw: 'av_read_frame: Input/output error',
    });
    expect(jobFailure(t, null)).toEqual({ text: 'Something went wrong on the server.', raw: null });
  });
});

describe('clock', () => {
  it('counts minutes and seconds from the start', () => {
    expect([0, 0.9, 61.638, 3700].map(clock)).toEqual(['0:00', '0:00', '1:01', '61:40']);
  });
});
