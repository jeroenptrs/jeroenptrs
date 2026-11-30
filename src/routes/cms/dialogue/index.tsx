import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  DialogueOverlay,
  type DialogueOverlayHandle,
  type DialogueOverlaySnapshot,
} from "../../../components/game/DialogueOverlay";
import { Camera, TileLayer, Viewport } from "../../../engine";
import {
  DIALOGUE_CONFIG_PATH,
  DIALOGUE_SLOT_KEYS,
  createDefaultDialogueStyleConfig,
  resolveDialogueBitmapFontUrl,
  type DialogueFrameSlotKey,
  type DialogueStyleConfig,
  type LoadedDialogueConfig,
} from "../../../lib/game/dialogue-schema";
import {
  bundleToEngineTileMap,
  tilesetIdFromSource,
  tilesetSourceForId,
  type LoadedMapBundle,
  type SpriteRecord,
  type TilesetRecord,
} from "../../../lib/game/tiled-schema";

export const Route = createFileRoute("/cms/dialogue/")({
  head: () => ({
    meta: [{ title: "Dialogue Overlay — Local CMS" }],
  }),
  component: DialogueEditorPage,
});

type ActiveSlotTarget = DialogueFrameSlotKey | "arrowTile" | "endTile";

const SLOT_LABELS: Record<ActiveSlotTarget, string> = {
  topLeft: "TL",
  top: "Top",
  topRight: "TR",
  left: "Left",
  fill: "Fill",
  right: "Right",
  bottomLeft: "BL",
  bottom: "Bot",
  bottomRight: "BR",
  arrowTile: "Next Arrow",
  endTile: "End Mark",
};

const DEFAULT_SAMPLE_TEXT = `Hi and welcome! My name is Jeroen.
---
Welcome to my interactive résumé! Walk around and explore the houses to learn more.
---
Press Space, Z, or Enter to finish.`;

function TilePreviewThumb({
  tileset,
  tileId,
  scale = 3,
}: {
  tileset: TilesetRecord | null;
  tileId: number | null;
  scale?: number;
}) {
  if (!tileset || tileId === null) {
    return (
      <span className="inline-flex h-6 w-6 items-center justify-center border border-dashed border-rule font-mono text-[10px] text-ink/50">
        —
      </span>
    );
  }
  const ts = tileset.tileset;
  const cols = Math.max(1, ts.columns);
  const clamped = Math.max(0, Math.min(tileId, Math.max(0, ts.tilecount - 1)));
  const col = clamped % cols;
  const row = Math.floor(clamped / cols);
  const srcX = ts.margin + col * (ts.tilewidth + ts.spacing);
  const srcY = ts.margin + row * (ts.tileheight + ts.spacing);
  const sizeW = ts.tilewidth * scale;
  const sizeH = ts.tileheight * scale;

  return (
    <span
      className="inline-block shrink-0 border border-rule bg-[#e0f8cf]"
      style={{
        width: sizeW,
        height: sizeH,
        backgroundImage: `url("${tileset.imageUrl}")`,
        backgroundPosition: `${-srcX * scale}px ${-srcY * scale}px`,
        backgroundSize: `${ts.imagewidth * scale}px ${ts.imageheight * scale}px`,
        backgroundRepeat: "no-repeat",
        imageRendering: "pixelated",
      }}
    />
  );
}

function PreviewBackdrop({ mapBundle }: { mapBundle: LoadedMapBundle | null }) {
  const engineMap = useMemo(
    () => (mapBundle ? bundleToEngineTileMap(mapBundle) : null),
    [mapBundle],
  );
  const visualLayers = useMemo(
    () =>
      engineMap
        ? engineMap.tileLayers.filter((layer) => layer.visible && layer.name !== "collision")
        : [],
    [engineMap],
  );
  const bounds = useMemo(
    () =>
      engineMap
        ? {
            width: engineMap.width * engineMap.tileWidth,
            height: engineMap.height * engineMap.tileHeight,
          }
        : { width: 160, height: 144 },
    [engineMap],
  );
  const centerPoint = useCallback(() => ({ x: 160, y: 120 }), []);

  if (!engineMap) {
    return (
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: "#86c06c",
          backgroundImage:
            "linear-gradient(45deg, #306850 25%, transparent 25%, transparent 75%, #306850 75%, #306850), linear-gradient(45deg, #306850 25%, transparent 25%, transparent 75%, #306850 75%, #306850)",
          backgroundSize: "16px 16px",
          backgroundPosition: "0 0, 8px 8px",
          opacity: 0.35,
        }}
      />
    );
  }

  return (
    <Camera follow={centerPoint} bounds={bounds} pixelSnap="device">
      {visualLayers.map((layer, idx) => (
        <TileLayer key={layer.name} map={engineMap} layer={layer} z={idx} />
      ))}
    </Camera>
  );
}

function DialogueEditorPage() {
  const [config, setConfig] = useState<DialogueStyleConfig>(createDefaultDialogueStyleConfig);
  const [tilesets, setTilesets] = useState<TilesetRecord[]>([]);
  const [sprites, setSprites] = useState<SpriteRecord[]>([]);
  const [privateImages, setPrivateImages] = useState<string[]>([]);
  const [previewMap, setPreviewMap] = useState<LoadedMapBundle | null>(null);
  const [activeSlot, setActiveSlot] = useState<ActiveSlotTarget>("topLeft");
  const [sampleText, setSampleText] = useState(DEFAULT_SAMPLE_TEXT);
  const [previewReducedMotion, setPreviewReducedMotion] = useState(false);
  const [previewState, setPreviewState] = useState<DialogueOverlaySnapshot>({
    pageIndex: 0,
    totalPages: 1,
    revealed: false,
    visibleChars: 0,
    totalChars: 0,
    reducedMotion: false,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const overlayControlRef = useRef<DialogueOverlayHandle | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);

    void (async () => {
      try {
        const [dlgRes, tsRes, spRes, imgRes, mapRes] = await Promise.all([
          fetch("/__cms/api/dialogue"),
          fetch("/__cms/api/tilesets"),
          fetch("/__cms/api/sprites"),
          fetch("/__cms/api/assets/images"),
          fetch("/__cms/api/maps/overworld"),
        ]);

        const dlgData = (await dlgRes.json()) as LoadedDialogueConfig & { error?: string };
        const tsData = tsRes.ok ? ((await tsRes.json()) as { tilesets?: TilesetRecord[] }) : {};
        const spData = spRes.ok ? ((await spRes.json()) as { sprites?: SpriteRecord[] }) : {};
        const imgData = imgRes.ok ? ((await imgRes.json()) as { images?: string[] }) : {};
        const mapData = mapRes.ok ? ((await mapRes.json()) as LoadedMapBundle) : null;

        if (!dlgRes.ok || !dlgData.config) {
          throw new Error(dlgData.error ?? "Failed to load dialogue configuration.");
        }
        if (cancelled) return;

        setConfig(dlgData.config);
        setTilesets(tsData.tilesets ?? []);
        setSprites(spData.sprites ?? []);
        setPrivateImages(imgData.images ?? []);
        setPreviewMap(mapData && mapData.map ? mapData : null);
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(error instanceof Error ? error.message : "Could not load dialogue CMS.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const selectedTilesetId = tilesetIdFromSource(config.tileset);
  const selectedTileset = useMemo(
    () => tilesets.find((ts) => ts.id === selectedTilesetId) ?? null,
    [selectedTilesetId, tilesets],
  );

  const selectedArrowSprite = useMemo(
    () =>
      config.arrow.spriteId
        ? (sprites.find((sp) => sp.id === config.arrow.spriteId) ?? null)
        : null,
    [config.arrow.spriteId, sprites],
  );

  const bitmapFontUrl = useMemo(() => resolveDialogueBitmapFontUrl(config), [config]);

  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch("/__cms/api/dialogue", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const data = (await res.json()) as LoadedDialogueConfig & { error?: string };
      if (!res.ok || !data.config) {
        throw new Error(data.error ?? "Failed to save dialogue configuration.");
      }
      setConfig(data.config);
      setStatusMessage(`Saved ${data.filePath}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }, [config, saving]);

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

  const assignTileToActiveSlot = (tileId: number) => {
    setStatusMessage(null);
    setConfig((prev) => {
      if (activeSlot === "arrowTile") {
        return {
          ...prev,
          arrow: { ...prev.arrow, tileId, spriteId: null },
        };
      }
      if (activeSlot === "endTile") {
        return {
          ...prev,
          arrow: { ...prev.arrow, endTileId: tileId },
        };
      }
      return {
        ...prev,
        slots: { ...prev.slots, [activeSlot]: tileId },
      };
    });
  };

  const getSlotTileId = (slot: ActiveSlotTarget): number | null => {
    if (slot === "arrowTile") return config.arrow.tileId;
    if (slot === "endTile") return config.arrow.endTileId;
    return config.slots[slot];
  };

  const clampIntInput = (raw: string, fallback: number, min: number, max: number): number => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
  };

  const tileBadges = useMemo(() => {
    const map = new Map<number, string[]>();
    const add = (id: number | null, label: string) => {
      if (id === null) return;
      const list = map.get(id) ?? [];
      list.push(label);
      map.set(id, list);
    };
    for (const key of DIALOGUE_SLOT_KEYS) {
      add(config.slots[key], SLOT_LABELS[key]);
    }
    if (!config.arrow.spriteId) add(config.arrow.tileId, "▼");
    add(config.arrow.endTileId, "◆");
    return map;
  }, [config.arrow.endTileId, config.arrow.spriteId, config.arrow.tileId, config.slots]);

  if (loading) {
    return (
      <div className="w-full py-2">
        <p className="text-small">Loading dialogue overlay editor...</p>
      </div>
    );
  }

  const paletteScale = 4;

  return (
    <div data-cms-page="dialogue" className="flex w-full flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-4">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-serif text-title font-medium tracking-tight text-headline">
            Dialogue Overlay
          </h1>
          <p className="font-mono text-xs">{DIALOGUE_CONFIG_PATH}</p>
        </div>

        <div className="flex flex-wrap items-baseline gap-4 text-small">
          <button
            type="button"
            onClick={() => {
              setConfig(createDefaultDialogueStyleConfig());
              setStatusMessage("Reset to default GB dialogue style (unsaved).");
              setErrorMessage(null);
            }}
            className="link cursor-pointer"
          >
            Reset defaults
          </button>
          <Link to="/cms/maps" className="link">
            Open maps
          </Link>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="cursor-pointer border border-ink bg-ink px-4 py-1.5 text-small font-medium text-page transition-colors hover:border-link-hover hover:bg-link-hover disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save config"}
          </button>
        </div>
      </div>

      {errorMessage ? (
        <p role="alert" className="border border-rule px-4 py-2.5 text-small">
          {errorMessage}
        </p>
      ) : null}

      {statusMessage ? <p className="text-small">{statusMessage}</p> : null}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_28rem]">
        {/* Left column: Frame tileset, slot assignment, font, colors, layout */}
        <div className="flex min-w-0 max-w-2xl flex-col gap-6">
          {/* 1. Tileset & 9-slice slot picker */}
          <section className="flex flex-col gap-4 border border-rule p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-small font-semibold">Frame Tileset &amp; 9-Slice Slots</h2>
              <Link to="/cms/tilesets" className="link text-xs">
                Manage tilesets
              </Link>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">Tileset (.tsj)</span>
              <select
                value={selectedTilesetId}
                onChange={(event) => {
                  setStatusMessage(null);
                  setConfig((prev) => ({
                    ...prev,
                    tileset: tilesetSourceForId(event.target.value),
                  }));
                }}
                className="w-full border border-rule bg-page px-3 py-2 font-mono text-xs text-ink focus:border-link-hover focus:outline-none"
              >
                {tilesets.map((ts) => (
                  <option key={ts.id} value={ts.id}>
                    {ts.tileset.name} ({ts.id}.tsj, {ts.tileset.tilewidth}×{ts.tileset.tileheight}
                    px)
                  </option>
                ))}
              </select>
            </label>

            {/* Interactive 3x3 9-slice grid + Arrow & End Mark slots */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium">
                1. Pick a slot, then click a tile in the palette below (active:{" "}
                <strong className="font-mono">{SLOT_LABELS[activeSlot]}</strong>)
              </span>

              <div className="grid grid-cols-3 gap-1.5">
                {DIALOGUE_SLOT_KEYS.map((slot) => {
                  const selected = activeSlot === slot;
                  const tileId = config.slots[slot];
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setActiveSlot(slot)}
                      data-slot-button={slot}
                      className={`flex cursor-pointer items-center justify-between gap-2 border px-2 py-1.5 text-left text-xs transition-colors ${
                        selected
                          ? "border-ink bg-ink text-page"
                          : "border-rule bg-page text-ink hover:border-link-hover"
                      }`}
                    >
                      <span className="flex flex-col leading-tight">
                        <span className="font-medium">{SLOT_LABELS[slot]}</span>
                        <span className="font-mono text-[10px] opacity-80">#{tileId}</span>
                      </span>
                      <TilePreviewThumb tileset={selectedTileset} tileId={tileId} scale={2} />
                    </button>
                  );
                })}
              </div>

              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <div className="flex items-stretch gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveSlot("arrowTile")}
                    data-slot-button="arrowTile"
                    className={`flex flex-1 cursor-pointer items-center justify-between gap-2 border px-2 py-1.5 text-left text-xs transition-colors ${
                      activeSlot === "arrowTile"
                        ? "border-ink bg-ink text-page"
                        : "border-rule bg-page text-ink hover:border-link-hover"
                    }`}
                  >
                    <span className="flex flex-col leading-tight">
                      <span className="font-medium">Next Arrow</span>
                      <span className="font-mono text-[10px] opacity-80">
                        {config.arrow.spriteId
                          ? `sprite:${config.arrow.spriteId}`
                          : config.arrow.tileId !== null
                            ? `#${config.arrow.tileId}`
                            : "none"}
                      </span>
                    </span>
                    <TilePreviewThumb
                      tileset={selectedTileset}
                      tileId={config.arrow.spriteId ? null : config.arrow.tileId}
                      scale={2}
                    />
                  </button>
                  <button
                    type="button"
                    title="Clear next arrow"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        arrow: { ...prev.arrow, tileId: null, spriteId: null },
                      }))
                    }
                    className="cursor-pointer border border-rule px-2 text-xs hover:border-link-hover"
                  >
                    ×
                  </button>
                </div>

                <div className="flex items-stretch gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveSlot("endTile")}
                    data-slot-button="endTile"
                    className={`flex flex-1 cursor-pointer items-center justify-between gap-2 border px-2 py-1.5 text-left text-xs transition-colors ${
                      activeSlot === "endTile"
                        ? "border-ink bg-ink text-page"
                        : "border-rule bg-page text-ink hover:border-link-hover"
                    }`}
                  >
                    <span className="flex flex-col leading-tight">
                      <span className="font-medium">End Mark</span>
                      <span className="font-mono text-[10px] opacity-80">
                        {config.arrow.endTileId !== null ? `#${config.arrow.endTileId}` : "none"}
                      </span>
                    </span>
                    <TilePreviewThumb
                      tileset={selectedTileset}
                      tileId={config.arrow.endTileId}
                      scale={2}
                    />
                  </button>
                  <button
                    type="button"
                    title="Clear end mark"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        arrow: { ...prev.arrow, endTileId: null },
                      }))
                    }
                    className="cursor-pointer border border-rule px-2 text-xs hover:border-link-hover"
                  >
                    ×
                  </button>
                </div>
              </div>
            </div>

            {/* Clickable tileset palette */}
            {selectedTileset ? (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium">
                  2. Click a tile to assign to{" "}
                  <span className="font-mono">{SLOT_LABELS[activeSlot]}</span>
                </span>
                <div className="max-h-72 overflow-auto border border-rule bg-page p-4">
                  <div
                    className="inline-grid gap-1"
                    style={{
                      gridTemplateColumns: `repeat(${Math.max(1, selectedTileset.tileset.columns)}, ${
                        selectedTileset.tileset.tilewidth * paletteScale
                      }px)`,
                    }}
                  >
                    {Array.from({ length: selectedTileset.tileset.tilecount }, (_, tileId) => {
                      const ts = selectedTileset.tileset;
                      const col = tileId % Math.max(1, ts.columns);
                      const row = Math.floor(tileId / Math.max(1, ts.columns));
                      const srcX = ts.margin + col * (ts.tilewidth + ts.spacing);
                      const srcY = ts.margin + row * (ts.tileheight + ts.spacing);
                      const isActiveValue = getSlotTileId(activeSlot) === tileId;
                      const badges = tileBadges.get(tileId);

                      return (
                        <button
                          key={tileId}
                          type="button"
                          title={`Tile #${tileId}`}
                          data-palette-tile={tileId}
                          onClick={() => assignTileToActiveSlot(tileId)}
                          className={`relative cursor-pointer border bg-[#e0f8cf] p-0 ${
                            isActiveValue
                              ? "border-2 border-ink ring-1 ring-ink"
                              : "border-rule hover:border-link-hover"
                          }`}
                          style={{
                            width: ts.tilewidth * paletteScale,
                            height: ts.tileheight * paletteScale,
                            backgroundImage: `url("${selectedTileset.imageUrl}")`,
                            backgroundPosition: `${-srcX * paletteScale}px ${-srcY * paletteScale}px`,
                            backgroundSize: `${ts.imagewidth * paletteScale}px ${ts.imageheight * paletteScale}px`,
                            backgroundRepeat: "no-repeat",
                            imageRendering: "pixelated",
                          }}
                        >
                          {badges && badges.length > 0 ? (
                            <span className="pointer-events-none absolute right-0 bottom-0 bg-ink/85 px-0.5 font-mono text-[8px] leading-tight text-page">
                              {badges[0]}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs">Selected tileset not found on disk.</p>
            )}

            {/* Optional sprite override for arrow */}
            <div className="grid grid-cols-1 gap-3 border-t border-rule pt-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Arrow Sprite (optional override)</span>
                <select
                  value={config.arrow.spriteId ?? ""}
                  onChange={(event) => {
                    const val = event.target.value || null;
                    setConfig((prev) => ({
                      ...prev,
                      arrow: { ...prev.arrow, spriteId: val },
                    }));
                  }}
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                >
                  <option value="">Use tileset tile</option>
                  {sprites.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.sprite.name} ({sp.id})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Sprite Frame</span>
                <input
                  type="number"
                  min={0}
                  max={256}
                  disabled={!config.arrow.spriteId}
                  value={config.arrow.spriteFrame}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      arrow: {
                        ...prev.arrow,
                        spriteFrame: clampIntInput(
                          event.target.value,
                          prev.arrow.spriteFrame,
                          0,
                          256,
                        ),
                      },
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink disabled:opacity-50"
                />
              </label>
            </div>
          </section>

          {/* 2. Typography & Colors */}
          <section className="flex flex-col gap-4 border border-rule p-5">
            <h2 className="text-small font-semibold">Font &amp; Colors</h2>

            <div className="flex items-center gap-4 text-xs">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  name="fontMode"
                  checked={config.font.mode === "bitmap"}
                  onChange={() =>
                    setConfig((prev) => ({
                      ...prev,
                      font: { ...prev.font, mode: "bitmap" },
                    }))
                  }
                />
                <span>Bitmap pixel font</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  name="fontMode"
                  checked={config.font.mode === "css"}
                  onChange={() =>
                    setConfig((prev) => ({
                      ...prev,
                      font: { ...prev.font, mode: "css" },
                    }))
                  }
                />
                <span>CSS font</span>
              </label>
            </div>

            {config.font.mode === "bitmap" ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="col-span-2 flex flex-col gap-1 sm:col-span-4">
                  <span className="text-xs font-medium">Bitmap Font Sheet</span>
                  <select
                    value={config.font.bitmapImage}
                    onChange={(event) =>
                      setConfig((prev) => ({
                        ...prev,
                        font: { ...prev.font, bitmapImage: event.target.value },
                      }))
                    }
                    className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  >
                    {privateImages.map((img) => {
                      const rel = `../game/images/${img}`;
                      return (
                        <option key={img} value={rel}>
                          {rel}
                        </option>
                      );
                    })}
                    {!privateImages.some(
                      (img) => `../game/images/${img}` === config.font.bitmapImage,
                    ) ? (
                      <option value={config.font.bitmapImage}>{config.font.bitmapImage}</option>
                    ) : null}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium">Glyph W</span>
                  <input
                    type="number"
                    min={4}
                    max={24}
                    value={config.font.glyphWidth}
                    onChange={(event) =>
                      setConfig((prev) => ({
                        ...prev,
                        font: {
                          ...prev.font,
                          glyphWidth: clampIntInput(
                            event.target.value,
                            prev.font.glyphWidth,
                            4,
                            24,
                          ),
                        },
                      }))
                    }
                    className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium">Glyph H</span>
                  <input
                    type="number"
                    min={4}
                    max={24}
                    value={config.font.glyphHeight}
                    onChange={(event) =>
                      setConfig((prev) => ({
                        ...prev,
                        font: {
                          ...prev.font,
                          glyphHeight: clampIntInput(
                            event.target.value,
                            prev.font.glyphHeight,
                            4,
                            24,
                          ),
                        },
                      }))
                    }
                    className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium">Columns</span>
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={config.font.columns}
                    onChange={(event) =>
                      setConfig((prev) => ({
                        ...prev,
                        font: {
                          ...prev.font,
                          columns: clampIntInput(event.target.value, prev.font.columns, 1, 64),
                        },
                      }))
                    }
                    className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium">Line H (px)</span>
                  <input
                    type="number"
                    min={6}
                    max={32}
                    value={config.font.lineHeight}
                    onChange={(event) =>
                      setConfig((prev) => ({
                        ...prev,
                        font: {
                          ...prev.font,
                          lineHeight: clampIntInput(
                            event.target.value,
                            prev.font.lineHeight,
                            6,
                            32,
                          ),
                        },
                      }))
                    }
                    className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </label>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="col-span-2 flex flex-col gap-1 sm:col-span-3">
                  <span className="text-xs font-medium">CSS Font Family</span>
                  <input
                    type="text"
                    value={config.font.cssFamily}
                    onChange={(event) =>
                      setConfig((prev) => ({
                        ...prev,
                        font: { ...prev.font, cssFamily: event.target.value },
                      }))
                    }
                    className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium">Font Size (px)</span>
                  <input
                    type="number"
                    min={5}
                    max={24}
                    value={config.font.cssSize}
                    onChange={(event) =>
                      setConfig((prev) => ({
                        ...prev,
                        font: {
                          ...prev.font,
                          cssSize: clampIntInput(event.target.value, prev.font.cssSize, 5, 24),
                        },
                      }))
                    }
                    className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium">Line H (px)</span>
                  <input
                    type="number"
                    min={6}
                    max={32}
                    value={config.font.lineHeight}
                    onChange={(event) =>
                      setConfig((prev) => ({
                        ...prev,
                        font: {
                          ...prev.font,
                          lineHeight: clampIntInput(
                            event.target.value,
                            prev.font.lineHeight,
                            6,
                            32,
                          ),
                        },
                      }))
                    }
                    className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 border-t border-rule pt-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Text Color</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={config.textColor.slice(0, 7)}
                    onChange={(event) =>
                      setConfig((prev) => ({ ...prev, textColor: event.target.value }))
                    }
                    className="h-8 w-10 cursor-pointer border border-rule bg-page p-0.5"
                  />
                  <input
                    type="text"
                    value={config.textColor}
                    onChange={(event) =>
                      setConfig((prev) => ({ ...prev, textColor: event.target.value }))
                    }
                    className="min-w-0 flex-1 border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </div>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Background Fill</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={config.backgroundColor.slice(0, 7)}
                    onChange={(event) =>
                      setConfig((prev) => ({ ...prev, backgroundColor: event.target.value }))
                    }
                    className="h-8 w-10 cursor-pointer border border-rule bg-page p-0.5"
                  />
                  <input
                    type="text"
                    value={config.backgroundColor}
                    onChange={(event) =>
                      setConfig((prev) => ({ ...prev, backgroundColor: event.target.value }))
                    }
                    className="min-w-0 flex-1 border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                  />
                </div>
              </label>
            </div>
          </section>

          {/* 3. Box Layout, Padding, Paging & Typewriter Speed */}
          <section className="flex flex-col gap-4 border border-rule p-5">
            <h2 className="text-small font-semibold">Box Layout, Paging &amp; Speed</h2>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Position</span>
                <select
                  value={config.position}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      position: event.target.value === "top" ? "top" : "bottom",
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                >
                  <option value="bottom">bottom</option>
                  <option value="top">top</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Height (px)</span>
                <input
                  type="number"
                  min={24}
                  max={128}
                  step={8}
                  value={config.boxHeight}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      boxHeight: clampIntInput(event.target.value, prev.boxHeight, 24, 128),
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Lines / Page</span>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={config.linesPerPage}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      linesPerPage: clampIntInput(event.target.value, prev.linesPerPage, 1, 8),
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Speed (ch/s)</span>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={config.charsPerSecond}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      charsPerSecond: clampIntInput(
                        event.target.value,
                        prev.charsPerSecond,
                        5,
                        240,
                      ),
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Pad Top</span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={config.padding.top}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      padding: {
                        ...prev.padding,
                        top: clampIntInput(event.target.value, prev.padding.top, 0, 40),
                      },
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Pad Right</span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={config.padding.right}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      padding: {
                        ...prev.padding,
                        right: clampIntInput(event.target.value, prev.padding.right, 0, 40),
                      },
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Pad Bottom</span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={config.padding.bottom}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      padding: {
                        ...prev.padding,
                        bottom: clampIntInput(event.target.value, prev.padding.bottom, 0, 40),
                      },
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Pad Left</span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={config.padding.left}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      padding: {
                        ...prev.padding,
                        left: clampIntInput(event.target.value, prev.padding.left, 0, 40),
                      },
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-rule pt-3 sm:grid-cols-4">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Margin X</span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={config.marginX}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      marginX: clampIntInput(event.target.value, prev.marginX, 0, 40),
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Margin Y</span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={config.marginY}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      marginY: clampIntInput(event.target.value, prev.marginY, 0, 40),
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Arrow Off X</span>
                <input
                  type="number"
                  min={0}
                  max={64}
                  value={config.arrow.offsetX}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      arrow: {
                        ...prev.arrow,
                        offsetX: clampIntInput(event.target.value, prev.arrow.offsetX, 0, 64),
                      },
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium">Arrow Off Y</span>
                <input
                  type="number"
                  min={0}
                  max={64}
                  value={config.arrow.offsetY}
                  onChange={(event) =>
                    setConfig((prev) => ({
                      ...prev,
                      arrow: {
                        ...prev.arrow,
                        offsetY: clampIntInput(event.target.value, prev.arrow.offsetY, 0, 64),
                      },
                    }))
                  }
                  className="border border-rule bg-page px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
            </div>
          </section>
        </div>

        {/* Right column: Sticky 160x144 live viewport preview + sample text */}
        <aside
          data-dialogue-preview-pane="true"
          className="flex flex-col gap-4 border border-rule p-5 lg:sticky lg:top-[5.25rem]"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-small font-semibold">Live 160×144 Preview</h2>
            <span className="flex items-baseline gap-2.5 font-mono text-xs tabular-nums">
              <span>
                Page {previewState.pageIndex + 1} / {previewState.totalPages}
              </span>
              <span>{previewState.revealed ? "ready" : "typing"}</span>
            </span>
          </div>

          <div className="flex justify-center border border-rule bg-[#141413] p-3">
            <Viewport width={160} height={144} maxScale={3}>
              <PreviewBackdrop mapBundle={previewMap} />
              <DialogueOverlay
                text={sampleText}
                speaker="Preview"
                config={config}
                tileset={selectedTileset}
                bitmapFontUrl={bitmapFontUrl}
                arrowSprite={selectedArrowSprite}
                reducedMotionOverride={previewReducedMotion ? true : undefined}
                controlRef={overlayControlRef}
                onStateChange={setPreviewState}
                onClose={() => overlayControlRef.current?.replay()}
              />
            </Viewport>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => overlayControlRef.current?.replay()}
                className="cursor-pointer border border-rule bg-page px-3 py-1 font-medium text-ink hover:border-link-hover"
              >
                Replay
              </button>
              <button
                type="button"
                onClick={() => overlayControlRef.current?.advance()}
                className="cursor-pointer border border-ink bg-ink px-3 py-1 font-medium text-page hover:border-link-hover hover:bg-link-hover"
              >
                {previewState.revealed
                  ? previewState.pageIndex + 1 < previewState.totalPages
                    ? "Next page"
                    : "Loop to start"
                  : "Skip reveal"}
              </button>
            </div>

            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={previewReducedMotion}
                onChange={(event) => setPreviewReducedMotion(event.target.checked)}
              />
              <span>Reduced motion</span>
            </label>
          </div>

          <label className="flex flex-col gap-1.5 border-t border-rule pt-4">
            <span className="text-xs font-medium">
              Sample dialogue (<code className="font-mono">---</code> separates pages)
            </span>
            <textarea
              rows={7}
              value={sampleText}
              onChange={(event) => setSampleText(event.target.value)}
              className="w-full resize-y border border-rule bg-page p-3 font-mono text-xs leading-relaxed text-ink focus:border-link-hover focus:outline-none"
            />
          </label>
        </aside>
      </div>
    </div>
  );
}
