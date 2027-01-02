/** Settings → Event Descriptions through its route, in both skins. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import type { VisionSettings, VisionTestResult, VisionUpdate } from '@/api/vision';
import { renderRoute, type RenderRouteOptions } from '@/test/renderRoute';
import { setupMockServer, server } from '@/test/msw/server';
import type { SkinId } from '@/skins/types';
import { visionSettings } from '@/test/fixtures/vision';

setupMockServer();

const SKINS: SkinId[] = ['modern', 'classic'];
const PICTURE = 'A red circle on the left and a blue square on the right, on white.';
const OPENAI = { configured: true, provider: 'openai', model: 'some-model', has_key: true, pictures_leave_network: true };

let now: VisionSettings;
let sent: unknown[];
let answer: VisionTestResult | number;

beforeEach(() => {
  now = visionSettings();
  sent = [];
  answer = { ok: true, answer: 'A red circle and a blue square.', picture: PICTURE, took_ms: 1840, error: null };
  server.use(
    http.get('/api/v3/zmnext/vision', () => HttpResponse.json(now)),
    http.put('/api/v3/zmnext/vision', async ({ request }) => {
      const body = await request.json() as VisionUpdate;
      sent.push(body);
      if (body.model === 'bad') {
        return HttpResponse.json({ error_message: 'these settings can\'t be used', details: [['model', 'no such model']] }, { status: 400 });
      }
      const { api_key: key, ...rest } = body;
      now = { ...now, ...rest, configured: true, has_key: key === undefined ? now.has_key : Boolean(key), pictures_leave_network: body.provider !== 'local' };
      return HttpResponse.json(now);
    }),
    http.delete('/api/v3/zmnext/vision', () => {
      sent.push('delete');
      now = visionSettings();
      return HttpResponse.json(now);
    }),
    http.post('/api/v3/zmnext/vision/test', async ({ request }) => {
      sent.push({ test: await request.json() });
      return typeof answer === 'number' ? HttpResponse.json({ error_message: 'busy' }, { status: answer }) : HttpResponse.json(answer);
    }),
  );
});

const open = (options: RenderRouteOptions = {}) => renderRoute('/settings/vision', options);
const provider = () => screen.findByLabelText('Provider', {}, { timeout: 5_000 });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => userEvent.click(button(name));

describe.each(SKINS)('the event descriptions settings, %s', (skin) => {
  it('sets a provider with its key, and says that pictures leave the network', async () => {
    open({ skin });
    await userEvent.selectOptions(await provider(), 'OpenAI');
    expect(screen.getByText('Pictures leave your network. They go to OpenAI.')).toBeVisible();
    expect(screen.getByLabelText('Provider')).toHaveAccessibleDescription(/leave your network/);
    await userEvent.type(screen.getByLabelText('Model'), 'some-model');
    await userEvent.type(screen.getByLabelText('Key'), 'secret');
    expect(screen.getByLabelText('Key')).toHaveAttribute('type', 'password');
    await press('Save');
    expect(await screen.findByText('A key is stored. It is never shown.')).toBeVisible();
    expect(sent).toEqual([{ provider: 'openai', model: 'some-model', server_url: null, allow_data_collection: false, api_key: 'secret' }]);
    expect(button('Save')).toBeDisabled();
  });

  it('keeps, replaces and removes the stored key', async () => {
    now = visionSettings(OPENAI);
    open({ skin });
    const model = await screen.findByLabelText('Model', {}, { timeout: 5_000 });
    expect(screen.queryByLabelText('Key', { selector: 'input' })).not.toBeInTheDocument();
    await userEvent.type(model, '2');
    await press('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).not.toHaveProperty('api_key');
    await waitFor(() => expect(button('Save')).toBeDisabled());

    await press('Replace key');
    await userEvent.type(screen.getByLabelText('Key'), 'new');
    await press('Save');
    await waitFor(() => expect(sent[1]).toMatchObject({ api_key: 'new' }));

    await userEvent.click(await screen.findByRole('button', { name: 'Remove key' }));
    expect(screen.getByText('The key is removed when you save.')).toBeVisible();
    await press('Save');
    await waitFor(() => expect(sent[2]).toMatchObject({ api_key: null }));
  });

  it('is read only without System edit', async () => {
    now = visionSettings(OPENAI);
    open({ skin, perms: { system: 'View' } });
    expect(await provider()).toBeDisabled();
    expect(screen.getByLabelText('Model')).toBeDisabled();
    expect(screen.getByText('Pictures leave your network. They go to OpenAI.')).toBeVisible();
    for (const name of ['Save', 'Test', 'Replace key', 'Remove key', 'Remove provider']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('says so on a zm-api without it', async () => {
    server.use(http.get('/api/v3/zmnext/vision', () => HttpResponse.json({}, { status: 404 })));
    open({ skin });
    expect(await screen.findByText('This server cannot describe events. It needs a newer zm-api.', {}, { timeout: 5_000 })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it.each([[200, true], [404, false]])('is in the options only where zm-api has it (%s)', async (status, there) => {
    server.use(http.get('/api/v3/zmnext/vision', () => { sent.push('asked'); return HttpResponse.json(now, { status }); }));
    renderRoute('/settings', { skin });
    await waitFor(() => expect(sent).toContain('asked'), { timeout: 5_000 });
    expect(await screen.findByRole('link', { name: 'Privacy' })).toBeInTheDocument();
    if (there) expect(await screen.findByRole('link', { name: 'Event Descriptions' })).toHaveAttribute('href', '/settings/vision');
    else expect(screen.queryByRole('link', { name: 'Event Descriptions' })).not.toBeInTheDocument();
  });
});

describe('where the pictures go', () => {
  it('is zm-api\'s word for the saved address, and not known for a new one', async () => {
    now = visionSettings({ configured: true, provider: 'local', model: 'moondream', pictures_leave_network: false });
    open();
    expect(await screen.findByText('Pictures stay on your network.', {}, { timeout: 5_000 })).toBeVisible();
    await userEvent.type(screen.getByLabelText('Address'), 'http://203.0.113.9/v1');
    expect(screen.queryByText('Pictures stay on your network.')).not.toBeInTheDocument();
    expect(screen.getByText(/If it is not on your network, they leave your network/)).toBeVisible();
  });

  it('says that a local server at a public address is outside', async () => {
    now = visionSettings({ configured: true, provider: 'local', model: 'm', server_url: 'http://203.0.113.9/v1', pictures_leave_network: true });
    open();
    expect(await screen.findByText('Pictures leave your network. They go to the server at the address set for this.', {}, { timeout: 5_000 })).toBeVisible();
  });
});

describe('cameras that are on already', () => {
  const toOpenAI = async () => {
    await userEvent.selectOptions(await provider(), 'OpenAI');
    await userEvent.type(screen.getByLabelText('Model'), 'some-model');
    await userEvent.type(screen.getByLabelText('Key'), 'secret');
    await press('Save');
  };
  const dialog = async () => within(await screen.findByRole('dialog'));

  it.each([
    [3, 0, '3 cameras will start sending pictures to OpenAI. The pictures leave your network.'],
    [0, 1, '1 camera will start sending pictures to OpenAI. The pictures leave your network. That includes 1 camera you cannot see.'],
    [2, 2, '4 cameras will start sending pictures to OpenAI. The pictures leave your network. That includes 2 cameras you cannot see.'],
  ])('are counted before they send anything to a company (%s and %s hidden)', async (on, hidden, text) => {
    now = visionSettings({ configured: true, provider: 'local', model: 'm', pictures_leave_network: false });
    open();
    await provider();
    // Somebody switched them on after this page was opened.
    Object.assign(now, { cameras_on: on, cameras_on_hidden: hidden });
    await toOpenAI();
    expect((await dialog()).getByText(text)).toBeVisible();
    expect(sent).toEqual([]);
    await userEvent.click((await dialog()).getByRole('button', { name: 'Cancel' }));
    expect(sent).toEqual([]);
    expect(screen.getByLabelText('Provider')).toHaveDisplayValue('OpenAI');
    await press('Save');
    await userEvent.click((await dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual([expect.objectContaining({ provider: 'openai', api_key: 'secret' })]));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('are asked about when only the address changes, which nobody has judged yet', async () => {
    now = visionSettings({ configured: true, provider: 'local', model: 'm', pictures_leave_network: false, cameras_on: 1 });
    open();
    await userEvent.type(await screen.findByLabelText('Address', {}, { timeout: 5_000 }), 'http://203.0.113.9:8080/v1');
    await press('Save');
    expect((await dialog()).getByText('1 camera will start sending pictures to 203.0.113.9:8080. If that is not on your network, the pictures leave it.')).toBeVisible();
    expect(sent).toEqual([]);
  });

  it('are not asked about for another model, nor when there are none', async () => {
    now = visionSettings({ ...OPENAI, cameras_on: 3 });
    const { unmount } = open();
    await userEvent.type(await screen.findByLabelText('Model', {}, { timeout: 5_000 }), '2');
    await press('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    unmount();
    now = visionSettings();
    open();
    await toOpenAI();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('the form', () => {
  it('asks for what is missing before it sends anything', async () => {
    open();
    await userEvent.selectOptions(await provider(), 'Other server');
    await press('Save');
    expect(screen.getByText('Enter a model.')).toBeVisible();
    expect(screen.getByLabelText('Address')).toHaveAccessibleDescription('Enter an address.');
    // This one can do without a key.
    expect(screen.queryByText('Enter a key.')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Provider'), 'OpenAI');
    await press('Save');
    expect(screen.getByLabelText('Key')).toHaveAccessibleDescription('Enter a key.');
    expect(sent).toEqual([]);
  });

  it('does not carry a key over to another provider or address', async () => {
    now = visionSettings(OPENAI);
    open();
    await userEvent.selectOptions(await provider(), 'Local server');
    expect(screen.getByLabelText('Model')).toHaveValue('');
    expect(screen.getByLabelText('Key')).toHaveAccessibleDescription(/was for another provider or address/);
    await userEvent.type(screen.getByLabelText('Model'), 'moondream');
    await press('Save');
    await waitFor(() => expect(sent).toEqual([expect.objectContaining({ provider: 'local', api_key: null })]));
  });

  it('gets its values back on returning to the saved provider', async () => {
    now = visionSettings(OPENAI);
    open();
    await userEvent.selectOptions(await provider(), 'Local server');
    await userEvent.selectOptions(screen.getByLabelText('Provider'), 'OpenAI');
    expect(screen.getByLabelText('Model')).toHaveValue('some-model');
    expect(screen.getByText('A key is stored. It is never shown.')).toBeVisible();
    expect(button('Save')).toBeDisabled();
  });

  it('does not remove the key when Replace is left empty', async () => {
    now = visionSettings(OPENAI);
    open();
    await userEvent.type(await screen.findByLabelText('Model', {}, { timeout: 5_000 }), '2');
    await press('Replace key');
    await press('Save');
    expect(screen.getByText('Enter a key.')).toBeVisible();
    await press('Reset');
    expect(screen.getByLabelText('Model')).toHaveValue('some-model');
    expect(sent).toEqual([]);
  });

  it('shows what zm-api refuses beside its field', async () => {
    now = visionSettings(OPENAI);
    open();
    const model = await screen.findByLabelText('Model', {}, { timeout: 5_000 });
    await userEvent.clear(model);
    await userEvent.type(model, 'bad{Enter}');
    await waitFor(() => expect(model).toHaveAccessibleDescription('no such model'));
    expect(model).toHaveValue('bad');
  });

  it('asks about keeping the pictures only for OpenRouter', async () => {
    open();
    await userEvent.selectOptions(await provider(), 'OpenAI');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Provider'), 'OpenRouter');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('checkbox')).toHaveAccessibleDescription(/passes pictures on to other companies/);
  });

  it('removes the provider after asking', async () => {
    now = visionSettings(OPENAI);
    open();
    await provider();
    await press('Remove provider');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.getByLabelText('Provider')).toHaveDisplayValue('Choose a provider'));
    expect(sent).toEqual(['delete']);
  });

  it('shows what zm-api says is wrong', async () => {
    now = visionSettings({ ...OPENAI, problems: ['The installed zm-next can\'t describe events. Install a newer one.'] });
    open();
    expect(await screen.findByText(/Install a newer one/, {}, { timeout: 5_000 })).toBeVisible();
  });

  it('asks before leaving with changes', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { router } = open();
    await userEvent.selectOptions(await provider(), 'OpenAI');
    void router.navigate({ to: '/groups' });
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(router.state.location.pathname).toBe('/settings/vision');
    confirm.mockRestore();
  });
});

describe('the test', () => {
  it('tries what is on the form without saving it, and shows the answer beside what the picture was', async () => {
    now = visionSettings(OPENAI);
    open();
    await userEvent.type(await screen.findByLabelText('Model', {}, { timeout: 5_000 }), '2');
    await press('Test');
    expect(await screen.findByText('A red circle and a blue square.')).toBeVisible();
    expect(screen.getByText(PICTURE)).toBeVisible();
    expect(screen.getByText(/It answered in 1.8/)).toBeVisible();
    expect(sent).toEqual([{ test: { provider: 'openai', model: 'some-model2', server_url: null, allow_data_collection: false } }]);
    // The answer was about the last form.
    await userEvent.type(screen.getByLabelText('Model'), '3');
    expect(screen.queryByText(PICTURE)).not.toBeInTheDocument();
  });

  it.each([
    ['wrong_key', 'The provider does not accept the key.'],
    ['no_answer', 'Nothing answered at the address in time.'],
    ['something_new', 'what zm-api says'],
  ])('says what went wrong: %s', async (code, text) => {
    answer = { ok: false, answer: null, picture: PICTURE, took_ms: 210, error: { code, message: 'what zm-api says' } };
    now = visionSettings(OPENAI);
    open();
    await provider();
    await press('Test');
    expect(await screen.findByText(`The test failed. ${text}`)).toBeVisible();
  });

  it('says that another test is running', async () => {
    answer = 409;
    now = visionSettings(OPENAI);
    open();
    await provider();
    await press('Test');
    expect(await screen.findByText('Another test is running. Try again when it is done.')).toBeVisible();
  });
});
