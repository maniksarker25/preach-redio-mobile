import { FlashList } from '@shopify/flash-list';
import { ChevronLeft, Clock, SearchX, X } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, View } from 'react-native';
import type { RootScreenProps } from '@/app/navigation/types';
import { CategoryPill } from '@/components/cards/CategoryPill';
import { Avatar } from '@/components/common/Avatar';
import { AppText } from '@/components/common/AppText';
import { Chip } from '@/components/common/Chip';
import { IconButton } from '@/components/common/IconButton';
import { EmptyState, ErrorState } from '@/components/common/States';
import { Touchable } from '@/components/common/Touchable';
import { ListSkeleton } from '@/components/layouts/ListSkeleton';
import { Screen } from '@/components/layouts/Screen';
import { useBottomSpace } from '@/hooks/useBottomSpace';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useMediaActions } from '@/hooks/useMediaActions';
import { flattenPodcastPages } from '@/store/api/reelsApi';
import { SEARCH_MAX_LENGTH, useGetCategoryListQuery, useGetTopFavoritesQuery, useSearchCreatorsQuery, useSearchPodcastsInfiniteQuery } from '@/store/api/discoverApi';
import { useLibraryStore } from '@/store/libraryStore';
import { colors, GUTTER } from '@/theme';
import type { Broadcaster } from '@/types/broadcaster';
import type { Podcast } from '@/types/models';
import { SearchInput } from '../components/SearchInput';
import { CreatorResult, PodcastResult } from '../components/SearchResultCards';

/** `all` = creators + content. Praise Clips are only searched under their own filter (client rule). */
type Filter = 'all' | 'podcasts' | 'clips' | 'creators';
type Row = { kind: 'creator'; item: Broadcaster } | { kind: 'podcast'; item: Podcast };

const SectionTitle = ({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) => (
  <View className="mb-3 mt-7 flex-row items-center justify-between">
    <AppText variant="h3">{title}</AppText>
    {action && onAction ? (
      <Touchable onPress={onAction} className="py-1 pl-3">
        <AppText variant="label" tone="muted">
          {action}
        </AppText>
      </Touchable>
    ) : null}
  </View>
);

/**
 * Search — one box for content, Praise Clips and creators (live backend). "All" lists creators first, then
 * content (episodes). Clips never show there: only the Praise Clips filter searches them, so they don't mix
 * into listening. Content and clips match the title, description or owner name and load page by page;
 * creators are approved creators plus the station.
 */
export function SearchScreen({ navigation }: RootScreenProps<'Search'>) {
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const debounced = useDebouncedValue(term.trim(), 300);
  const searching = debounced.length >= 2;
  const creatorResults = useSearchCreatorsQuery(debounced, { skip: !searching });
  const contentResults = useSearchPodcastsInfiniteQuery({ term: debounced, type: 'episode' }, { skip: !searching });
  // Clips are fetched only once their filter is opened.
  const clipResults = useSearchPodcastsInfiniteQuery({ term: debounced, type: 'clip' }, { skip: !searching || filter !== 'clips' });
  const podcastResults = filter === 'clips' ? clipResults : contentResults;
  const podcasts = useMemo(() => flattenPodcastPages(podcastResults.data?.pages), [podcastResults.data?.pages]);
  const categories = useGetCategoryListQuery();
  const creators = useGetTopFavoritesQuery();
  const recent = useLibraryStore((s) => s.recentSearches);
  const { addRecentSearch, removeRecentSearch, clearRecentSearches } = useLibraryStore.getState();
  const { play } = useMediaActions();
  const bottom = useBottomSpace(false);

  const remember = useCallback(() => addRecentSearch(debounced), [addRecentSearch, debounced]);

  const rows = useMemo<Row[]>(() => {
    const c: Row[] = filter === 'all' || filter === 'creators' ? (creatorResults.data ?? []).map((item) => ({ kind: 'creator', item })) : [];
    const p: Row[] = filter === 'creators' ? [] : podcasts.map((item) => ({ kind: 'podcast', item }));
    return [...c, ...p];
  }, [filter, creatorResults.data, podcasts]);

  const counts = {
    creators: creatorResults.data?.length ?? 0,
    podcasts: contentResults.data?.pages[0]?.meta.total ?? 0,
    clips: clipResults.data?.pages[0]?.meta.total ?? 0,
  };

  // Loading / error for what the current filter shows.
  const showCreators = filter === 'all' || filter === 'creators';
  const showPodcasts = filter !== 'creators';
  const loading = (showCreators && creatorResults.isFetching && !creatorResults.data) || (showPodcasts && podcastResults.isLoading);
  const failed = (!showCreators || creatorResults.isError) && (!showPodcasts || podcastResults.isError);
  const retry = () => {
    if (creatorResults.isError) void creatorResults.refetch();
    if (podcastResults.isError) void podcastResults.refetch();
  };

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = podcastResults;
  const loadMore = useCallback(() => {
    if (showPodcasts && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, showPodcasts]);

  const openProfile = (b: Broadcaster) => navigation.navigate('BroadcasterProfile', { kind: b.kind, id: b.id, name: b.name, avatar: b.avatar });
  const openCreator = (b: Broadcaster) => {
    remember();
    openProfile(b);
  };
  const openPodcast = (p: Podcast) => {
    remember();
    play(p);
  };

  return (
    <Screen>
      <View className="flex-row items-center gap-1 pb-2 pt-2" style={{ paddingLeft: GUTTER - 8, paddingRight: GUTTER }}>
        <IconButton icon={ChevronLeft} size={24} onPress={() => navigation.goBack()} accessibilityLabel="Go back" />
        <View className="flex-1">
          <SearchInput value={term} onChangeText={(t) => setTerm(t.slice(0, SEARCH_MAX_LENGTH))} onSubmit={remember} autoFocus />
        </View>
      </View>

      {!searching ? (
        <ScrollView keyboardShouldPersistTaps="handled" onScrollBeginDrag={Keyboard.dismiss} contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: bottom }}>
          {recent.length ? (
            <>
              <SectionTitle title="Recent searches" action="Clear" onAction={clearRecentSearches} />
              {recent.map((r) => (
                <Touchable key={r} onPress={() => setTerm(r)} className="flex-row items-center py-2.5" accessibilityLabel={`Search for ${r}`}>
                  <Clock size={17} color={colors.text.muted} />
                  <AppText variant="body" tone="secondary" className="ml-3 flex-1">
                    {r}
                  </AppText>
                  <Touchable onPress={() => removeRecentSearch(r)} accessibilityLabel={`Remove ${r}`} className="p-1">
                    <X size={16} color={colors.text.faint} />
                  </Touchable>
                </Touchable>
              ))}
            </>
          ) : null}

          {creators.data?.length ? (
            <>
              <SectionTitle title="Popular creators" />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16 }}>
                {creators.data.slice(0, 8).map((b) => (
                  <Touchable key={`${b.kind}:${b.id}`} onPress={() => openProfile(b)} className="w-[76px] items-center" accessibilityLabel={b.name}>
                    <Avatar uri={b.avatar} name={b.name} size={68} live={b.isLive} ring={!b.isLive} />
                    <AppText variant="caption" tone="secondary" numberOfLines={2} className="mt-2 text-center">
                      {b.name}
                    </AppText>
                  </Touchable>
                ))}
              </ScrollView>
            </>
          ) : null}

          {categories.data?.length ? (
            <>
              <SectionTitle title="Browse categories" />
              <View className="flex-row flex-wrap gap-2.5">
                {categories.data.map((c) => (
                  <CategoryPill key={c._id} category={c} onPress={() => navigation.navigate('Category', { id: c._id, name: c.name })} />
                ))}
              </View>
            </>
          ) : null}
        </ScrollView>
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="grow-0" contentContainerStyle={{ gap: 8, paddingHorizontal: GUTTER, paddingTop: 8, paddingBottom: 8 }}>
            <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
            <Chip label={`Content${counts.podcasts ? ` · ${counts.podcasts}` : ''}`} selected={filter === 'podcasts'} onPress={() => setFilter('podcasts')} />
            <Chip label={`Praise Clips${counts.clips ? ` · ${counts.clips}` : ''}`} selected={filter === 'clips'} onPress={() => setFilter('clips')} />
            <Chip label={`Creators${counts.creators ? ` · ${counts.creators}` : ''}`} selected={filter === 'creators'} onPress={() => setFilter('creators')} />
          </ScrollView>
          {loading && !rows.length ? (
            <ListSkeleton rows={6} />
          ) : failed && !rows.length ? (
            <ErrorState onRetry={retry} />
          ) : (
            <FlashList
              data={rows}
              keyboardShouldPersistTaps="handled"
              onScrollBeginDrag={Keyboard.dismiss}
              keyExtractor={(r) => (r.kind === 'creator' ? `creator-${r.item.kind}-${r.item.id}` : `podcast-${r.item._id}`)}
              onEndReached={loadMore}
              onEndReachedThreshold={0.6}
              ListFooterComponent={
                isFetchingNextPage && showPodcasts ? (
                  <View className="py-4">
                    <ActivityIndicator color={colors.white} />
                  </View>
                ) : null
              }
              getItemType={(r) => r.kind}
              contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: 4, paddingBottom: bottom }}
              ListEmptyComponent={
                loading || (showPodcasts && hasNextPage) ? null : <EmptyState icon={SearchX} title={`No results for “${debounced}”`} message="Check the spelling or try another word." />
              }
              renderItem={({ item }) =>
                item.kind === 'creator' ? <CreatorResult creator={item.item} query={debounced} onPress={openCreator} /> : <PodcastResult podcast={item.item} query={debounced} onPress={openPodcast} />
              }
            />
          )}
        </>
      )}
    </Screen>
  );
}
