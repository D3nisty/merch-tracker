import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Native addon — must be required at runtime, never bundled.
  serverExternalPackages: ['better-sqlite3'],
  // Self-contained server bundle for the Docker image.
  output: 'standalone',
  images: { unoptimized: true },
}

export default nextConfig
