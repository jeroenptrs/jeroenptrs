import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";
import { localCmsPlugin } from "./src/lib/cms/vite-plugin";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns: [
      "worker-configuration.d.ts",
      "src/routeTree.gen.ts",
      ".trickroom/**",
      "design/**",
    ],
  },
  lint: {
    ignorePatterns: [
      "worker-configuration.d.ts",
      "src/routeTree.gen.ts",
      ".trickroom/**",
      "design/**",
    ],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    host: true,
    allowedHosts: [".deltablue.io", "preview.jeroenpeeters.be"],
  },
  plugins: lazyPlugins(() => [
    localCmsPlugin(),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ]),
});
