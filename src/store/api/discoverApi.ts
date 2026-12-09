import { endpoints } from '@/services/api/endpoints';
import type { Paginated } from '@/types/api';
import type { Broadcaster } from '@/types/broadcaster';
import type { Category, LiveSessionSummary, Podcast } from '@/types/models';
import { fromPopulatedPodcast, isClip, normalizePodcast } from '@/utils/podcast';
import { baseApi, type ApiErrorShape } from './baseApi';

/** Results per page for search and the category feed. */
export const DISCOVER_PAGE_SIZE = 20;
/** Hosts shown in Top Favorites (home rail + "See all"). */
const TOP_FAVORITES_LIMIT = 30;
/** Search boxes send at most this many characters. */
export const SEARCH_MAX_LENGTH = 60;

export type CategorySort = 'newest' | 'popular';

interface CategoryDoc {
  _id: string;
  name: string;
  category_image?: string;
}
interface TopCreatorDoc {
  creatorId: string;
  name: string;
  profile_image?: string;
  profile_cover?: string;
  address?: string;
  donationLink?: string;
  isLive?: boolean;
  totalViews?: number;
  totalPodcasts?: number;
  liveSession?: LiveSessionSummary | null;
}
interface StationDoc {
  _id: string;
  name: string;
  description?: string;
  profile_image?: string;
  cover_image?: string;
  address?: string;
  donationUrl?: string;
  isLive?: boolean;
  totalViews?: number;
  liveSession?: LiveSessionSummary | null;
}

const orUndefined = (v?: string | null) => (v && v.trim() ? v : undefined);

const fromCreator = (c: TopCreatorDoc): Broadcaster => ({
  id: c.creatorId,
  kind: 'creator',
  name: c.name,
  avatar: orUndefined(c.profile_image),
  cover: orUndefined(c.profile_cover),
  address: orUndefined(c.address),
  donationUrl: orUndefined(c.donationLink),
  isLive: Boolean(c.isLive),
  live: c.isLive && c.liveSession ? c.liveSession : undefined,
  totalViews: c.totalViews ?? 0,
  podcastCount: c.totalPodcasts ?? 0,
});

const fromStation = (s: StationDoc): Broadcaster => ({
  id: s._id,
  kind: 'station',
  name: s.name,
  description: orUndefined(s.description),
  avatar: orUndefined(s.profile_image),
  cover: orUndefined(s.cover_image),
  address: orUndefined(s.address),
  donationUrl: orUndefined(s.donationUrl),
  isLive: Boolean(s.isLive),
  live: s.isLive && s.liveSession ? s.liveSession : undefined,
  totalViews: s.totalViews ?? 0,
  podcastCount: 0,
});

const nextPage = (last: Paginated<unknown>) => (last.meta.page < last.meta.totalPage ? last.meta.page + 1 : undefined);

/**
 * Discover — live backend: home categories, Top Favorites, search and the category screen.
 *
 * - `getCategoryList`      GET /category/all-categories?limit=100
 * - `getTopFavorites`      GET /station/get-station + /creator/get-top-creators  (station first, then live → most viewed)
 * - `searchCreators`       GET /creator/get-top-creators?searchTerm=  (+ the station when its name matches)
 * - `searchPodcasts`       GET /podcast/all?searchTerm=&type=episode|clip&page=   (infinite; title, description or owner name).
 *   Clips never mix into the content results (client rule): they are searched only under the Praise Clips filter.
 * - `getCategoryFeed`      GET /podcast/all?type=episode&category=&sort=&page=   (infinite)
 */
/** Search results are either content (episodes) or Praise Clips, never both. */
export type SearchPodcastType = 'episode' | 'clip';

export const discoverApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getCategoryList: build.query<Category[], void>({
      query: () => ({ url: endpoints.category.all, params: { limit: 100 } }),
      transformResponse: (res: Paginated<CategoryDoc>) => res.result.map((c) => ({ _id: c._id, name: c.name, category_image: c.category_image ?? '' })),
      providesTags: ['Category'],
      keepUnusedDataFor: 600,
    }),

    getTopFavorites: build.query<Broadcaster[], void>({
      async queryFn(_arg, _api, _extra, baseQuery) {
        const [station, creators] = await Promise.all([baseQuery(endpoints.station.get), baseQuery({ url: endpoints.creator.top, params: { limit: TOP_FAVORITES_LIMIT } })]);
        // One side failing still shows the other; both failing is an error.
        if (creators.error && station.error) return { error: creators.error as ApiErrorShape };
        const list: Broadcaster[] = [];
        if (station.data) list.push(fromStation(station.data as StationDoc));
        if (creators.data) list.push(...(creators.data as Paginated<TopCreatorDoc>).result.map(fromCreator));
        // Live hosts first; the server already sorts creators by views.
        return { data: [...list.filter((b) => b.isLive), ...list.filter((b) => !b.isLive)] };
      },
      providesTags: [{ type: 'Broadcaster', id: 'TOP' }],
      keepUnusedDataFor: 120,
    }),

    searchCreators: build.query<Broadcaster[], string>({
      async queryFn(term, _api, _extra, baseQuery) {
        const [creators, station] = await Promise.all([baseQuery({ url: endpoints.creator.top, params: { searchTerm: term, limit: DISCOVER_PAGE_SIZE } }), baseQuery(endpoints.station.get)]);
        if (creators.error) return { error: creators.error as ApiErrorShape };
        const list = (creators.data as Paginated<TopCreatorDoc>).result.map(fromCreator);
        const s = station.data as StationDoc | undefined;
        if (s?.name?.toLowerCase().includes(term.toLowerCase())) list.unshift(fromStation(s));
        return { data: list };
      },
      keepUnusedDataFor: 60,
    }),

    searchPodcasts: build.infiniteQuery<Paginated<Podcast>, { term: string; type: SearchPodcastType }, number>({
      infiniteQueryOptions: { initialPageParam: 1, getNextPageParam: nextPage },
      query: ({ queryArg: { term, type }, pageParam }) => ({ url: endpoints.podcast.all, params: { searchTerm: term, type, page: pageParam, limit: DISCOVER_PAGE_SIZE } }),
      // Untyped legacy rows are classified by length here too, so a clip can never slip into the other list.
      transformResponse: (res: Paginated<Podcast>, _meta, { queryArg: { type } }) => ({
        meta: res.meta,
        result: res.result.map(fromPopulatedPodcast).filter((p) => isClip(p) === (type === 'clip')),
      }),
      providesTags: [{ type: 'Podcast', id: 'LIST' }],
      keepUnusedDataFor: 60,
    }),

    getCategoryFeed: build.infiniteQuery<Paginated<Podcast>, { categoryId: string; sort: CategorySort }, number>({
      infiniteQueryOptions: { initialPageParam: 1, getNextPageParam: nextPage },
      query: ({ queryArg: { categoryId, sort }, pageParam }) => ({
        url: endpoints.podcast.all,
        params: { type: 'episode', category: categoryId, page: pageParam, limit: DISCOVER_PAGE_SIZE, ...(sort === 'popular' ? { sort: 'popular' } : {}) },
      }),
      // Older servers ignore `category`: keep only this category's episodes.
      transformResponse: (res: Paginated<Podcast>, _meta, { queryArg: { categoryId } }) => ({
        meta: res.meta,
        result: res.result.filter((p) => !p.category?._id || p.category._id === categoryId).map((p) => normalizePodcast(p, 'episode')),
      }),
      providesTags: [
        { type: 'Episode', id: 'category' },
        { type: 'Podcast', id: 'LIST' },
      ],
    }),
  }),
});

export const { useGetCategoryListQuery, useGetTopFavoritesQuery, useSearchCreatorsQuery, useSearchPodcastsInfiniteQuery, useGetCategoryFeedInfiniteQuery } = discoverApi;
