import path from "node:path";
import { createServer } from "vite-plus";

const sourceDir = process.argv[2] ?? "/tmp/jeroenptrs-private-readonly/game/resume";
const targetRootDir = process.argv[3] ?? path.resolve(process.cwd());

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true },
  appType: "custom",
});

try {
  const mod = await server.ssrLoadModule("/src/lib/game/import-resume-game.ts");
  const summary = await mod.runResumeGameImport({ sourceDir, targetRootDir });
  console.log("Imported resume game assets:");
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await server.close();
}
