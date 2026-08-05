/** @type {import('next').NextConfig} */
const nextConfig = {
  // Standalone tracing creates symlinks. Enable it in Docker/Linux builds; leave it off for restricted Windows workspaces.
  output: process.env.NEXT_OUTPUT_STANDALONE === 'true' ? 'standalone' : undefined,
  poweredByHeader: false,
};

export default nextConfig;
