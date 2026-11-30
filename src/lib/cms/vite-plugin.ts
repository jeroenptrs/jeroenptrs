import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { Plugin } from "vite-plus";
import { parseMarkdownDocument, serializeMarkdownDocument } from "../content/frontmatter";
import type { HistoryWriteInput } from "../content/history";
import { CONTENT_TYPES, SLUG_PATTERN, getContentType, slugify } from "../content/registry";
import type { ContentEntry, ContentTypeDefinition, FrontmatterRecord } from "../content/types";
import {
  CmsStorageError,
  createHistoryEntry,
  createMap,
  createSprite,
  createTileset,
  deleteHistoryEntry,
  deleteMap,
  deleteSprite,
  deleteTileset,
  listHistoryEntries,
  listMaps,
  listPrivateImages,
  listSprites,
  listTilesets,
  readBakedMapImage,
  readDialogueConfig,
  readHistoryEntry,
  readMap,
  readPrivateImage,
  readSprite,
  readTileset,
  savePrivateImage,
  updateHistoryEntry,
  updateMap,
  updateSprite,
  updateTileset,
  writeDialogueConfig,
  type CreateMapPayload,
  type SaveImagePayload,
} from "./storage";

const API_PREFIX = "/__cms/api";
const ASSETS_IMAGES_PREFIX = "/__cms/assets/images/";
const ASSETS_BAKED_PREFIX = "/__cms/assets/baked/";

interface WritePayload {
  frontmatter?: FrontmatterRecord;
  body?: string;
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf-8");
  if (!raw.trim()) return {} as T;
  return JSON.parse(raw) as T;
}

function resolveSafeFilePath(
  rootDir: string,
  contentType: ContentTypeDefinition,
  slug: string,
): { absDir: string; absFile: string; relFile: string } | null {
  if (!SLUG_PATTERN.test(slug)) {
    return null;
  }

  const absDir = path.resolve(rootDir, contentType.directory);
  const absFile = path.resolve(absDir, `${slug}.md`);

  if (!absFile.startsWith(`${absDir}${path.sep}`)) {
    return null;
  }

  return {
    absDir,
    absFile,
    relFile: path.posix.join(contentType.directory, `${slug}.md`),
  };
}

function normalizeFrontmatter(
  contentType: ContentTypeDefinition,
  input: FrontmatterRecord | undefined,
  fallbackSlug: string,
): FrontmatterRecord {
  const record: FrontmatterRecord = {};

  for (const field of contentType.fields) {
    const raw = input?.[field.name];
    if (field.kind === "boolean") {
      record[field.name] = raw === true || raw === "true";
    } else if (field.kind === "slug") {
      const str = typeof raw === "string" ? raw : "";
      record[field.name] = slugify(str) || fallbackSlug;
    } else {
      record[field.name] = typeof raw === "string" ? raw.trim() : "";
    }
  }

  return record;
}

async function listEntries(
  rootDir: string,
  contentType: ContentTypeDefinition,
): Promise<ContentEntry[]> {
  const absDir = path.resolve(rootDir, contentType.directory);
  let files: string[];
  try {
    files = await readdir(absDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const entries: ContentEntry[] = [];
  for (const file of files) {
    if (!file.endsWith(".md")) continue;
    const fileSlug = file.slice(0, -3);
    const absFile = path.join(absDir, file);
    const raw = await readFile(absFile, "utf-8");
    const { frontmatter, body } = parseMarkdownDocument(raw);
    const normalized = normalizeFrontmatter(contentType, frontmatter, fileSlug);

    entries.push({
      type: contentType.id,
      slug: fileSlug,
      filePath: path.posix.join(contentType.directory, file),
      frontmatter: normalized,
      body,
    });
  }

  return entries.sort((a, b) => {
    const dateA = typeof a.frontmatter.date === "string" ? a.frontmatter.date : "";
    const dateB = typeof b.frontmatter.date === "string" ? b.frontmatter.date : "";
    const cmp = dateB.localeCompare(dateA);
    return cmp !== 0 ? cmp : a.slug.localeCompare(b.slug);
  });
}

async function readEntry(
  rootDir: string,
  contentType: ContentTypeDefinition,
  slug: string,
): Promise<ContentEntry | null> {
  const resolved = resolveSafeFilePath(rootDir, contentType, slug);
  if (!resolved) return null;

  try {
    const raw = await readFile(resolved.absFile, "utf-8");
    const { frontmatter, body } = parseMarkdownDocument(raw);
    return {
      type: contentType.id,
      slug,
      filePath: resolved.relFile,
      frontmatter: normalizeFrontmatter(contentType, frontmatter, slug),
      body,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export function localCmsPlugin(): Plugin {
  let rootDir = process.cwd();

  return {
    name: "local-markdown-cms",
    apply: "serve",
    configResolved(config) {
      rootDir = config.root;
    },
    configureServer(server) {
      const stylesAbsPath = path.resolve(rootDir, "src/styles.css");
      const srcDirPrefix = `${path.resolve(rootDir, "src")}${path.sep}`;
      const designDirPrefix = `${path.resolve(rootDir, "design")}${path.sep}`;
      let cssRefreshTimer: ReturnType<typeof setTimeout> | null = null;

      const invalidateDevStylesheet = () => {
        const graphs: Array<{
          getModulesByFile?: (file: string) => Set<unknown> | undefined;
          urlToModuleMap?: Map<string, unknown>;
          invalidateModule: (mod: unknown) => void;
        }> = [];

        if (server.moduleGraph) {
          graphs.push(server.moduleGraph as unknown as (typeof graphs)[number]);
        }
        const envs = (
          server as unknown as {
            environments?: Record<string, { moduleGraph?: (typeof graphs)[number] }>;
          }
        ).environments;
        if (envs) {
          for (const env of Object.values(envs)) {
            if (env?.moduleGraph && !graphs.includes(env.moduleGraph)) {
              graphs.push(env.moduleGraph);
            }
          }
        }

        for (const graph of graphs) {
          const byFile = graph.getModulesByFile?.(stylesAbsPath);
          if (byFile) {
            for (const mod of byFile) {
              graph.invalidateModule(mod);
            }
          }
          if (graph.urlToModuleMap) {
            for (const [url, mod] of graph.urlToModuleMap.entries()) {
              if (url.startsWith("/src/styles.css")) {
                graph.invalidateModule(mod);
              }
            }
          }
        }

        if (cssRefreshTimer) clearTimeout(cssRefreshTimer);
        cssRefreshTimer = setTimeout(() => {
          cssRefreshTimer = null;
          server.ws.send({
            type: "custom",
            event: "app:css-refresh",
            data: { ts: Date.now() },
          });
        }, 60);
      };

      const onSourceFileChange = (filePath: string) => {
        const resolved = path.resolve(filePath);
        if (!resolved.startsWith(srcDirPrefix) && !resolved.startsWith(designDirPrefix)) {
          return;
        }
        if (!/\.(?:tsx?|css|html|md)$/.test(resolved)) return;
        invalidateDevStylesheet();
      };

      server.watcher.on("add", onSourceFileChange);
      server.watcher.on("change", onSourceFileChange);
      server.watcher.on("unlink", onSourceFileChange);

      // Prevent browser or Cloudflare edge caching/content-negotiation collisions on dev assets
      // served behind the preview tunnel (CSS, HTML routes, and transformed JS/TSX modules).
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? "";
        const pathname = rawUrl.split("?")[0] ?? "";
        const isStylesheet =
          pathname === "/src/styles.css" || pathname === "/@tanstack-start/styles.css";
        const isDevAssetOrHtml =
          isStylesheet ||
          pathname.startsWith("/src/") ||
          pathname.startsWith("/@") ||
          !pathname.includes(".");

        if (isDevAssetOrHtml) {
          const origSetHeader = res.setHeader.bind(res);
          const origWriteHead = res.writeHead.bind(res);

          const applyNoStoreHeaders = () => {
            origSetHeader("Cache-Control", "no-store, no-cache, must-revalidate");
            origSetHeader("CDN-Cache-Control", "no-store");
            origSetHeader("Cloudflare-CDN-Cache-Control", "no-store");
            if (isStylesheet) {
              const existingVary = res.getHeader("Vary");
              const varyParts = new Set(
                String(existingVary ?? "")
                  .split(",")
                  .map((part) => part.trim())
                  .filter(Boolean),
              );
              varyParts.add("Origin");
              varyParts.add("Accept");
              origSetHeader("Vary", Array.from(varyParts).join(", "));
            }
          };

          res.setHeader = ((name: string, value: number | string | readonly string[]) => {
            const lower = name.toLowerCase();
            if (lower === "cache-control" || (isStylesheet && lower === "etag")) {
              return res;
            }
            return origSetHeader(name, value);
          }) as typeof res.setHeader;

          res.writeHead = ((...args: unknown[]) => {
            applyNoStoreHeaders();
            return Reflect.apply(origWriteHead, res, args);
          }) as typeof res.writeHead;

          applyNoStoreHeaders();
        }
        next();
      });

      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? "";

        // Private dev-only baked map layer serving: GET /__cms/assets/baked/<mapId>/<file>.png
        if (rawUrl.startsWith(ASSETS_BAKED_PREFIX)) {
          if ((req.method ?? "GET") !== "GET") {
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }
          void (async () => {
            const url = new URL(rawUrl, "http://localhost");
            const rest = url.pathname.slice(ASSETS_BAKED_PREFIX.length);
            const parts = rest.split("/").filter(Boolean).map(decodeURIComponent);
            if (parts.length !== 2) {
              res.statusCode = 404;
              res.end("Not found");
              return;
            }
            const buffer = await readBakedMapImage(rootDir, parts[0], parts[1]);
            if (!buffer) {
              res.statusCode = 404;
              res.end("Not found");
              return;
            }
            res.statusCode = 200;
            res.setHeader("Content-Type", "image/png");
            res.setHeader("Cache-Control", "no-store");
            res.setHeader("X-Robots-Tag", "noindex, nofollow");
            res.end(buffer);
          })().catch((error: unknown) => {
            res.statusCode = 500;
            res.end(error instanceof Error ? error.message : "Failed to read baked layer image");
          });
          return;
        }

        // Private dev-only asset serving: GET /__cms/assets/images/<file>.png
        if (rawUrl.startsWith(ASSETS_IMAGES_PREFIX)) {
          if ((req.method ?? "GET") !== "GET") {
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }
          void (async () => {
            const url = new URL(rawUrl, "http://localhost");
            const fileName = decodeURIComponent(url.pathname.slice(ASSETS_IMAGES_PREFIX.length));
            const buffer = await readPrivateImage(rootDir, fileName);
            if (!buffer) {
              res.statusCode = 404;
              res.end("Not found");
              return;
            }
            res.statusCode = 200;
            res.setHeader("Content-Type", "image/png");
            res.setHeader("Cache-Control", "no-store");
            res.setHeader("X-Robots-Tag", "noindex, nofollow");
            res.end(buffer);
          })().catch((error: unknown) => {
            res.statusCode = 500;
            res.end(error instanceof Error ? error.message : "Failed to read image");
          });
          return;
        }

        if (!rawUrl.startsWith(API_PREFIX)) {
          next();
          return;
        }

        void (async () => {
          const url = new URL(rawUrl, "http://localhost");
          const subPath = url.pathname.slice(API_PREFIX.length);
          const segments = subPath.split("/").filter(Boolean).map(decodeURIComponent);
          const method = req.method ?? "GET";

          // GET /__cms/api/types
          if (method === "GET" && segments.length === 1 && segments[0] === "types") {
            sendJson(res, 200, { types: CONTENT_TYPES });
            return;
          }

          // /__cms/api/assets/images
          if (segments[0] === "assets" && segments[1] === "images" && segments.length === 2) {
            if (method === "GET") {
              const images = await listPrivateImages(rootDir);
              sendJson(res, 200, { images });
              return;
            }
            if (method === "POST") {
              const payload = await readJsonBody<SaveImagePayload>(req);
              const saved = await savePrivateImage(rootDir, payload);
              sendJson(res, 201, saved);
              return;
            }
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }

          // /__cms/api/tilesets[/:id]
          if (segments[0] === "tilesets" && (segments.length === 1 || segments.length === 2)) {
            if (method === "GET" && segments.length === 1) {
              const tilesets = await listTilesets(rootDir);
              sendJson(res, 200, { tilesets });
              return;
            }
            if (method === "GET" && segments.length === 2) {
              const record = await readTileset(rootDir, segments[1]);
              if (!record) {
                sendJson(res, 404, { error: "Tileset not found." });
                return;
              }
              sendJson(res, 200, record);
              return;
            }
            if (method === "POST" && segments.length === 1) {
              const payload = await readJsonBody<{ id?: string; tileset: unknown }>(req);
              const created = await createTileset(rootDir, payload);
              sendJson(res, 201, created);
              return;
            }
            if (method === "PUT" && segments.length === 2) {
              const payload = await readJsonBody<unknown>(req);
              const updated = await updateTileset(rootDir, segments[1], payload);
              sendJson(res, 200, updated);
              return;
            }
            if (method === "DELETE" && segments.length === 2) {
              const result = await deleteTileset(rootDir, segments[1]);
              sendJson(res, 200, result);
              return;
            }
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }

          // /__cms/api/sprites[/:id]
          if (segments[0] === "sprites" && (segments.length === 1 || segments.length === 2)) {
            if (method === "GET" && segments.length === 1) {
              const sprites = await listSprites(rootDir);
              sendJson(res, 200, { sprites });
              return;
            }
            if (method === "GET" && segments.length === 2) {
              const record = await readSprite(rootDir, segments[1]);
              if (!record) {
                sendJson(res, 404, { error: "Sprite sheet not found." });
                return;
              }
              sendJson(res, 200, record);
              return;
            }
            if (method === "POST" && segments.length === 1) {
              const payload = await readJsonBody<unknown>(req);
              const created = await createSprite(rootDir, payload);
              sendJson(res, 201, created);
              return;
            }
            if (method === "PUT" && segments.length === 2) {
              const payload = await readJsonBody<unknown>(req);
              const updated = await updateSprite(rootDir, segments[1], payload);
              sendJson(res, 200, updated);
              return;
            }
            if (method === "DELETE" && segments.length === 2) {
              const result = await deleteSprite(rootDir, segments[1]);
              sendJson(res, 200, result);
              return;
            }
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }

          // /__cms/api/maps[/:id]
          if (segments[0] === "maps" && (segments.length === 1 || segments.length === 2)) {
            if (method === "GET" && segments.length === 1) {
              const maps = await listMaps(rootDir);
              sendJson(res, 200, { maps });
              return;
            }
            if (method === "GET" && segments.length === 2) {
              const found = await readMap(rootDir, segments[1]);
              if (!found) {
                sendJson(res, 404, { error: "Map not found." });
                return;
              }
              sendJson(res, 200, found);
              return;
            }
            if (method === "POST" && segments.length === 1) {
              const payload = await readJsonBody<CreateMapPayload>(req);
              const created = await createMap(rootDir, payload);
              sendJson(res, 201, created);
              return;
            }
            if (method === "PUT" && segments.length === 2) {
              const payload = await readJsonBody<unknown>(req);
              const updated = await updateMap(rootDir, segments[1], payload);
              sendJson(res, 200, updated);
              return;
            }
            if (method === "DELETE" && segments.length === 2) {
              const result = await deleteMap(rootDir, segments[1]);
              sendJson(res, 200, result);
              return;
            }
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }

          // /__cms/api/dialogue
          if (segments[0] === "dialogue" && segments.length === 1) {
            if (method === "GET") {
              const loaded = await readDialogueConfig(rootDir);
              sendJson(res, 200, loaded);
              return;
            }
            if (method === "PUT") {
              const payload = await readJsonBody<unknown>(req);
              const saved = await writeDialogueConfig(rootDir, payload);
              sendJson(res, 200, saved);
              return;
            }
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }

          // /__cms/api/history[/:slug]
          if (segments[0] === "history" && (segments.length === 1 || segments.length === 2)) {
            if (method === "GET" && segments.length === 1) {
              const entries = await listHistoryEntries(rootDir);
              sendJson(res, 200, { entries });
              return;
            }
            if (method === "GET" && segments.length === 2) {
              const entry = await readHistoryEntry(rootDir, segments[1]);
              if (!entry) {
                sendJson(res, 404, { error: "History entry not found." });
                return;
              }
              sendJson(res, 200, { entry });
              return;
            }
            if (method === "POST" && segments.length === 1) {
              const payload = await readJsonBody<HistoryWriteInput>(req);
              const entry = await createHistoryEntry(rootDir, payload);
              sendJson(res, 201, { entry });
              return;
            }
            if (method === "PUT" && segments.length === 2) {
              const payload = await readJsonBody<HistoryWriteInput>(req);
              const entry = await updateHistoryEntry(rootDir, segments[1], payload);
              sendJson(res, 200, { entry });
              return;
            }
            if (method === "DELETE" && segments.length === 2) {
              const result = await deleteHistoryEntry(rootDir, segments[1]);
              sendJson(res, 200, result);
              return;
            }
            sendJson(res, 405, { error: "Method not allowed" });
            return;
          }

          // /__cms/api/entries/:type[/:slug]
          if (segments[0] !== "entries" || segments.length < 2 || segments.length > 3) {
            sendJson(res, 404, { error: "Not found" });
            return;
          }

          const contentType = getContentType(segments[1]);
          if (!contentType) {
            sendJson(res, 404, { error: `Unknown content type "${segments[1]}"` });
            return;
          }

          const fieldOrder = contentType.fields.map((field) => field.name);

          if (method === "GET" && segments.length === 2) {
            const entries = await listEntries(rootDir, contentType);
            sendJson(res, 200, { type: contentType, entries });
            return;
          }

          if (method === "GET" && segments.length === 3) {
            const entry = await readEntry(rootDir, contentType, segments[2]);
            if (!entry) {
              sendJson(res, 404, { error: "Entry not found" });
              return;
            }
            sendJson(res, 200, { entry });
            return;
          }

          if (method === "POST" && segments.length === 2) {
            const payload = await readJsonBody<WritePayload>(req);
            const rawTitle =
              typeof payload.frontmatter?.title === "string" ? payload.frontmatter.title : "";
            const rawSlug =
              typeof payload.frontmatter?.slug === "string" ? payload.frontmatter.slug : "";
            const slug = slugify(rawSlug || rawTitle);

            const resolved = resolveSafeFilePath(rootDir, contentType, slug);
            if (!resolved) {
              sendJson(res, 400, {
                error: "A valid slug (lowercase letters, numbers, hyphens) is required.",
              });
              return;
            }

            const existing = await readEntry(rootDir, contentType, slug);
            if (existing) {
              sendJson(res, 409, {
                error: `An entry with slug "${slug}" already exists.`,
              });
              return;
            }

            const frontmatter = normalizeFrontmatter(
              contentType,
              { ...payload.frontmatter, slug },
              slug,
            );
            const body = typeof payload.body === "string" ? payload.body : "";
            const markdown = serializeMarkdownDocument(frontmatter, body, fieldOrder);

            await mkdir(resolved.absDir, { recursive: true });
            await writeFile(resolved.absFile, markdown, "utf-8");

            sendJson(res, 201, {
              entry: {
                type: contentType.id,
                slug,
                filePath: resolved.relFile,
                frontmatter,
                body: body.trimEnd(),
              } satisfies ContentEntry,
            });
            return;
          }

          if (method === "PUT" && segments.length === 3) {
            const currentSlug = segments[2];
            const currentResolved = resolveSafeFilePath(rootDir, contentType, currentSlug);
            if (!currentResolved) {
              sendJson(res, 400, { error: "Invalid slug." });
              return;
            }

            const existing = await readEntry(rootDir, contentType, currentSlug);
            if (!existing) {
              sendJson(res, 404, { error: "Entry not found." });
              return;
            }

            const payload = await readJsonBody<WritePayload>(req);
            const nextSlugRaw =
              typeof payload.frontmatter?.slug === "string"
                ? payload.frontmatter.slug
                : currentSlug;
            const nextSlug = slugify(nextSlugRaw);
            const nextResolved = resolveSafeFilePath(rootDir, contentType, nextSlug);
            if (!nextResolved) {
              sendJson(res, 400, {
                error: "A valid slug (lowercase letters, numbers, hyphens) is required.",
              });
              return;
            }

            if (nextSlug !== currentSlug) {
              const targetExists = await readEntry(rootDir, contentType, nextSlug);
              if (targetExists) {
                sendJson(res, 409, {
                  error: `An entry with slug "${nextSlug}" already exists.`,
                });
                return;
              }
            }

            const frontmatter = normalizeFrontmatter(
              contentType,
              { ...payload.frontmatter, slug: nextSlug },
              nextSlug,
            );
            const body = typeof payload.body === "string" ? payload.body : "";
            const markdown = serializeMarkdownDocument(frontmatter, body, fieldOrder);

            await mkdir(nextResolved.absDir, { recursive: true });
            await writeFile(nextResolved.absFile, markdown, "utf-8");

            if (nextSlug !== currentSlug) {
              await unlink(currentResolved.absFile);
            }

            sendJson(res, 200, {
              entry: {
                type: contentType.id,
                slug: nextSlug,
                filePath: nextResolved.relFile,
                frontmatter,
                body: body.trimEnd(),
              } satisfies ContentEntry,
            });
            return;
          }

          if (method === "DELETE" && segments.length === 3) {
            const resolved = resolveSafeFilePath(rootDir, contentType, segments[2]);
            if (!resolved) {
              sendJson(res, 400, { error: "Invalid slug." });
              return;
            }

            try {
              await unlink(resolved.absFile);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                sendJson(res, 404, { error: "Entry not found." });
                return;
              }
              throw error;
            }

            sendJson(res, 200, { deleted: true, slug: segments[2] });
            return;
          }

          sendJson(res, 405, { error: "Method not allowed" });
        })().catch((error: unknown) => {
          if (error instanceof CmsStorageError) {
            sendJson(res, error.statusCode, { error: error.message });
            return;
          }
          const message = error instanceof Error ? error.message : "Internal server error";
          sendJson(res, 500, { error: message });
        });
      });
    },
  };
}
