import { Headphones } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import type { RootScreenProps } from '@/app/navigation/types';
import { SegmentedTabs } from '@/components/common/SegmentedTabs';
import { EmptyState, ErrorState } from '@/components/common/States';
import { GridSkeleton } from '@/components/layouts/GridSkeleton';
import { PodcastGrid } from '@/components/layouts/PodcastGrid';
import { ScreenHeader } from '@/components/layouts/ScreenHeader';
import { Screen } from '@/components/layouts/Screen';
import { useBottomSpace } from '@/hooks/useBottomSpace';
import { useMediaActions } from '@/hooks/useMediaActions';
import { useGetCategoryFeedInfiniteQuery, useGetCategoryListQuery, type CategorySort } from '@/store/api/discoverApi';
import { flattenPodcastPages } from '@/store/api/reelsApi';
import { colors, GUTTER } from '@/theme';

const SORTS = [
  { key: 'newest', label: 'Newest' },
  { key: 'popular', label: 'Most played' },
] as const;

/**
 * Category: every message (episode) in the category, newest or most played — live backend, paged as
 * the user scrolls, with pull-to-refresh. No sub-categories in the app.
 */
export function CategoryScreen({ route }: RootScreenProps<'Category'>) {
  const { id, name } = route.params;
  // The name comes with the route; deep links / old routes fall back to the cached category list.
  const { data: categories } = useGetCategoryListQuery(undefined, { skip: Boolean(name) });
  const title = name ?? categories?.find((c) => c._id === id)?.name ?? 'Category';
  const [sort, setSort] = useState<CategorySort>('newest');
  const feed = useGetCategoryFeedInfiniteQuery({ categoryId: id, sort });
  const episodes = useMemo(() => flattenPodcastPages(feed.data?.pages), [feed.data?.pages]);
  const { play } = useMediaActions();
  const bottom = useBottomSpace(false);

  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = feed;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  return (
    <Screen>
      <ScreenHeader title={title} />
      <View className="pb-4" style={{ paddingHorizontal: GUTTER }}>
        <SegmentedTabs tabs={SORTS} value={sort} onChange={setSort} />
      </View>
      {feed.isLoading ? (
        <GridSkeleton />
      ) : feed.isError && !episodes.length ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <PodcastGrid
          data={episodes}
          bottom={bottom}
          onPress={(p) => play(p)}
          onEndReached={loadMore}
          refreshing={feed.isFetching && !feed.isLoading && !isFetchingNextPage}
          onRefresh={() => void refetch()}
          footer={
            isFetchingNextPage ? (
              <View className="py-4">
                <ActivityIndicator color={colors.white} />
              </View>
            ) : null
          }
          empty={hasNextPage ? null : <EmptyState icon={Headphones} title="No messages here yet" message="New messages in this category will show up here." />}
        />
      )}
    </Screen>
  );
}
