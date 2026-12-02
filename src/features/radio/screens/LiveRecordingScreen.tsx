import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Radio } from 'lucide-react-native';
import { useEffect } from 'react';
import { ActivityIndicator, useWindowDimensions, View } from 'react-native';
import type { RootScreenProps } from '@/app/navigation/types';
import { AppText } from '@/components/common/AppText';
import { EmptyState } from '@/components/common/States';
import { ScreenHeader } from '@/components/layouts/ScreenHeader';
import { Screen } from '@/components/layouts/Screen';
import { usePlayerStore } from '@/store/playerStore';
import { colors, GUTTER } from '@/theme';
import { formatLength, timeAgo } from '@/utils/format';

/**
 * Plays a past live's recording (native controls: play/pause, seek, full screen).
 * Pauses the podcast player so two things don't play at once.
 */
export function LiveRecordingScreen({ route }: RootScreenProps<'LiveRecording'>) {
  const { url, title, ownerName, startedAt, durationSec } = route.params;
  const { width } = useWindowDimensions();
  const player = useVideoPlayer(url, (p) => {
    p.play();
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });

  useEffect(() => {
    usePlayerStore.getState().pause();
  }, []);

  const height = (width * 9) / 16;
  const meta = [ownerName, startedAt ? timeAgo(startedAt) : null, durationSec ? formatLength(durationSec) : null].filter(Boolean).join(' · ');

  return (
    <Screen>
      <ScreenHeader title="Past live" />
      {status === 'error' ? (
        <EmptyState icon={Radio} title="Recording unavailable" message="This recording can’t be played right now. It may have expired or been removed." />
      ) : (
        <>
          <View style={{ width, height, backgroundColor: colors.black }}>
            <VideoView player={player} style={{ width, height }} contentFit="contain" nativeControls fullscreenOptions={{ enable: true }} allowsPictureInPicture={false} />
            {status === 'loading' ? (
              <View className="absolute inset-0 items-center justify-center" pointerEvents="none">
                <ActivityIndicator color={colors.white} size="large" />
              </View>
            ) : null}
          </View>
          <View style={{ padding: GUTTER }}>
            <AppText variant="h2">{title}</AppText>
            {meta ? (
              <AppText variant="caption" tone="muted" className="mt-1.5">
                {meta}
              </AppText>
            ) : null}
          </View>
        </>
      )}
    </Screen>
  );
}
