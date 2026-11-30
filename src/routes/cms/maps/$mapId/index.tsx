import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { tileSourcePosition } from "../../../../engine";
import {
  MAX_MAP_DIMENSION,
  MIN_MAP_DIMENSION,
  getPrimarySpawn,
  resizeResumeMap,
  setPrimarySpawn,
  type ResumeMapDocument,
} from "../../../../lib/game/map-schema";
import {
  PLAYER_SPRITE,
  resolveTileset,
  toEngineTileset,
  type TilesetDefinition,
} from "../../../../lib/game/tilesets";

export const Route = createFileRoute("/cms/maps/$mapId/")({
  head: () => ({
    meta: [{ title: "Map Editor — Local CMS" }],
  }),
  component: MapEditorPage,
});

type EditorTool = "paint" | "spawn";

function sheetPixelSize(tileset: TilesetDefinition): { width: number; height: number } {
  const rows = Math.ceil(tileset.tileCount / tileset.columns);
  return {
    width:
      tileset.margin * 2 +
      tileset.columns * tileset.tileWidth +
      Math.max(0, tileset.columns - 1) * tileset.spacing,
    height:
      tileset.margin * 2 + rows * tileset.tileHeight + Math.max(0, rows - 1) * tileset.spacing,
  };
}

function tileBackgroundStyle(
  tileset: TilesetDefinition,
  gid: number,
  zoom: number,
): React.CSSProperties {
  if (gid <= 0) return {};
  const engineTileset = toEngineTileset(tileset, 1);
  const src = tileSourcePosition(engineTileset, gid);
  const sheet = sheetPixelSize(tileset);
  return {
    backgroundImage: `url(${JSON.stringify(tileset.image)})`,
    backgroundRepeat: "no-repeat",
    backgroundSize: `${sheet.width * zoom}px ${sheet.height * zoom}px`,
    backgroundPosition: `${-src.x * zoom}px ${-src.y * zoom}px`,
    imageRendering: "pixelated",
  };
}

function MapEditorPage() {
  const { mapId } = Route.useParams();
  const [map, setMap] = useState<ResumeMapDocument | null>(null);
  const [filePath, setFilePath] = useState(`content/maps/${mapId}.json`);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [tool, setTool] = useState<EditorTool>("paint");
  const [activeLayerName, setActiveLayerName] = useState("ground");
  const [selectedGid, setSelectedGid] = useState<number>(2);
  const [zoom, setZoom] = useState<2 | 3>(2);
  const [showGrid, setShowGrid] = useState(true);
  const [hoverCell, setHoverCell] = useState<{ x: number; y: number } | null>(null);

  const [widthInput, setWidthInput] = useState("");
  const [heightInput, setHeightInput] = useState("");

  const paintingRef = useRef<{ active: boolean; erase: boolean }>({
    active: false,
    erase: false,
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    setStatusMessage(null);

    void (async () => {
      try {
        const response = await fetch(`/__cms/api/maps/${encodeURIComponent(mapId)}`);
        const data = (await response.json()) as {
          map?: ResumeMapDocument;
          filePath?: string;
          error?: string;
        };
        if (!response.ok || !data.map) {
          throw new Error(data.error ?? "Failed to load map.");
        }
        if (cancelled) return;
        setMap(data.map);
        setFilePath(data.filePath ?? `content/maps/${data.map.id}.json`);
        setWidthInput(String(data.map.width));
        setHeightInput(String(data.map.height));
        setActiveLayerName(data.map.layers[0]?.name ?? "ground");
        setDirty(false);
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(error instanceof Error ? error.message : "Failed to load map.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mapId]);

  useEffect(() => {
    const stopPainting = () => {
      paintingRef.current.active = false;
      paintingRef.current.erase = false;
    };
    window.addEventListener("pointerup", stopPainting);
    window.addEventListener("pointercancel", stopPainting);
    return () => {
      window.removeEventListener("pointerup", stopPainting);
      window.removeEventListener("pointercancel", stopPainting);
    };
  }, []);

  const handleSave = useCallback(async () => {
    if (!map || saving) return;
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/__cms/api/maps/${encodeURIComponent(map.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(map),
      });
      const data = (await response.json()) as {
        map?: ResumeMapDocument;
        filePath?: string;
        error?: string;
      };
      if (!response.ok || !data.map) {
        throw new Error(data.error ?? "Failed to save map.");
      }
      setMap(data.map);
      setFilePath(data.filePath ?? filePath);
      setDirty(false);
      setStatusMessage(`Saved ${data.filePath ?? filePath}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to save map.");
    } finally {
      setSaving(false);
    }
  }, [filePath, map, saving]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  const applyCellAction = useCallback(
    (tileX: number, tileY: number, erase: boolean) => {
      setMap((prev) => {
        if (!prev) return prev;
        if (tool === "spawn" && !erase) {
          return setPrimarySpawn(prev, tileX, tileY);
        }

        const gidToPaint = erase ? 0 : selectedGid;
        const cellIndex = tileY * prev.width + tileX;
        let changed = false;

        const nextLayers = prev.layers.map((layer) => {
          if (layer.name !== activeLayerName) return layer;
          if (layer.data[cellIndex] === gidToPaint) return layer;
          changed = true;
          const nextData = layer.data.slice();
          nextData[cellIndex] = gidToPaint;
          return { ...layer, data: nextData };
        });

        if (!changed) return prev;
        return { ...prev, layers: nextLayers };
      });
      setDirty(true);
      setStatusMessage(null);
    },
    [activeLayerName, selectedGid, tool],
  );

  const handleResize = (event: React.FormEvent) => {
    event.preventDefault();
    if (!map) return;
    const nextW = Number.parseInt(widthInput, 10);
    const nextH = Number.parseInt(heightInput, 10);
    if (!Number.isInteger(nextW) || !Number.isInteger(nextH)) {
      setErrorMessage("Width and height must be whole numbers.");
      return;
    }
    const resized = resizeResumeMap(map, nextW, nextH);
    setMap(resized);
    setWidthInput(String(resized.width));
    setHeightInput(String(resized.height));
    setDirty(true);
    setErrorMessage(null);
    setStatusMessage(`Resized to ${resized.width} × ${resized.height} tiles (unsaved).`);
  };

  const tileset = useMemo(() => resolveTileset(map?.tilesetId ?? ""), [map?.tilesetId]);
  const primarySpawn = useMemo(() => (map ? getPrimarySpawn(map) : undefined), [map]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-5xl px-gutter py-10">
        <p className="text-small">Loading map...</p>
      </div>
    );
  }

  if (!map) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-gutter py-10">
        <p role="alert" className="text-small">
          {errorMessage ?? "Map not found."}
        </p>
        <Link to="/cms/maps" className="link self-start text-small">
          Back to maps
        </Link>
      </div>
    );
  }

  const cellPx = map.tileWidth * zoom;
  const boardWidthPx = map.width * cellPx;
  const boardHeightPx = map.height * cellPx;
  const spawnTileX = primarySpawn ? Math.floor(primarySpawn.x / map.tileWidth) : null;
  const spawnTileY = primarySpawn ? Math.floor(primarySpawn.y / map.tileHeight) : null;

  return (
    <div className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-10 px-gutter py-10 md:grid-cols-[17rem_1fr]">
      <aside className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 border-b border-rule pb-5">
          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium">Map name</span>
            <input
              type="text"
              value={map.name}
              onChange={(event) => {
                setMap((prev) => (prev ? { ...prev, name: event.target.value } : prev));
                setDirty(true);
                setStatusMessage(null);
              }}
              className="w-full border border-rule bg-page px-3 py-1.5 text-small text-ink focus:border-link-hover focus:outline-none"
            />
          </label>

          <form onSubmit={handleResize} className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Width</span>
                <input
                  type="number"
                  min={MIN_MAP_DIMENSION}
                  max={MAX_MAP_DIMENSION}
                  value={widthInput}
                  onChange={(event) => setWidthInput(event.target.value)}
                  className="w-full border border-rule bg-page px-2.5 py-1 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Height</span>
                <input
                  type="number"
                  min={MIN_MAP_DIMENSION}
                  max={MAX_MAP_DIMENSION}
                  value={heightInput}
                  onChange={(event) => setHeightInput(event.target.value)}
                  className="w-full border border-rule bg-page px-2.5 py-1 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
                />
              </label>
            </div>
            <button
              type="submit"
              className="cursor-pointer border border-rule px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-link-hover hover:text-link-hover"
            >
              Resize map ({map.width} × {map.height})
            </button>
          </form>
        </div>

        <div className="flex flex-col gap-2.5 border-b border-rule pb-5">
          <h2 className="text-small font-semibold">Tool</h2>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTool("paint")}
              className={`cursor-pointer border px-3 py-1.5 text-small transition-colors ${
                tool === "paint"
                  ? "border-ink bg-ink font-medium text-page"
                  : "border-rule text-ink hover:border-link-hover"
              }`}
            >
              Paint tile
            </button>
            <button
              type="button"
              onClick={() => setTool("spawn")}
              className={`cursor-pointer border px-3 py-1.5 text-small transition-colors ${
                tool === "spawn"
                  ? "border-ink bg-ink font-medium text-page"
                  : "border-rule text-ink hover:border-link-hover"
              }`}
            >
              Set spawn
            </button>
          </div>
          {primarySpawn ? (
            <p className="font-mono text-xs tabular-nums">
              Spawn: tile ({spawnTileX}, {spawnTileY}) · px ({primarySpawn.x}, {primarySpawn.y})
            </p>
          ) : (
            <p className="text-xs">No spawn placed yet.</p>
          )}
        </div>

        <div className="flex flex-col gap-2.5 border-b border-rule pb-5">
          <h2 className="text-small font-semibold">Layers</h2>
          <div className="flex flex-col gap-1.5">
            {map.layers.map((layer) => {
              const active = layer.name === activeLayerName;
              return (
                <button
                  key={layer.name}
                  type="button"
                  onClick={() => {
                    setActiveLayerName(layer.name);
                    setTool("paint");
                  }}
                  className={`flex cursor-pointer items-baseline justify-between border-l-2 py-1.5 pl-3 text-left text-small transition-colors ${
                    active
                      ? "border-ink font-semibold"
                      : "border-transparent hover:border-link-hover"
                  }`}
                >
                  <span className="font-mono">{layer.name}</span>
                  <span className="text-xs">
                    {layer.name === "ground" ? "below player" : "above player"}
                  </span>
                </button>
              );
            })}
            <div className="flex items-baseline justify-between border-l-2 border-transparent py-1.5 pl-3 text-xs opacity-70">
              <span className="font-mono">collision</span>
              <span>schema stub (v2)</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-small font-semibold">Palette</h2>
            <span className="font-mono text-xs">{tileset.id}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {tileset.palette.map((tile) => {
              const selected = tool === "paint" && selectedGid === tile.gid;
              return (
                <button
                  key={tile.gid}
                  type="button"
                  onClick={() => {
                    setSelectedGid(tile.gid);
                    setTool("paint");
                  }}
                  className={`flex cursor-pointer items-center gap-2 border p-1.5 text-left text-xs transition-colors ${
                    selected ? "border-ink font-semibold" : "border-rule hover:border-link-hover"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="block shrink-0 border border-rule"
                    style={{
                      width: 24,
                      height: 24,
                      ...tileBackgroundStyle(tileset, tile.gid, 1.5),
                    }}
                  />
                  <span className="truncate">{tile.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setSelectedGid(0);
                setTool("paint");
              }}
              className={`col-span-2 flex cursor-pointer items-center justify-between border px-2.5 py-1.5 text-xs transition-colors ${
                tool === "paint" && selectedGid === 0
                  ? "border-ink font-semibold"
                  : "border-rule hover:border-link-hover"
              }`}
            >
              <span>Eraser (empty tile)</span>
              <span className="font-mono">gid 0</span>
            </button>
          </div>
        </div>
      </aside>

      <section className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-4">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-baseline gap-2 text-xs">
              <Link to="/cms/maps" className="link">
                Maps
              </Link>
              <span>/</span>
              <span className="font-mono">{map.id}</span>
            </div>
            <h1 className="font-serif text-title font-medium tracking-tight text-headline">
              {map.name}
            </h1>
            <p className="font-mono text-xs">
              {filePath}
              {dirty ? " · unsaved changes" : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-baseline gap-4 text-small">
            <Link to="/cms/maps/$mapId/play" params={{ mapId: map.id }} className="link">
              Play / test
            </Link>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="cursor-pointer border border-ink bg-ink px-4 py-1.5 text-small font-medium text-page transition-colors hover:border-link-hover hover:bg-link-hover disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save map"}
            </button>
          </div>
        </div>

        {errorMessage ? (
          <p role="alert" className="border border-rule px-4 py-2.5 text-small">
            {errorMessage}
          </p>
        ) : null}

        {statusMessage ? <p className="text-small">{statusMessage}</p> : null}

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={showGrid}
                onChange={(event) => setShowGrid(event.target.checked)}
                className="accent-link-hover"
              />
              <span>Show grid</span>
            </label>
            <span className="flex items-center gap-2">
              <span>Zoom</span>
              {([2, 3] as const).map((factor) => (
                <button
                  key={factor}
                  type="button"
                  onClick={() => setZoom(factor)}
                  className={`cursor-pointer font-mono ${
                    zoom === factor ? "font-semibold underline" : "link"
                  }`}
                >
                  {factor}×
                </button>
              ))}
            </span>
          </div>
          <span className="font-mono tabular-nums">
            {hoverCell
              ? `Tile (${hoverCell.x}, ${hoverCell.y}) · px (${hoverCell.x * map.tileWidth}, ${hoverCell.y * map.tileHeight})`
              : "Click or drag to paint · right-click to erase"}
          </span>
        </div>

        <div className="overflow-auto border border-rule p-4">
          <div
            role="grid"
            aria-label={`Tile grid for ${map.name}`}
            onContextMenu={(event) => event.preventDefault()}
            onPointerLeave={() => setHoverCell(null)}
            style={{
              position: "relative",
              width: boardWidthPx,
              height: boardHeightPx,
              userSelect: "none",
              touchAction: "none",
            }}
            className="border border-rule"
          >
            {Array.from({ length: map.height }, (_, tileY) =>
              Array.from({ length: map.width }, (_, tileX) => {
                const idx = tileY * map.width + tileX;
                const groundGid = map.layers[0]?.data[idx] ?? 0;
                const overheadGid = map.layers[1]?.data[idx] ?? 0;
                const isSpawn = spawnTileX === tileX && spawnTileY === tileY;

                return (
                  <div
                    key={idx}
                    role="gridcell"
                    data-tile-x={tileX}
                    data-tile-y={tileY}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      const erase = event.button === 2;
                      paintingRef.current = { active: true, erase };
                      applyCellAction(tileX, tileY, erase);
                    }}
                    onPointerEnter={() => {
                      setHoverCell({ x: tileX, y: tileY });
                      if (paintingRef.current.active) {
                        applyCellAction(tileX, tileY, paintingRef.current.erase);
                      }
                    }}
                    style={{
                      position: "absolute",
                      left: tileX * cellPx,
                      top: tileY * cellPx,
                      width: cellPx,
                      height: cellPx,
                      boxShadow: showGrid ? "inset 0 0 0 0.5px rgba(29, 33, 28, 0.22)" : undefined,
                    }}
                    className="cursor-crosshair"
                  >
                    {groundGid > 0 ? (
                      <div
                        style={{
                          position: "absolute",
                          inset: 0,
                          ...tileBackgroundStyle(tileset, groundGid, zoom),
                        }}
                      />
                    ) : null}
                    {overheadGid > 0 ? (
                      <div
                        style={{
                          position: "absolute",
                          inset: 0,
                          opacity: activeLayerName === "ground" ? 0.72 : 1,
                          ...tileBackgroundStyle(tileset, overheadGid, zoom),
                        }}
                      />
                    ) : null}
                    {isSpawn ? (
                      <div
                        title={`Spawn "${primarySpawn?.name ?? "default"}"`}
                        style={{
                          position: "absolute",
                          inset: 0,
                          backgroundImage: `url(${JSON.stringify(PLAYER_SPRITE.sheet)})`,
                          backgroundRepeat: "no-repeat",
                          backgroundSize: `${PLAYER_SPRITE.width * PLAYER_SPRITE.columns * zoom}px ${PLAYER_SPRITE.height * 3 * zoom}px`,
                          backgroundPosition: "0px 0px",
                          imageRendering: "pixelated",
                          outline: "2px solid var(--color-link-hover)",
                          outlineOffset: "-2px",
                        }}
                      />
                    ) : null}
                  </div>
                );
              }),
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-3 border-t border-rule pt-4 text-xs">
          <span>
            Objects: {map.objects.length} (
            {map.objects.map((o) => `${o.type}:${o.name || o.id}`).join(", ")})
          </span>
          <span>Schema v{map.version} · NPC, sign & warp stubs ready</span>
        </div>
      </section>
    </div>
  );
}
