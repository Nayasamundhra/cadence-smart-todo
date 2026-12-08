import { Linking, Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { CalendarCheck, ListChecks, Repeat, type LucideIcon } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { env } from '@/lib/env';
import { APP_NAME } from '@/lib/appInfo';
import { SocialButtons } from './SocialButtons';

const VALUES: { icon: LucideIcon; text: string }[] = [
  { icon: ListChecks, text: 'Capture tasks in a few words' },
  { icon: CalendarCheck, text: 'Plan the day around what matters' },
  { icon: Repeat, text: 'Keep going with habits and goals' },
];

function LegalLink({ label, url }: { label: string; url: string | undefined }) {
  return (
    <Pressable
      disabled={!url}
      onPress={() => url && void Linking.openURL(url)}
      accessibilityRole="link"
      accessibilityLabel={label}
    >
      <Text variant="caption" color={url ? 'accent' : 'textSecondary'}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Screen 2: the first screen a signed-out person sees. */
export function WelcomeScreen() {
  const { colors, space, layout } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View testID="welcome" style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: layout.screenPadding,
          paddingTop: space[10],
          paddingBottom: insets.bottom + space[6],
          gap: space[8],
        }}
      >
        <View style={{ gap: space[4] }}>
          <Text variant="title2" color="accent">
            {APP_NAME}
          </Text>
          <Text variant="display" accessibilityRole="header">
            Plan less. Do more of what matters.
          </Text>
        </View>
        <View style={{ gap: space[4] }}>
          {VALUES.map(({ icon: Icon, text }) => (
            <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
              <Icon size={20} color={colors.accent} />
              <Text variant="body">{text}</Text>
            </View>
          ))}
        </View>
        <View style={{ flex: 1 }} />
        <View style={{ gap: space[3] }}>
          <Button
            label="Create account"
            size="lg"
            onPress={() => router.push('/sign-up')}
            testID="create-account"
          />
          <Button
            label="I already have an account"
            variant="ghost"
            onPress={() => router.push('/login')}
            testID="have-account"
          />
          <SocialButtons />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space[4] }}>
          <LegalLink label="Terms" url={env.EXPO_PUBLIC_TERMS_URL} />
          <LegalLink label="Privacy" url={env.EXPO_PUBLIC_PRIVACY_URL} />
        </View>
      </ScrollView>
    </View>
  );
}
