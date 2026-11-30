import path from "node:path";
import { createServer } from "vite-plus";

const args = process.argv.slice(2);
const force = args.includes("--force");
const positional = args.filter((arg) => !arg.startsWith("--"));
const mapId = positional[0];
const rootDir = positional[1] ? path.resolve(positional[1]) : path.resolve(process.cwd());

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true },
  appType: "custom",
});

try {
  const mod = await server.ssrLoadModule("/src/lib/game/tilemap-baker.ts");
  const results = mapId
    ? [await mod.bakeMapLayers(rootDir, mapId, { force })]
    : await mod.bakeAllMaps(rootDir, { force });

  for (const res of results) {
    console.log(
      `${res.mapId}: ${res.status} (${res.manifest.layers.length} layers, ${res.writtenFiles} files written, hash=${res.manifest.sourceHash.slice(0, 10)})`,
    );
  }
} finally {
  await server.close();
}
