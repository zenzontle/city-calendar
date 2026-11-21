import { VenuesView } from '@/components/venues-view';
import { sourcesFromEnv } from '@/lib/sources/registry';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function VenuesPage() {
  const venues = await getStore().listVenues();
  venues.sort((a, b) => Number(b.followed) - Number(a.followed) || a.name.localeCompare(b.name));
  return (
    <>
      <div className="page-head">
        <h1>Venues</h1>
      </div>
      <VenuesView searchable={sourcesFromEnv().venueSearch.length > 0} initialVenues={venues} />
    </>
  );
}
