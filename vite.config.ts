import path from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

/**
 * `LENDEN_TARGET=cloudflare` builds for Cloudflare Workers (workers/app.ts, wrangler.jsonc): the
 * server runs in workerd and the modules in app/lib/platform/ that need Node (native Argon2,
 * nodemailer, one shared database client) are swapped for their *.worker.ts versions, and the
 * Prisma client for workerd (app/generated/prisma-worker) replaces the Node one. Without it
 * the build is the Node server that Docker runs (server.js).
 */
const cloudflareTarget = process.env.LENDEN_TARGET === "cloudflare";

export default defineConfig({
  plugins: [...(cloudflareTarget ? [cloudflare({ viteEnvironment: { name: "ssr" } })] : []), tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
    alias: cloudflareTarget
      ? [
          { find: /^~\/lib\/platform\/(db-client|password|mail-transport)\.server$/, replacement: path.resolve("app/lib/platform/$1.worker.ts") },
          // One Prisma runtime everywhere, so `instanceof Prisma.PrismaClientKnownRequestError` holds.
          { find: /^~\/generated\/prisma\//, replacement: `${path.resolve("app/generated/prisma-worker")}/` },
        ]
      : [],
  },
  // On Workers the AWS SDK must use its fetch-based build: follow package.json "browser" maps too.
  ...(cloudflareTarget ? { environments: { ssr: { resolve: { mainFields: ["browser", "module", "jsnext:main", "jsnext"] } } } } : {}),
  build: {
    // The rich-text editor (TipTap + ProseMirror, ~710 kB) is its own chunk, loaded only on the
    // admin forms that edit long text; anything else this big would still be reported.
    chunkSizeWarningLimit: 800,
  },
});
