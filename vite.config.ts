import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  ssr: {
    // sanitize-html is CommonJS and require()s htmlparser2, which is ESM-only. Node 22 allows that
    // (require of ES modules), Vercel's function runtime doesn't, so they go into the server bundle
    // together with the packages they import, each at the version its importer resolves.
    noExternal: ["sanitize-html", "htmlparser2", "domhandler", "domutils", "dom-serializer", "domelementtype", "entities"],
  },
  build: {
    // The rich-text editor (TipTap + ProseMirror, ~710 kB) is its own chunk, loaded only on the
    // admin forms that edit long text; anything else this big would still be reported.
    chunkSizeWarningLimit: 800,
  },
});
