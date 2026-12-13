import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: { include: ["lib/**/*.test.ts", "supabase/**/*.test.ts"], testTimeout: 30000, hookTimeout: 60000 },
});
