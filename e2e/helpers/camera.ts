import type { Page } from '@playwright/test';
import { expect, gotoSkin, type Skin } from '../fixtures';

declare global {
  interface Window {
    /** Pictures every camera sends a second; 0 is a camera that stopped. */
    e2eCameraFps: number;
    /** Pictures sent so far. */
    e2ePictures: number;
  }
}

/**
 * Gives every monitor a camera, which the seeded stack hasn't: `/start`
 * succeeds, and the page's WebRTC session gets a moving canvas for its track.
 * The connection is stood in for, the picture and the player are real. Like a
 * real session, it stays up when the pictures stop. Call it before the page
 * loads; false when this browser can't make a stream from a canvas. `sound`
 * adds an audio track, which brings out the volume controls.
 */
export async function withCamera(page: Page, { sound = false } = {}): Promise<boolean> {
  await page.route('**/api/v3/live/*/start', (route) =>
    route.fulfill({ json: { webrtc_signaling: '/e2e-camera/ws' } }));
  await page.addInitScript((withSound) => {
    window.e2eCameraFps = 10;

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d')!;
    window.e2ePictures = 0;
    const draw = () => {
      ctx.fillStyle = `hsl(${(window.e2ePictures * 7) % 360} 60% 40%)`;
      ctx.fillRect(0, 0, 640, 360);
      window.e2ePictures += 1;
    };
    let nextAt = 0;
    setInterval(() => {
      if (window.e2eCameraFps === 0 || Date.now() < nextAt) return;
      nextAt = Date.now() + 1000 / window.e2eCameraFps - 20;
      draw();
    }, 20);

    class Peer extends EventTarget {
      connectionState = 'connected';
      ontrack: ((event: unknown) => void) | null = null;
      setRemoteDescription() {
        const stream = canvas.captureStream();
        if (withSound) stream.addTrack(new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0]);
        this.ontrack?.({ track: stream.getVideoTracks()[0], streams: [stream] });
        return Promise.resolve();
      }
      createAnswer() { return Promise.resolve({ type: 'answer', sdp: '' }); }
      setLocalDescription() { return Promise.resolve(); }
      close() {}
    }
    Object.assign(window, { RTCPeerConnection: Peer, RTCSessionDescription: class {} });

    class Signalling {
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      constructor() {
        setTimeout(() => {
          this.onopen?.();
          this.say({ type: 'offer', session_id: 'e2e', sdp: '' });
        });
      }
      say(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
      send(data: string) {
        const { type } = JSON.parse(data) as { type: string };
        if (type === 'answer') this.say({ type: 'ready', session_id: 'e2e' });
        if (type === 'ping') this.say({ type: 'pong' });
      }
      close() {}
    }
    window.WebSocket = new Proxy(window.WebSocket, {
      construct: (Real, args: [string, string?]) =>
        (String(args[0]).includes('/e2e-camera/') ? new Signalling() : new Real(...args)),
    });
  }, sound);
  return page.evaluate(() => 'captureStream' in HTMLCanvasElement.prototype);
}

/**
 * Opens a monitor and waits until its pictures move. Safari's engine on Linux
 * now and then takes only the first picture of a canvas stream, however many
 * the canvas sends; opening the page again helps.
 */
export async function watchCamera(page: Page, monitorId: number, skin: Skin): Promise<void> {
  await expect(async () => {
    await gotoSkin(page, `/monitors/${monitorId}`, skin);
    await expect(page.getByTitle('Viewing FPS')).toHaveText(/\d/, { timeout: 10_000 });
  }).toPass({ timeout: 30_000 });
}

/** 0 stops the pictures and leaves the session up, as a camera that dies does. */
export async function cameraSends(page: Page, perSecond: number): Promise<void> {
  await page.evaluate((fps) => { window.e2eCameraFps = fps; }, perSecond);
}

/** Resolves when the cameras have sent `count` more pictures. */
export async function picturesSent(page: Page, count: number): Promise<void> {
  const from = await page.evaluate(() => window.e2ePictures);
  await page.waitForFunction((until) => window.e2ePictures >= until, from + count);
}
