/**
 * The activity log (`/activity`) and the links that lead to it, through the
 * real router.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import type { ActivityEntry } from '@/api/activity';
import { renderRoute } from '@/test/renderRoute';
import { db, server, setupMockServer } from '@/test/msw/server';

setupMockServer();

const saved = vi.hoisted(() => [] as { size: number; name: string }[]);
vi.mock('@/lib/tableExport', async (original) => ({
  ...(await original<typeof import('@/lib/tableExport')>()),
  downloadBlob: (blob: Blob, name: string) => { saved.push({ size: blob.size, name }); },
}));

const base: ActivityEntry = {
  id: 8, time: '2026-12-30T06:33:26Z', actor: 'user', user_id: 1, user_name: 'admin', credential: 'session',
  client_ip: '192.0.2.10', action: 'monitor.update', object_kind: 'monitor', object_id: '1', object_name: 'Driveway',
  result: 'success', status: 200, changes: [], details: {}, server_id: null,
};
const ENTRIES: ActivityEntry[] = [
  { ...base, id: 16, user_id: 2, user_name: 'sam', client_ip: '192.0.2.77', action: 'monitor.delete', result: 'denied', status: 403 },
  { ...base, id: 12, user_id: 2, user_name: 'sam', client_ip: '192.0.2.77', action: 'auth.login', object_kind: 'user', object_id: '2', object_name: 'sam', credential: 'password', result: 'failed', status: 401 },
  {
    ...base,
    changes: [
      { field: 'path', old: 'rtsp://***@192.0.2.20:554/***', new: 'rtsp://***@192.0.2.21:554/***', masked: true },
      { field: 'max_fps', old: null, new: '10.000', masked: false },
      { field: 'onvif_password', old: null, new: null, masked: true },
    ],
  },
];

let asked: URLSearchParams[];

/** A zm-api with an audit log. The probe for the menu is not an ask. */
function withLog(items = ENTRIES, over: object = {}) {
  server.use(http.get('/api/v3/audit', ({ request }) => {
    const q = new URL(request.url).searchParams;
    if (q.get('page_size') !== '1') asked.push(q);
    return HttpResponse.json({ items, total: items.length, per_page: 50, current_page: 1, last_page: 1, ...over });
  }));
}

beforeEach(() => { asked = []; saved.length = 0; });

const entries = async () => within(await screen.findByRole('list', { name: 'Activity' })).getAllByRole('listitem');
const nav = () => screen.findByRole('navigation', { name: 'Main' });

describe('activity log: the list', () => {
  it('has one line for each entry, in words', async () => {
    withLog();
    renderRoute('/activity');
    const lines = await entries();
    expect(lines).toHaveLength(3);
    expect(lines[0]).toHaveTextContent(/2026.*sam tried to delete monitor Driveway.*Refused/);
    expect(lines[1]).toHaveTextContent(/Someone tried to sign in as sam.*Failed/);
    expect(lines[2]).toHaveTextContent('admin changed 3 settings of Driveway');
    expect(lines[2]).not.toHaveTextContent(/Refused|Failed/);
    // Without this, English on a right to left page swaps who and what.
    expect(within(lines[0]).getByText('sam').closest('[dir]')).toHaveAttribute('dir', 'auto');
    expect(asked.map(String)).toEqual(['page_size=50']);
    expect(screen.getByText('3 entries')).toBeInTheDocument();
  });

  it('opens an entry to its old and new values, with the keyboard', async () => {
    withLog();
    const user = userEvent.setup();
    renderRoute('/activity');
    const row = (await entries())[2];
    const toggle = within(row).getByRole('button', { name: /admin changed 3 settings/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    const rows = within(within(row).getByRole('table', { name: 'Changed fields' })).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual([
      'FieldBeforeAfter',
      'addresspathrtsp://***@192.0.2.20:554/***rtsp://***@192.0.2.21:554/***',
      'frame rate limitmax_fpsnone10.000',
      'ONVIF passwordonvif_passwordChanged, value not shown',
    ]);
    expect(within(row).getByText(/\*\*\* stands for/)).toBeInTheDocument();
    expect(within(row).getByText('192.0.2.10')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(within(row).queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows only the new values of something that was added', async () => {
    withLog([{ ...base, action: 'group.create', object_kind: 'group', object_name: 'Outdoors', changes: [{ field: 'name', old: null, new: 'Outdoors', masked: false }] }]);
    renderRoute('/activity');
    const [row] = await entries();
    await userEvent.click(within(row).getByRole('button', { name: /admin added group Outdoors/ }));
    expect(within(row).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Field', 'Value']);
  });

  it('pages through older entries', async () => {
    withLog(ENTRIES, { total: 120, last_page: 3 });
    const { router } = renderRoute('/activity?result=denied');
    await entries();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ result: 'denied', page: 2 }));
    await waitFor(() => expect(String(asked.at(-1))).toBe('page=2&page_size=50&result=denied'));
  });
});

describe('activity log: filters', () => {
  it('takes them from the address bar, and lets go of them one at a time', async () => {
    withLog();
    const { router } = renderRoute('/activity?user=sam&action=monitor.delete&object_kind=monitor&object_id=1&client_ip=192.0.2.77&from=2026-12-30T00:00');
    await entries();
    const q = asked[0];
    expect([q.get('user'), q.get('action'), q.get('object_kind'), q.get('object_id'), q.get('client_ip')])
      .toEqual(['sam', 'monitor.delete', 'monitor', '1', '192.0.2.77']);
    expect(q.get('start_time')).toMatch(/Z$/);

    const active = within(screen.getByRole('list', { name: 'Active filters' }));
    expect(active.getAllByRole('button')).toHaveLength(5);
    await userEvent.click(active.getByRole('button', { name: 'Remove filter: Monitor Driveway' }));
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty('object_id'));
    expect(router.state.location.search).not.toHaveProperty('object_kind');
    expect(router.state.location.search).toHaveProperty('user', 'sam');
  });

  it('shows only what was refused, or only what failed', async () => {
    withLog();
    const { router } = renderRoute('/activity?user=sam&page=4');
    await entries();
    await userEvent.click(screen.getByRole('button', { name: 'Refused' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ user: 'sam', result: 'denied' }));
    expect(screen.getByRole('button', { name: 'Refused' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ user: 'sam' }));
  });

  it('puts what the filter panel holds in the address bar', async () => {
    withLog();
    const user = userEvent.setup();
    const { router } = renderRoute('/activity');
    await entries();
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.type(await screen.findByRole('combobox', { name: 'Person' }), ' sam ');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Action' }), 'Events exported');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Object' }), 'Monitor');
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Which one' }), 'Front Door');
    await user.type(screen.getByRole('textbox', { name: 'IP address' }), '192.0.2.77');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(router.state.location.search).toEqual({
      user: 'sam', action: 'event.export', object_kind: 'monitor', object_id: 1, client_ip: '192.0.2.77',
    }));
    // The panel closes and the results have the focus.
    expect(screen.queryByRole('button', { name: 'Apply filters' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Entries' })).toHaveFocus();
  });

  it('keeps an action it has no word for', async () => {
    withLog();
    renderRoute('/activity?action=widget.polish');
    expect(await screen.findByRole('button', { name: 'Remove filter: widget.polish' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(await screen.findByRole('combobox', { name: 'Action' })).toHaveValue('widget.polish');
  });

  it('narrows to the person, object or address of an entry', async () => {
    withLog();
    const { router } = renderRoute('/activity');
    const [row] = await entries();
    await userEvent.click(within(row).getByRole('button', { name: /sam tried/ }));
    expect(within(row).getByRole('link', { name: 'Show only this: sam' })).toHaveAttribute('href', '/activity?user=sam');
    expect(within(row).getByRole('link', { name: 'Show only this: 192.0.2.77' })).toHaveAttribute('href', '/activity?client_ip=192.0.2.77');
    await userEvent.click(within(row).getByRole('link', { name: 'Show only this: Driveway' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ object_kind: 'monitor', object_id: 1 }));
  });
});

describe('activity log: download', () => {
  it('saves a CSV of the filters that are set', async () => {
    withLog();
    let query = '';
    server.use(http.get('/api/v3/audit/export', ({ request }) => {
      query = new URL(request.url).search;
      return new HttpResponse('id\r\n16\r\n', { headers: { 'Content-Disposition': 'attachment; filename="audit-2026-12-30.csv"' } });
    }));
    renderRoute('/activity?user=sam&result=denied&page=2');
    await entries();
    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    await waitFor(() => expect(saved).toEqual([{ size: 8, name: 'audit-2026-12-30.csv' }]));
    expect(query).toBe('?user=sam&result=denied');
  });

  it('says so when it fails', async () => {
    withLog();
    server.use(http.get('/api/v3/audit/export', () => HttpResponse.json({ error_message: 'bad filter' }, { status: 400 })));
    renderRoute('/activity');
    await entries();
    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The download failed. bad filter');
  });
});

describe('activity log: states', () => {
  it('says when nothing matches, and offers the way back', async () => {
    withLog([]);
    const { router } = renderRoute('/activity?user=nobody');
    expect(await screen.findByText('No entries match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove all filters' }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(await screen.findByText('Nothing is recorded yet.')).toBeInTheDocument();
  });

  it('leads back from a page past the end', async () => {
    withLog([], { total: 3, last_page: 1 });
    const { router } = renderRoute('/activity?page=9');
    await userEvent.click(await screen.findByRole('button', { name: 'Go to the first page' }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('says when the server keeps no log', async () => {
    renderRoute('/activity');
    expect(await screen.findByRole('heading', { name: 'No activity log on this server' })).toBeInTheDocument();
    expect(within(await nav()).queryByRole('link', { name: 'Activity' })).not.toBeInTheDocument();
  });

  it('offers a retry when the server fails', async () => {
    server.use(http.get('/api/v3/audit', () => HttpResponse.json({ error_message: 'x' }, { status: 500 })));
    renderRoute('/activity');
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('tells someone without the right, and asks the server nothing', async () => {
    let requests = 0;
    server.use(http.get('/api/v3/audit', () => { requests += 1; return HttpResponse.json({}, { status: 403 }); }));
    renderRoute('/activity', { perms: { system: 'View' } });
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument();
    expect(within(await nav()).queryByRole('link', { name: 'Activity' })).not.toBeInTheDocument();
    expect(requests).toBe(0);
  });
});

describe('activity log: ways in', () => {
  it('is in the menu for an administrator', async () => {
    withLog();
    renderRoute('/activity');
    expect(await within(await nav()).findByRole('link', { name: 'Activity' })).toHaveAttribute('href', '/activity');
  });

  it('is on a monitor\'s page', async () => {
    withLog();
    renderRoute('/monitors/1');
    expect(await screen.findByRole('link', { name: 'Who changed this monitor' }))
      .toHaveAttribute('href', '/activity?object_kind=monitor&object_id=1');
  });

  it('is on a user\'s own form', async () => {
    withLog();
    renderRoute('/settings/users');
    const name = db.users[0].username;
    await userEvent.click(await screen.findByRole('button', { name: `Edit ${name}` }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByRole('link', { name: 'What this user did' })).toHaveAttribute('href', `/activity?user=${name}`);
    expect(dialog.getByRole('link', { name: 'Who changed this user' }))
      .toHaveAttribute('href', `/activity?object_kind=user&object_id=${db.users[0].id}`);
  });

  it('is on neither without an audit log', async () => {
    renderRoute('/monitors/1');
    await screen.findAllByText('Analysing');
    expect(screen.queryByRole('link', { name: 'Who changed this monitor' })).not.toBeInTheDocument();
  });
});
