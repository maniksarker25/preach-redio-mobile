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
import { claimMediaFocus, releaseMediaFocus } from '@/services/playback/mediaFocus';
import { colors, GUTTER } from '@/theme';
import { formatLength, timeAgo } from '@/utils/format';

const FOCUS_ID = 'live-recording';

/**
 * Plays a past live's recording (native controls: play/pause, seek, full screen).
 * Pauses the podcast player so two things don't play at once.
 */
export function LiveRecordingScreen({ route }: RootScreenProps<'LiveRecording'>) {
  const { url, title, ownerName, startedAt, durationSec } = route.params;
  const { width } = useWindowDimensions();
  const player = useVideoPlayer(url);
  const { status } = useEvent(player, 'statusChange', { status: player.status });

  // One sound at a time: starting (or resuming from the native controls) pauses the podcast player
  // and anything else; if something else starts, this pauses.
  useEffect(() => {
    const claim = () => claimMediaFocus(FOCUS_ID, () => player.pause());
    const sub = player.addListener('playingChange', ({ isPlaying }) => isPlaying && claim());
    claim();
    player.play();
    return () => {
      sub.remove();
      releaseMediaFocus(FOCUS_ID);
    };
  }, [player]);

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
