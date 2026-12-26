import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { formatDayShort, type LocalNow } from '@cadence/shared';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { Text } from '@/components/ui/Text';
import type { ProjectItem } from '@/data/queries/lookups';
import { ProjectIconView } from './ProjectIconView';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';

export interface ProjectCardProps {
  project: ProjectItem;
  now: LocalNow;
  /** `grid` is a card for the 2-column dashboard; `list` is a full-width row. */
  layout?: 'grid' | 'list';
  onPress: (id: string) => void;
  onLongPress?: (id: string) => void;
  testID?: string;
}

/** Progress of a project: completed over all non-archived top-level tasks (O-05). 0 tasks is 0, never NaN. */
export function projectProgress(project: Pick<ProjectItem, 'open_count' | 'done_count'>): {
  done: number;
  total: number;
  fraction: number;
} {
  const total = project.open_count + project.done_count;
  return {
    done: project.done_count,
    total,
    fraction: total === 0 ? 0 : project.done_count / total,
  };
}

function ProjectCardImpl({
  project,
  now,
  layout = 'grid',
  onPress,
  onLongPress,
  testID,
}: ProjectCardProps) {
  const theme = useTheme();
  const { colors, space, radius } = theme;
  const color = theme.swatch(project.color as SwatchKey);
  const { done, total, fraction } = projectProgress(project);
  const next = project.next_due ? formatDayShort(project.next_due, now) : null;
  const count = total === 0 ? 'No tasks' : `${done} of ${total}`;
  const label =
    `${project.name}, ${total === 0 ? 'no tasks' : `${done} of ${total} tasks done`}` +
    (next ? `, next due ${next}` : '') +
    (project.archived_at ? ', archived' : '');
  const grid = layout === 'grid';

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityActions={
        onLongPress ? [{ name: 'longpress', label: 'More actions' }] : undefined
      }
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'longpress') onLongPress?.(project.id);
      }}
      onPress={() => onPress(project.id)}
      onLongPress={onLongPress ? () => onLongPress(project.id) : undefined}
      style={({ pressed }) => ({
        flex: grid ? 1 : undefined,
        minHeight: theme.layout.rowMinHeight,
        flexDirection: grid ? 'column' : 'row',
        alignItems: grid ? 'flex-start' : 'center',
        gap: space[3],
        padding: space[4],
        borderRadius: radius.lg,
        borderWidth: theme.hairline,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.surfaceAlt : colors.surface,
      })}
    >
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], flex: grid ? 0 : 1 }}
      >
        <ProjectIconView
          name={project.icon}
          size={theme.controls.iconSize.row}
          color={color}
          strokeWidth={theme.controls.iconStroke}
        />
        <Text variant="bodyStrong" numberOfLines={grid ? 2 : 1} style={{ flexShrink: 1 }}>
          {project.name}
        </Text>
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[3],
          alignSelf: grid ? 'stretch' : 'auto',
        }}
      >
        <ProgressRing
          size={theme.controls.progressRing.sm}
          progress={fraction}
          color={color}
          accessibilityLabel={`${Math.round(fraction * 100)} percent complete`}
        />
        <View style={{ flexShrink: 1 }}>
          <Text variant="callout" color="textSecondary">
            {count}
          </Text>
          {next ? (
            <Text variant="caption" color="textTertiary" numberOfLines={1}>
              {`Next ${next}`}
            </Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

export const ProjectCard = memo(ProjectCardImpl);
