import { SettingsForm } from '@/components/settings-form';
import { sourcesFromEnv } from '@/lib/sources/registry';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const prefs = await getStore().getPreferences();
  return (
    <>
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <SettingsForm initial={prefs} configured={sourcesFromEnv().configured} />
    </>
  );
}
