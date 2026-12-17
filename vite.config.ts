import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// sanitize-html is CommonJS and require()s htmlparser2, which is ESM-only. Node 22 allows that
// (require of ES modules), Vercel's function runtime doesn't. So sanitize-html and everything it
// loads go into the server bundle: Vercel's file tracer doesn't follow the require() calls that
// would stay in the bundle, so leaving any of them external ships the function without them.
// Builds only: the dev server's module runner has no require(), so there they stay external.
const bundledForVercel = [
  "sanitize-html",
  "htmlparser2",
  "domhandler",
  "domutils",
  "dom-serializer",
  "domelementtype",
  "entities",
  "escape-string-regexp",
  "is-plain-object",
  "launder",
  "parse-srcset",
  "postcss",
  "nanoid",
  "picocolors",
  "source-map-js",
  "dayjs",
];

export default defineConfig(({ command }) => ({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  ssr: command === "build" ? { noExternal: bundledForVercel } : undefined,
  build: {
    // The rich-text editor (TipTap + ProseMirror, ~710 kB) is its own chunk, loaded only on the
    // admin forms that edit long text; anything else this big would still be reported.
    chunkSizeWarningLimit: 800,
  },
}));
