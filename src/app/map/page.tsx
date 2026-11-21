import { MapView } from '@/components/map-view';
import { SetupPrompt } from '@/components/setup-prompt';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function MapPage() {
  const prefs = await getStore().getPreferences();
  if (!prefs.home) return <SetupPrompt />;
  return <MapView prefs={prefs} />;
}
