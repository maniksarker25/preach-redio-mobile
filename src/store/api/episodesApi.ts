import { endpoints } from '@/services/api/endpoints';
import type { Paginated } from '@/types/api';
import type { Podcast } from '@/types/models';
import { normalizePodcast } from '@/utils/podcast';
import { baseApi } from './baseApi';

/** `newest` → home "Just In", `popular` → home "Faith Hits" (most viewed first). */
export type EpisodeSort = 'newest' | 'popular';

/** Episodes per page. The home rails show the first page; "See all" and the player queue page on from there. */
export const EPISODES_PAGE_SIZE = 10;
/** Home rails pick from this many newest / most viewed. */
const HOME_POOL = 30;

const episodeParams = (sort: EpisodeSort, page: number) => ({
  type: 'episode',
  page,
  limit: EPISODES_PAGE_SIZE,
  ...(sort === 'popular' ? { sort: 'popular' } : {}),
});

const normalizePage = (res: Paginated<Podcast>): Paginated<Podcast> => ({
  meta: res.meta,
  result: res.result.map((p) => normalizePodcast(p, 'episode')),
});

/**
 * Full episodes (not clips) — live backend.
 *
 * - `getEpisodeFeed`  GET /podcast/all?type=episode[&sort=popular]&page=  (infinite; home rails + "See all")
 * - `getEpisodePage`  same request for one page, used by the player to grow its queue outside React
 */
export const episodesApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getEpisodeFeed: build.infiniteQuery<Paginated<Podcast>, EpisodeSort, number>({
      infiniteQueryOptions: {
        initialPageParam: 1,
        getNextPageParam: (last) => (last.meta.page < last.meta.totalPage ? last.meta.page + 1 : undefined),
      },
      query: ({ queryArg, pageParam }) => ({ url: endpoints.podcast.all, params: episodeParams(queryArg, pageParam) }),
      transformResponse: normalizePage,
      providesTags: (_r, _e, sort) => [{ type: 'Episode', id: sort }],
    }),

    /** "More like this": newest episodes in the same category, without the one being viewed. */
    getRelatedEpisodes: build.query<Podcast[], { categoryId: string; excludeId: string }>({
      query: ({ categoryId, excludeId }) => ({ url: endpoints.podcast.all, params: { type: 'episode', category: categoryId, exclude: excludeId, limit: EPISODES_PAGE_SIZE } }),
      // Older servers ignore `exclude`: drop it here too.
      transformResponse: (res: Paginated<Podcast>, _meta, { excludeId }) => normalizePage(res).result.filter((p) => p._id !== excludeId),
      providesTags: [{ type: 'Episode', id: 'related' }],
    }),

    /**
     * Home rails, different on every load: a random 10 from the 30 newest (Just In) or the 30 most
     * viewed (Faith Hits). "See all" keeps the full sorted list (`getEpisodeFeed`).
     */
    getHomeRail: build.query<Podcast[], EpisodeSort>({
      query: (sort) => ({ url: endpoints.podcast.all, params: { type: 'episode', sort: 'random', from: sort, pool: HOME_POOL, limit: EPISODES_PAGE_SIZE } }),
      transformResponse: (res: Paginated<Podcast>) => normalizePage(res).result,
      providesTags: (_r, _e, sort) => [{ type: 'Episode', id: `rail:${sort}` }],
      keepUnusedDataFor: 30,
    }),

    /**
     * What plays next after `id`: the series' next episodes (in order) if it belongs to one, else random
     * episodes from the same category. `exclude` = already played / queued (never repeated).
     */
    getUpNext: build.query<{ mode: 'series' | 'random'; result: Podcast[] }, { id: string; exclude: string[] }>({
      query: ({ id, exclude }) => ({ url: endpoints.podcast.upNext(id), params: { limit: EPISODES_PAGE_SIZE, ...(exclude.length ? { exclude: exclude.join(',') } : {}) } }),
      transformResponse: (res: { mode: 'series' | 'random'; result: Podcast[] }) => ({ mode: res.mode, result: (res.result ?? []).map((p) => normalizePodcast(p, 'episode')) }),
      keepUnusedDataFor: 0,
    }),

    getEpisodePage: build.query<Paginated<Podcast>, { sort: EpisodeSort; page: number }>({
      query: ({ sort, page }) => ({ url: endpoints.podcast.all, params: episodeParams(sort, page) }),
      transformResponse: normalizePage,
      providesTags: (_r, _e, { sort }) => [{ type: 'Episode', id: sort }],
    }),
  }),
});

export const { useGetEpisodeFeedInfiniteQuery, useGetRelatedEpisodesQuery, useGetHomeRailQuery } = episodesApi;
