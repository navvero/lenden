import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

/** A package and every package it depends on, found by walking up node_modules like Node does. */
function dependencyTree(root: string) {
  const found = new Set<string>();
  const visit = (name: string, fromDir: string) => {
    if (found.has(name)) return;
    for (let dir = fromDir; ; dir = dirname(dir)) {
      const manifest = join(dir, "node_modules", name, "package.json");
      if (existsSync(manifest)) {
        found.add(name);
        const { dependencies = {} } = JSON.parse(readFileSync(manifest, "utf8")) as { dependencies?: Record<string, string> };
        for (const dep of Object.keys(dependencies)) visit(dep, dirname(manifest));
        return;
      }
      if (dirname(dir) === dir) throw new Error(`Cannot find package ${name}`);
    }
  };
  visit(root, import.meta.dirname);
  return [...found];
}

/**
 * sanitize-html is CommonJS and require()s the ESM-only htmlparser2, which the Vercel runtime
 * cannot load. Bundling it with all of its dependencies into every server build (one per Vercel
 * function) leaves no runtime require() behind.
 */
function bundleHtmlSanitizer(): Plugin {
  const packages = dependencyTree("sanitize-html");
  return {
    name: "bundle-html-sanitizer",
    // Production build only: the dev server runs on Node, which loads sanitize-html as is.
    apply: "build",
    configEnvironment(name) {
      if (name !== "client") return { resolve: { noExternal: packages } };
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), reactRouter(), bundleHtmlSanitizer()],
  resolve: {
    tsconfigPaths: true,
  },
});
