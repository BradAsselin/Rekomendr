/** @type {import('next').NextConfig} */
// S3.1 — one id per build, baked into both the client bundle and the
// server (app/api/version). Vercel's commit SHA when present; a build
// timestamp otherwise (local builds).
const BUILD_ID =
  process.env.VERCEL_DEPLOYMENT_ID ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  `local-${Date.now()}`;

const nextConfig = {
  reactStrictMode: true,

  env: {
    NEXT_PUBLIC_BUILD_ID: BUILD_ID,
  },

  // ✅ Ship-now: stop Vercel/Next builds from failing on ESLint config/version mismatches
  eslint: {
    ignoreDuringBuilds: true,
  },

  // S48 (the code review) — the app never uses next/image (posters come
  // straight from TMDb and Open Library), but Next still ran its public
  // image resizer, which has had serious security holes. Off.
  images: { unoptimized: true },
};

module.exports = nextConfig;
