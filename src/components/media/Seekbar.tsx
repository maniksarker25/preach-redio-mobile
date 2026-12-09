import { memo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { AppText } from '@/components/common/AppText';
import { colors } from '@/theme';
import { formatClock } from '@/utils/format';

interface SeekbarProps {
  position: number;
  duration: number;
  /** Hide the time labels (e.g. compact video overlays). */
  compact?: boolean;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Playback progress with elapsed / remaining time. Display only: listeners can't drag or tap it to
 * jump (client rule); the ±10 s buttons are the only way to move.
 */
export const Seekbar = memo(function Seekbar({ position, duration, compact }: SeekbarProps) {
  const [width, setWidth] = useState(0);
  const ratio = duration > 0 ? clamp(position / duration, 0, 1) : 0;

  return (
    <View>
      <View
        className="h-7 justify-center"
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Playback position"
        accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(position), text: formatClock(position) }}
      >
        <View style={{ height: 4, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' }}>
          <View style={{ width: `${ratio * 100}%`, height: '100%', backgroundColor: colors.white }} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: ratio * width - 6, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.white }} />
      </View>
      {compact ? null : (
        <View className="mt-1 flex-row justify-between">
          <AppText variant="caption" tone="secondary" style={{ fontVariant: ['tabular-nums'] }}>
            {formatClock(position)}
          </AppText>
          <AppText variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
            -{formatClock(Math.max(0, duration - position))}
          </AppText>
        </View>
      )}
    </View>
  );
});

/** Thin, non-interactive progress line (cards, mini-player). */
export const ProgressLine = memo(function ProgressLine({ ratio, height = 3, color = colors.brand[500] }: { ratio: number; height?: number; color?: string }) {
  return (
    <View style={{ height, borderRadius: height, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
      <View style={{ width: `${clamp(ratio, 0, 1) * 100}%`, height: '100%', backgroundColor: color, borderRadius: height }} />
    </View>
  );
});
