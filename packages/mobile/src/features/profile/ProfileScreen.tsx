import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { ChevronRight, Settings } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useSignedInUser } from '@/features/auth/AuthProvider';
import { useSignOut } from '@/features/auth/useSignOut';

/**
 * Profile (screen 40), the part Phase 3 needs: who is signed in, a way to Settings, and Sign out.
 * The photo, time zone, plan, export, recently deleted, help and delete account arrive in Phase 10.
 */
export function ProfileScreen() {
  const { colors, space, layout } = useTheme();
  const router = useRouter();
  const user = useSignedInUser();
  const signOut = useSignOut();
  const name = user.displayName ?? user.email ?? 'Account';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-profile">
      <ScreenHeader title="Profile" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: layout.screenPadding, gap: space[6] }}>
        <View style={{ alignItems: 'center', gap: space[3] }}>
          <Avatar name={name} size="lg" />
          <View style={{ alignItems: 'center', gap: space[1] }}>
            <Text variant="title2">{name}</Text>
            {user.email ? (
              <Text variant="caption" color="textSecondary">
                {user.email}
              </Text>
            ) : null}
          </View>
        </View>
        <Pressable
          onPress={() => router.push('/settings')}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          testID="profile-settings"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[3],
            minHeight: layout.touchMin,
          }}
        >
          <Settings size={22} color={colors.textSecondary} />
          <Text variant="body" style={{ flex: 1 }}>
            Settings
          </Text>
          <ChevronRight size={20} color={colors.textTertiary} />
        </Pressable>
        <Button
          label="Sign out"
          variant="secondary"
          loading={signOut.busy}
          onPress={() => void signOut.start()}
          testID="sign-out"
        />
      </ScrollView>
      {signOut.dialog}
    </View>
  );
}
