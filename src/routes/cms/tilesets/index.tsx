import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { slugify } from "../../../lib/content/registry";
import {
  getStringProp,
  getTilesetSolidIds,
  resolveGameImageUrl,
  setTiledProp,
  setTilesetSolidIds,
  type TiledTilesetJson,
  type TilesetRecord,
} from "../../../lib/game/tiled-schema";

export const Route = createFileRoute("/cms/tilesets/")({
  head: () => ({
    meta: [{ title: "Tilesets — Local CMS" }],
  }),
  component: TilesetsManagerPage,
});

interface TilesetDraft {
  originalId: string | null;
  id: string;
  idTouched: boolean;
  name: string;
  image: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  tileWidth: string;
  tileHeight: string;
  margin: string;
  spacing: string;
  chromaKey: string;
  solidIds: number[];
}

function emptyDraft(): TilesetDraft {
  return {
    originalId: null,
    id: "",
    idTouched: false,
    name: "",
    image: "",
    imageUrl: "",
    imageWidth: 0,
    imageHeight: 0,
    tileWidth: "8",
    tileHeight: "8",
    margin: "0",
    spacing: "0",
    chromaKey: "#65ff00",
    solidIds: [],
  };
}

function recordToDraft(rec: TilesetRecord): TilesetDraft {
  return {
    originalId: rec.id,
    id: rec.id,
    idTouched: true,
    name: rec.tileset.name,
    image: rec.tileset.image,
    imageUrl: rec.imageUrl,
    imageWidth: rec.tileset.imagewidth,
    imageHeight: rec.tileset.imageheight,
    tileWidth: String(rec.tileset.tilewidth),
    tileHeight: String(rec.tileset.tileheight),
    margin: String(rec.tileset.margin),
    spacing: String(rec.tileset.spacing),
    chromaKey: getStringProp(rec.tileset.properties, "chromaKey"),
    solidIds: getTilesetSolidIds(rec.tileset),
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("Could not read uploaded file."));
    reader.readAsDataURL(file);
  });
}

function TilesetsManagerPage() {
  const [tilesets, setTilesets] = useState<TilesetRecord[]>([]);
  const [draft, setDraft] = useState<TilesetDraft>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [zoom, setZoom] = useState<2 | 3 | 4>(3);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadTilesets = useCallback(async (selectId?: string | null) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch("/__cms/api/tilesets");
      const data = (await response.json()) as { tilesets?: TilesetRecord[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? "Failed to load tilesets.");
      const loaded = data.tilesets ?? [];
      setTilesets(loaded);
      if (selectId === null) {
        setDraft(emptyDraft());
      } else if (selectId) {
        const match = loaded.find((item) => item.id === selectId);
        setDraft(match ? recordToDraft(match) : emptyDraft());
      } else if (loaded.length > 0) {
        setDraft(recordToDraft(loaded[0]));
      } else {
        setDraft(emptyDraft());
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not reach local CMS API.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTilesets();
  }, [loadTilesets]);

  const tileW = Math.max(1, Number.parseInt(draft.tileWidth, 10) || 8);
  const tileH = Math.max(1, Number.parseInt(draft.tileHeight, 10) || 8);
  const margin = Math.max(0, Number.parseInt(draft.margin, 10) || 0);
  const spacing = Math.max(0, Number.parseInt(draft.spacing, 10) || 0);
  const columns =
    draft.imageWidth > 0
      ? Math.max(1, Math.floor((draft.imageWidth - margin * 2 + spacing) / (tileW + spacing)))
      : 1;
  const rows =
    draft.imageHeight > 0
      ? Math.max(1, Math.floor((draft.imageHeight - margin * 2 + spacing) / (tileH + spacing)))
      : 1;
  const tileCount = columns * rows;

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await fetch("/__cms/api/assets/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          dataBase64,
          chromaKey: draft.chromaKey.trim() || null,
        }),
      });
      const data = (await res.json()) as {
        relativePath?: string;
        imageUrl?: string;
        width?: number;
        height?: number;
        keyedPixels?: number;
        fileName?: string;
        error?: string;
      };
      if (!res.ok || !data.relativePath || !data.imageUrl) {
        throw new Error(data.error ?? "Upload failed.");
      }

      const baseName = (data.fileName ?? file.name).replace(/\.png$/i, "");
      setDraft((prev) => ({
        ...prev,
        name: prev.name || baseName,
        id: prev.idTouched ? prev.id : prev.id || slugify(baseName),
        image: data.relativePath!,
        imageUrl: `${data.imageUrl}?t=${Date.now()}`,
        imageWidth: data.width ?? prev.imageWidth,
        imageHeight: data.height ?? prev.imageHeight,
      }));
      setStatusMessage(
        `Uploaded content/game/images/${data.fileName} (${data.width}×${data.height}px${
          data.keyedPixels ? `, keyed ${data.keyedPixels} px` : ""
        }).`,
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to upload PNG.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const handleSave = useCallback(async () => {
    if (saving) return;
    if (!draft.image) {
      setErrorMessage("Upload a PNG image before saving the tileset.");
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const baseTs: TiledTilesetJson = {
        name: draft.name.trim() || draft.id,
        image: draft.image,
        imagewidth: draft.imageWidth,
        imageheight: draft.imageHeight,
        tilewidth: tileW,
        tileheight: tileH,
        columns,
        tilecount: tileCount,
        margin,
        spacing,
        type: "tileset",
        tiledversion: "1.11.0",
        version: "1.10",
        ...(draft.chromaKey.trim()
          ? { properties: setTiledProp([], "chromaKey", draft.chromaKey.trim()) }
          : {}),
      };
      const withSolids = setTilesetSolidIds(baseTs, draft.solidIds);

      const isNew = draft.originalId === null;
      const endpoint = isNew
        ? "/__cms/api/tilesets"
        : `/__cms/api/tilesets/${encodeURIComponent(draft.originalId!)}`;
      const response = await fetch(endpoint, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isNew ? { id: draft.id, tileset: withSolids } : withSolids),
      });
      const data = (await response.json()) as TilesetRecord & { error?: string };
      if (!response.ok || !data.id) {
        throw new Error(data.error ?? "Failed to save tileset.");
      }
      await loadTilesets(data.id);
      setStatusMessage(`Saved ${data.filePath}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to save tileset.");
    } finally {
      setSaving(false);
    }
  }, [columns, draft, loadTilesets, margin, saving, spacing, tileCount, tileH, tileW]);

  const handleDelete = async () => {
    if (!draft.originalId || saving) return;
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/__cms/api/tilesets/${encodeURIComponent(draft.originalId)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to delete tileset.");
      setConfirmDelete(false);
      await loadTilesets();
      setStatusMessage(`Deleted content/tilesets/${draft.originalId}.tsj`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to delete tileset.");
    } finally {
      setSaving(false);
    }
  };

  const toggleSolid = (localId: number) => {
    setStatusMessage(null);
    setDraft((prev) => {
      const has = prev.solidIds.includes(localId);
      const solidIds = has
        ? prev.solidIds.filter((id) => id !== localId)
        : [...prev.solidIds, localId].sort((a, b) => a - b);
      return { ...prev, solidIds };
    });
  };

  const previewUrl = draft.imageUrl || (draft.image ? resolveGameImageUrl(draft.image) : "");
  const solidSet = new Set(draft.solidIds);

  return (
    <div
      data-cms-page="tilesets"
      className="grid w-full flex-1 grid-cols-1 gap-8 md:grid-cols-[14.5rem_minmax(0,1fr)]"
    >
      <aside className="flex w-full max-w-sm flex-col gap-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-small font-semibold">Tilesets</h2>
          <button
            type="button"
            onClick={() => {
              setDraft(emptyDraft());
              setConfirmDelete(false);
              setStatusMessage(null);
              setErrorMessage(null);
            }}
            className="link cursor-pointer text-small font-medium"
          >
            New tileset
          </button>
        </div>

        {loading ? (
          <p className="text-small">Loading...</p>
        ) : tilesets.length === 0 ? (
          <p className="text-small">No tilesets yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-rule border-t border-b border-rule">
            {tilesets.map((rec) => {
              const selected = draft.originalId === rec.id;
              return (
                <li key={rec.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(recordToDraft(rec));
                      setConfirmDelete(false);
                      setStatusMessage(null);
                      setErrorMessage(null);
                    }}
                    className={`flex w-full cursor-pointer flex-col gap-0.5 border-l-2 py-3 pl-3 text-left transition-colors ${
                      selected ? "border-ink" : "border-transparent hover:border-link-hover"
                    }`}
                  >
                    <span className={`font-serif text-small ${selected ? "font-semibold" : ""}`}>
                      {rec.tileset.name}
                    </span>
                    <span className="flex flex-wrap gap-x-2 font-mono text-xs tabular-nums">
                      <span>
                        {rec.tileset.tilewidth}×{rec.tileset.tileheight}px
                      </span>
                      <span>{rec.tileset.tilecount} tiles</span>
                      {rec.solidTileIds.length > 0 ? (
                        <span>{rec.solidTileIds.length} solid</span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className="flex min-w-0 max-w-3xl flex-col gap-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-4">
          <div className="flex flex-col gap-0.5">
            <h1 className="font-serif text-title font-medium tracking-tight text-headline">
              {draft.originalId ? draft.name || draft.originalId : "New Tileset"}
            </h1>
            <p className="font-mono text-xs">content/tilesets/{draft.id || "<id>"}.tsj</p>
          </div>

          <div className="flex flex-wrap items-baseline gap-4 text-small">
            {draft.originalId ? (
              confirmDelete ? (
                <span className="flex items-baseline gap-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete()}
                    className="link cursor-pointer font-semibold"
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="link cursor-pointer"
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="link cursor-pointer"
                >
                  Delete
                </button>
              )
            ) : null}

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="cursor-pointer border border-ink bg-ink px-4 py-1.5 text-small font-medium text-page transition-colors hover:border-link-hover hover:bg-link-hover disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save .tsj"}
            </button>
          </div>
        </div>

        {errorMessage ? (
          <p role="alert" className="border border-rule px-4 py-2.5 text-small">
            {errorMessage}
          </p>
        ) : null}
        {statusMessage ? <p className="text-small">{statusMessage}</p> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium">Name</span>
            <input
              type="text"
              value={draft.name}
              placeholder="Indoors Props"
              onChange={(event) => {
                const value = event.target.value;
                setDraft((prev) => ({
                  ...prev,
                  name: value,
                  id: prev.idTouched || prev.originalId ? prev.id : slugify(value),
                }));
              }}
              className="border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium">ID</span>
            <input
              type="text"
              disabled={draft.originalId !== null}
              value={draft.id}
              placeholder="indoors-props"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, id: event.target.value, idTouched: true }))
              }
              className="border border-rule bg-page px-3 py-2 font-mono text-small text-ink focus:border-link-hover focus:outline-none disabled:opacity-60"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium">Upload PNG (dev-private)</span>
            <input
              type="file"
              accept="image/png"
              disabled={uploading}
              onChange={(event) => void handleUpload(event)}
              className="border border-rule bg-page px-3 py-1.5 text-xs text-ink"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium">Chroma key (hex or blank)</span>
            <input
              type="text"
              value={draft.chromaKey}
              placeholder="#65ff00 (leave blank for none)"
              onChange={(event) => setDraft((prev) => ({ ...prev, chromaKey: event.target.value }))}
              className="border border-rule bg-page px-3 py-2 font-mono text-small text-ink focus:border-link-hover focus:outline-none"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium">Tile W</span>
            <input
              type="number"
              min={1}
              value={draft.tileWidth}
              onChange={(event) => setDraft((prev) => ({ ...prev, tileWidth: event.target.value }))}
              className="border border-rule bg-page px-2.5 py-1.5 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium">Tile H</span>
            <input
              type="number"
              min={1}
              value={draft.tileHeight}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, tileHeight: event.target.value }))
              }
              className="border border-rule bg-page px-2.5 py-1.5 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium">Margin</span>
            <input
              type="number"
              min={0}
              value={draft.margin}
              onChange={(event) => setDraft((prev) => ({ ...prev, margin: event.target.value }))}
              className="border border-rule bg-page px-2.5 py-1.5 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium">Spacing</span>
            <input
              type="number"
              min={0}
              value={draft.spacing}
              onChange={(event) => setDraft((prev) => ({ ...prev, spacing: event.target.value }))}
              className="border border-rule bg-page px-2.5 py-1.5 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-3 border-t border-rule pt-4 text-xs">
          <span className="flex flex-wrap gap-x-3 font-mono tabular-nums">
            {draft.image ? <span>{draft.image}</span> : null}
            <span>
              {draft.imageWidth}×{draft.imageHeight}px
            </span>
            <span>
              {columns} cols × {rows} rows ({tileCount} tiles)
            </span>
            <span>{draft.solidIds.length} solid</span>
          </span>
          <span className="flex items-center gap-2">
            <span>Zoom</span>
            {([2, 3, 4] as const).map((factor) => (
              <button
                key={factor}
                type="button"
                onClick={() => setZoom(factor)}
                className={`cursor-pointer font-mono ${zoom === factor ? "font-semibold underline" : "link"}`}
              >
                {factor}×
              </button>
            ))}
          </span>
        </div>

        {previewUrl && draft.imageWidth > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs">
              Click any tile below to toggle its <code className="font-mono">solid</code> property
              (highlighted in red).
            </p>
            <div className="max-h-[28rem] overflow-auto border border-rule bg-page p-4">
              <div
                role="button"
                tabIndex={0}
                aria-label="Tileset solid property editor"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const lx = (event.clientX - rect.left) / zoom;
                  const ly = (event.clientY - rect.top) / zoom;
                  const col = Math.floor((lx - margin) / (tileW + spacing));
                  const row = Math.floor((ly - margin) / (tileH + spacing));
                  if (col < 0 || row < 0 || col >= columns || row >= rows) return;
                  toggleSolid(row * columns + col);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.preventDefault();
                }}
                style={{
                  position: "relative",
                  width: draft.imageWidth * zoom,
                  height: draft.imageHeight * zoom,
                  cursor: "pointer",
                  backgroundImage:
                    "linear-gradient(45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.12) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.12) 75%)",
                  backgroundSize: "16px 16px",
                  backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
                }}
              >
                <img
                  src={previewUrl}
                  alt={draft.name || draft.id}
                  draggable={false}
                  style={{
                    width: draft.imageWidth * zoom,
                    height: draft.imageHeight * zoom,
                    imageRendering: "pixelated",
                    display: "block",
                  }}
                />
                {Array.from(solidSet).map((localId) => {
                  const col = localId % columns;
                  const row = Math.floor(localId / columns);
                  return (
                    <div
                      key={localId}
                      style={{
                        position: "absolute",
                        left: (margin + col * (tileW + spacing)) * zoom,
                        top: (margin + row * (tileH + spacing)) * zoom,
                        width: tileW * zoom,
                        height: tileH * zoom,
                        backgroundColor: "rgba(210, 48, 48, 0.36)",
                        outline: "1.5px solid rgba(210, 48, 48, 0.9)",
                        outlineOffset: "-1.5px",
                        pointerEvents: "none",
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <p className="border border-rule p-6 text-small">
            Upload a PNG to preview tiles and toggle per-tile{" "}
            <code className="font-mono">solid</code> flags.
          </p>
        )}
      </section>
    </div>
  );
}
