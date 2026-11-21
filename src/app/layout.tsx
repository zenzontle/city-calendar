import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { SiteNav } from '@/components/site-nav';
import '../styles/globals.css';

export const metadata: Metadata = {
  title: 'City Calendar',
  description: 'Concerts, shows and things to do near you, on a map and in your calendar.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f6f3' },
    { media: '(prefers-color-scheme: dark)', color: '#141312' },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <Link href="/" className="brand">
            City Calendar
          </Link>
          <SiteNav />
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
