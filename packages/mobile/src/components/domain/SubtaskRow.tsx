import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { Checkbox } from '@/components/ui/Checkbox';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Text } from '@/components/ui/Text';
import { Ellipsis } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';

export interface SubtaskRowProps {
  id: string;
  title: string;
  done: boolean;
  priority?: 0 | 1 | 2 | 3 | 4;
  /** A caption such as the due label. */
  caption?: string;
  /** Items for the ⋯ menu; omit for a plain row (the details screen). */
  menu?: readonly MenuItem[];
  onMenuSelect?: (id: string, action: string) => void;
  onToggle: (id: string, done: boolean) => void;
  onPress?: (id: string) => void;
  testID?: string;
}

/** A subtask: 44 high, an 18 px checkbox, the title and an optional menu (doc 02 2.6 SubtaskRow). */
function SubtaskRowImpl({
  id,
  title,
  done,
  priority = 0,
  caption,
  menu,
  onMenuSelect,
  onToggle,
  onPress,
  testID,
}: SubtaskRowProps) {
  const { colors, space, layout } = useTheme();
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: layout.touchMin,
        paddingHorizontal: space[2],
      }}
    >
      <Checkbox
        size="subtask"
        checked={done}
        priority={priority}
        accessibilityLabel={`${done ? 'Reopen' : 'Complete'} ${title}`}
        onChange={() => onToggle(id, !done)}
        testID={testID ? `${testID}-check` : undefined}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}${caption ? `, ${caption}` : ''}`}
        disabled={!onPress}
        onPress={() => onPress?.(id)}
        style={{ flex: 1, paddingVertical: space[2] }}
      >
        <Text
          variant="body"
          color={done ? 'textTertiary' : 'text'}
          numberOfLines={2}
          style={done ? { textDecorationLine: 'line-through' } : undefined}
        >
          {title}
        </Text>
        {caption ? (
          <Text variant="caption" color="textSecondary">
            {caption}
          </Text>
        ) : null}
      </Pressable>
      {menu && (
        <Menu
          items={menu}
          testID={testID ? `${testID}-menu-native` : undefined}
          onSelect={(action) => onMenuSelect?.(id, action)}
        >
          <IconButton
            icon={Ellipsis}
            accessibilityLabel={`More actions for ${title}`}
            testID={testID ? `${testID}-menu` : undefined}
          />
        </Menu>
      )}
      <View style={{ width: 0, backgroundColor: colors.bg }} />
    </View>
  );
}

export const SubtaskRow = memo(SubtaskRowImpl);
