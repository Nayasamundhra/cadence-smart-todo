import { useLocalSearchParams } from 'expo-router';
import { TaskDetailsScreen } from '@/features/tasks/screens/TaskDetailsScreen';

export default function TaskDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TaskDetailsScreen id={id} />;
}
