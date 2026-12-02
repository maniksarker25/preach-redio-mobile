import { endpoints } from '@/services/api/endpoints';
import type { Paginated } from '@/types/api';
import type { Podcast } from '@/types/models';
import { fromPopulatedPodcast } from '@/utils/podcast';
import { baseApi } from './baseApi';

export type OwnerKind = 'creator' | 'station';

/** A creator's or the station's public profile (what the profile page shows). */
export interface PublicProfile {
  id: string;
  kind: OwnerKind;
  name: string;
  avatar?: string;
  cover?: string;
  address?: string;
  description?: string;
  donationUrl?: string;
  isLive: boolean;
  totalViews: number;
}

interface CreatorDoc {
  _id: string;
  name: string;
  profile_image?: string;
  profile_cover?: string;
  address?: string;
  donationLink?: string;
  stats?: { totalViews: number; episodes: number; clips: number };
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
}

export const OWNER_PAGE_SIZE = 20;

/** A finished live broadcast with its recording. */
export interface PastLive {
  id: string;
  title: string;
  description?: string;
  cover?: string;
  recordingUrl: string;
  startedAt?: string;
  /** seconds */
  durationSec?: number;
}
interface LiveSessionDoc {
  _id: string;
  name?: string;
  description?: string;
  coverImage?: string;
  recording_presigned_url: string;
  session_started_at?: string | null;
  createdAt: string;
  duration?: number | null;
}

const orUndefined = (v?: string | null) => (v && v.trim() ? v : undefined);

/**
 * Creator / station profiles — live backend.
 *
 * - `getCreatorProfile`   GET /creator/single-creator/:id   (public fields + stats; 404 if not approved)
 * - `getStationProfile`   GET /station/get-station          (the official station)
 * - `getOwnerPodcasts`    GET /podcast/all?creator=|station=&type=&page=   (infinite; their messages / clips)
 * - `getPastLives`        GET /live-session/get-previous-live?station=|creator=&page=   (infinite; recorded lives)
 */
export const profilesApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getCreatorProfile: build.query<PublicProfile, string>({
      query: (id) => endpoints.creator.single(id),
      transformResponse: (c: CreatorDoc): PublicProfile => ({
        id: c._id,
        kind: 'creator',
        name: c.name,
        avatar: orUndefined(c.profile_image),
        cover: orUndefined(c.profile_cover),
        address: orUndefined(c.address),
        donationUrl: orUndefined(c.donationLink),
        isLive: false,
        totalViews: c.stats?.totalViews ?? 0,
      }),
      providesTags: (_r, _e, id) => [{ type: 'Broadcaster', id: `creator:${id}` }],
    }),

    getStationProfile: build.query<PublicProfile, void>({
      query: () => endpoints.station.get,
      transformResponse: (s: StationDoc): PublicProfile => ({
        id: s._id,
        kind: 'station',
        name: s.name,
        avatar: orUndefined(s.profile_image),
        cover: orUndefined(s.cover_image),
        address: orUndefined(s.address),
        description: orUndefined(s.description),
        donationUrl: orUndefined(s.donationUrl),
        isLive: Boolean(s.isLive),
        totalViews: s.totalViews ?? 0,
      }),
      providesTags: [{ type: 'Broadcaster', id: 'station' }],
    }),

    getOwnerPodcasts: build.infiniteQuery<Paginated<Podcast>, { kind: OwnerKind; id: string; type: 'episode' | 'clip' }, number>({
      infiniteQueryOptions: {
        initialPageParam: 1,
        getNextPageParam: (last) => (last.meta.page < last.meta.totalPage ? last.meta.page + 1 : undefined),
      },
      query: ({ queryArg: { kind, id, type }, pageParam }) => ({
        url: endpoints.podcast.all,
        params: { [kind]: id, type, page: pageParam, limit: OWNER_PAGE_SIZE },
      }),
      transformResponse: (res: Paginated<Podcast>) => ({ meta: res.meta, result: res.result.map(fromPopulatedPodcast) }),
      providesTags: [{ type: 'Podcast', id: 'LIST' }],
    }),

    getPastLives: build.infiniteQuery<Paginated<PastLive>, { kind: OwnerKind; id: string }, number>({
      infiniteQueryOptions: {
        initialPageParam: 1,
        getNextPageParam: (last) => (last.meta.page < last.meta.totalPage ? last.meta.page + 1 : undefined),
      },
      query: ({ queryArg: { kind, id }, pageParam }) => ({ url: endpoints.live.previous, params: { [kind]: id, page: pageParam, limit: OWNER_PAGE_SIZE } }),
      transformResponse: (res: Paginated<LiveSessionDoc>) => ({
        meta: res.meta,
        result: res.result.map((l): PastLive => ({
          id: l._id,
          title: l.name?.trim() || 'Live broadcast',
          description: orUndefined(l.description),
          cover: orUndefined(l.coverImage),
          recordingUrl: l.recording_presigned_url,
          startedAt: l.session_started_at ?? l.createdAt,
          durationSec: typeof l.duration === 'number' && l.duration > 0 ? l.duration : undefined,
        })),
      }),
    }),
  }),
});

export const { useGetCreatorProfileQuery, useGetStationProfileQuery, useGetOwnerPodcastsInfiniteQuery, useGetPastLivesInfiniteQuery } = profilesApi;
