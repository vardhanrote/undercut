import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Cross-origin isolation lets ONNX Runtime use several CPU threads (SharedArrayBuffer):
  // the race page (vision runs there), the Broadcast Lab and the dev vision bench.
  async headers() {
    const isolate = [
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
    ];
    return [
      { source: '/drive/:track*', headers: isolate },
      { source: '/dev/vision', headers: isolate },
      { source: '/lab', headers: isolate },
      {
        // Worker scripts must opt in too, or an isolated page refuses to start them: the ONNX
        // runtime's own worker, and our vision worker chunk.
        source: '/:dir(ort|_next)/:file*',
        headers: [
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
