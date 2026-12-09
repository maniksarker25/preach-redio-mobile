import { endpoints } from '@/services/api/endpoints';
import type { Paginated } from '@/types/api';
import type { Podcast } from '@/types/models';
import { fromPopulatedPodcast, normalizePodcast } from '@/utils/podcast';
import { baseApi, type ApiErrorShape } from './baseApi';

/** Clips per page. Small pages keep the first clip on screen fast; the next page loads ahead of the user. */
export const CLIPS_PAGE_SIZE = 10;
/** The clip feed is told about at most this many already-loaded clips (the server's cap). */
const EXCLUDE_MAX = 200;
const PENDING_SEEN_MAX = 100;
/** "Seen" calls that failed for lack of network; sent with the next one. */
const pendingSeen = new Set<string>();

/** One page of the clip feed. */
export interface ClipFeedPage {
  hasMore: boolean;
  result: Podcast[];
}
/** Ids already loaded (the server leaves them out), plus a page number for servers without the clip feed. */
export interface ClipFeedParam {
  exclude: string[];
  page: number;
}

/** Everything from the clip endpoint is a clip, including legacy records without a `type`. */
const normalizeClip = (p: Podcast): Podcast => normalizePodcast(p, 'clip');

/**
 * Preach Clips (reels) — live backend.
 *
 * - `getClipFeed`  GET  /podcast/clip-feed?exclude=   (infinite, unseen first) · `getClipRail` its first 10 for home
 * - `markClipSeen` POST /podcast/seen/:id             (watched ≥ half or 10 s)
 * - `getClip`      GET  /podcast/get-single/:id       (adds isLike / isBookmark and the populated source episode)
 * - `toggleClipLike` / `toggleClipBookmark` — optimistic on the `getClip` cache
 * - `recordClipView` POST /podcast/view/:id           (watch history / recently played)
 * - `countPodcastPlay` POST /podcast/play/:id          (one play, after half was heard; services/playback/playCounter)
 */
export const reelsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /**
     * Praise Clips feed, unseen clips first (server: seen ones come back after 90 days or when nothing
     * unseen is left; one saved clip may repeat per page). Paged by the ids already loaded, not by page
     * number, because clips turn "seen" while the user scrolls. A server without `/clip-feed` (404)
     * falls back to the newest-first list by page.
     */
    getClipFeed: build.infiniteQuery<ClipFeedPage, void, ClipFeedParam>({
      infiniteQueryOptions: {
        initialPageParam: { exclude: [], page: 1 },
        getNextPageParam: (last, _all, lastParam) =>
          last.hasMore && last.result.length ? { exclude: [...lastParam.exclude, ...last.result.map((c) => c._id)].slice(-EXCLUDE_MAX), page: lastParam.page + 1 } : undefined,
      },
      async queryFn({ pageParam }, _api, _extra, baseQuery) {
        const res = await baseQuery({ url: endpoints.podcast.clipFeed, params: { limit: CLIPS_PAGE_SIZE, ...(pageParam.exclude.length ? { exclude: pageParam.exclude.join(',') } : {}) } });
        if (!res.error) {
          const data = res.data as { meta?: { hasMore?: boolean }; result: Podcast[] };
          return { data: { hasMore: data.meta?.hasMore ?? data.result.length > 0, result: data.result.map(normalizeClip) } };
        }
        if ((res.error as ApiErrorShape).status !== 404) return { error: res.error as ApiErrorShape };
        const old = await baseQuery({ url: endpoints.podcast.all, params: { type: 'clip', page: pageParam.page, limit: CLIPS_PAGE_SIZE } });
        if (old.error) return { error: old.error as ApiErrorShape };
        const page = old.data as Paginated<Podcast>;
        return { data: { hasMore: page.meta.page < page.meta.totalPage, result: page.result.map(normalizeClip) } };
      },
      providesTags: [{ type: 'Clip', id: 'LIST' }],
      // A new visit starts from the top of the unseen list.
      keepUnusedDataFor: 0,
    }),

    /** Home "Praise Clips": the first unseen clips (falls back to a random 10 of the 100 newest on an older server). */
    getClipRail: build.query<Podcast[], void>({
      async queryFn(_arg, _api, _extra, baseQuery) {
        const res = await baseQuery({ url: endpoints.podcast.clipFeed, params: { limit: CLIPS_PAGE_SIZE } });
        if (!res.error) return { data: (res.data as { result: Podcast[] }).result.map(normalizeClip) };
        if ((res.error as ApiErrorShape).status !== 404) return { error: res.error as ApiErrorShape };
        const old = await baseQuery({ url: endpoints.podcast.all, params: { type: 'clip', sort: 'random', from: 'newest', pool: 100, limit: CLIPS_PAGE_SIZE } });
        if (old.error) return { error: old.error as ApiErrorShape };
        return { data: (old.data as Paginated<Podcast>).result.map(normalizeClip) };
      },
      providesTags: [{ type: 'Clip', id: 'rail' }],
      keepUnusedDataFor: 30,
    }),

    /**
     * The clip was actually watched. Never fails visibly: a network error keeps the id and sends it
     * with the next one (in memory, max `PENDING_SEEN_MAX`).
     */
    markClipSeen: build.mutation<null, string>({
      async queryFn(id, _api, _extra, baseQuery) {
        pendingSeen.add(id);
        while (pendingSeen.size > PENDING_SEEN_MAX) pendingSeen.delete(pendingSeen.values().next().value as string);
        for (const x of [...pendingSeen]) {
          const res = await baseQuery({ url: endpoints.podcast.seen(x), method: 'POST' });
          const status = (res.error as ApiErrorShape | undefined)?.status;
          // Offline / server trouble: keep the rest for the next call.
          if (res.error && (status === undefined || status === 0 || status >= 500)) break;
          pendingSeen.delete(x);
        }
        return { data: null };
      },
    }),

    // Any podcast (clip or episode): reels, the player, podcast detail and push taps all read it.
    // Legacy rows without `type`: ≤ 2 min is a clip.
    getClip: build.query<Podcast, string>({
      query: (id) => endpoints.podcast.single(id),
      transformResponse: fromPopulatedPodcast,
      providesTags: (_r, _e, id) => [{ type: 'Clip', id }],
    }),

    toggleClipLike: build.mutation<{ isLike: boolean }, string>({
      query: (id) => ({ url: endpoints.like.toggle(id), method: 'POST' }),
      async onQueryStarted(id, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          reelsApi.util.updateQueryData('getClip', id, (d) => {
            d.isLike = !d.isLike;
            d.totalLikes = Math.max(0, d.totalLikes + (d.isLike ? 1 : -1));
          }),
        );
        try {
          await queryFulfilled;
        } catch {
          patch.undo();
        }
      },
    }),

    toggleClipBookmark: build.mutation<unknown, string>({
      query: (id) => ({ url: endpoints.bookmark.toggle(id), method: 'POST' }),
      invalidatesTags: ['Favorite'], // the Favorite tab lists clips too
      async onQueryStarted(id, { dispatch, queryFulfilled }) {
        const patch = dispatch(reelsApi.util.updateQueryData('getClip', id, (d) => void (d.isBookmark = !d.isBookmark)));
        try {
          await queryFulfilled;
        } catch {
          patch.undo();
        }
      },
    }),

    recordClipView: build.mutation<null, string>({
      query: (id) => ({ url: endpoints.podcast.view(id), method: 'POST' }),
    }),
    countPodcastPlay: build.mutation<{ counted: boolean; totalView?: number }, { id: string; listenedSeconds: number }>({
      query: ({ id, listenedSeconds }) => ({ url: endpoints.podcast.play(id), method: 'POST', body: { listenedSeconds } }),
    }),
  }),
});

export const { useGetClipFeedInfiniteQuery, useGetClipRailQuery, useMarkClipSeenMutation, useGetClipQuery, useToggleClipLikeMutation, useToggleClipBookmarkMutation, useRecordClipViewMutation } =
  reelsApi;

/** All loaded pages of a podcast feed as one de-duplicated list (pages can shift when new items are published). */
export const flattenPodcastPages = (pages: { result: Podcast[] }[] | undefined): Podcast[] => {
  const seen = new Set<string>();
  const out: Podcast[] = [];
  for (const page of pages ?? []) {
    for (const clip of page.result) {
      if (seen.has(clip._id)) continue;
      seen.add(clip._id);
      out.push(clip);
    }
  }
  return out;
};
