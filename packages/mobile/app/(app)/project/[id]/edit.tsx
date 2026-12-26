import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { useProject } from '@/data/queries/hooks';
import { Folder } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { ProjectFormScreen } from '@/features/projects/ProjectFormScreen';

/** Edit a project: the same form as a new one, starting from the saved values. */
export default function EditProject() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const project = useProject(String(id));
  const router = useRouter();
  const { colors } = useTheme();
  if (!project) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScreenHeader title="Edit project" onBack={() => router.back()} />
        <EmptyState
          icon={Folder}
          title="This project is no longer available."
          message="It was deleted, here or on another device."
        />
      </View>
    );
  }
  // Opened from the project's own screen: close that one too, or it would only say the project is gone.
  return (
    <ProjectFormScreen
      project={project}
      onDeleted={from === 'project' ? () => router.dismiss(2) : undefined}
    />
  );
}
