import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  build: {
    // The rich-text editor (TipTap + ProseMirror, ~710 kB) is its own chunk, loaded only on the
    // admin forms that edit long text; anything else this big would still be reported.
    chunkSizeWarningLimit: 800,
  },
});
