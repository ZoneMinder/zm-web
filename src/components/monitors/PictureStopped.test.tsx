/**
 * A picture that stopped, on the walls and the stills: the tile takes back
 * its LIVE mark, says since when, and on zm-next says why.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';

const videoRef = { current: null as HTMLVideoElement | null };
const stream = { state: 'connected', error: null, hasAudio: false, start: vi.fn(), stop: vi.fn(), pause: vi.fn() };
vi.mock('@/hooks/useWebRtcStream', () => ({ useWebRtcStream: () => ({ videoRef, ...stream }) }));
vi.mock('@/hooks/useHlsStream', () => ({ useHlsStream: () => ({ videoRef, ...stream }) }));
vi.mock('@/hooks/useInViewport', () => ({ useInViewport: () => true }));

import { StreamCell, type StreamStats } from '@/components/common/StreamCell';
import { MonitorPreview } from './MonitorPreview';

const asked: string[] = [];
const server = setupServer(
  http.get('/api/v3/config/locale', () => HttpResponse.json({ timezone: 'UTC' })),
  http.get('/api/v3/monitors/:id/zmnext', ({ params }) => {
    asked.push(String(params.id));
    return HttpResponse.json({
      supervised: true,
      worker: { state: 'running' },
      live: { state: 'running', streams: { 0: { state: 'capture_failed', error: 'End of file', since_ms: 1 } } },
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledFrame: 'bypass' }));
afterAll(() => server.close());

let frames = 0;
beforeEach(() => {
  frames = 0;
  asked.length = 0;
  vi.useFakeTimers({ now: new Date('2026-12-31T08:41:00Z'), shouldAdvanceTime: true });
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockReturnValue(false);
  HTMLVideoElement.prototype.getVideoPlaybackQuality = () => ({ totalVideoFrames: frames }) as VideoPlaybackQuality;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality');
});

/** Let `seconds` go by, with `perSecond` new pictures in each. */
async function pass(seconds: number, perSecond = 0) {
  for (let i = 0; i < seconds; i += 1) {
    frames += perSecond;
    await act(() => vi.advanceTimersByTimeAsync(1000));
  }
}

describe.each(['webrtc', 'hls'] as const)('a tile on %s', (protocol) => {
  it('stops saying LIVE and says since when, until pictures come back', async () => {
    const stats: StreamStats[] = [];
    renderWithProviders(
      <StreamCell protocol={protocol} monitorId={5} monitorName="Garage" onStats={(s) => { stats.push(s); }} />,
    );
    await pass(10, 10);
    expect(screen.getByText('LIVE')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    await pass(8);
    expect(screen.queryByText('LIVE')).toBeNull();
    // The name is there for a screen reader: a wall has many of these.
    expect(screen.getByRole('status')).toHaveTextContent(/^Garage: No picture since .*41:1/);
    const said = screen.getByRole('status').innerHTML;
    await pass(5);
    expect(screen.getByRole('status').innerHTML).toBe(said);
    expect(stats.at(-1)?.viewingFps).toBeNull();
    // Nothing more is known about a monitor on zmc.
    expect(asked).toEqual([]);

    await pass(2, 10);
    expect(screen.getByText('LIVE')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

describe('the wall form', () => {
  it('says that there is no picture yet, for a camera that was already down', async () => {
    renderWithProviders(<StreamCell protocol="webrtc" monitorId={5} compact />);
    await pass(7);
    expect(screen.queryByLabelText('LIVE')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/^No picture yet$/);
  });

  it('takes its dot back, and says why when zm-next knows', async () => {
    renderWithProviders(<StreamCell protocol="webrtc" monitorId={5} engine="zm-next" compact />);
    await pass(10, 10);
    expect(screen.getByLabelText('LIVE')).toBeInTheDocument();
    expect(asked).toEqual([]);

    await pass(8);
    expect(screen.queryByLabelText('LIVE')).toBeNull();
    const why = await screen.findByText('The camera stopped sending');
    expect(why).toHaveAttribute('title', 'End of file');
    // Read once, when the picture stops, and not again as the reason changes.
    expect(screen.getByRole('status')).not.toContainElement(why);
  });
});

describe('stills', () => {
  it('says so when the next still does not come, and takes the LIVE mark away', async () => {
    renderWithProviders(<MonitorPreview monitorId={5} monitorName="Garage" isActive liveMark={<b>LIVE</b>} />);
    const still = screen.getByRole('img', { name: 'Garage' });
    for (let i = 0; i < 4; i += 1) {
      fireEvent.load(still);
      await pass(4);
    }
    expect(screen.getByText('LIVE')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    await pass(14);
    expect(screen.getByRole('status')).toHaveTextContent(/^Garage: No picture since/);
    expect(screen.queryByText('LIVE')).toBeNull();

    fireEvent.load(still);
    await pass(1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
