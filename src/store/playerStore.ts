import { create } from 'zustand';
import { createPodcastEngine } from '@/services/playback/podcastEngine';
import type { Broadcaster } from '@/types/broadcaster';
import type { Podcast } from '@/types/models';
import { podcastSeconds } from '@/utils/format';
import { isClip, isVideo, ownerName, playbackUrl } from '@/utils/podcast';
import { episodesApi } from './api/episodesApi';
import { reelsApi } from './api/reelsApi';
import { store } from './index';
import { useLibraryStore } from './libraryStore';
import { claimMediaFocus, releaseMediaFocus } from '@/services/playback/mediaFocus';

export type NowPlaying = { kind: 'podcast'; podcast: Podcast } | { kind: 'live'; broadcaster: Broadcaster };

export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];

interface PlayerState {
  nowPlaying: NowPlaying | null;
  /** The swipeable queue. Grows automatically as the listener nears the end. */
  queue: Podcast[];
  /** Position of `nowPlaying` in `queue` (-1 for live). */
  index: number;
  isPlaying: boolean;
  position: number;
  duration: number;
  rate: PlaybackRate;
  loadingMore: boolean;
  hasMore: boolean;
  /** Listener chose "Audio" for video episodes: hide the picture, keep the sound. Sticky for the session. */
  audioOnly: boolean;

  /**
   * Play a podcast. `orderedQueue` (a playlist or a series) plays in that order; without it, what
   * follows is chosen by the server: the series' next episode, else random from the same category.
   */
  playPodcast: (podcast: Podcast, orderedQueue?: Podcast[]) => void;
  playAt: (index: number) => void;
  playLive: (broadcaster: Broadcaster) => void;
  toggle: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  skipBy: (seconds: number) => void;
  next: () => void;
  previous: () => void;
  setRate: (rate: PlaybackRate) => void;
  setAudioOnly: (audioOnly: boolean) => void;
  /** Reload the current podcast from where it stopped (after a network / playback error). */
  retry: () => void;
  stop: () => void;
}

const engine = createPodcastEngine();
const MEDIA_FOCUS_ID = 'podcast-player';
/** Ids sent as `exclude` to up-next (recent plays + the queue). */
const MAX_EXCLUDE = 100;

/** The shared video player for `<VideoView>` on the player screen (video episodes only). */
export const podcastVideoPlayer = engine.video.player;
const SAVE_EVERY_SEC = 5;
/** Start fetching more when this many items (or fewer) are left after the current one. */
const PREFETCH_AT = 2;

/**
 * Podcast + live radio playback (the mini-player and player screen follow this store).
 * The queue is endless: near its end, more podcasts are pulled from the feed
 * (`/podcast/all`, paged — the same idea as Flutter's podcast feed).
 */
/** View count + server watch history. Signed-in listeners and creators only; a failure never affects playback. */
const recordView = (id: string) => {
  if (!store.getState().auth.accessToken) return;
  const request = store.dispatch(reelsApi.endpoints.recordClipView.initiate(id));
  void request
    .unwrap()
    .catch(() => undefined)
    .finally(() => request.reset()); // fire-and-forget: don't keep one cache entry per play
};

export const usePlayerStore = create<PlayerState>()((set, get) => {
  let lastSaved = 0;
  /** Played this session (most recent last): never offered again by up-next. */
  const playedIds: string[] = [];

  engine.onProgress((position) => {
    set({ position });
    const np = get().nowPlaying;
    if (np?.kind === 'podcast' && Math.abs(position - lastSaved) >= SAVE_EVERY_SEC) {
      lastSaved = position;
      useLibraryStore.getState().saveProgress(np.podcast._id, position);
    }
  });
  // One sound at a time (services/playback/mediaFocus): starting here pauses a clip, a preview or
  // the recorder; anything else starting pauses us.
  const yieldFocus = () => {
    engine.pause();
    set({ isPlaying: false });
  };
  const takeFocus = () => claimMediaFocus(MEDIA_FOCUS_ID, yieldFocus);

  // Lock screen / headphones / a phone call paused or resumed playback.
  engine.onPlayingChange((playing) => {
    if (playing) takeFocus();
    if (get().nowPlaying?.kind === 'podcast' && get().isPlaying !== playing) set({ isPlaying: playing });
  });
  engine.onDuration((duration) => {
    if (get().nowPlaying?.kind === 'podcast') set({ duration });
  });
  engine.onEnded(() => {
    const np = get().nowPlaying;
    if (np?.kind === 'podcast') useLibraryStore.getState().saveProgress(np.podcast._id, 0);
    set({ isPlaying: false });
    get().next(); // autoplay the next podcast
  });

  /**
   * Extend the queue with what comes after its last item (`/podcast/up-next`): the series' next
   * episodes, else random episodes from the same category. Never repeats this session's plays.
   */
  const loadMore = async () => {
    const { loadingMore, hasMore, queue } = get();
    const seed = queue[queue.length - 1];
    if (loadingMore || !hasMore || !seed) return;
    set({ loadingMore: true });
    try {
      const queued = new Set(queue.map((p) => p._id));
      const exclude = [...new Set([...playedIds, ...queued])].slice(-MAX_EXCLUDE);
      const request = store.dispatch(episodesApi.endpoints.getUpNext.initiate({ id: seed._id, exclude }));
      const { result } = await request.unwrap().finally(() => request.unsubscribe());
      const fresh = result.filter((p) => !isClip(p) && !queued.has(p._id));
      if (fresh.length) set((s) => ({ queue: [...s.queue, ...fresh] }));
      else set({ hasMore: false });
    } catch {
      // Network / unknown podcast (mock content): try again on the next track change.
    } finally {
      set({ loadingMore: false });
    }
  };

  const maybeLoadMore = () => {
    const { queue, index } = get();
    if (queue.length - 1 - index <= PREFETCH_AT) void loadMore();
  };

  const startAt = (index: number, countView = true) => {
    const podcast = get().queue[index];
    if (!podcast) return;
    const duration = podcastSeconds(podcast);
    const saved = useLibraryStore.getState().progress[podcast._id] ?? 0;
    const from = saved > 0 && saved < duration - 10 ? saved : 0;
    lastSaved = from;
    engine.load({
      url: playbackUrl(podcast),
      durationSec: duration,
      isLive: false,
      video: isVideo(podcast),
      startAt: from,
      meta: { title: podcast.title, artist: ownerName(podcast), artworkUrl: podcast.coverImage ?? undefined },
    });
    engine.setRate(get().rate);
    takeFocus();
    engine.play();
    useLibraryStore.getState().recordPlay(podcast._id);
    if (countView) recordView(podcast._id);
    const seen = playedIds.indexOf(podcast._id);
    if (seen >= 0) playedIds.splice(seen, 1);
    playedIds.push(podcast._id);
    if (playedIds.length > MAX_EXCLUDE) playedIds.shift();
    set({ nowPlaying: { kind: 'podcast', podcast }, index, duration, position: from, isPlaying: true });
    maybeLoadMore();
  };

  return {
    nowPlaying: null,
    queue: [],
    index: -1,
    isPlaying: false,
    position: 0,
    duration: 0,
    rate: 1,
    loadingMore: false,
    hasMore: true,
    audioOnly: false,

    playPodcast: (podcast, orderedQueue) => {
      const current = get().nowPlaying;
      if (current?.kind === 'podcast' && current.podcast._id === podcast._id) {
        if (!get().isPlaying) get().toggle();
        return;
      }
      // Ordered (playlist / series): that list, then up-next continues after its last item.
      // Otherwise: just this podcast; up-next fills the rest right away (random, same category).
      const list = (orderedQueue?.length ? orderedQueue : [podcast]).filter((p) => !isClip(p));
      const found = list.findIndex((p) => p._id === podcast._id);
      const nextQueue = found >= 0 ? list : [podcast, ...list];
      set({ queue: nextQueue, hasMore: true });
      startAt(found >= 0 ? found : 0);
    },
    playAt: (index) => {
      if (index === get().index) return;
      startAt(index);
    },
    playLive: (broadcaster) => {
      const current = get().nowPlaying;
      if (current?.kind === 'live' && current.broadcaster.id === broadcaster.id) {
        if (!get().isPlaying) get().toggle();
        return;
      }
      const elapsed = broadcaster.live ? (Date.now() - new Date(broadcaster.live.session_started_at).getTime()) / 1000 : 0;
      engine.load({ durationSec: 0, isLive: true, startAt: elapsed });
      takeFocus();
      engine.play();
      set({ nowPlaying: { kind: 'live', broadcaster }, queue: [], index: -1, duration: 0, position: elapsed, isPlaying: true });
    },
    toggle: () => {
      if (!get().nowPlaying) return;
      if (get().isPlaying) {
        engine.pause();
        releaseMediaFocus(MEDIA_FOCUS_ID);
      } else {
        takeFocus();
        engine.play();
      }
      set((s) => ({ isPlaying: !s.isPlaying }));
    },
    pause: () => {
      engine.pause();
      releaseMediaFocus(MEDIA_FOCUS_ID);
      set({ isPlaying: false });
    },
    seek: (seconds) => engine.seek(seconds),
    skipBy: (seconds) => engine.seek(get().position + seconds),
    next: () => {
      const { nowPlaying, queue, index } = get();
      if (nowPlaying?.kind !== 'podcast') return;
      if (index + 1 < queue.length) startAt(index + 1);
      else void loadMore().then(() => get().index + 1 < get().queue.length && startAt(get().index + 1));
    },
    previous: () => {
      const { nowPlaying, index, position } = get();
      if (nowPlaying?.kind !== 'podcast') return;
      // Like most players: restart the current podcast first, then step back.
      if (position > 5 || index <= 0) engine.seek(0);
      else startAt(index - 1);
    },
    setRate: (rate) => {
      engine.setRate(rate);
      set({ rate });
    },
    // Same player either way (see expoVideoEngine), so switching is instant and keeps the position.
    setAudioOnly: (audioOnly) => set({ audioOnly }),
    retry: () => {
      const { nowPlaying, index, position } = get();
      if (nowPlaying?.kind !== 'podcast') return;
      useLibraryStore.getState().saveProgress(nowPlaying.podcast._id, position);
      startAt(index, false);
    },
    stop: () => {
      // Unload (not just pause) so lock-screen / notification controls can't bring it back.
      if (engine.unload) engine.unload();
      else engine.pause();
      releaseMediaFocus(MEDIA_FOCUS_ID);
      set({ nowPlaying: null, isPlaying: false, position: 0, duration: 0, queue: [], index: -1 });
    },
  };
});

export const useIsCurrent = (id: string) =>
  usePlayerStore((s) => (s.nowPlaying?.kind === 'podcast' ? s.nowPlaying.podcast._id === id : s.nowPlaying?.kind === 'live' && s.nowPlaying.broadcaster.id === id));
