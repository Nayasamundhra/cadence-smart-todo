import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import type { MenuItem } from '@/components/ui/Menu';
import { Sheet } from '@/components/ui/Sheet';
import { useSnackbar } from '@/components/ui/Snackbar';
import { useRepos } from '@/data/DataProvider';
import type { SectionItem } from '@/data/queries/lookups';
import { useTheme } from '@/design/ThemeProvider';
import { errorMessage } from '@/lib/errorMessage';

type Naming = { kind: 'add' } | { kind: 'rename'; id: string; name: string } | null;

export interface SectionActions {
  /** The menu for one section's ⋯ button. `orientation` words the move items (a board has left and right). */
  items(section: SectionItem, orientation: 'horizontal' | 'vertical'): MenuItem[];
  /** Run a menu choice. `taskCount` is how many tasks the section holds (for the delete message). */
  run(section: SectionItem, action: string, taskCount: number): void;
  /** Open the "new section" sheet. */
  add(): void;
  /** The sheet and dialog this hook needs on screen. */
  element: ReactElement;
}

/**
 * The section actions of doc 03 screens 19 and 22, shared by the list and the board: add, rename, move,
 * mark as the done section, delete (its tasks go to "No section", O-03). Writes only through repositories.
 */
export function useSectionActions(
  projectId: string,
  sections: readonly SectionItem[],
): SectionActions {
  const { space, layout } = useTheme();
  const repos = useRepos();
  const snackbar = useSnackbar();
  const [naming, setNaming] = useState<Naming>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [deleting, setDeleting] = useState<{ section: SectionItem; count: number } | null>(null);

  const startNaming = (n: Exclude<Naming, null>) => {
    setName(n.kind === 'rename' ? n.name : '');
    setError(undefined);
    setNaming(n);
  };
  const submit = () => {
    if (!naming) return;
    try {
      if (naming.kind === 'add') repos.sections.create({ project_id: projectId, name });
      else repos.sections.update(naming.id, { name });
      setNaming(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const move = (section: SectionItem, direction: -1 | 1) => {
    const i = sections.findIndex((s) => s.id === section.id);
    const list = sections.map((s) => s.id);
    if (direction === -1 && i > 0)
      repos.sections.reorder(section.id, { afterId: list[i - 2] ?? null, beforeId: list[i - 1]! });
    if (direction === 1 && i < list.length - 1)
      repos.sections.reorder(section.id, { afterId: list[i + 1]!, beforeId: list[i + 2] ?? null });
  };

  return {
    items(section, orientation) {
      const i = sections.findIndex((s) => s.id === section.id);
      const [back, forward] =
        orientation === 'horizontal' ? ['Move left', 'Move right'] : ['Move up', 'Move down'];
      return [
        { id: 'rename', title: 'Rename' },
        { id: 'back', title: back!, disabled: i <= 0 },
        { id: 'forward', title: forward!, disabled: i < 0 || i >= sections.length - 1 },
        {
          id: 'done',
          title: section.is_done_section === 1 ? 'Unmark as done section' : 'Mark as done section',
        },
        { id: 'delete', title: 'Delete section', destructive: true },
      ];
    },
    run(section, action, taskCount) {
      if (action === 'rename') startNaming({ kind: 'rename', id: section.id, name: section.name });
      else if (action === 'back') move(section, -1);
      else if (action === 'forward') move(section, 1);
      else if (action === 'done') {
        repos.sections.update(section.id, { is_done_section: section.is_done_section !== 1 });
      } else if (action === 'delete') setDeleting({ section, count: taskCount });
    },
    add: () => startNaming({ kind: 'add' }),
    element: (
      <>
        <Sheet
          visible={naming !== null}
          onClose={() => setNaming(null)}
          title={naming?.kind === 'rename' ? 'Rename section' : 'New section'}
          testID="section-name-sheet"
        >
          <View style={{ padding: layout.screenPadding, gap: space[3] }}>
            <Input
              label="Section name"
              value={name}
              onChangeText={(v) => {
                setName(v);
                setError(undefined);
              }}
              maxLength={80}
              error={error}
              autoFocus
              onSubmitEditing={submit}
              testID="section-name"
            />
            <Button
              label="Save"
              onPress={submit}
              disabled={name.trim() === ''}
              testID="section-save"
            />
          </View>
        </Sheet>
        <Dialog
          visible={deleting !== null}
          title="Delete this section?"
          message={
            deleting && deleting.count > 0
              ? `Its ${deleting.count} ${deleting.count === 1 ? 'task moves' : 'tasks move'} to "No section".`
              : 'The section is empty.'
          }
          confirmLabel="Delete section"
          onConfirm={() => {
            if (!deleting) return;
            const { section } = deleting;
            setDeleting(null);
            const result = repos.sections.remove(section.id);
            snackbar.show({
              message: `Deleted ${section.name}`,
              actionLabel: 'Undo',
              onAction: result.undo,
            });
          }}
          onCancel={() => setDeleting(null)}
        />
      </>
    ),
  };
}
