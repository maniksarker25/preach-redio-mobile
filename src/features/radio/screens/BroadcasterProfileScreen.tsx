import { HandHeart, Headphones, MapPin, Mic2, Radio, Share2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, useWindowDimensions, View } from 'react-native';
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootScreenProps } from '@/app/navigation/types';
import { EpisodeRow } from '@/components/cards/EpisodeRow';
import { ReelCard } from '@/components/cards/ReelCard';
import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { LiveBadge } from '@/components/common/LiveBadge';
import { SegmentedTabs } from '@/components/common/SegmentedTabs';
import { Touchable } from '@/components/common/Touchable';
import { EmptyState, ErrorState, Skeleton } from '@/components/common/States';
import { ListSkeleton } from '@/components/layouts/ListSkeleton';
import { ScreenHeader } from '@/components/layouts/ScreenHeader';
import { Screen } from '@/components/layouts/Screen';
import { Artwork } from '@/components/media/Artwork';
import { useBottomSpace } from '@/hooks/useBottomSpace';
import { useMediaActions } from '@/hooks/useMediaActions';
import { flattenPodcastPages } from '@/store/api/reelsApi';
import { useGetCreatorProfileQuery, useGetOwnerPodcastsInfiniteQuery, useGetPastLivesInfiniteQuery, useGetStationProfileQuery, type PastLive } from '@/store/api/profilesApi';
import { colors, GUTTER } from '@/theme';
import { formatCount, formatLength, timeAgo } from '@/utils/format';
import { shareText } from '@/utils/share';

type Tab = 'messages' | 'clips' | 'live';
const TAB_LABELS: Record<Tab, string> = { messages: 'Messages', clips: 'Clips', live: 'Past lives' };
/** Past lives are the station's broadcasts; a creator's profile shows messages and clips only. */
const tabsFor = (kind: 'creator' | 'station'): Tab[] => (kind === 'station' ? ['messages', 'clips', 'live'] : ['messages', 'clips']);

const COVER_H = 260;

/**
 * Creator / station profile — live (opened from the player, Preach Clips and podcast detail).
 * Cover, identity, plays and message count, Give (donation link), and their messages and clips,
 * paged ("Show more"). The header uses the name/avatar passed in, so it never starts blank.
 */
/** One recorded broadcast: 16:9 thumbnail with its length, then title and when it aired. */
const PastLiveRow = ({ live, thumbWidth, onPress }: { live: PastLive; thumbWidth: number; onPress: (l: PastLive) => void }) => (
  <Touchable onPress={() => onPress(live)} className="flex-row gap-3" accessibilityLabel={`Play recording: ${live.title}`}>
    <Artwork uri={live.cover} width={thumbWidth} height={Math.round((thumbWidth * 9) / 16)} radius={10} fit="contain">
      <View className="absolute bottom-1.5 right-1.5 flex-row items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5">
        <Radio size={11} color={colors.white} />
        <AppText variant="caption" tone="white" className="text-[11px]">
          {live.durationSec ? formatLength(live.durationSec) : 'Recording'}
        </AppText>
      </View>
    </Artwork>
    <View className="flex-1 pt-0.5">
      <AppText variant="title" numberOfLines={2}>
        {live.title}
      </AppText>
      {live.startedAt ? (
        <AppText variant="caption" tone="muted" className="mt-1">
          Aired {timeAgo(live.startedAt)}
        </AppText>
      ) : null}
    </View>
  </Touchable>
);

export function BroadcasterProfileScreen({ route, navigation }: RootScreenProps<'BroadcasterProfile'>) {
  const { kind, id } = route.params;
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace(false);
  const { play, openDetail } = useMediaActions();
  const [tab, setTab] = useState<Tab>('messages');

  const creator = useGetCreatorProfileQuery(id, { skip: kind !== 'creator' });
  const station = useGetStationProfileQuery(undefined, { skip: kind !== 'station' });
  const profile = kind === 'creator' ? creator : station;
  const p = profile.data;
  const name = p?.name ?? route.params.name ?? '';
  const avatar = p?.avatar ?? route.params.avatar;

  const episodesQuery = useGetOwnerPodcastsInfiniteQuery({ kind, id, type: 'episode' });
  const clipsQuery = useGetOwnerPodcastsInfiniteQuery({ kind, id, type: 'clip' });
  const episodes = useMemo(() => flattenPodcastPages(episodesQuery.data?.pages), [episodesQuery.data?.pages]);
  const clips = useMemo(() => flattenPodcastPages(clipsQuery.data?.pages), [clipsQuery.data?.pages]);
  const episodeCount = episodesQuery.data?.pages[0]?.meta.total ?? 0;
  const clipCount = clipsQuery.data?.pages[0]?.meta.total ?? 0;
  const livesQuery = useGetPastLivesInfiniteQuery({ kind, id }, { skip: kind !== 'station' });
  const lives = useMemo(() => (livesQuery.data?.pages ?? []).flatMap((pg) => pg.result), [livesQuery.data?.pages]);
  const liveCount = livesQuery.data?.pages[0]?.meta.total ?? 0;
  const counts: Record<Tab, number> = { messages: episodeCount, clips: clipCount, live: liveCount };
  const openRecording = (l: PastLive) => navigation.navigate('LiveRecording', { url: l.recordingUrl, title: l.title, ownerName: name, startedAt: l.startedAt, durationSec: l.durationSec });

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const coverStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(scrollY.value, [-150, 0, COVER_H], [-75, 0, COVER_H * 0.5]) }, { scale: interpolate(scrollY.value, [-150, 0], [1.5, 1], 'clamp') }],
  }));
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [COVER_H - 120, COVER_H - 60], [0, 1], 'clamp') }));

  if (profile.isError && !p) {
    const gone = (profile.error as { status?: number } | undefined)?.status === 404;
    return (
      <Screen>
        <ScreenHeader />
        {gone ? <EmptyState icon={Mic2} title="Profile not available" message="This preacher’s profile isn’t public." /> : <ErrorState onRetry={() => void profile.refetch()} />}
      </Screen>
    );
  }

  const active = tab === 'messages' ? episodesQuery : tab === 'clips' ? clipsQuery : livesQuery;
  const showMore = active.hasNextPage ? (
    <View className="mt-2 items-center" style={{ paddingHorizontal: GUTTER }}>
      {active.isFetchingNextPage ? <ActivityIndicator color={colors.white} /> : <Button label="Show more" variant="secondary" size="sm" onPress={() => void active.fetchNextPage()} />}
    </View>
  ) : null;

  return (
    <Screen safeTop={false}>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, coverStyle]}>
        <Artwork uri={p?.cover ?? avatar} width={width} height={COVER_H + insets.top} radius={0} priority="high" />
      </Animated.View>

      <View className="absolute left-0 right-0 top-0 z-10" style={{ paddingTop: insets.top }}>
        <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.ink[900] }, barStyle]} />
        <ScreenHeader
          title={undefined}
          right={name ? <IconButton icon={Share2} variant="glass" onPress={() => void shareText(`Listen to ${name} on Preach Radio\nhttps://preachradio.com`)} accessibilityLabel="Share" /> : null}
        />
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', bottom: 0, left: 64, right: 64, height: 56, alignItems: 'center', justifyContent: 'center' }, barStyle]}>
          <AppText variant="title" numberOfLines={1}>
            {name}
          </AppText>
        </Animated.View>
      </View>

      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: COVER_H + insets.top - 56, paddingBottom: bottom }}>
        <View className="rounded-t-[32px] bg-ink-900" style={{ paddingHorizontal: GUTTER }}>
          <View className="-mt-12 flex-row items-end">
            <Avatar uri={avatar} name={name || 'Preach Radio'} size={100} live={p?.isLive} ring={!p?.isLive} />
            {p?.isLive ? <LiveBadge className="mb-2 ml-3" /> : null}
          </View>

          {name ? (
            <View className="mt-4 flex-row items-center gap-2">
              <AppText variant="h1" className="shrink">
                {name}
              </AppText>
              {kind === 'station' ? <Radio size={18} color={colors.brand[400]} /> : <Mic2 size={18} color={colors.brand[400]} />}
            </View>
          ) : (
            <Skeleton width={220} height={26} style={{ marginTop: 16 }} />
          )}

          {!p ? (
            <Skeleton width={180} height={14} style={{ marginTop: 10 }} />
          ) : (
            <>
              <View className="mt-2 flex-row flex-wrap items-center gap-x-4 gap-y-1">
                <AppText variant="caption" tone="brand">
                  {kind === 'station' ? 'Official station' : 'Preacher'}
                </AppText>
                {p.address ? (
                  <View className="flex-row items-center gap-1.5">
                    <MapPin size={13} color={colors.text.muted} />
                    <AppText variant="caption" tone="secondary">
                      {p.address}
                    </AppText>
                  </View>
                ) : null}
                <View className="flex-row items-center gap-1.5">
                  <Headphones size={13} color={colors.text.muted} />
                  <AppText variant="caption" tone="secondary">
                    {formatCount(p.totalViews)} plays · {episodeCount} {episodeCount === 1 ? 'message' : 'messages'}
                  </AppText>
                </View>
              </View>
              {p.description ? (
                <AppText variant="bodySm" tone="secondary" className="mt-3">
                  {p.description}
                </AppText>
              ) : null}
              {p.donationUrl ? <Button label="Give" icon={HandHeart} variant="outline" onPress={() => void Linking.openURL(p.donationUrl!)} className="mt-4" fullWidth /> : null}
            </>
          )}

          <View className="mb-3 mt-7">
            <SegmentedTabs tabs={tabsFor(kind).map((key) => ({ key, label: `${TAB_LABELS[key]} · ${counts[key]}` }))} value={tab} onChange={setTab} />
          </View>
        </View>

        {tab === 'messages' ? (
          episodesQuery.isLoading ? (
            <ListSkeleton rows={4} />
          ) : episodesQuery.isError && !episodes.length ? (
            <ErrorState onRetry={() => void episodesQuery.refetch()} />
          ) : episodes.length ? (
            episodes.map((e) => <EpisodeRow key={e._id} podcast={e} hideOwner onPress={openDetail} onPlay={(x) => play(x, episodes)} />)
          ) : (
            <EmptyState icon={Headphones} title="No messages yet" />
          )
        ) : tab === 'live' ? (
          livesQuery.isLoading ? (
            <ListSkeleton rows={3} />
          ) : livesQuery.isError && !lives.length ? (
            <ErrorState onRetry={() => void livesQuery.refetch()} />
          ) : lives.length ? (
            <View className="gap-4" style={{ paddingHorizontal: GUTTER }}>
              {lives.map((l) => (
                <PastLiveRow key={l.id} live={l} thumbWidth={Math.round((width - GUTTER * 2) * 0.45)} onPress={openRecording} />
              ))}
            </View>
          ) : (
            <EmptyState icon={Radio} title="No past broadcasts" message="Recordings of live broadcasts will appear here." />
          )
        ) : clipsQuery.isLoading ? (
          <ListSkeleton rows={2} />
        ) : clipsQuery.isError && !clips.length ? (
          <ErrorState onRetry={() => void clipsQuery.refetch()} />
        ) : clips.length ? (
          <View className="flex-row flex-wrap gap-3" style={{ paddingHorizontal: GUTTER }}>
            {clips.map((c) => (
              <ReelCard key={c._id} podcast={c} width={(width - GUTTER * 2 - 24) / 3} onPress={(x) => play(x)} />
            ))}
          </View>
        ) : (
          <EmptyState icon={Headphones} title="No clips yet" />
        )}
        {showMore}
      </Animated.ScrollView>
    </Screen>
  );
}
