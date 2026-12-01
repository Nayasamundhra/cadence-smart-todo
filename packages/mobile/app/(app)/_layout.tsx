import { Stack } from 'expo-router';
import { AppDataGate } from '@/data/AppDataGate';

export default function AppLayout() {
  return (
    <AppDataGate>
      <Stack screenOptions={{ headerShown: false }} />
    </AppDataGate>
  );
}
