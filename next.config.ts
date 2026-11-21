import type { NextConfig } from 'next';
import { securityHeaders } from './src/lib/utils/security-headers';

const headers = securityHeaders({ development: process.env.NODE_ENV === 'development' });

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Fixture files are read from disk in EVENT_SOURCES_MODE=fixtures.
  outputFileTracingIncludes: { '/api/**': ['./src/lib/sources/fixtures/**'] },
  async headers() {
    return [{ source: '/:path*', headers }];
  },
};

export default nextConfig;
