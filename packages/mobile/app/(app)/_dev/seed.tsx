import { Redirect } from 'expo-router';
import { env } from '@/lib/env';
import { SeedScreen } from '@/features/dev/SeedScreen';

/** Dev-only: fill the local database with 5,000 tasks to judge list performance. Not reachable in production. */
export default function Seed() {
  if (env.EXPO_PUBLIC_ENV === 'production') return <Redirect href="/today" />;
  return <SeedScreen />;
}
