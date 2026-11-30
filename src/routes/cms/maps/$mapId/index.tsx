import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  extractTileFlags,
  findTileset,
  stripTileFlags,
  tileFlipTransform,
  tileSourcePosition,
  type Direction,
  type Tileset,
} from "../../../../engine";
import { normalizeSpriteId, parseInteractScript } from "../../../../lib/game/interact-script";
import {
  MAX_MAP_DIMENSION,
  MIN_MAP_DIMENSION,
  bundleToEngineTileMap,
  getBoolProp,
  getMapDisplayName,
  getMapNote,
  getMapObjects,
  getMapPlayerSpriteId,
  getPrimarySpawnObject,
  getStringProp,
  resizeTiledMap,
  setPrimarySpawnTile,
  setTiledProp,
  tilesetIdFromSource,
  type LoadedMapBundle,
  type SpriteRecord,
  type TiledMapJson,
  type TiledObjectJson,
  type TiledTileLayerJson,
} from "../../../../lib/game/tiled-schema";

export const Route = createFileRoute("/cms/maps/$mapId/")({
  head: () => ({
    meta: [{ title: "Map Editor — Local CMS" }],
  }),
  component: MapEditorPage,
});

type EditorTool = "paint" | "collision" | "spawn" | "select";

function tileStyle(
  tileset: Tileset,
  rawGid: number,
  zoom: number,
  sheetSize: { w: number; h: number },
): React.CSSProperties {
  const gid = stripTileFlags(rawGid);
  const src = tileSourcePosition(tileset, gid);
  const transform = tileFlipTransform(extractTileFlags(rawGid));
  return {
    backgroundImage: `url(${JSON.stringify(tileset.image)})`,
    backgroundRepeat: "no-repeat",
    backgroundSize: `${sheetSize.w * zoom}px ${sheetSize.h * zoom}px`,
    backgroundPosition: `${-src.x * zoom}px ${-src.y * zoom}px`,
    imageRendering: "pixelated",
    ...(transform ? { transform, transformOrigin: "center" } : {}),
  };
}

function MapEditorPage() {
  const { mapId } = Route.useParams();
  const [bundle, setBundle] = useState<LoadedMapBundle | null>(null);
  const [sprites, setSprites] = useState<SpriteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [tool, setTool] = useState<EditorTool>("paint");
  const [activeLayerName, setActiveLayerName] = useState("");
  const [activeTilesetId, setActiveTilesetId] = useState("");
  const [selectedGid, setSelectedGid] = useState<number>(1);
  const [selectedObjectId, setSelectedObjectId] = useState<number | null>(null);
  const [zoom, setZoom] = useState<2 | 3>(2);
  const [showGrid, setShowGrid] = useState(true);
  const [showCollision, setShowCollision] = useState(false);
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
        const [mapRes, spRes] = await Promise.all([
          fetch(`/__cms/api/maps/${encodeURIComponent(mapId)}`),
          fetch("/__cms/api/sprites"),
        ]);
        const data = (await mapRes.json()) as LoadedMapBundle & { error?: string };
        if (!mapRes.ok || !data.map) {
          throw new Error(data.error ?? "Failed to load map.");
        }
        const spData = spRes.ok ? ((await spRes.json()) as { sprites?: SpriteRecord[] }) : {};
        if (cancelled) return;

        setBundle(data);
        setSprites(spData.sprites ?? []);
        setWidthInput(String(data.map.width));
        setHeightInput(String(data.map.height));

        const visualLayers = data.map.layers.filter(
          (layer): layer is TiledTileLayerJson =>
            layer.type === "tilelayer" && layer.name !== "collision",
        );
        setActiveLayerName(visualLayers[0]?.name ?? "ground");
        const firstRef = data.map.tilesets[0];
        if (firstRef) {
          setActiveTilesetId(tilesetIdFromSource(firstRef.source));
          setSelectedGid(firstRef.firstgid);
        }
        const firstInteractable = getMapObjects(data.map).find(
          (o) => o.type === "npc" || o.type === "sign",
        );
        setSelectedObjectId(firstInteractable?.id ?? null);
        setZoom(data.map.tilewidth <= 8 ? 3 : 2);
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

  const updateMapState = useCallback((updater: (prev: TiledMapJson) => TiledMapJson) => {
    setBundle((prev) => (prev ? { ...prev, map: updater(prev.map) } : prev));
    setDirty(true);
    setStatusMessage(null);
  }, []);

  const handleSave = useCallback(async () => {
    if (!bundle || saving) return;
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/__cms/api/maps/${encodeURIComponent(bundle.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bundle.map),
      });
      const data = (await response.json()) as LoadedMapBundle & { error?: string };
      if (!response.ok || !data.map) {
        throw new Error(data.error ?? "Failed to save map.");
      }
      setBundle(data);
      setDirty(false);
      setStatusMessage(`Saved ${data.filePath}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to save map.");
    } finally {
      setSaving(false);
    }
  }, [bundle, saving]);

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

  const engineMap = useMemo(() => {
    if (!bundle) return null;
    try {
      return bundleToEngineTileMap(bundle);
    } catch {
      return null;
    }
  }, [bundle]);

  const sheetSizesByImage = useMemo(() => {
    const sizes = new Map<string, { w: number; h: number }>();
    if (!bundle) return sizes;
    for (const rec of Object.values(bundle.tilesets)) {
      sizes.set(rec.imageUrl, { w: rec.tileset.imagewidth, h: rec.tileset.imageheight });
    }
    return sizes;
  }, [bundle]);

  const spritesById = useMemo(() => {
    const map = new Map<string, SpriteRecord>();
    for (const sp of sprites) map.set(sp.id, sp);
    return map;
  }, [sprites]);

  const applyCellAction = useCallback(
    (tileX: number, tileY: number, erase: boolean) => {
      if (tool === "select") return;
      updateMapState((prev) => {
        if (tool === "spawn" && !erase) {
          return setPrimarySpawnTile(prev, tileX, tileY);
        }

        const cellIndex = tileY * prev.width + tileX;

        if (tool === "collision") {
          const val = erase ? 0 : 1;
          const hasCollisionLayer = prev.layers.some(
            (layer) => layer.type === "tilelayer" && layer.name === "collision",
          );
          if (!hasCollisionLayer) {
            const data = Array.from({ length: prev.width * prev.height }, () => 0);
            data[cellIndex] = val;
            return {
              ...prev,
              nextlayerid: prev.nextlayerid + 1,
              layers: [
                ...prev.layers,
                {
                  id: prev.nextlayerid,
                  name: "collision",
                  type: "tilelayer",
                  width: prev.width,
                  height: prev.height,
                  x: 0,
                  y: 0,
                  visible: false,
                  opacity: 1,
                  data,
                },
              ],
            };
          }
          return {
            ...prev,
            layers: prev.layers.map((layer) => {
              if (layer.type !== "tilelayer" || layer.name !== "collision") return layer;
              if (layer.data[cellIndex] === val) return layer;
              const nextData = layer.data.slice();
              nextData[cellIndex] = val;
              return { ...layer, data: nextData };
            }),
          };
        }

        const gidToPaint = erase ? 0 : selectedGid;
        return {
          ...prev,
          layers: prev.layers.map((layer) => {
            if (layer.type !== "tilelayer" || layer.name !== activeLayerName) return layer;
            if (layer.data[cellIndex] === gidToPaint) return layer;
            const nextData = layer.data.slice();
            nextData[cellIndex] = gidToPaint;
            return { ...layer, data: nextData };
          }),
        };
      });
    },
    [activeLayerName, selectedGid, tool, updateMapState],
  );

  const handleResize = (event: React.FormEvent) => {
    event.preventDefault();
    if (!bundle) return;
    const nextW = Number.parseInt(widthInput, 10);
    const nextH = Number.parseInt(heightInput, 10);
    if (!Number.isInteger(nextW) || !Number.isInteger(nextH)) {
      setErrorMessage("Width and height must be whole numbers.");
      return;
    }
    const resized = resizeTiledMap(bundle.map, nextW, nextH);
    setBundle({ ...bundle, map: resized });
    setWidthInput(String(resized.width));
    setHeightInput(String(resized.height));
    setDirty(true);
    setErrorMessage(null);
    setStatusMessage(`Resized to ${resized.width} × ${resized.height} tiles (unsaved).`);
  };

  const updateSelectedObject = (updater: (obj: TiledObjectJson) => TiledObjectJson) => {
    if (selectedObjectId === null) return;
    updateMapState((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) =>
        layer.type !== "objectgroup"
          ? layer
          : {
              ...layer,
              objects: layer.objects.map((obj) =>
                obj.id === selectedObjectId ? updater(obj) : obj,
              ),
            },
      ),
    }));
  };

  if (loading) {
    return (
      <div className="w-full py-2">
        <p className="text-small">Loading map...</p>
      </div>
    );
  }

  if (!bundle || !engineMap) {
    return (
      <div className="flex w-full flex-col gap-4 py-2">
        <p role="alert" className="text-small">
          {errorMessage ?? "Map not found."}
        </p>
        <Link to="/cms/maps" className="link self-start text-small">
          Back to maps
        </Link>
      </div>
    );
  }

  const { map } = bundle;
  const displayName = getMapDisplayName(map, bundle.id);
  const mapNote = getMapNote(map);
  const playerSpriteId = getMapPlayerSpriteId(map);
  const playerSpriteRec = spritesById.get(playerSpriteId);

  const visualLayers = map.layers.filter(
    (layer): layer is TiledTileLayerJson =>
      layer.type === "tilelayer" && layer.name !== "collision",
  );
  const collisionLayer = map.layers.find(
    (layer): layer is TiledTileLayerJson =>
      layer.type === "tilelayer" && layer.name === "collision",
  );
  const objects = getMapObjects(map);
  const primarySpawn = getPrimarySpawnObject(map);
  const selectedObject = objects.find((obj) => obj.id === selectedObjectId) ?? null;

  const activeTilesetRef =
    map.tilesets.find((ref) => tilesetIdFromSource(ref.source) === activeTilesetId) ??
    map.tilesets[0];
  const activeTilesetRec = activeTilesetRef
    ? bundle.tilesets[tilesetIdFromSource(activeTilesetRef.source)]
    : undefined;

  const cellPx = map.tilewidth * zoom;
  const boardWidthPx = map.width * cellPx;
  const boardHeightPx = map.height * cellPx;

  const paletteScale = activeTilesetRec && activeTilesetRec.tileset.tilewidth <= 8 ? 2 : 2;
  const selectedLocalTile =
    activeTilesetRef &&
    activeTilesetRec &&
    selectedGid >= activeTilesetRef.firstgid &&
    selectedGid < activeTilesetRef.firstgid + activeTilesetRec.tileset.tilecount
      ? selectedGid - activeTilesetRef.firstgid
      : null;

  return (
    <div
      data-cms-page="map-editor"
      className="grid w-full flex-1 grid-cols-1 gap-8 md:grid-cols-[16.5rem_minmax(0,1fr)]"
    >
      <aside className="flex w-full max-w-sm min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-3 border-b border-rule pb-4">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium">Map name</span>
            <input
              type="text"
              value={displayName}
              onChange={(event) =>
                updateMapState((prev) => ({
                  ...prev,
                  properties: setTiledProp(prev.properties, "name", event.target.value),
                }))
              }
              className="w-full border border-rule bg-page px-2.5 py-1.5 text-small text-ink focus:border-link-hover focus:outline-none"
            />
          </label>

          {sprites.length > 0 ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium">Player sprite</span>
              <select
                value={playerSpriteId}
                onChange={(event) =>
                  updateMapState((prev) => ({
                    ...prev,
                    properties: setTiledProp(prev.properties, "playerSpriteId", event.target.value),
                  }))
                }
                className="w-full border border-rule bg-page px-2.5 py-1.5 text-small text-ink focus:border-link-hover focus:outline-none"
              >
                {sprites.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.sprite.name} ({sp.id})
                  </option>
                ))}
              </select>
            </label>
          ) : null}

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
                  className="w-full border border-rule bg-page px-2 py-1 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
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
                  className="w-full border border-rule bg-page px-2 py-1 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
                />
              </label>
            </div>
            <button
              type="submit"
              className="cursor-pointer border border-rule px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-link-hover hover:text-link-hover"
            >
              Resize ({map.width}×{map.height}, {map.tilewidth}px tiles)
            </button>
          </form>
        </div>

        <div className="flex flex-col gap-2 border-b border-rule pb-4">
          <h2 className="text-small font-semibold">Tool</h2>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ["paint", "Paint tile"],
                ["collision", "Collision"],
                ["spawn", "Set spawn"],
                ["select", "Inspect obj"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTool(id);
                  if (id === "collision") setShowCollision(true);
                }}
                className={`cursor-pointer border px-2.5 py-1.5 text-xs transition-colors ${
                  tool === id
                    ? "border-ink bg-ink font-medium text-page"
                    : "border-rule text-ink hover:border-link-hover"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {primarySpawn ? (
            <p className="font-mono text-xs tabular-nums">
              Spawn ({primarySpawn.name}): px ({primarySpawn.x}, {primarySpawn.y})
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 border-b border-rule pb-4">
          <h2 className="text-small font-semibold">Tile layers</h2>
          <div className="flex flex-col gap-1">
            {visualLayers.map((layer) => {
              const active = tool === "paint" && layer.name === activeLayerName;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => {
                    setActiveLayerName(layer.name);
                    setTool("paint");
                  }}
                  className={`flex cursor-pointer items-baseline justify-between border-l-2 py-1 pl-2.5 text-left text-xs transition-colors ${
                    active
                      ? "border-ink font-semibold"
                      : "border-transparent hover:border-link-hover"
                  }`}
                >
                  <span className="font-mono">{layer.name}</span>
                  <span>{layer.visible ? "visible" : "hidden"}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setTool("collision");
                setShowCollision(true);
              }}
              className={`flex cursor-pointer items-baseline justify-between border-l-2 py-1 pl-2.5 text-left text-xs transition-colors ${
                tool === "collision"
                  ? "border-ink font-semibold"
                  : "border-transparent hover:border-link-hover"
              }`}
            >
              <span className="font-mono">collision</span>
              <span>
                {collisionLayer ? `${collisionLayer.data.filter(Boolean).length} solid` : "none"}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-small font-semibold">Palette</h2>
            <span className="font-mono text-xs">gid {selectedGid}</span>
          </div>

          {map.tilesets.length > 1 ? (
            <select
              aria-label="Active tileset"
              value={activeTilesetRef ? tilesetIdFromSource(activeTilesetRef.source) : ""}
              onChange={(event) => {
                const nextId = event.target.value;
                setActiveTilesetId(nextId);
                const ref = map.tilesets.find((r) => tilesetIdFromSource(r.source) === nextId);
                if (ref) setSelectedGid(ref.firstgid);
                setTool("paint");
              }}
              className="w-full border border-rule bg-page px-2 py-1 text-xs text-ink focus:border-link-hover focus:outline-none"
            >
              {map.tilesets.map((ref) => {
                const id = tilesetIdFromSource(ref.source);
                const rec = bundle.tilesets[id];
                return (
                  <option key={id} value={id}>
                    {rec?.tileset.name ?? id} (gid {ref.firstgid}+)
                  </option>
                );
              })}
            </select>
          ) : null}

          {activeTilesetRec && activeTilesetRef ? (
            <div
              className="max-h-64 overflow-auto border border-rule bg-page p-2"
              style={{ maxHeight: "16rem", overflow: "auto" }}
            >
              <div
                role="button"
                tabIndex={0}
                aria-label={`Pick tile from ${activeTilesetRec.tileset.name}`}
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const localX = (event.clientX - rect.left) / paletteScale;
                  const localY = (event.clientY - rect.top) / paletteScale;
                  const ts = activeTilesetRec.tileset;
                  const col = Math.floor((localX - ts.margin) / (ts.tilewidth + ts.spacing));
                  const row = Math.floor((localY - ts.margin) / (ts.tileheight + ts.spacing));
                  if (col < 0 || row < 0 || col >= ts.columns) return;
                  const localId = row * ts.columns + col;
                  if (localId < 0 || localId >= ts.tilecount) return;
                  setSelectedGid(activeTilesetRef.firstgid + localId);
                  setTool("paint");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setTool("paint");
                  }
                }}
                style={{
                  position: "relative",
                  width: activeTilesetRec.tileset.imagewidth * paletteScale,
                  height: activeTilesetRec.tileset.imageheight * paletteScale,
                  cursor: "crosshair",
                }}
              >
                <img
                  src={activeTilesetRec.imageUrl}
                  alt={activeTilesetRec.tileset.name}
                  draggable={false}
                  style={{
                    width: activeTilesetRec.tileset.imagewidth * paletteScale,
                    height: activeTilesetRec.tileset.imageheight * paletteScale,
                    imageRendering: "pixelated",
                    display: "block",
                  }}
                />
                {selectedLocalTile !== null ? (
                  <div
                    style={{
                      position: "absolute",
                      left:
                        (activeTilesetRec.tileset.margin +
                          (selectedLocalTile % activeTilesetRec.tileset.columns) *
                            (activeTilesetRec.tileset.tilewidth +
                              activeTilesetRec.tileset.spacing)) *
                        paletteScale,
                      top:
                        (activeTilesetRec.tileset.margin +
                          Math.floor(selectedLocalTile / activeTilesetRec.tileset.columns) *
                            (activeTilesetRec.tileset.tileheight +
                              activeTilesetRec.tileset.spacing)) *
                        paletteScale,
                      width: activeTilesetRec.tileset.tilewidth * paletteScale,
                      height: activeTilesetRec.tileset.tileheight * paletteScale,
                      outline: "2px solid var(--color-link-hover)",
                      pointerEvents: "none",
                    }}
                  />
                ) : null}
              </div>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setSelectedGid(0);
              setTool("paint");
            }}
            className={`flex cursor-pointer items-center justify-between border px-2.5 py-1.5 text-xs transition-colors ${
              tool === "paint" && selectedGid === 0
                ? "border-ink font-semibold"
                : "border-rule hover:border-link-hover"
            }`}
          >
            <span>Eraser (empty tile)</span>
            <span className="font-mono">gid 0</span>
          </button>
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
              <span className="font-mono">{bundle.id}</span>
            </div>
            <h1 className="font-serif text-title font-medium tracking-tight text-headline">
              {displayName}
            </h1>
            <p className="flex flex-wrap items-baseline gap-x-3 font-mono text-xs">
              <span>{bundle.filePath}</span>
              {dirty ? <span>unsaved changes</span> : null}
            </p>
          </div>

          <div className="flex flex-wrap items-baseline gap-4 text-small">
            <Link to="/cms/maps/$mapId/play" params={{ mapId: bundle.id }} className="link">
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

        {mapNote ? (
          <p className="border border-rule px-4 py-2 text-xs">
            <strong>Note:</strong> {mapNote}
          </p>
        ) : null}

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
              <span>Grid</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={showCollision}
                onChange={(event) => setShowCollision(event.target.checked)}
                className="accent-link-hover"
              />
              <span>Collision</span>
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
              ? `Tile (${hoverCell.x}, ${hoverCell.y}), px (${hoverCell.x * map.tilewidth}, ${hoverCell.y * map.tileheight})`
              : "Click/drag to paint, right-click to erase"}
          </span>
        </div>

        <div className="overflow-auto border border-rule p-4">
          <div
            role="grid"
            aria-label={`Tile grid for ${displayName}`}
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
                const isSolid = (collisionLayer?.data[idx] ?? 0) !== 0;

                return (
                  <div
                    key={idx}
                    role="gridcell"
                    data-tile-x={tileX}
                    data-tile-y={tileY}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      if (tool === "select") return;
                      const erase = event.button === 2;
                      paintingRef.current = { active: true, erase };
                      applyCellAction(tileX, tileY, erase);
                    }}
                    onPointerEnter={() => {
                      setHoverCell({ x: tileX, y: tileY });
                      if (paintingRef.current.active && tool !== "select") {
                        applyCellAction(tileX, tileY, paintingRef.current.erase);
                      }
                    }}
                    style={{
                      position: "absolute",
                      left: tileX * cellPx,
                      top: tileY * cellPx,
                      width: cellPx,
                      height: cellPx,
                      boxShadow: showGrid ? "inset 0 0 0 0.5px rgba(29, 33, 28, 0.16)" : undefined,
                    }}
                    className={tool === "select" ? "cursor-default" : "cursor-crosshair"}
                  >
                    {visualLayers.map((layer) => {
                      if (!layer.visible) return null;
                      const rawGid = layer.data[idx] ?? 0;
                      if (stripTileFlags(rawGid) === 0) return null;
                      const ts = findTileset(engineMap.tilesets, rawGid);
                      if (!ts) return null;
                      const sz = sheetSizesByImage.get(ts.image);
                      if (!sz) return null;
                      return (
                        <div
                          key={layer.id}
                          style={{
                            position: "absolute",
                            inset: 0,
                            opacity: layer.opacity,
                            ...tileStyle(ts, rawGid, zoom, sz),
                          }}
                        />
                      );
                    })}
                    {showCollision && isSolid ? (
                      <div
                        style={{
                          position: "absolute",
                          inset: 0,
                          backgroundColor: "rgba(210, 48, 48, 0.34)",
                          pointerEvents: "none",
                        }}
                      />
                    ) : null}
                  </div>
                );
              }),
            )}

            {/* Object overlays (spawns, NPCs, signs, warps) */}
            {objects.map((obj) => {
              const isSelected = obj.id === selectedObjectId;
              const spriteId = normalizeSpriteId(getStringProp(obj.properties, "spriteId"));
              const spRec =
                obj.type === "spawn" && obj.name === "default"
                  ? playerSpriteRec
                  : spriteId
                    ? spritesById.get(spriteId)
                    : undefined;
              const isWarp = obj.type === "warp";
              const isSpawn = obj.type === "spawn";

              return (
                <button
                  key={obj.id}
                  type="button"
                  title={`${obj.type}: ${obj.name || obj.id}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setSelectedObjectId(obj.id);
                    setTool("select");
                  }}
                  style={{
                    position: "absolute",
                    left: obj.x * zoom,
                    top: obj.y * zoom,
                    width: Math.max(8, obj.width || 16) * zoom,
                    height: Math.max(8, obj.height || 16) * zoom,
                    pointerEvents: tool === "select" ? "auto" : "none",
                    border: isSelected
                      ? "2px solid var(--color-link-hover)"
                      : isWarp
                        ? "1.5px dashed #0d9b8a"
                        : isSpawn
                          ? "1.5px solid var(--color-link-hover)"
                          : "1px solid rgba(29, 33, 28, 0.45)",
                    backgroundColor: isWarp ? "rgba(18, 165, 148, 0.22)" : "transparent",
                    backgroundImage: spRec ? `url(${JSON.stringify(spRec.imageUrl)})` : undefined,
                    backgroundRepeat: "no-repeat",
                    backgroundSize: spRec
                      ? `${spRec.sprite.imageWidth * zoom}px ${spRec.sprite.imageHeight * zoom}px`
                      : undefined,
                    backgroundPosition: "0px 0px",
                    imageRendering: "pixelated",
                  }}
                  className="cursor-pointer"
                />
              );
            })}
          </div>
        </div>

        {/* Objects & Dialogue Editor */}
        <div className="grid grid-cols-1 gap-6 border-t border-rule pt-5 lg:grid-cols-[15rem_1fr]">
          <div className="flex flex-col gap-2">
            <h2 className="text-small font-semibold">Objects ({objects.length})</h2>
            {objects.length === 0 ? (
              <p className="text-xs">No objects on this map.</p>
            ) : (
              <ul className="max-h-56 divide-y divide-rule overflow-auto border border-rule">
                {objects.map((obj) => {
                  const selected = obj.id === selectedObjectId;
                  return (
                    <li key={obj.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedObjectId(obj.id)}
                        className={`flex w-full cursor-pointer items-baseline justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                          selected ? "bg-ink text-page font-medium" : "hover:text-link-hover"
                        }`}
                      >
                        <span className="truncate">{obj.name || `${obj.type} #${obj.id}`}</span>
                        <span className="shrink-0 font-mono opacity-80">{obj.type}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="text-small font-semibold">Object inspector</h2>
            {!selectedObject ? (
              <p className="text-xs">
                Select an object from the list (or switch to Inspect obj and click on the map) to
                view or edit its dialogue, sprite, or warp target.
              </p>
            ) : (
              <div className="flex flex-col gap-3 border border-rule p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Name</span>
                    <input
                      type="text"
                      value={selectedObject.name}
                      onChange={(event) =>
                        updateSelectedObject((obj) => ({ ...obj, name: event.target.value }))
                      }
                      className="border border-rule bg-page px-2.5 py-1.5 text-small text-ink focus:border-link-hover focus:outline-none"
                    />
                  </label>
                  <div className="flex flex-col justify-end font-mono text-xs tabular-nums">
                    <span>
                      type: {selectedObject.type}, id: {selectedObject.id}
                    </span>
                    <span>
                      pos: ({selectedObject.x}, {selectedObject.y}) px, size: {selectedObject.width}
                      ×{selectedObject.height}
                    </span>
                  </div>
                </div>

                {selectedObject.type === "npc" || selectedObject.type === "sign"
                  ? (() => {
                      const selectedSpriteId = normalizeSpriteId(
                        getStringProp(selectedObject.properties, "spriteId"),
                      );
                      const rawScript = getStringProp(selectedObject.properties, "onInteract");
                      const parsedScript = parseInteractScript(rawScript);

                      return (
                        <>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="flex flex-col gap-1">
                              <span className="text-xs font-medium">Sprite</span>
                              <select
                                value={selectedSpriteId}
                                onChange={(event) =>
                                  updateSelectedObject((obj) => ({
                                    ...obj,
                                    properties: setTiledProp(
                                      obj.properties,
                                      "spriteId",
                                      normalizeSpriteId(event.target.value) || undefined,
                                    ),
                                  }))
                                }
                                className="border border-rule bg-page px-2.5 py-1.5 text-small text-ink focus:border-link-hover focus:outline-none"
                              >
                                <option value="">None (use baked tile / no overlay)</option>
                                {sprites.map((sp) => (
                                  <option key={sp.id} value={sp.id}>
                                    {sp.sprite.name} ({sp.id})
                                  </option>
                                ))}
                              </select>
                            </label>

                            {selectedObject.type === "npc" || selectedSpriteId ? (
                              <label className="flex flex-col gap-1">
                                <span className="text-xs font-medium">Default facing</span>
                                <select
                                  value={getStringProp(selectedObject.properties, "facing", "down")}
                                  onChange={(event) =>
                                    updateSelectedObject((obj) => ({
                                      ...obj,
                                      properties: setTiledProp(
                                        obj.properties,
                                        "facing",
                                        event.target.value as Direction,
                                      ),
                                    }))
                                  }
                                  className="border border-rule bg-page px-2.5 py-1.5 text-small text-ink focus:border-link-hover focus:outline-none"
                                >
                                  <option value="down">down</option>
                                  <option value="up">up</option>
                                  <option value="left">left</option>
                                  <option value="right">right</option>
                                </select>
                              </label>
                            ) : null}
                          </div>

                          {selectedObject.type === "npc" ? (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                              <label className="flex flex-col gap-1">
                                <span className="text-xs font-medium">NPC ID (for scripts)</span>
                                <input
                                  type="text"
                                  value={getStringProp(selectedObject.properties, "npcId")}
                                  placeholder={selectedObject.name || `npc-${selectedObject.id}`}
                                  onChange={(event) =>
                                    updateSelectedObject((obj) => ({
                                      ...obj,
                                      properties: setTiledProp(
                                        obj.properties,
                                        "npcId",
                                        event.target.value.trim() || undefined,
                                      ),
                                    }))
                                  }
                                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink focus:border-link-hover focus:outline-none"
                                />
                              </label>

                              <label className="flex cursor-pointer items-center gap-2 py-1.5 text-xs">
                                <input
                                  type="checkbox"
                                  checked={getBoolProp(
                                    selectedObject.properties,
                                    "facePlayerOnTalk",
                                    false,
                                  )}
                                  onChange={(event) =>
                                    updateSelectedObject((obj) => ({
                                      ...obj,
                                      properties: setTiledProp(
                                        obj.properties,
                                        "facePlayerOnTalk",
                                        event.target.checked ? true : undefined,
                                      ),
                                    }))
                                  }
                                  className="h-4 w-4 cursor-pointer accent-link-hover"
                                />
                                <span>Face player on talk</span>
                              </label>
                            </div>
                          ) : null}

                          <label className="flex flex-col gap-1">
                            <span className="text-xs font-medium">
                              On interact script{" "}
                              <span className="font-mono font-normal opacity-75">
                                (optional — e.g. <code>face jeroen down; say</code>)
                              </span>
                            </span>
                            <input
                              type="text"
                              value={rawScript}
                              placeholder="face <npcId> <up|down|left|right|player>; say <dialogueId>"
                              onChange={(event) =>
                                updateSelectedObject((obj) => ({
                                  ...obj,
                                  properties: setTiledProp(
                                    obj.properties,
                                    "onInteract",
                                    event.target.value || undefined,
                                  ),
                                }))
                              }
                              className="w-full border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink focus:border-link-hover focus:outline-none"
                            />
                            {parsedScript.errors.length > 0 ? (
                              <span role="alert" className="font-mono text-[11px] text-red-500">
                                {parsedScript.errors.join(" ")}
                              </span>
                            ) : parsedScript.actions.length > 0 ? (
                              <span className="font-mono text-[11px] opacity-75">
                                {parsedScript.actions.length} valid action
                                {parsedScript.actions.length === 1 ? "" : "s"}
                              </span>
                            ) : null}
                          </label>

                          <label className="flex flex-col gap-1">
                            <span className="text-xs font-medium">
                              Dialogue (separate pages with a line containing <code>---</code>)
                            </span>
                            <textarea
                              rows={6}
                              value={getStringProp(selectedObject.properties, "dialogue")}
                              placeholder="Dialogue text shown when interacting with this object..."
                              onChange={(event) =>
                                updateSelectedObject((obj) => ({
                                  ...obj,
                                  properties: setTiledProp(
                                    obj.properties,
                                    "dialogue",
                                    event.target.value || undefined,
                                  ),
                                }))
                              }
                              className="w-full resize-y border border-rule bg-page p-3 font-mono text-xs leading-relaxed text-ink focus:border-link-hover focus:outline-none"
                            />
                          </label>
                        </>
                      );
                    })()
                  : null}

                {selectedObject.type === "warp" ? (
                  <dl className="grid grid-cols-2 gap-2 font-mono text-xs">
                    <div>
                      <dt className="opacity-70">targetMap</dt>
                      <dd>{getStringProp(selectedObject.properties, "targetMap")}</dd>
                    </div>
                    <div>
                      <dt className="opacity-70">targetSpawn</dt>
                      <dd>{getStringProp(selectedObject.properties, "targetSpawn")}</dd>
                    </div>
                    <div>
                      <dt className="opacity-70">trigger</dt>
                      <dd>{getStringProp(selectedObject.properties, "trigger", "step")}</dd>
                    </div>
                    <div>
                      <dt className="opacity-70">facing</dt>
                      <dd>{getStringProp(selectedObject.properties, "facing", "down")}</dd>
                    </div>
                  </dl>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
