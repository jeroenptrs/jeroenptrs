import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  CmsStorageError,
  createHistoryEntry,
  createMap,
  deleteHistoryEntry,
  deleteMap,
  listHistoryEntries,
  listMaps,
  readHistoryEntry,
  readMap,
  resolveSafeCmsFile,
  updateHistoryEntry,
  updateMap,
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
  it("blocks path traversal and invalid slugs", () => {
    expect(resolveSafeCmsFile("/tmp/root", "content/maps", "../evil", ".json")).toBeNull();
    expect(resolveSafeCmsFile("/tmp/root", "content/maps", "foo/bar", ".json")).toBeNull();
    expect(resolveSafeCmsFile("/tmp/root", "content/maps", "Valid_Slug", ".json")).toBeNull();
    expect(resolveSafeCmsFile("/tmp/root", "content/maps", "overworld-1", ".json")).toMatchObject({
      relFile: "content/maps/overworld-1.json",
    });
  });

  it("creates, reads, updates, duplicates, lists, and deletes map JSON files", async () => {
    const root = await makeTempRoot();
    expect(await listMaps(root)).toEqual([]);

    const created = await createMap(root, { name: "Town Square", width: 10, height: 8 });
    expect(created.map.id).toBe("town-square");
    expect(created.filePath).toBe("content/maps/town-square.json");

    // Duplicate id rejected with 409
    await expect(createMap(root, { id: "town-square", name: "Again" })).rejects.toMatchObject({
      statusCode: 409,
    });

    // Update map tiles
    const nextData = created.map.layers[0].data.slice();
    nextData[0] = 3;
    const updated = await updateMap(root, "town-square", {
      ...created.map,
      name: "Town Square West",
      layers: [{ ...created.map.layers[0], data: nextData }, created.map.layers[1]],
    });
    expect(updated.map.name).toBe("Town Square West");
    expect(updated.map.layers[0].data[0]).toBe(3);

    // Duplicate map
    const duplicated = await createMap(root, {
      duplicateFrom: "town-square",
      id: "town-square-copy",
      name: "Town Square Copy",
    });
    expect(duplicated.map.layers[0].data[0]).toBe(3);

    const summaries = await listMaps(root);
    expect(summaries.map((item) => item.id)).toEqual(["town-square-copy", "town-square"]);

    await deleteMap(root, "town-square-copy");
    expect(await readMap(root, "town-square-copy")).toBeNull();
    await expect(deleteMap(root, "missing-map")).rejects.toBeInstanceOf(CmsStorageError);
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

    // Rename slug on update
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
});
