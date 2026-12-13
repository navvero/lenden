import type { Config } from "@react-router/dev/config";
import { vercelPreset } from "@vercel/react-router/vite";

export default {
  ssr: true,
  // Vercel functions and static output (deployed by .github/workflows/vercel.yml).
  presets: [vercelPreset()],
} satisfies Config;
