import type { TFunction } from 'i18next';
import type { ActivityEntry } from '@/api/activity';

/**
 * An audit entry in plain words.
 *
 * Every sentence comes in two forms: it happened, or someone tried. A refused
 * or failed entry must never read as if it was done. An action or a field
 * with no words here shows as zm-api spells it, so a newer server still reads.
 */

/** A piece of a sentence. Names are set apart: they are not in the page's language. */
export interface Part {
  name: boolean;
  text: string;
}

// Stand-ins for the names while the sentence is put together, so a name can
// hold anything. Private use characters, which no sentence has.
const WHO = '\uE000';
const OBJECT = '\uE001';

/** The raw name in words of a sort: `media_job` as `media job`. */
const spaced = (name: string) => name.replace(/_/g, ' ');

/** The kind of object, for a filter or a label. */
export function kindLabel(t: TFunction, kind: string): string {
  switch (kind) {
    case 'monitor': return t('Monitor');
    case 'user': return t('User');
    case 'event': return t('Event');
    case 'zone': return t('Zone');
    case 'group': return t('Group');
    case 'role': return t('Role');
    case 'filter': return t('Filter');
    case 'setting': return t('Setting');
    case 'storage': return t('Storage');
    case 'server': return t('Server');
    case 'state': return t('Run State');
    case 'tag': return t('Tag');
    case 'report': return t('Report');
    case 'daemon': return t('Daemon');
    default: return spaced(kind);
  }
}

/** Kinds worth a filter of their own; an entry leads to any other. */
export const FILTER_KINDS = [
  'monitor', 'user', 'event', 'zone', 'group', 'role', 'filter', 'setting', 'storage', 'server', 'state', 'tag', 'report', 'daemon',
] as const;

/** The object inside a sentence, by the name it had at the time. */
function objectText(t: TFunction, { action, object_kind: kind, object_id: id, object_name }: ActivityEntry): string {
  if (kind === 'system') return 'ZoneMinder';
  // A monitor's name says enough, except where the monitor itself comes or goes.
  if (kind === 'monitor' && object_name && !/\.(create|delete)$/.test(action)) return object_name;
  const name = object_name || id;
  if (!name) {
    // Something that was refused before it had a name.
    switch (kind) {
      case 'monitor': return t('a monitor');
      case 'user': return t('a user');
      case 'zone': return t('a zone');
      case 'group': return t('a group');
      case 'filter': return t('a filter');
      case 'state': return t('a run state');
      default: return spaced(kind);
    }
  }
  switch (kind) {
    case 'monitor': return t('monitor {{name}}', { name });
    case 'user': return t('user {{name}}', { name });
    // Most events are named after their number.
    case 'event': return t('event {{name}}', { name: id ?? name });
    case 'zone': return t('zone {{name}}', { name });
    case 'group': return t('group {{name}}', { name });
    case 'role': return t('role {{name}}', { name });
    case 'filter': return t('filter {{name}}', { name });
    case 'setting': return t('setting {{name}}', { name });
    case 'storage': return t('storage {{name}}', { name });
    case 'server': return t('server {{name}}', { name });
    case 'state': return t('run state {{name}}', { name });
    case 'tag': return t('tag {{name}}', { name });
    case 'report': return t('report {{name}}', { name });
    case 'daemon': return name;
    default: return `${spaced(kind)} ${name}`;
  }
}

/** A changed field, in words that fit "changed the …". */
export function fieldLabel(t: TFunction, kind: string, field: string): string {
  if (field === 'path') {
    if (kind === 'monitor' || kind === 'monitor_preset') return t('address');
    return kind === 'storage' ? t('folder') : field;
  }
  switch (field) {
    case 'name': return t('name');
    case 'username': return t('user name');
    case 'password': case 'pass': return t('password');
    case 'user': return t('camera user name');
    case 'email': return t('email address');
    case 'phone': return t('phone number');
    case 'enabled': return t('on or off state');
    case 'api_enabled': return t('API access');
    case 'role_id': return t('role');
    case 'language': return t('language');
    case 'home_view': return t('home view');
    case 'notes': return t('notes');
    case 'type': return t('type');
    case 'value': return t('value');
    case 'second_path': return t('second address');
    case 'host': case 'hostname': return t('host');
    case 'port': return t('port');
    case 'capturing': return t('capturing mode');
    case 'analysing': return t('analysing mode');
    case 'recording': return t('recording mode');
    case 'decoding': return t('decoding mode');
    case 'width': return t('width');
    case 'height': return t('height');
    case 'max_fps': case 'analysis_fps_limit': return t('frame rate limit');
    case 'alarm_max_fps': return t('frame rate limit during an alarm');
    case 'onvif_username': return t('ONVIF user name');
    case 'onvif_password': return t('ONVIF password');
    case 'onvif_url': return t('ONVIF address');
    case 'server_id': return t('server');
    case 'storage_id': return t('storage');
    case 'archived': return t('archived state');
    case 'coords': return t('shape');
    case 'schedule': return t('schedule');
    case 'definition': return t('definition');
    case 'permission': return t('permission');
    case 'stream': return t('Stream permission');
    case 'events': return t('Events permission');
    case 'control': return t('Control permission');
    case 'monitors': return t('Monitors permission');
    case 'groups': return t('Groups permission');
    case 'devices': return t('Devices permission');
    case 'snapshots': return t('Snapshots permission');
    case 'system': return t('System permission');
    default: return field;
  }
}

/** More fields than this are counted, so the entry stays one line. */
const NAMED_FIELDS = 2;

function fieldList(t: TFunction, [first, second]: string[]): string {
  return second === undefined ? first : t('{{first}} and {{second}}', { first, second });
}

/** `[it happened, someone tried]`. */
type Sentence = readonly [string, string];

function updated(t: TFunction, entry: ActivityEntry): Sentence {
  const { object_kind: kind, changes, details } = entry;
  const n = { who: WHO, object: OBJECT };
  const tried = t('{{who}} tried to change {{object}}', n);
  if (changes.length === 0) {
    return [details.changes_unknown ? t('{{who}} changed {{object}}', n) : t('{{who}} saved {{object}} and changed nothing', n), tried];
  }
  if (changes.length > NAMED_FIELDS) {
    return [t('{{who}} changed {{count}} setting of {{object}}', { ...n, count: changes.length }), tried];
  }
  const fields = fieldList(t, changes.map((c) => fieldLabel(t, kind, c.field)));
  return [t('{{who}} changed the {{fields}} of {{object}}', { ...n, fields }), tried];
}

function sentence(t: TFunction, entry: ActivityEntry): Sentence {
  const { action, details } = entry;
  const n = { who: WHO, object: OBJECT };
  const count = (key: string) => {
    const v = details[key];
    return Array.isArray(v) ? v.length : typeof v === 'number' ? v : null;
  };
  switch (action) {
    case 'auth.login':
      return [
        t('{{who}} signed in', n),
        entry.object_name || entry.user_name
          ? t('Someone tried to sign in as {{who}}', n)
          : t('Someone tried to sign in with a name no account has'),
      ];
    case 'auth.logout': return [t('{{who}} signed out', n), t('{{who}} tried to sign out', n)];
    case 'user.change_password': return [t('{{who}} changed their own password', n), t('{{who}} tried to change their own password', n)];

    case 'event.archive': return [t('{{who}} archived {{object}}', n), t('{{who}} tried to archive {{object}}', n)];
    case 'event.unarchive': return [t('{{who}} took {{object}} out of the archive', n), t('{{who}} tried to take {{object}} out of the archive', n)];
    case 'event.export': {
      const events = count('event_ids');
      return [
        events === null ? t('{{who}} exported events', n) : t('{{who}} exported {{count}} event', { ...n, count: events }),
        t('{{who}} tried to export events', n),
      ];
    }
    case 'event.download': return [t('{{who}} downloaded the video of {{object}}', n), t('{{who}} tried to download the video of {{object}}', n)];
    case 'event.create_link':
    case 'monitor.create_link': return [t('{{who}} made a share link to {{object}}', n), t('{{who}} tried to make a share link to {{object}}', n)];
    case 'event.create_video': return [t('{{who}} made a video of {{object}}', n), t('{{who}} tried to make a video of {{object}}', n)];
    case 'event.delete_video': return [t('{{who}} deleted a video of {{object}}', n), t('{{who}} tried to delete a video of {{object}}', n)];
    case 'event.redact': return [t('{{who}} asked for a redacted copy of {{object}}', n), t('{{who}} tried to get a redacted copy of {{object}}', n)];
    // The server can't tell playing from saving, or a copy from a preview.
    case 'event.download_redacted': return [t('{{who}} watched or downloaded a redacted copy of {{object}}', n), t('{{who}} tried to watch or download a redacted copy of {{object}}', n)];
    case 'event.delete_redacted': return [t('{{who}} cancelled or deleted a redacted copy of {{object}}', n), t('{{who}} tried to cancel or delete a redacted copy of {{object}}', n)];
    case 'event.expire': {
      const events = count('events');
      return [
        events === null ? t('{{who}} removed old events', n) : t('{{who}} removed {{count}} old event', { ...n, count: events }),
        t('{{who}} tried to remove old events', n),
      ];
    }
    case 'event.view':
    case 'monitor.view': return [t('{{who}} watched {{object}}', n), t('{{who}} tried to watch {{object}}', n)];

    case 'monitor.alarm': return [t('{{who}} switched the alarm of {{object}}', n), t('{{who}} tried to switch the alarm of {{object}}', n)];
    case 'monitor.describe': return [t('{{who}} asked for a description of {{object}}', n), t('{{who}} tried to get a description of {{object}}', n)];

    case 'vision_provider.test': return [t('{{who}} tested the vision model', n), t('{{who}} tried to test the vision model', n)];

    case 'monitor_action.run':
    case 'daemon.start':
    case 'system.startup': return [t('{{who}} started {{object}}', n), t('{{who}} tried to start {{object}}', n)];
    case 'daemon.stop':
    case 'system.shutdown': return [t('{{who}} stopped {{object}}', n), t('{{who}} tried to stop {{object}}', n)];
    case 'daemon.restart':
    case 'system.restart': return [t('{{who}} restarted {{object}}', n), t('{{who}} tried to restart {{object}}', n)];
    case 'daemon.reload': return [t('{{who}} reloaded {{object}}', n), t('{{who}} tried to reload {{object}}', n)];
    case 'system.logrot': return [t('{{who}} started new log files', n), t('{{who}} tried to start new log files', n)];
    case 'system.privacy': return [t('{{who}} answered the privacy question', n), t('{{who}} tried to answer the privacy question', n)];
    case 'state.apply': return [t('{{who}} switched to {{object}}', n), t('{{who}} tried to switch to {{object}}', n)];
    case 'log.clear': return [t('{{who}} cleared the log', n), t('{{who}} tried to clear the log', n)];
    case 'cron_job.write_crontab': return [t('{{who}} put the scheduled tasks to work', n), t('{{who}} tried to put the scheduled tasks to work', n)];
    case 'menu_item.reset': return [t('{{who}} reset the menu', n), t('{{who}} tried to reset the menu', n)];

    case 'audit_log.export': return [t('{{who}} downloaded the activity log', n), t('{{who}} tried to download the activity log', n)];
    case 'audit_log.expire': return [t('{{who}} removed old entries from the activity log', n), t('{{who}} tried to remove old entries from the activity log', n)];
  }
  if (action.startsWith('ptz.')) {
    return [t('{{who}} used the camera controls of {{object}}', n), t('{{who}} tried to use the camera controls of {{object}}', n)];
  }
  // `kind.verb`, for any kind of object.
  if (action === `${entry.object_kind}.create`) return [t('{{who}} added {{object}}', n), t('{{who}} tried to add {{object}}', n)];
  if (action === `${entry.object_kind}.delete`) return [t('{{who}} deleted {{object}}', n), t('{{who}} tried to delete {{object}}', n)];
  if (action === `${entry.object_kind}.update`) return updated(t, entry);
  // As the server spells it. The result beside it says how it ended.
  const raw = `${WHO}: ${action}${entry.object_id || entry.object_name ? `, ${OBJECT}` : ''}`;
  return [raw, raw];
}

/** The person or the service, by the name at the time. */
export function whoText(t: TFunction, entry: Pick<ActivityEntry, 'actor' | 'user_name' | 'user_id'>): string {
  if (entry.actor === 'service') return `ZoneMinder (${entry.user_name ?? '?'})`;
  if (entry.user_name) return entry.user_name;
  return entry.user_id ? t('user {{name}}', { name: entry.user_id }) : t('Someone');
}

/** The line for an entry, in pieces. */
export function describeEntry(t: TFunction, entry: ActivityEntry): Part[] {
  // `partial` did happen, on some of the servers.
  const done = entry.result === 'success' || entry.result === 'partial';
  const names: Record<string, string> = {
    [WHO]: whoText(t, entry),
    [OBJECT]: objectText(t, entry),
  };
  return sentence(t, entry)[done ? 0 : 1]
    .split(/([\uE000\uE001])/)
    .filter(Boolean)
    .map((piece) => ({ name: piece in names, text: names[piece] ?? piece }));
}

/** What the server showed for a value, as text. */
export function showValue(t: TFunction, value: unknown): string {
  if (value === null || value === undefined) return t('none');
  if (value === '') return t('empty');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** The extra facts some actions carry, as `[label, value]`. */
export function detailLines(
  t: TFunction,
  details: Record<string, unknown>,
  formatDateTime: (value: string) => string,
): [string, string][] {
  const lines: [string, string][] = [];
  for (const [key, value] of Object.entries(details)) {
    const text = showValue(t, value);
    switch (key) {
      // The line itself says these.
      case 'no_such_user': case 'changes_unknown': break;
      case 'command': lines.push([t('Command'), text]); break;
      case 'request': lines.push([t('Request'), text]); break;
      case 'name': lines.push([t('File'), text]); break;
      case 'event_ids': lines.push([t('Events'), Array.isArray(value) ? value.join(', ') : text]); break;
      case 'link_expires': lines.push([t('Link works until'), formatDateTime(text)]); break;
      case 'deleted': lines.push([t('Rows deleted'), text]); break;
      case 'removed': lines.push([t('Entries removed'), text]); break;
      case 'older_than_days': lines.push([t('Older than (days)'), text]); break;
      default: lines.push([key, text]);
    }
  }
  return lines;
}

/** How the person was known to the server. */
export function credentialLabel(t: TFunction, credential: string): string {
  switch (credential) {
    case 'password': return t('Password');
    case 'session': return t('Signed in');
    case 'link': return t('Share link');
    case 'media_token': return t('Player link');
    default: return credential;
  }
}

/** Every result in words. The page shows the ones that are not `success`. */
export function resultLabel(t: TFunction, result: string): string {
  switch (result) {
    case 'success': return t('Done');
    case 'partial': return t('Partly done');
    case 'denied': return t('Refused');
    case 'failed': return t('Failed');
    case 'unknown': return t('Not known');
    default: return result;
  }
}

/** The actions worth a filter. A name without a dot is all of that kind. */
export function actionOptions(t: TFunction): [string, string][] {
  return [
    ['auth', t('Signing in and out')],
    ['auth.login', t('Sign-ins')],
    ['user.change_password', t('Password changes')],
    ['monitor', t('Monitors')],
    ['zone', t('Zones')],
    ['ptz', t('Camera control')],
    ['event', t('Events')],
    ['event.delete', t('Events deleted')],
    ['event.export', t('Events exported')],
    ['event.download', t('Videos downloaded')],
    ['event.create_link', t('Share links to events')],
    ['event.redact', t('Redacted copies asked for')],
    ['event.download_redacted', t('Redacted copies watched or downloaded')],
    ['event.delete_redacted', t('Redacted copies cancelled or deleted')],
    ['user', t('Users')],
    ['role', t('Roles')],
    ['group', t('Groups')],
    ['filter', t('Filters')],
    ['setting', t('Settings')],
    ['storage', t('Storage')],
    ['system', t('System')],
    ['daemon', t('Daemons')],
    ['state', t('Run State')],
    ['log', t('Log')],
    ['audit_log', t('Activity log')],
  ];
}
