import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// Two build targets:
//   npm run build        -> dist/ (normal assets, served by the Node backend)
//   SINGLE_FILE=1 npm run build:single -> dist-single/sawtpure.html (one file, opens offline)
export default defineConfig(() => {
  const single = process.env.SINGLE_FILE === "1";
  return {
    plugins: [react(), tailwindcss(), ...(single ? [viteSingleFile()] : [])],
    build: {
      outDir: single ? "dist-single" : "dist",
      emptyOutDir: true,
      assetsInlineLimit: single ? 100000000 : 4096,
      cssCodeSplit: !single,
      rollupOptions: single ? { output: { inlineDynamicImports: true } } : undefined,
    },
    server: { proxy: { "/api": "http://localhost:8000" } },
  };
});
