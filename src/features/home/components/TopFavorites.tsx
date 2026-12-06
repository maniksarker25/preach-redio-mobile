import { useNavigation } from '@react-navigation/native';
import { memo, useCallback, useEffect } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Avatar } from '@/components/common/Avatar';
import { AppText } from '@/components/common/AppText';
import { LiveBadge } from '@/components/common/LiveBadge';
import { Touchable } from '@/components/common/Touchable';
import { Rail } from '@/components/layouts/Rail';
import type { Broadcaster } from '@/types/broadcaster';

/** Red ring that pulses around a live host (Flutter `_pulseAnimation`). */
const PulseRing = () => {
  const s = useSharedValue(0);
  useEffect(() => {
    s.value = withRepeat(withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [s]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 + s.value * 0.06 }] }));
  return <Animated.View style={[{ position: 'absolute', width: 104, height: 104, borderRadius: 52, borderWidth: 3, borderColor: 'rgba(244,67,54,0.6)' }, style]} />;
};

const HostItem = memo(function HostItem({ host, onPress }: { host: Broadcaster; onPress: (h: Broadcaster) => void }) {
  return (
    <Touchable onPress={() => onPress(host)} className="w-[106px] items-center" accessibilityLabel={`${host.name}${host.isLive ? ', live now' : ''}`}>
      <View className="h-[106px] w-[106px] items-center justify-center">
        {host.isLive ? <PulseRing /> : null}
        <Avatar uri={host.avatar} name={host.name} size={96} />
        {host.isLive ? (
          <View className="absolute bottom-0">
            <LiveBadge size="sm" />
          </View>
        ) : null}
      </View>
      <AppText variant="label" numberOfLines={1} className="mt-2 px-1 text-center">
        {host.name}
      </AppText>
    </Touchable>
  );
});

/**
 * "Top Favorites": the station and approved creators, live ones first (pulsing ring + LIVE badge).
 * A tap opens the live profile. Joining a live broadcast from the app comes with Go Live (100ms).
 */
export const TopFavorites = memo(function TopFavorites({ hosts }: { hosts: Broadcaster[] }) {
  const navigation = useNavigation();
  const onPress = useCallback((h: Broadcaster) => navigation.navigate('BroadcasterProfile', { kind: h.kind, id: h.id, name: h.name, avatar: h.avatar }), [navigation]);
  return <Rail data={hosts} keyExtractor={(h) => `${h.kind}:${h.id}`} gap={6} renderItem={({ item }) => <HostItem host={item} onPress={onPress} />} />;
});
