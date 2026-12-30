import { describe, expect, it } from 'vitest';
import i18next from '@/i18n';
import type { ActivityEntry } from '@/api/activity';
import { describeEntry, detailLines, showValue } from './activityText';

const t = i18next.t.bind(i18next);

/** Entries as a real zm-api wrote them; names and addresses are made up. */
function entry(over: Partial<ActivityEntry> = {}): ActivityEntry {
  return {
    id: 1, time: '2026-12-30T06:33:26Z', actor: 'user', user_id: 1, user_name: 'admin',
    credential: 'session', client_ip: '192.0.2.10', action: 'monitor.update', object_kind: 'monitor',
    object_id: '1', object_name: 'Driveway', result: 'success', status: 200, changes: [], details: {},
    server_id: null, ...over,
  };
}
const change = (field: string, old: unknown = 'a', now: unknown = 'b') => ({ field, old, new: now, masked: false });
const line = (over: Partial<ActivityEntry>) => describeEntry(t, entry(over)).map((p) => p.text).join('');

describe('describeEntry: changes', () => {
  it('names what changed', () => {
    expect(line({ changes: [change('path')] })).toBe('admin changed the address of Driveway');
    expect(line({ changes: [change('path'), change('name')] })).toBe('admin changed the address and name of Driveway');
    expect(line({ action: 'user.update', object_kind: 'user', object_id: '3', object_name: 'sam', changes: [change('system')] }))
      .toBe('admin changed the System permission of user sam');
  });

  it('counts them when there are many', () => {
    expect(line({ changes: ['capturing', 'recording', 'width', 'height'].map((f) => change(f)) }))
      .toBe('admin changed 4 settings of Driveway');
  });

  it('shows a field it has no word for as it is', () => {
    expect(line({ changes: [change('brand_new')] })).toBe('admin changed the brand_new of Driveway');
  });

  it('tells saving without a change from a change it could not read', () => {
    expect(line({})).toBe('admin saved Driveway and changed nothing');
    expect(line({ details: { changes_unknown: true } })).toBe('admin changed Driveway');
  });

  it('adds and deletes with the kind of object', () => {
    expect(line({ action: 'monitor.create' })).toBe('admin added monitor Driveway');
    expect(line({ action: 'group.delete', object_kind: 'group', object_name: 'Outdoors' })).toBe('admin deleted group Outdoors');
    expect(line({ action: 'event.delete', object_kind: 'event', object_id: '101', object_name: 'Event-101' })).toBe('admin deleted event 101');
    expect(line({ action: 'media_job.delete', object_kind: 'media_job', object_id: '7', object_name: null })).toBe('admin deleted media job 7');
  });
});

describe('describeEntry: refused and failed', () => {
  it('never says that it happened', () => {
    expect(line({ user_name: 'sam', action: 'monitor.delete', result: 'denied', status: 403 })).toBe('sam tried to delete monitor Driveway');
    expect(line({ result: 'failed' })).toBe('admin tried to change Driveway');
    expect(line({ result: 'unknown', action: 'event.export', object_kind: 'event', object_id: null, object_name: null }))
      .toBe('admin tried to export events');
  });

  it('has words for an object that was never made', () => {
    expect(line({ action: 'monitor.create', object_id: null, object_name: null, result: 'denied' })).toBe('admin tried to add a monitor');
  });

  it('does not say who signed in when nobody did', () => {
    const login = { action: 'auth.login', object_kind: 'user', object_id: '4', object_name: 'sam', user_name: 'sam' };
    expect(line(login)).toBe('sam signed in');
    expect(line({ ...login, result: 'failed' })).toBe('Someone tried to sign in as sam');
    expect(line({ ...login, actor: 'unknown', user_name: null, object_id: null, object_name: null, result: 'failed', details: { no_such_user: true } }))
      .toBe('Someone tried to sign in with a name no account has');
  });

  it('counts a change on some of the servers as done', () => {
    expect(line({ action: 'system.restart', object_kind: 'system', object_id: null, object_name: null, result: 'partial' }))
      .toBe('admin restarted ZoneMinder');
  });
});

describe('describeEntry: other actions', () => {
  it.each<[string, Partial<ActivityEntry>, string]>([
    ['export', { action: 'event.export', object_kind: 'event', object_id: null, object_name: null, details: { event_ids: [101, 102] } }, 'admin exported 2 events'],
    ['link', { action: 'event.create_link', object_kind: 'event', object_id: '101', object_name: 'Event-101' }, 'admin made a share link to event 101'],
    ['redacted copy', { action: 'event.redact', object_kind: 'event', object_id: '101', object_name: 'Event-101' }, 'admin asked for a redacted copy of event 101'],
    ['redacted copy, refused', { action: 'event.redact', object_kind: 'event', object_id: '101', object_name: 'Event-101', result: 'denied' }, 'admin tried to get a redacted copy of event 101'],
    ['redacted copy, opened', { action: 'event.download_redacted', object_kind: 'event', object_id: '101', object_name: 'Event-101' }, 'admin watched or downloaded a redacted copy of event 101'],
    ['redacted copy, deleted', { action: 'event.delete_redacted', object_kind: 'event', object_id: '101', object_name: 'Event-101' }, 'admin cancelled or deleted a redacted copy of event 101'],
    ['vision model, tested', { action: 'vision_provider.test', object_kind: 'vision_provider', object_id: null, object_name: null }, 'admin tested the vision model'],
    ['vision model, test refused', { action: 'vision_provider.test', object_kind: 'vision_provider', object_id: null, object_name: null, result: 'denied' }, 'admin tried to test the vision model'],
    ['camera', { action: 'ptz.zoom' }, 'admin used the camera controls of Driveway'],
    ['daemon', { actor: 'service', user_id: null, user_name: 'zmdc', action: 'daemon.restart', object_kind: 'daemon', object_id: 'zmstats.pl', object_name: null }, 'ZoneMinder (zmdc) restarted zmstats.pl'],
    ['retention', { actor: 'service', user_id: null, user_name: 'retention', action: 'event.expire', object_kind: 'event', object_id: null, object_name: null, details: { events: 1 } }, 'ZoneMinder (retention) removed 1 old event'],
    ['log', { action: 'log.clear', object_kind: 'log', object_id: null, object_name: null }, 'admin cleared the log'],
    ['deleted user', { user_name: null, action: 'auth.logout' }, 'user 1 signed out'],
  ])('%s', (_name, over, expected) => { expect(line(over)).toBe(expected); });

  it('shows an action it does not know as it is', () => {
    expect(line({ action: 'widget.polish', object_kind: 'widget', object_id: '9', object_name: null })).toBe('admin: widget.polish, widget 9');
    expect(line({ action: 'other', object_kind: 'route', object_id: null, object_name: null })).toBe('admin: other');
  });

  it('marks the names, so the page can set them apart', () => {
    expect(describeEntry(t, entry({ action: 'monitor.delete' }))).toEqual([
      { name: true, text: 'admin' }, { name: false, text: ' deleted ' }, { name: true, text: 'monitor Driveway' },
    ]);
  });

  it('keeps a name that looks like a placeholder', () => {
    expect(line({ user_name: '{{object}}', action: 'monitor.delete', object_name: '<b>&' })).toBe('{{object}} deleted monitor <b>&');
  });
});

describe('detailLines', () => {
  const lines = (details: Record<string, unknown>) => detailLines(t, details, (v) => `<${String(v)}>`);

  it('puts the server\'s extra detail in words, and keeps what it does not know', () => {
    expect(lines({ command: 'move/left', event_ids: [101, 102], link_expires: '2027-01-29T06:34:16Z', deleted: 20, zap: { a: 1 } })).toEqual([
      ['Command', 'move/left'], ['Events', '101, 102'], ['Link works until', '<2027-01-29T06:34:16Z>'],
      ['Rows deleted', '20'], ['zap', '{"a":1}'],
    ]);
  });

  it('leaves out what the line already says', () => {
    expect(lines({ no_such_user: true, changes_unknown: true })).toEqual([]);
  });
});

describe('showValue', () => {
  it('shows any value as text', () => {
    expect([null, '', 0, false, 'x', ['a']].map((v) => showValue(t, v))).toEqual(['none', 'empty', '0', 'false', 'x', '["a"]']);
  });
});
