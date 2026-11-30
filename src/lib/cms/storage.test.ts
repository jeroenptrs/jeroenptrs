import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { encodePng } from "../game/png-chroma";
import { setTiledProp, setTilesetSolidIds, validateTilesetJson } from "../game/tiled-schema";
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
  listSprites,
  listTilesets,
  readDialogueConfig,
  readHistoryEntry,
  readMap,
  readPrivateImage,
  readSprite,
  readTileset,
  resolveSafeCmsFile,
  resolveSafeImageFile,
  savePrivateImage,
  updateHistoryEntry,
  updateMap,
  updateSprite,
  updateTileset,
  writeDialogueConfig,
} from "./storage";

const tempDirs: string[] = [];

async function makeTempRoot(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "jeroenptrs-cms-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("CMS filesystem storage helpers", () => {
  it("blocks path traversal and invalid slugs across maps, tilesets, sprites, and images", () => {
    expect(resolveSafeCmsFile("/tmp/root", "content/maps", "../evil", ".tmj")).toBeNull();
    expect(resolveSafeCmsFile("/tmp/root", "content/tilesets", "foo/bar", ".tsj")).toBeNull();
    expect(resolveSafeCmsFile("/tmp/root", "content/maps", "Valid_Slug", ".tmj")).toBeNull();
    expect(resolveSafeImageFile("/tmp/root", "../secret.png")).toBeNull();
    expect(resolveSafeImageFile("/tmp/root", "shell.sh")).toBeNull();
    expect(resolveSafeCmsFile("/tmp/root", "content/maps", "overworld-1", ".tmj")).toMatchObject({
      relFile: "content/maps/overworld-1.tmj",
    });
    expect(resolveSafeImageFile("/tmp/root", "hero-sheet.png")).toMatchObject({
      relFile: "content/game/images/hero-sheet.png",
    });
  });

  it("uploads private PNGs with chroma-keying and CRUDs tilesets, sprites, and .tmj maps", async () => {
    const root = await makeTempRoot();
    expect(await listMaps(root)).toEqual([]);
    expect(await listTilesets(root)).toEqual([]);
    expect(await listSprites(root)).toEqual([]);

    // 1. Upload private PNG with #65ff00 chroma key
    const samplePng = encodePng({
      width: 16,
      height: 16,
      rgba: new Uint8Array(16 * 16 * 4).map((_, i) =>
        i % 4 === 0 ? 0x65 : i % 4 === 1 ? 0xff : i % 4 === 2 ? 0x00 : 0xff,
      ),
    });
    const uploaded = await savePrivateImage(root, {
      fileName: "Town Sheet.png",
      dataBase64: samplePng.toString("base64"),
      chromaKey: "#65ff00",
    });
    expect(uploaded.fileName).toBe("town-sheet.png");
    expect(uploaded.relativePath).toBe("../game/images/town-sheet.png");
    expect(uploaded.keyedPixels).toBe(256);
    expect(await readPrivateImage(root, "town-sheet.png")).not.toBeNull();

    // 2. Tileset CRUD with solid tile toggle
    const ts = await createTileset(root, {
      id: "town-tiles",
      tileset: validateTilesetJson({
        name: "Town Tiles",
        image: uploaded.relativePath,
        imagewidth: 16,
        imageheight: 16,
        tilewidth: 8,
        tileheight: 8,
        columns: 2,
        tilecount: 4,
        margin: 0,
        spacing: 0,
      }),
    });
    expect(ts.filePath).toBe("content/tilesets/town-tiles.tsj");

    const updatedTs = await updateTileset(
      root,
      "town-tiles",
      setTilesetSolidIds(ts.tileset, [0, 3]),
    );
    expect(updatedTs.solidTileIds).toEqual([0, 3]);
    expect((await readTileset(root, "town-tiles"))?.solidTileIds).toEqual([0, 3]);

    // 3. Sprite CRUD
    const sprite = await createSprite(root, {
      version: 1,
      id: "hero",
      name: "Hero",
      image: uploaded.relativePath,
      imageWidth: 16,
      imageHeight: 16,
      frameWidth: 16,
      frameHeight: 16,
      columns: 1,
      margin: 0,
      spacing: 0,
      chromaKey: "#65ff00",
      directions: {
        down: { idle: 0, walk: [0] },
        up: { idle: 0, walk: [0] },
        left: { idle: 0, walk: [0], flipX: true },
        right: { idle: 0, walk: [0] },
      },
    });
    expect(sprite.filePath).toBe("content/sprites/hero.json");
    const updatedSprite = await updateSprite(root, "hero", { ...sprite.sprite, name: "Hero v2" });
    expect(updatedSprite.sprite.name).toBe("Hero v2");

    // 4. Map .tmj CRUD + duplicate + round-trip
    const created = await createMap(root, {
      name: "Town Square",
      width: 10,
      height: 8,
      tilesetId: "town-tiles",
      playerSpriteId: "hero",
    });
    expect(created.id).toBe("town-square");
    expect(created.filePath).toBe("content/maps/town-square.tmj");
    expect(created.tilesets["town-tiles"]?.solidTileIds).toEqual([0, 3]);

    await expect(createMap(root, { id: "town-square", name: "Again" })).rejects.toMatchObject({
      statusCode: 409,
    });

    const firstLayer = created.map.layers[0];
    if (firstLayer.type !== "tilelayer") throw new Error("expected tilelayer");
    const nextData = firstLayer.data.slice();
    nextData[0] = (3 | 0x80000000) >>> 0; // preserve flip flag round-trip
    const updated = await updateMap(root, "town-square", {
      ...created.map,
      properties: setTiledProp(created.map.properties, "name", "Town Square West"),
      layers: [{ ...firstLayer, data: nextData }, ...created.map.layers.slice(1)],
    });
    const savedLayer0 = updated.map.layers[0];
    expect(savedLayer0.type === "tilelayer" && savedLayer0.data[0]).toBe((3 | 0x80000000) >>> 0);

    const duplicated = await createMap(root, {
      duplicateFrom: "town-square",
      id: "town-square-copy",
      name: "Town Square Copy",
    });
    expect(duplicated.id).toBe("town-square-copy");

    expect((await listMaps(root)).map((item) => item.id)).toEqual([
      "town-square-copy",
      "town-square",
    ]);

    await deleteMap(root, "town-square-copy");
    expect(await readMap(root, "town-square-copy")).toBeNull();
    await expect(deleteMap(root, "missing-map")).rejects.toBeInstanceOf(CmsStorageError);

    await deleteSprite(root, "hero");
    expect(await readSprite(root, "hero")).toBeNull();
    await deleteTileset(root, "town-tiles");
    expect(await readTileset(root, "town-tiles")).toBeNull();
  });

  it("creates, lists in sort order, updates (including rename), and deletes history entries", async () => {
    const root = await makeTempRoot();
    expect(await listHistoryEntries(root)).toEqual([]);

    const first = await createHistoryEntry(root, {
      company: "DeltaBlue",
      title: "Product Development Lead",
      startDate: "2022-01",
      location: "Ghent",
      order: 1,
      links: [{ label: "DeltaBlue", url: "https://deltablue.cloud" }],
      dialogue: "Leading product engineering.",
      body: "Building cloud tooling.",
    });
    expect(first.slug).toBe("deltablue-product-development-lead");

    await createHistoryEntry(root, {
      slug: "earlier-role",
      company: "Studio",
      title: "Senior Engineer",
      startDate: "2019-01",
      endDate: "2021-12",
      order: 2,
      body: "Shipped web apps.",
    });

    const list = await listHistoryEntries(root);
    expect(list.map((e) => e.slug)).toEqual(["deltablue-product-development-lead", "earlier-role"]);

    const renamed = await updateHistoryEntry(root, "earlier-role", {
      slug: "studio-senior-engineer",
      company: "Studio",
      title: "Senior Engineer",
      startDate: "2019-01",
      endDate: "2021-12",
      order: 0,
      body: "Updated summary.",
    });
    expect(renamed.slug).toBe("studio-senior-engineer");
    expect(await readHistoryEntry(root, "earlier-role")).toBeNull();

    const reordered = await listHistoryEntries(root);
    expect(reordered[0].slug).toBe("studio-senior-engineer");

    await deleteHistoryEntry(root, "studio-senior-engineer");
    expect(await readHistoryEntry(root, "studio-senior-engineer")).toBeNull();
  });

  it("reads default dialogue config when missing and persists validated updates to content/ui/dialogue.json", async () => {
    const root = await makeTempRoot();
    const initial = await readDialogueConfig(root);
    expect(initial.filePath).toBe("content/ui/dialogue.json");
    expect(initial.config.boxHeight).toBe(48);
    expect(initial.config.linesPerPage).toBe(3);

    const saved = await writeDialogueConfig(root, {
      ...initial.config,
      boxHeight: 56,
      linesPerPage: 4,
      charsPerSecond: 60,
    });
    expect(saved.config.boxHeight).toBe(56);
    expect(saved.config.linesPerPage).toBe(4);
    expect(saved.config.charsPerSecond).toBe(60);

    const reloaded = await readDialogueConfig(root);
    expect(reloaded.config.boxHeight).toBe(56);
    expect(reloaded.config.charsPerSecond).toBe(60);

    await expect(writeDialogueConfig(root, { version: 99 })).rejects.toBeInstanceOf(
      CmsStorageError,
    );
  });
});
