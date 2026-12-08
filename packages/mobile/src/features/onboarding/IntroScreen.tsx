import { useRef, useState } from 'react';
import {
  ScrollView,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { CaptureIllustration, HabitIllustration, PlanIllustration } from './IntroIllustrations';

const PAGES = [
  { title: 'Capture it in a few words', Illustration: CaptureIllustration },
  { title: 'Plan the day around what matters', Illustration: PlanIllustration },
  { title: 'Keep going, one day at a time', Illustration: HabitIllustration },
] as const;

/** Screen 6: three swipeable pages. Skip is always visible; "Get started" continues to the preferences. */
export function IntroScreen() {
  const { colors, space, layout, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const scroll = useRef<{ scrollTo(o: { x: number; animated?: boolean }): void } | null>(null);
  const [page, setPage] = useState(0);
  const last = page === PAGES.length - 1;
  const next = () => router.push('/preferences');

  function onScrollEnd(e: NativeSyntheticEvent<NativeScrollEvent>) {
    setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  }

  return (
    <View testID="intro" style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <View style={{ alignItems: 'flex-end', padding: layout.screenPadding }}>
        <Button label="Skip" variant="ghost" size="sm" onPress={next} testID="intro-skip" />
      </View>
      <ScrollView
        ref={(r) => {
          scroll.current = r;
        }}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        style={{ flex: 1 }}
      >
        {PAGES.map(({ title, Illustration }) => (
          <View
            key={title}
            style={{
              width,
              paddingHorizontal: layout.screenPadding,
              justifyContent: 'center',
              gap: space[8],
            }}
          >
            <Illustration />
            <Text variant="display" accessibilityRole="header">
              {title}
            </Text>
          </View>
        ))}
      </ScrollView>
      <View
        style={{
          paddingHorizontal: layout.screenPadding,
          paddingBottom: insets.bottom + space[6],
          gap: space[5],
        }}
      >
        <View
          style={{ flexDirection: 'row', justifyContent: 'center', gap: space[2] }}
          accessibilityLabel={`Page ${page + 1} of ${PAGES.length}`}
        >
          {PAGES.map((p, i) => (
            <View
              key={p.title}
              style={{
                width: space[2],
                height: space[2],
                borderRadius: radius.full,
                backgroundColor: i === page ? colors.accent : colors.borderStrong,
              }}
            />
          ))}
        </View>
        <Button
          label={last ? 'Get started' : 'Next'}
          size="lg"
          onPress={() => {
            if (last) next();
            else scroll.current?.scrollTo({ x: width * (page + 1), animated: true });
          }}
          testID="intro-next"
        />
      </View>
    </View>
  );
}
