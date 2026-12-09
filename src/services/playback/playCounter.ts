import { reelsApi } from '@/store/api/reelsApi';
import { store } from '@/store';

/** A play counts once this share of the media has actually been heard (client rule; the server checks it too). */
const PLAY_RATIO = 0.5;
/** Media whose length is unknown needs this many heard seconds (matches the server). */
const UNKNOWN_LENGTH_SECONDS = 30;
/** Bigger position jumps than this between two updates are seeks, not listening (covers 2x speed and slow ticks). */
const MAX_TICK_SECONDS = 5;
/** After a failed report (offline, server error), wait this long before trying again. */
const RETRY_AFTER_MS = 30_000;

export interface PlayCounter {
  /** A new item started (or the same one was started again): heard time starts from 0 at `position`. */
  start: (id: string, lengthSeconds: number, position?: number) => void;
  /** The real media length, once the player knows it. */
  setLength: (lengthSeconds: number) => void;
  /** Every position update from the player. */
  onPosition: (position: number) => void;
  reset: () => void;
}

/**
 * Counts a play only after half of the media was really heard: it adds up the small forward steps of
 * the playhead, so seeking ahead, scrubbing or looping back adds nothing. Reported once per `start`
 * (`POST /podcast/play/:id`); signed-out users are not counted. A failure never affects playback.
 */
export const createPlayCounter = (): PlayCounter => {
  let id: string | null = null;
  let length = 0;
  let heard = 0;
  let last = 0;
  let sent = false;
  let inFlight = false;
  let retryAt = 0;

  const needed = () => (length > 0 ? length * PLAY_RATIO : UNKNOWN_LENGTH_SECONDS);

  const report = (podcastId: string) => {
    if (!store.getState().auth.accessToken) {
      sent = true;
      return;
    }
    inFlight = true;
    const request = store.dispatch(reelsApi.endpoints.countPodcastPlay.initiate({ id: podcastId, listenedSeconds: Math.round(heard) }));
    void request
      .unwrap()
      .then(() => {
        if (id === podcastId) sent = true;
      })
      .catch((e: { status?: number }) => {
        // 4xx (deleted podcast, invalid request, a server without /play yet): retrying won't help.
        if (e?.status && e.status >= 400 && e.status < 500 && e.status !== 429) {
          if (id === podcastId) sent = true;
        } else retryAt = Date.now() + RETRY_AFTER_MS;
      })
      .finally(() => {
        inFlight = false;
        request.reset(); // fire-and-forget: no cache entry per play
      });
  };

  return {
    start(nextId, lengthSeconds, position = 0) {
      id = nextId;
      length = lengthSeconds > 0 ? lengthSeconds : 0;
      heard = 0;
      last = position;
      sent = false;
      inFlight = false;
      retryAt = 0;
    },
    setLength(lengthSeconds) {
      // Keep the longer of the stored and the real length, so the app never reports before the server would accept it.
      if (lengthSeconds > length) length = lengthSeconds;
    },
    onPosition(position) {
      if (!id) return;
      const step = position - last;
      last = position;
      if (step <= 0 || step > MAX_TICK_SECONDS) return;
      heard += step;
      if (!sent && !inFlight && heard >= needed() && Date.now() >= retryAt) report(id);
    },
    reset() {
      id = null;
      heard = 0;
      sent = false;
    },
  };
};
