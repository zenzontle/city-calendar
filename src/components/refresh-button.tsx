'use client';

import { useState } from 'react';
import { api } from '@/lib/client';
import type { IngestSummary } from '@/lib/ingest/ingest';

/** Runs an ingest now and reports what each source returned. */
export function RefreshButton({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [failures, setFailures] = useState<string[]>([]);

  async function refresh() {
    setBusy(true);
    setStatus('Checking sources…');
    setFailures([]);
    try {
      const summary = await api<IngestSummary>('/api/ingest', { method: 'POST' });
      const failed = summary.sources.filter((s) => s.error);
      setStatus(
        summary.sources.length
          ? `${summary.created} new, ${summary.updated} updated from ${summary.sources.length - failed.length} source(s).`
          : 'No sources are set up yet. Add API keys or follow a venue.',
      );
      setFailures(failed.map((s) => `${s.source}: ${s.error}`));
      onDone?.();
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" className="primary" onClick={refresh} disabled={busy}>
        {busy ? 'Refreshing…' : 'Refresh now'}
      </button>
      <p className="status small muted" role="status">
        {status}
      </p>
      {failures.length > 0 && (
        <ul className="small error">
          {failures.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
