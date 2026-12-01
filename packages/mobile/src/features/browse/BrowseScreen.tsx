import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Text } from '@/components/ui/Text';
import { useInboxCount } from '@/data/queries/hooks';
import {
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Inbox,
  ListChecks,
  type LucideIcon,
} from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';

interface Row {
  id: string;
  title: string;
  icon: LucideIcon;
  href: string;
  count?: number;
}

/**
 * Browse (doc 03 section 3.5). Phase 2 only needs the entry points to the task lists; workspaces, projects,
 * categories, saved views and search arrive with Phase 4.
 */
export function BrowseScreen() {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const router = useRouter();
  const inbox = useInboxCount();

  const rows: Row[] = [
    { id: 'inbox', title: 'Inbox', icon: Inbox, href: '/inbox', count: inbox },
    { id: 'today', title: 'Today', icon: CalendarCheck, href: '/today' },
    { id: 'upcoming', title: 'Upcoming', icon: CalendarDays, href: '/tasks/upcoming' },
    { id: 'all', title: 'All tasks', icon: ListChecks, href: '/tasks/all' },
    { id: 'completed', title: 'Completed', icon: CircleCheck, href: '/tasks/completed' },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-browse">
      <ScreenHeader title="Browse" />
      {rows.map((r) => (
        <Pressable
          key={r.id}
          testID={`browse-${r.id}`}
          accessibilityRole="button"
          accessibilityLabel={
            r.count !== undefined
              ? `${r.title}, ${r.count} ${r.count === 1 ? 'task' : 'tasks'}`
              : r.title
          }
          onPress={() => router.push(r.href)}
          style={({ pressed }) => ({
            minHeight: layout.rowMinHeight,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[3],
            paddingHorizontal: layout.screenPadding,
            backgroundColor: pressed ? colors.surfaceAlt : colors.bg,
          })}
        >
          <r.icon
            size={theme.controls.iconSize.row}
            color={colors.textSecondary}
            strokeWidth={theme.controls.iconStroke}
          />
          <Text variant="body" style={{ flex: 1 }}>
            {r.title}
          </Text>
          {r.count !== undefined && r.count > 0 && (
            <Text variant="callout" color="textSecondary">
              {r.count}
            </Text>
          )}
          <ChevronRight
            size={theme.controls.iconSize.row}
            color={colors.textTertiary}
            strokeWidth={theme.controls.iconStroke}
          />
        </Pressable>
      ))}
    </View>
  );
}
