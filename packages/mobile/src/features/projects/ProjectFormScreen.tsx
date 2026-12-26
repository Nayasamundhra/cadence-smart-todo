import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { formatDayShort, type ProjectRow } from '@cadence/shared';
import { ChoiceSheet } from '@/components/domain/ChoiceSheet';
import { DateTimePickerSheet } from '@/components/domain/DateTimePickerSheet';
import { IconPicker } from '@/components/domain/IconPicker';
import { SwatchPicker } from '@/components/domain/SwatchPicker';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useSnackbar } from '@/components/ui/Snackbar';
import { Text } from '@/components/ui/Text';
import { useLocalNow, useRepos } from '@/data/DataProvider';
import { usePreferences, useWorkspaces } from '@/data/queries/hooks';
import { ChevronRight } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';
import { errorMessage } from '@/lib/errorMessage';
import { haptics } from '@/services/haptics';
import { useActiveWorkspaceId } from '../browse/workspaceFilter';
import { ProjectDeleteDialog } from './ProjectDeleteDialog';

interface ProjectForm {
  name: string;
  workspaceId: string;
  color: SwatchKey;
  icon: string;
  description: string;
  targetDate: string | null;
  defaultView: 'list' | 'board';
}

const same = (a: ProjectForm, b: ProjectForm) => JSON.stringify(a) === JSON.stringify(b);

export interface ProjectFormScreenProps {
  project?: ProjectRow;
  /** Where to go after deleting the project. By default the form just closes. */
  onDeleted?: () => void;
}

/** Create or edit a project (doc 03 screen 20). Edit adds Archive and Delete. */
export function ProjectFormScreen({ project, onDeleted }: ProjectFormScreenProps) {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const router = useRouter();
  const repos = useRepos();
  const snackbar = useSnackbar();
  const now = useLocalNow();
  const { week_start: weekStart } = usePreferences();
  const workspaces = useWorkspaces().filter(
    (w) => !w.archived_at || w.id === project?.workspace_id,
  );
  const activeWorkspace = useActiveWorkspaceId();

  const [initial] = useState<ProjectForm>(() => ({
    name: project?.name ?? '',
    workspaceId: project?.workspace_id ?? activeWorkspace ?? workspaces[0]?.id ?? '',
    color: (project?.color as SwatchKey | undefined) ?? 'teal',
    icon: project?.icon ?? 'folder',
    description: project?.description ?? '',
    targetDate: project?.target_date ?? null,
    defaultView: project?.default_view ?? 'list',
  }));
  const [form, setForm] = useState<ProjectForm>(initial);
  const [picker, setPicker] = useState<'workspace' | 'date' | null>(null);
  const [discard, setDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const set = <K extends keyof ProjectForm>(key: K, value: ProjectForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const dirty = !same(initial, form);
  const nameOk = form.name.trim().length >= 1 && form.name.trim().length <= 120;
  const canSave = dirty && nameOk && form.workspaceId !== '';
  const workspaceName = workspaces.find((w) => w.id === form.workspaceId)?.name ?? 'Choose';

  const cancel = () => (dirty ? setDiscard(true) : router.back());

  const save = () => {
    if (!canSave) return;
    try {
      const values = {
        name: form.name.trim(),
        workspace_id: form.workspaceId,
        color: form.color,
        icon: form.icon,
        description: form.description.trim() === '' ? null : form.description.trim(),
        target_date: form.targetDate,
        default_view: form.defaultView,
      };
      if (project) repos.projects.update(project.id, values);
      else repos.projects.create(values);
      haptics.success();
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const archive = () => {
    if (!project) return;
    const result = repos.projects.archive(project.id);
    snackbar.show({
      message: `Archived ${project.name}`,
      actionLabel: 'Undo',
      onAction: result.undo,
    });
    router.back();
  };

  const remove = (mode: 'delete_tasks' | 'move_to_inbox') => {
    if (!project) return;
    setConfirmDelete(false);
    const result = repos.projects.remove(project.id, mode);
    snackbar.show({
      message: `Deleted ${project.name}`,
      actionLabel: 'Undo',
      onAction: result.undo,
    });
    if (onDeleted) onDeleted();
    else router.back();
  };

  const row = (label: string, value: string, onPress: () => void, testID: string) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      style={{
        minHeight: layout.rowMinHeight,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
      }}
    >
      <Text variant="body" style={{ width: space[16] + space[8] }}>
        {label}
      </Text>
      <Text variant="body" color="textSecondary" numberOfLines={1} style={{ flex: 1 }}>
        {value}
      </Text>
      <ChevronRight
        size={theme.controls.iconSize.row}
        color={colors.textTertiary}
        strokeWidth={theme.controls.iconStroke}
      />
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-project-form">
      <ScreenHeader
        title={project ? 'Edit project' : 'New project'}
        right={
          <>
            <Button
              label="Cancel"
              variant="ghost"
              size="sm"
              onPress={cancel}
              testID="project-cancel"
            />
            <Button
              label="Save"
              size="sm"
              disabled={!canSave}
              onPress={save}
              testID="project-save"
            />
          </>
        }
      />
      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.screenPadding, gap: space[3] }}
      >
        <Card>
          <Input
            label="Name"
            value={form.name}
            onChangeText={(v) => {
              set('name', v);
              setError(undefined);
            }}
            placeholder="Project name"
            maxLength={120}
            error={error}
            testID="project-name"
          />
          <View style={{ height: space[3] }} />
          <Input
            label="Description"
            value={form.description}
            onChangeText={(v) => set('description', v)}
            placeholder="Optional"
            multiline
            maxLength={2000}
            testID="project-description"
          />
        </Card>

        <Card>
          {row('Workspace', workspaceName, () => setPicker('workspace'), 'project-workspace')}
          {row(
            'Target date',
            form.targetDate ? formatDayShort(form.targetDate, now) : 'None',
            () => setPicker('date'),
            'project-target',
          )}
          <View style={{ paddingVertical: space[2], gap: space[1] }}>
            <Text variant="caption" color="textSecondary">
              Default view
            </Text>
            <SegmentedControl<'list' | 'board'>
              accessibilityLabel="Default view"
              value={form.defaultView}
              onChange={(v) => set('defaultView', v)}
              options={[
                { value: 'list', label: 'List' },
                { value: 'board', label: 'Board' },
              ]}
              testID="project-view"
            />
          </View>
        </Card>

        <Card>
          <Text variant="caption" color="textSecondary">
            Colour
          </Text>
          <SwatchPicker
            value={form.color}
            onChange={(c) => set('color', c)}
            testID="project-color"
          />
          <View style={{ height: space[3] }} />
          <Text variant="caption" color="textSecondary">
            Icon
          </Text>
          <IconPicker
            value={form.icon}
            onChange={(i) => set('icon', i)}
            tint={theme.swatch(form.color)}
            testID="project-icon"
          />
        </Card>

        {project && (
          <Card>
            <Button
              label={project.archived_at ? 'Restore project' : 'Archive project'}
              variant="secondary"
              onPress={
                project.archived_at
                  ? () => {
                      repos.projects.unarchive(project.id);
                      router.back();
                    }
                  : archive
              }
              testID="project-archive"
            />
            <View style={{ height: space[2] }} />
            <Button
              label="Delete project"
              variant="danger"
              onPress={() => setConfirmDelete(true)}
              testID="project-delete"
            />
          </Card>
        )}
      </ScrollView>

      <ChoiceSheet
        visible={picker === 'workspace'}
        title="Workspace"
        choices={workspaces.map((w) => ({
          id: w.id,
          label: w.name,
          dot: theme.swatch(w.color as SwatchKey),
        }))}
        selectedId={form.workspaceId}
        onSelect={(id) => id && set('workspaceId', id)}
        onClose={() => setPicker(null)}
        testID="project-workspace-sheet"
      />
      <DateTimePickerSheet
        key={`target-${picker === 'date'}`}
        visible={picker === 'date'}
        title="Target date"
        dateOnly
        value={{ date: form.targetDate, time: null, recurrence: null, reminderOffsets: [] }}
        today={now.date}
        weekStart={weekStart}
        onApply={(v) => set('targetDate', v.date)}
        onClose={() => setPicker(null)}
      />
      <Dialog
        visible={discard}
        title="Discard changes?"
        message="Your changes to this project have not been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setDiscard(false);
          router.back();
        }}
        onCancel={() => setDiscard(false)}
      />
      <ProjectDeleteDialog
        visible={confirmDelete}
        onChoose={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </View>
  );
}
