import { useLocalSearchParams } from 'expo-router';
import { SubtasksScreen } from '@/features/tasks/screens/SubtasksScreen';

export default function Subtasks() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SubtasksScreen id={id} />;
}
