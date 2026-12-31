import { useEffect, useEffectEvent, useState } from 'react';

const LOOK_MS = 1000;
/**
 * How long without a new picture is too long. The camera's own rate decides:
 * three times the longest of its last ten gaps, so a camera that sends a
 * picture every four seconds gets twelve, and one odd gap is soon forgotten.
 * Five seconds at least, because a short network hiccup is no news. Fifteen
 * after the first picture, when there is no gap to go by. zm-api's fps
 * readings can't be used for this, as a zm-next worker doesn't report one.
 */
const MIN_WAIT_MS = 5_000;
const ONE_PICTURE_WAIT_MS = 15_000;
const GAPS_KEPT = 10;

/** A live view without a new picture: since when, in ms, or null when it never had one. */
export interface StoppedPicture { since: number | null }

/**
 * Whether a live view has stopped, or null while pictures come. `picture` is asked once a second for a number that
 * grows with every picture, or null for "don't count this" (paused). Time
 * in a hidden tab isn't counted either. A change of `source` starts afresh.
 */
export function usePictureStopped(active: boolean, source: number | string, picture: () => number | null): StoppedPicture | null {
  const [stopped, setStopped] = useState<StoppedPicture & { source: number | string } | null>(null);
  const look = useEffectEvent(picture);

  useEffect(() => {
    if (!active) return;
    let last: number | null = null;
    let lastAt = Date.now();
    let warned = false;
    const gaps: number[] = [];

    const timer = setInterval(() => {
      const now = Date.now();
      const seen = document.visibilityState === 'hidden' ? null : look();
      if (seen === null) {
        if (!warned) lastAt = now;
        return;
      }
      // A count that fell is a player that started again, not a picture.
      if (last !== null && seen < last) last = seen;
      // Nothing shown yet is no picture.
      if (seen !== (last ?? 0)) {
        if (last !== null) gaps.push(now - lastAt);
        if (gaps.length > GAPS_KEPT) gaps.shift();
        last = seen;
        lastAt = now;
        warned = false;
        setStopped(null);
        return;
      }
      const wait = last !== null && gaps.length === 0
        ? ONE_PICTURE_WAIT_MS
        : Math.max(MIN_WAIT_MS, 3 * Math.max(0, ...gaps));
      if (!warned && now - lastAt > wait) {
        warned = true;
        setStopped({ source, since: last === null ? null : lastAt });
      }
    }, LOOK_MS);
    return () => {
      clearInterval(timer);
      setStopped(null);
    };
  }, [active, source]);

  return active && stopped?.source === source ? stopped : null;
}

/**
 * The pictures a player has shown. Not its clock where the browser counts
 * them, not even while the count is zero: over WebRTC the clock runs on
 * without pictures. Firefox counts a WebRTC stream's only in a property of
 * its own.
 */
export function videoPicture(video: (HTMLVideoElement & { mozPaintedFrames?: number }) | null): number | null {
  if (!video) return null;
  // Paused by hand. One that paused with an error, or empty, has stopped.
  if (video.paused && !video.error && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return null;
  const counted = video.getVideoPlaybackQuality?.().totalVideoFrames;
  if (counted === undefined && video.mozPaintedFrames === undefined) return video.currentTime;
  return counted || video.mozPaintedFrames || 0;
}
