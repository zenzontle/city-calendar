import { DiscoverView } from '@/components/discover-view';
import { SetupPrompt } from '@/components/setup-prompt';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function DiscoverPage() {
  const prefs = await getStore().getPreferences();
  if (!prefs.home) return <SetupPrompt />;
  return <DiscoverView prefs={prefs} />;
}
