/** The Detection page through its route, in both skins. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute, type RenderRouteOptions } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeEvent, makeMonitor, makeZone } from '@/test/fixtures';
import { visionSettings } from '@/test/fixtures/vision';
import type { MonitorVision } from '@/api/vision';
import type { SkinId } from '@/skins/types';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/hooks/useRefreshingSnapshot', () => ({ useRefreshingSnapshot: () => null }));
const live = vi.hoisted(() => ({ boxes: { detection: [] as object[], motion: [] as object[], refused: false }, asked: [] as boolean[] }));
vi.mock('../useLiveDetections', () => ({
  useLiveDetections: (_id: number, enabled: boolean) => { live.asked.push(enabled); return live.boxes; },
}));
setupMockServer();

const SKINS: SkinId[] = ['modern', 'classic'];
const DEFAULTS = { model_path: 'yolo26n.onnx', conf_threshold: 0.35, roi_motion: true, max_fps: 0 };
const SCHEMA = {
  type: 'object',
  properties: {
    model_path: { type: 'string', title: 'Model', 'x-choices': 'models' },
    conf_threshold: { type: 'number', title: 'Minimum confidence', minimum: 0, maximum: 1 },
    roi_motion: { type: 'boolean', title: 'Only look when something moves' },
    motion_events: { type: 'boolean', title: 'Record movement too', default: false },
    max_fps: { type: 'number', minimum: 0, 'x-unit': 'fps' },
    motion: { type: 'object', title: 'Motion sensitivity', properties: { min_cells: { type: 'integer', title: 'Changed cells needed', minimum: 0, default: 0, 'x-auto': 0 } } },
    class_filter: { type: 'array', items: { type: 'integer' }, title: 'Objects to look for', 'x-choices': 'classes' },
    hw: { type: 'string', title: 'Hardware', enum: ['auto', 'cpu'], default: 'auto', 'x-advanced': true },
    input_size: { type: 'integer', title: 'Model input size', exclusiveMinimum: 0, default: 640 },
    stream_filter: { type: 'array', maxItems: 1, items: { type: 'integer', minimum: 0 }, default: [], title: 'Stream' },
    codec: { type: 'string', title: 'Video codec' },
    gpu_id: { type: 'integer', title: 'GPU', 'x-server': true },
  },
};
const RUNNING = { state: 'running', failure_reason: null, restart_count: 0 };

let stored: { settings: Record<string, unknown>; in_use: boolean; applies?: string[] };
/** False for a zm-api or zm-next without plugin schemas. */
let described: boolean;
/** Every question about zm-next, and every write. */
let calls: unknown[];
let zones: ReturnType<typeof makeZone>[];
let status: { supervised: boolean; worker: object | null; live: object | null; problems?: string[]; problem_details?: object[] } | null;
/** What `/zmnext/models` answers. The first is from a zm-api that says no licences and no default. */
let models: { models: object[]; default?: string; no_model?: object | null };
/** The same for the pipeline. */
let pipelineNoModel: object | undefined;
let events: ReturnType<typeof makeEvent>[];

/** The detector in the pipeline. */
let ownGraph: object;
let defaults: Record<string, unknown>;

const answer = () => ({ ...stored, defaults, effective: { ...defaults, ...stored.settings } });
const list = (items: unknown[]) => HttpResponse.json({ items, total: items.length, per_page: 100, current_page: 1, last_page: 1 });

beforeEach(() => {
  HTMLMediaElement.prototype.load = () => {};
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  live.boxes = { detection: [], motion: [], refused: false };
  live.asked = [];
  stored = { settings: {}, in_use: true };
  described = true;
  calls = [];
  zones = [];
  status = { supervised: true, worker: RUNNING, live: { state: 'running', streams: { 0: { state: 'streaming' } }, degraded: {} } };
  events = [];
  models = { models: [
    { name: 'yolo26n.onnx', class_names: ['person', 'bicycle', 'car'] }, { name: 'plates.onnx', class_names: ['plate'], input_size: 320 },
  ] };
  pipelineNoModel = undefined;
  ownGraph = { model_path: '/m/yolo26n.onnx', hw: 'auto', input_size: 640, conf_threshold: 0.35 };
  defaults = DEFAULTS;
  const gone = () => HttpResponse.json({ error: 'no' }, { status: 404 });
  server.use(
    http.get('/api/v3/zmnext/plugins', () => {
      calls.push('plugins');
      return described ? HttpResponse.json({ plugins: [{ kind: 'decode_detect', schema: SCHEMA }] }) : gone();
    }),
    http.get('/api/v3/zmnext/models', () => HttpResponse.json(models)),
    http.get('/api/v3/monitors/:id/pipeline', () => {
      calls.push('pipeline');
      return HttpResponse.json({
        monitor_id: 1, version: 1, stored: !stored.in_use, no_model: pipelineNoModel,
        graph: { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: ownGraph }] },
      });
    }),
    http.get('/api/v3/monitors/:id/zmnext', () => {
      calls.push('status');
      return status ? HttpResponse.json({ monitor_id: 1, ...status }) : HttpResponse.json({}, { status: 500 });
    }),
    http.get('/api/v3/monitors/:id/events', gone),
    http.get('/api/v3/monitors/:id/zones', () => list(zones)),
    http.get('/api/v3/events', () => list(events)),
    http.get('/api/v3/monitors/:id/detection', () => HttpResponse.json(answer())),
    http.put('/api/v3/monitors/:id/detection', async ({ request }) => {
      const settings = await request.json() as Record<string, unknown>;
      calls.push(settings);
      if (settings.max_fps === 99) {
        return HttpResponse.json({ error_message: 'zm-next refused it', details: [['max_fps', 'faster than the camera']] }, { status: 400 });
      }
      stored.settings = settings;
      return HttpResponse.json(answer());
    }),
    http.delete('/api/v3/monitors/:id/detection', () => {
      calls.push('clear');
      stored.settings = {};
      return HttpResponse.json(answer());
    }),
  );
});

const writes = () => calls.filter((c) => typeof c === 'object' || c === 'clear');
function open(fields: object = {}, options: RenderRouteOptions = {}) {
  db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next', capturing: 'Always', analysing: 'Always', recording: 'OnMotion', ...fields });
  return renderRoute('/monitors/1/detection', options);
}
const part = async (name: string) => within(await screen.findByRole('region', { name }, { timeout: 5_000 }));
const looksFor = () => part('Looks for');
const working = () => screen.findByTestId('detection-working', {}, { timeout: 5_000 });
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));
const more = async () => userEvent.click(await (await looksFor()).findByText('More settings'));

describe.each(SKINS)('the Detection page, %s', (skin) => {
  it.each([
    ['an older zm-api', { capture_engine: undefined }],
    ['a monitor on zmc', { capture_engine: 'zmc', zmnext_available: true }],
  ])('points %s to its zones and asks zm-next nothing', async (_name, fields) => {
    open(fields, { skin });
    expect(await screen.findByText(/This monitor runs on zmc/, {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zones' })).toHaveAttribute('href', '/monitors/1/zones');
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(calls).toEqual([]);
    expect(live.asked).not.toContain(true);
  });

  it('lets a monitor on zmc switch to zm-next from here', async () => {
    server.use(http.post('/api/v3/monitors/:id/zmnext', () => {
      Object.assign(db.monitors[0], { capture_engine: 'zm-next' });
      return HttpResponse.json({});
    }));
    open({ capture_engine: 'zmc', zmnext_available: true, path: 'rtsp://camera/1' }, { skin });
    await userEvent.click(await screen.findByRole('button', { name: 'Switch to zm-next' }, { timeout: 5_000 }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Switch' }));
    expect(await looksFor()).toBeTruthy();
  });

  it.each([
    ['to somebody who may only look', { zmnext_available: true }, 'View' as const],
    ['without zm-next on the server', {}, 'Edit' as const],
  ])('offers no switch %s', async (_name, fields, monitors) => {
    open({ capture_engine: 'zmc', ...fields }, { skin, perms: { monitors } });
    expect(await screen.findByText(/This monitor runs on zmc/, {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Capture engine' })).not.toBeInTheDocument();
  });

  it('asks what to look for first, and keeps the rest behind More settings', async () => {
    open({}, { skin });
    const form = await looksFor();
    expect(await form.findByLabelText('Minimum confidence')).toHaveAttribute('placeholder', 'Default (0.35)');
    expect(form.getByRole('combobox', { name: 'Objects to look for' })).toBeVisible();
    expect(form.getByLabelText('Model')).not.toBeVisible();
    await more();
    expect(form.getByLabelText('Model')).toBeVisible();
    expect(form.getByLabelText('Model')).toHaveDisplayValue('Default (yolo26n.onnx)');
    expect(form.getByLabelText('Only look when something moves')).toHaveDisplayValue('Default (On)');
    expect(form.getByLabelText('Changed cells needed')).toHaveAttribute('placeholder', 'Default (Automatic)');
    // No title: the key in words, with its unit.
    expect(form.getByLabelText('Max fps (fps)')).toHaveValue(null);
    for (const gone of ['GPU', 'Video codec']) expect(form.queryByLabelText(gone)).not.toBeInTheDocument();
  });

  it('saves only what is set', async () => {
    stored.settings = { conf_threshold: 0.6 };
    open({}, { skin });
    const form = await looksFor();
    expect(await form.findByLabelText('Minimum confidence')).toHaveValue(0.6);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Objects to look for' }), 'car');
    await save();
    expect(await screen.findByText('Detection settings saved.')).toBeInTheDocument();
    expect(writes()).toEqual([{ conf_threshold: 0.6, class_filter: [2] }]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  });

  it('is read only without Monitors edit', async () => {
    zones = [makeZone({ id: 7, monitor_id: 1, name: 'Driveway', type: 'Active' })];
    open({}, { skin, perms: { monitors: 'View' } });
    expect(await (await looksFor()).findByLabelText('Minimum confidence')).toBeDisabled();
    expect(await (await part('Looks in')).findByText('Driveway')).toBeInTheDocument();
    for (const name of ['Driveway', 'Add zone', 'Change when it records']) expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('leaves a stored pipeline alone', async () => {
    stored.in_use = false;
    open({}, { skin });
    expect(await (await looksFor()).findByText(/From the pipeline stored for this monitor/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Minimum confidence')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('shows what runs where the settings cannot be changed', async () => {
    described = false;
    open({}, { skin });
    expect(await (await looksFor()).findByText('yolo26n.onnx')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });
});

describe('what it looks for', () => {
  it('goes back to the defaults', async () => {
    stored.settings = { conf_threshold: 0.6 };
    open();
    const form = await looksFor();
    await userEvent.click(await form.findByRole('button', { name: 'Use default for Minimum confidence' }));
    expect(form.getByLabelText('Minimum confidence')).toHaveValue(null);
    await save();
    await waitFor(() => expect(writes()).toEqual(['clear']));
  });

  it('puts everything back on Reset', async () => {
    stored.settings = { conf_threshold: 0.6 };
    open();
    const box = await (await looksFor()).findByLabelText('Minimum confidence');
    await userEvent.clear(box);
    await userEvent.type(box, '0.9');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(box).toHaveValue(0.6);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('checks before it asks', async () => {
    open();
    await userEvent.type(await (await looksFor()).findByLabelText('Minimum confidence'), '2');
    await save();
    expect(await (await looksFor()).findByRole('alert')).toHaveTextContent('Must be 1 or less.');
    expect(writes()).toEqual([]);
  });

  it('opens More settings on a refusal in there, and keeps what was typed', async () => {
    open();
    const form = await looksFor();
    await more();
    await userEvent.type(form.getByLabelText('Max fps (fps)'), '99');
    await more();
    expect(form.getByLabelText('Max fps (fps)')).not.toBeVisible();
    await save();
    expect(await form.findByRole('alert')).toHaveTextContent('faster than the camera');
    expect(form.getByLabelText('Max fps (fps)')).toBeVisible();
    expect(form.getByLabelText('Max fps (fps)')).toHaveValue(99);
    expect(screen.getAllByText('zm-next refused it').length).toBeGreaterThan(0);
  });

  it('takes the picture size a model is built for', async () => {
    stored.settings = { input_size: 960 };
    open();
    const form = await looksFor();
    await more();
    expect(form.getByLabelText('Model input size')).toHaveValue(960);
    await userEvent.selectOptions(form.getByLabelText('Model'), 'plates.onnx');
    expect(form.getByLabelText('Model input size')).toHaveValue(null);
    expect(form.getByLabelText('Model input size')).toHaveAttribute('placeholder', 'Default (320)');
    await save();
    await waitFor(() => expect(writes()).toEqual([{ model_path: 'plates.onnx' }]));
  });

  it('opens More settings on a refusal inside a list', async () => {
    server.use(http.put('/api/v3/monitors/:id/detection', () =>
      HttpResponse.json({ error_message: 'no', details: [['stream_filter[0]', 'no such stream']] }, { status: 400 })));
    open();
    const form = await looksFor();
    await userEvent.type(await form.findByLabelText('Minimum confidence'), '0.5');
    await save();
    expect(await form.findByText('no such stream')).toBeVisible();
  });

  it('builds the next save on the last one, even when it cannot be read again', async () => {
    open();
    const form = await looksFor();
    await userEvent.type(await form.findByLabelText('Minimum confidence'), '0.6');
    server.use(http.get('/api/v3/monitors/:id/detection', () => HttpResponse.json({}, { status: 500 })));
    await save();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
    expect(form.getByLabelText('Minimum confidence')).toHaveValue(0.6);
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Objects to look for' }), 'car');
    await save();
    await waitFor(() => expect(writes()).toEqual([{ conf_threshold: 0.6 }, { conf_threshold: 0.6, class_filter: [2] }]));
  });

  it('says so when the settings cannot be read, and tries again', async () => {
    server.use(http.get('/api/v3/monitors/:id/detection', () => HttpResponse.json({}, { status: 403 }), { once: true }));
    open();
    const form = await looksFor();
    expect(await form.findByText(/Could not read the detection settings/)).toBeInTheDocument();
    expect(form.queryByText(/zm-api's configuration/)).not.toBeInTheDocument();
    await userEvent.click(form.getByRole('button', { name: 'Retry' }));
    expect(await form.findByLabelText('Minimum confidence')).toBeInTheDocument();
  });

  it('chooses a stream by name', async () => {
    open();
    const form = await looksFor();
    await more();
    expect(form.getByLabelText('Stream')).toHaveDisplayValue('Default');
    await userEvent.selectOptions(form.getByLabelText('Stream'), 'Secondary stream');
    await save();
    await waitFor(() => expect(writes()).toEqual([{ stream_filter: [1] }]));
  });

  it('leaves out what the detector of a monitor with privacy zones ignores, and keeps it', async () => {
    stored = { settings: { max_fps: 5 }, in_use: true, applies: ['model_path', 'conf_threshold'] };
    open();
    const form = await looksFor();
    await userEvent.type(await form.findByLabelText('Minimum confidence'), '0.5');
    await more();
    expect(form.getByLabelText('Model')).toBeVisible();
    for (const gone of ['Max fps (fps)', 'Stream', 'Changed cells needed']) expect(form.queryByLabelText(gone)).not.toBeInTheDocument();
    await save();
    await waitFor(() => expect(writes()).toEqual([{ max_fps: 5, conf_threshold: 0.5 }]));
  });

  it('asks before leaving with changes', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { router } = open();
    await userEvent.type(await (await looksFor()).findByLabelText('Minimum confidence'), '0.5');
    // Not awaited: a blocked navigation never settles.
    await act(async () => { void router.navigate({ to: '/monitors' }); });
    await waitFor(() => expect(ask).toHaveBeenCalledWith('Leave without saving the detection settings?'));
    expect(router.state.location.pathname).toBe('/monitors/1/detection');
    expect(screen.getByLabelText('Minimum confidence')).toHaveValue(0.5);
    ask.mockReturnValue(true);
    await act(async () => { void router.navigate({ to: '/monitors' }); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors'));
  });
});

describe('leaving', () => {
  const go = (router: ReturnType<typeof open>['router'], to: string) => act(async () => { void router.navigate({ to }); });
  const change = async () => userEvent.type(await (await looksFor()).findByLabelText('Minimum confidence'), '0.5');

  it('does not ask once the changes are saved', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    ask.mockClear();
    const { router } = open();
    await change();
    await save();
    await screen.findByText('Detection settings saved.');
    await go(router, '/monitors');
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors'));
    expect(ask).not.toHaveBeenCalled();
  });

  it('does not ask someone who is signed out', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    ask.mockClear();
    const { router } = open();
    await change();
    act(() => useAuthStore.setState({ isAuthenticated: false }));
    await go(router, '/login');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(ask).not.toHaveBeenCalled();
  });

  it('takes no changes along to another monitor', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { router } = open();
    db.monitors[1] = makeMonitor({ id: 2, name: 'Back Door', capture_engine: 'zm-next', capturing: 'Always', analysing: 'Always' });
    await change();
    await go(router, '/monitors/2/detection');
    await screen.findByRole('link', { name: /Back Door/ });
    expect(await (await looksFor()).findByLabelText('Minimum confidence')).toHaveValue(null);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('where it looks', () => {
  it('says the whole picture without zones, and offers to add one', async () => {
    open();
    const where = await part('Looks in');
    expect(await where.findByText('The whole picture')).toBeInTheDocument();
    expect(where.getByRole('link', { name: 'Add zone' })).toHaveAttribute('href', '/monitors/1/zones?zid=new');
  });

  it('names each zone by what it does', async () => {
    zones = [
      makeZone({ id: 1, monitor_id: 1, name: 'Drive', type: 'Active' }),
      makeZone({ id: 2, monitor_id: 1, name: 'Tree', type: 'Inactive' }),
      makeZone({ id: 3, monitor_id: 1, name: 'Lamp', type: 'Preclusive' }),
    ];
    open();
    const where = await part('Looks in');
    expect(await where.findByRole('link', { name: 'Drive' })).toHaveAttribute('href', '/monitors/1/zones?zid=1');
    expect(where.queryByText('The whole picture')).not.toBeInTheDocument();
    expect(where.getByText('Ignores:').parentElement).toHaveTextContent('Ignores: Tree');
    expect(where.getByText('Movement here cancels the alarm:').parentElement).toHaveTextContent('Lamp');
  });

  it('says the other zones are not used beside a privacy zone', async () => {
    zones = [
      makeZone({ id: 1, monitor_id: 1, name: 'Drive', type: 'Active' }),
      makeZone({ id: 4, monitor_id: 1, name: 'Neighbour', type: 'Privacy' }),
    ];
    open();
    const where = await part('Looks in');
    expect(await where.findByText('The whole picture')).toBeInTheDocument();
    expect(where.getByText('Blacked out:').parentElement).toHaveTextContent('Neighbour');
    expect(where.getByText('Not used while part of the picture is blacked out:').parentElement).toHaveTextContent('Drive');
  });

  it('says so when the zones cannot be read', async () => {
    server.use(http.get('/api/v3/monitors/:id/zones', () => HttpResponse.json({}, { status: 500 })));
    open();
    expect(await (await part('Looks in')).findByText('Could not read the zones.')).toBeInTheDocument();
  });
});

describe('when it records', () => {
  it.each([
    ['Always', {}, 'All the time'],
    ['None', {}, 'Never. Nothing it finds is kept.'],
    ['OnMotion', {}, 'When it finds something'],
    ['OnMotion', { motion_events: true }, 'When it finds something, or anything moves'],
    ['OnMotion', { motion_events: true, roi_motion: false }, 'When it finds something'],
  ])('%s with %o', async (recording, settings, text) => {
    stored.settings = settings;
    open({ recording });
    await (await looksFor()).findByLabelText('Minimum confidence');
    const records = await part('Records');
    expect(records.getByText(text)).toBeInTheDocument();
    expect(records.getByRole('link', { name: 'Change when it records' })).toHaveAttribute('href', '/monitors/1?edit=true&tab=recording');
  });
});

it.each([
  [{ recording: 'Always', capturing: 'None' }, 'Nothing while Capturing is None.'],
  [{ recording: 'OnMotion', analysing: 'None' }, 'Nothing while Analysing is None.'],
])('records nothing that is off: %o', async (fields, text) => {
  open(fields);
  expect(await (await part('Records')).findByText(text)).toBeInTheDocument();
});

describe('whether it works', () => {
  it('names what is in view, and links the last event', async () => {
    live.boxes = { detection: [{ label: 'person', confidence: 0.6 }, { label: 'person', confidence: 0.91 }, { label: 'car' }], motion: [], refused: false };
    events = [makeEvent({ id: 42, monitor_id: 1, start_date_time: new Date(Date.now() - 2 * 3_600_000 - 60_000).toISOString() })];
    open();
    await waitFor(async () => expect(await working()).toHaveTextContent('Working. Sees: person 91%, car'));
    expect(await screen.findByRole('link', { name: '2 hours ago' })).toHaveAttribute('href', '/events/42');
  });

  it.each<[string, object, () => void, string]>([
    ['nothing in view', {}, () => {}, 'Working. Nothing in view.'],
    ['only movement', {}, () => { live.boxes.motion = [{}]; }, 'Working. Sees: movement'],
    ['capturing off', { capturing: 'None' }, () => {}, 'Off, because Capturing is None. Change'],
    ['analysing off', { analysing: 'None' }, () => {}, 'Off, because Analysing is None. Change'],
    ['nobody watching', { capturing: 'Ondemand' }, () => { status!.worker = { ...RUNNING, state: 'stopped' }; }, 'Not running. It starts when someone watches.'],
    ['a dead worker', {}, () => { status!.worker = { ...RUNNING, state: 'stopped', failure_reason: 'out of memory' }; }, 'Not working: out of memory Open watch page'],
    ['a server zm-api does not run', {}, () => { status!.supervised = false; }, 'Not working: zm-api does not control capture on this server.'],
    ['a camera that refuses it', {}, () => { status!.live = { state: 'running', streams: { 0: { state: 'auth_failed', error: '401' } } }; }, 'Not working: Sign-in refused. 401'],
    ['a camera it cannot reach', {}, () => { status!.live = { state: 'running', streams: { 0: { state: 'connection_failed' } } }; }, 'Not working: Cannot connect'],
    ['a part missing', {}, () => { status!.live = { state: 'running', degraded: { 'zm-infer': 'detections_dropped' } }; }, 'Detections are being dropped (zm-infer)'],
    ['a step skipped', {}, () => { status!.live = { state: 'running', degraded: { faces: 'stage_skipped' } }; }, 'A step is being skipped (faces)'],
    ['a worker that starts', {}, () => { status!.worker = { ...RUNNING, state: 'starting' }; }, 'Starting'],
    ['no status', {}, () => { status = null; }, 'Could not read the worker status.'],
  ])('says so with %s', async (_name, fields, arrange, text) => {
    arrange();
    open(fields);
    await waitFor(async () => expect(await working()).toHaveTextContent(text));
  });

  it('claims nothing about what is in view when it may not see the boxes', async () => {
    live.boxes.refused = true;
    open();
    await waitFor(async () => expect((await working()).textContent).toBe('Working.'));
  });

  it('asks for no boxes while nothing is detected', async () => {
    open({ analysing: 'None' });
    await working();
    expect(live.asked).not.toContain(true);
  });
});

const PROBLEM = 'Nothing is recorded or detected, because the privacy zone "Neighbour" can\'t be placed: its points can\'t be read. Draw it again.';
const NO_MODEL = { message: 'No detection model is installed (yolox_s.onnx). To fetch one, run the command on the server.', command: 'fetch_detectors.sh /models yolox_s' };
/** A zm-api that says what each model is. */
function withLicenses() {
  defaults = { ...DEFAULTS, model_path: 'yolox_s.onnx', conf_threshold: 0.25 };
  const names = ['person', 'bicycle', 'car'];
  models = {
    default: 'yolox_s.onnx',
    no_model: null,
    models: [
      { name: 'yolox_s.onnx', class_names: names, input_size: 640, license: 'Apache-2.0', settings: { input_size: 640, conf_threshold: 0.25, model_format: 'yolox' } },
      { name: 'd_fine_s.onnx', class_names: names, input_size: 640, license: 'Apache-2.0', settings: { input_size: 640, conf_threshold: 0.5, model_format: 'd_fine' } },
      { name: 'yolo26n.onnx', class_names: names, license: 'AGPL-3.0', settings: { model_format: 'nms_free' } },
      { name: 'mine.onnx', class_names: names, license: null, settings: {} },
    ],
  };
}
const AGPL = /AGPL-3.0 sets conditions/;

describe.each(SKINS)('why it detects nothing, %s', (skin) => {
  it('shows what zm-api says is wrong, and does not claim to work', async () => {
    status!.problems = [PROBLEM, 'The GPU can\'t be used for this camera.'];
    open({}, { skin });
    const alert = await screen.findByRole('alert', {}, { timeout: 5_000 });
    expect(alert).toHaveTextContent(PROBLEM);
    expect(alert).toHaveTextContent('The GPU can\'t be used for this camera.');
    await waitFor(async () => expect(await working()).toHaveTextContent('Running, with the problem shown on this page.'));
  });

  it('shows what stops recording first and in red, and the rest in amber', async () => {
    const minor = 'Events aren\'t described: no provider is set.';
    status!.problems = [minor, PROBLEM];
    status!.problem_details = [{ text: minor, stops_recording: false }, { text: PROBLEM, stops_recording: true }];
    live.boxes = { detection: [{ label: 'person', confidence: 0.9 }], motion: [], refused: false };
    open({}, { skin });
    const [first, second] = await screen.findAllByRole('alert', {}, { timeout: 5_000 });
    expect(first).toHaveTextContent(PROBLEM);
    expect(first).not.toHaveTextContent(minor);
    expect(first.closest('.border-danger')).not.toBeNull();
    expect(second).toHaveTextContent(minor);
    expect(second.closest('.border-warn')).not.toBeNull();
    await waitFor(async () => expect(await working()).toHaveTextContent('Not recording, for the reason shown on this page.'));
  });

  it('says that no model is installed, with the command that fetches one', async () => {
    withLicenses();
    models.models.shift();
    models.no_model = NO_MODEL;
    open({}, { skin });
    expect(await screen.findByRole('alert', {}, { timeout: 5_000 })).toHaveTextContent(NO_MODEL.message);
    expect(screen.getByText(NO_MODEL.command)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    await waitFor(async () => expect(await working()).toHaveTextContent('Running, with the problem shown on this page.'));
    // Another model needs no download.
    await userEvent.selectOptions((await looksFor()).getByLabelText('Model'), 'd_fine_s.onnx');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('takes no typed model name where none is installed', async () => {
    withLicenses();
    models.models = [];
    models.no_model = NO_MODEL;
    open({}, { skin });
    const model = await (await looksFor()).findByRole('combobox', { name: 'Model' });
    expect(within(model).getAllByRole('option').map((o) => o.textContent)).toEqual(['Default (yolox_s.onnx)']);
  });

  it('names the default model with its license, without More settings', async () => {
    withLicenses();
    open({}, { skin });
    const form = await looksFor();
    const model = await form.findByLabelText('Model');
    expect(model).toBeVisible();
    expect(model).toHaveDisplayValue('Default (yolox_s.onnx), Apache-2.0');
    expect(model).toHaveAccessibleDescription(/License: Apache-2.0/);
    expect(within(model).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Default (yolox_s.onnx), Apache-2.0', 'yolox_s.onnx, Apache-2.0', 'd_fine_s.onnx, Apache-2.0', 'yolo26n.onnx, AGPL-3.0', 'mine.onnx, license not known',
    ]);
    expect(form.queryByText(AGPL)).not.toBeInTheDocument();
  });
});

describe('a model', () => {
  it('says plainly what AGPL-3.0 asks as soon as it is chosen', async () => {
    withLicenses();
    open();
    const form = await looksFor();
    await userEvent.selectOptions(await form.findByLabelText('Model'), 'yolo26n.onnx');
    expect(form.getByText(AGPL)).toBeVisible();
    // In a region that was there before, so a screen reader reads it out.
    expect(form.getByRole('status')).toHaveTextContent(AGPL);
    await userEvent.selectOptions(form.getByLabelText('Model'), 'mine.onnx');
    expect(form.queryByText(AGPL)).not.toBeInTheDocument();
    expect(form.getByRole('status')).toHaveTextContent('License not known.');
  });

  it('brings its own confidence as the default', async () => {
    withLicenses();
    open();
    const form = await looksFor();
    expect(await form.findByLabelText('Minimum confidence')).toHaveAttribute('placeholder', 'Default (0.25)');
    await userEvent.selectOptions(form.getByLabelText('Model'), 'd_fine_s.onnx');
    expect(form.getByLabelText('Minimum confidence')).toHaveValue(null);
    expect(form.getByLabelText('Minimum confidence')).toHaveAttribute('placeholder', 'Default (0.5)');
    await save();
    await waitFor(() => expect(writes()).toEqual([{ model_path: 'd_fine_s.onnx' }]));
  });

  it('leaves a confidence somebody set alone, until they ask for the default', async () => {
    withLicenses();
    stored.settings = { conf_threshold: 0.6 };
    open();
    const form = await looksFor();
    await userEvent.selectOptions(await form.findByLabelText('Model'), 'd_fine_s.onnx');
    expect(form.getByLabelText('Minimum confidence')).toHaveValue(0.6);
    expect(form.getByText(/Default: 0.5/)).toBeInTheDocument();
    await save();
    await waitFor(() => expect(writes()).toEqual([{ conf_threshold: 0.6, model_path: 'd_fine_s.onnx' }]));
    await userEvent.click(form.getByRole('button', { name: 'Use default for Minimum confidence' }));
    expect(form.getByLabelText('Minimum confidence')).toHaveValue(null);
  });

  it('does not keep how the last model was read, which this form does not show', async () => {
    withLicenses();
    stored.settings = { model_path: 'yolox_s.onnx', model_format: 'yolox' };
    open();
    await userEvent.selectOptions(await (await looksFor()).findByLabelText('Model'), 'd_fine_s.onnx');
    await save();
    await waitFor(() => expect(writes()).toEqual([{ model_path: 'd_fine_s.onnx' }]));
  });
});

it.each([['its own settings', true], ['a stored pipeline', false]])('looks again for the model on Refresh, with %s', async (_name, inUse) => {
  withLicenses();
  stored.in_use = inUse;
  models.no_model = NO_MODEL;
  pipelineNoModel = NO_MODEL;
  open({}, { skin: 'classic' });
  await screen.findByRole('alert', {}, { timeout: 5_000 });
  models.no_model = null;
  pipelineNoModel = undefined;
  await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

describe('a stored pipeline', () => {
  it('names the default model it runs and the license', async () => {
    withLicenses();
    stored.in_use = false;
    ownGraph = { hw: 'auto' };
    open();
    const form = await looksFor();
    expect(await form.findByText('Default (yolox_s.onnx)')).toBeInTheDocument();
    expect(form.getByText('License: Apache-2.0')).toBeInTheDocument();
  });

  it('warns of AGPL-3.0', async () => {
    withLicenses();
    stored.in_use = false;
    open();
    expect(await (await looksFor()).findByText(AGPL)).toBeInTheDocument();
  });

  it('says that its model is not installed', async () => {
    withLicenses();
    stored.in_use = false;
    pipelineNoModel = NO_MODEL;
    open();
    expect(await screen.findByRole('alert', {}, { timeout: 5_000 })).toHaveTextContent(NO_MODEL.message);
  });

  it('with a model of its own does not need the server\'s', async () => {
    withLicenses();
    models.no_model = NO_MODEL;
    stored.in_use = false;
    open();
    await (await looksFor()).findByText('License: AGPL-3.0');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe.each(SKINS)('descriptions by a vision model, %s', (skin) => {
  let vision: MonitorVision;
  const switches = async () => {
    const region = await part('Describes');
    return { region, describe: region.getByRole('checkbox', { name: 'Describe events' }), review: region.getByRole('checkbox', { name: 'Second look at events' }) };
  };
  beforeEach(() => {
    vision = { monitor_id: 1, describe_events: false, review_events: false, in_use: true, provider: 'openai', pictures_leave_network: true, problems: [] };
    server.use(
      http.get('/api/v3/zmnext/vision', () => HttpResponse.json(visionSettings({ configured: true, provider: 'openai', model: 'm', pictures_leave_network: true }))),
      http.get('/api/v3/monitors/:id/vision', () => HttpResponse.json(vision)),
      http.put('/api/v3/monitors/:id/vision', async ({ request }) => {
        const body = await request.json() as object;
        calls.push({ vision: body });
        vision = { ...vision, ...body };
        return HttpResponse.json(vision);
      }),
    );
  });

  it('is off until it is switched on, and says there that pictures leave the network', async () => {
    open({}, { skin });
    const { region, describe, review } = await switches();
    expect(describe).not.toBeChecked();
    expect(review).not.toBeChecked();
    expect(await region.findByText('Pictures leave your network. They go to OpenAI.')).toBeVisible();
    for (const box of [describe, review]) expect(box).toHaveAccessibleDescription(/leave your network/);
    await userEvent.click(describe);
    // Only what changed is sent: the detector keeps its settings.
    await save();
    expect(await screen.findByText('Detection settings saved.')).toBeInTheDocument();
    expect(writes()).toEqual([{ vision: { describe_events: true, review_events: false } }]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
    expect(describe).toBeChecked();
  });

  it('goes back on Reset', async () => {
    open({}, { skin });
    const { review } = await switches();
    await userEvent.click(review);
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(review).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it.each([
    ['an administrator to the settings', {}, true],
    ['anybody else to one', { system: 'None' as const }, false],
  ])('sends %s while no provider is set', async (_name, perms, link) => {
    Object.assign(vision, { provider: null, pictures_leave_network: null, describe_events: true, problems: ['Events aren\'t described: no provider is set.'] });
    open({}, { skin, perms });
    const { region, describe, review } = await switches();
    if (link) expect(region.getByRole('link', { name: 'Set up event descriptions' })).toHaveAttribute('href', '/settings/vision');
    else expect(region.getByText(/Ask an administrator to set one/)).toBeVisible();
    // Off is always allowed. On would send the pictures somewhere nobody has named yet.
    expect(describe).toBeEnabled();
    expect(review).toBeDisabled();
    expect(region.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names the company for a user who may not see the settings, and says when pictures stay', async () => {
    const { unmount } = open({}, { skin, perms: { system: 'None', monitors: 'View' } });
    const { region, describe } = await switches();
    expect(region.getByText('Pictures leave your network. They go to openai.')).toBeVisible();
    expect(describe).toBeDisabled();
    unmount();
    Object.assign(vision, { provider: 'local', pictures_leave_network: false });
    open({}, { skin });
    expect(await (await part('Describes')).findByText('Pictures stay on your network.')).toBeVisible();
  });

  it('says why it does not work, once', async () => {
    const known = 'Events aren\'t described: the key is missing.';
    vision.problems = [known, 'Only this camera.'];
    status!.problems = [known];
    open({}, { skin });
    const { region } = await switches();
    expect(await region.findByText('Only this camera.')).toBeVisible();
    await waitFor(() => expect(screen.getAllByText(known)).toHaveLength(1));
  });

  it('leaves it to a stored pipeline', async () => {
    vision.in_use = false;
    stored.in_use = false;
    open({}, { skin });
    expect(await (await part('Describes')).findByText('The pipeline stored for this monitor decides this.')).toBeVisible();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('is not there on a zm-api without it', async () => {
    server.use(http.get('/api/v3/monitors/:id/vision', () => HttpResponse.json({}, { status: 404 })));
    open({}, { skin });
    await (await looksFor()).findByLabelText('Minimum confidence');
    expect(screen.queryByRole('region', { name: 'Describes' })).not.toBeInTheDocument();
  });
});
