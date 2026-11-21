import Link from 'next/link';

export function SetupPrompt() {
  return (
    <div className="panel">
      <h1>Welcome to City Calendar</h1>
      <p>Set your home location first, so the app knows where to look for events.</p>
      <Link href="/settings" className="button primary">
        Open Settings
      </Link>
    </div>
  );
}
