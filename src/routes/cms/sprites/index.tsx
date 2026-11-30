import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import type { Direction } from "../../../engine";
import { slugify } from "../../../lib/content/registry";
import {
  resolveGameImageUrl,
  type SpriteDirectionConfig,
  type SpriteRecord,
  type SpriteSheetDocument,
} from "../../../lib/game/tiled-schema";

export const Route = createFileRoute("/cms/sprites/")({
  head: () => ({
    meta: [{ title: "Sprites — Local CMS" }],
  }),
  component: SpritesManagerPage,
});

const DIRECTIONS: readonly Direction[] = ["down", "up", "left", "right"];

interface DirectionDraft {
  idle: string;
  walk: string;
  flipX: boolean;
}

interface SpriteDraft {
  originalId: string | null;
  id: string;
  idTouched: boolean;
  name: string;
  image: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  frameWidth: string;
  frameHeight: string;
  columns: string;
  margin: string;
  spacing: string;
  chromaKey: string;
  directions: Record<Direction, DirectionDraft>;
}

function emptyDraft(): SpriteDraft {
  return {
    originalId: null,
    id: "",
    idTouched: false,
    name: "",
    image: "",
    imageUrl: "",
    imageWidth: 0,
    imageHeight: 0,
    frameWidth: "16",
    frameHeight: "16",
    columns: "6",
    margin: "0",
    spacing: "0",
    chromaKey: "#65ff00",
    directions: {
      down: { idle: "0", walk: "0, 1", flipX: false },
      up: { idle: "2", walk: "2, 3", flipX: false },
      left: { idle: "4", walk: "4, 5", flipX: true },
      right: { idle: "4", walk: "4, 5", flipX: false },
    },
  };
}

function recordToDraft(rec: SpriteRecord): SpriteDraft {
  const toDirDraft = (cfg: SpriteDirectionConfig): DirectionDraft => ({
    idle: String(cfg.idle),
    walk: cfg.walk.join(", "),
    flipX: Boolean(cfg.flipX),
  });
  return {
    originalId: rec.id,
    id: rec.id,
    idTouched: true,
    name: rec.sprite.name,
    image: rec.sprite.image,
    imageUrl: rec.imageUrl,
    imageWidth: rec.sprite.imageWidth,
    imageHeight: rec.sprite.imageHeight,
    frameWidth: String(rec.sprite.frameWidth),
    frameHeight: String(rec.sprite.frameHeight),
    columns: String(rec.sprite.columns),
    margin: String(rec.sprite.margin),
    spacing: String(rec.sprite.spacing),
    chromaKey: rec.sprite.chromaKey ?? "",
    directions: {
      down: toDirDraft(rec.sprite.directions.down),
      up: toDirDraft(rec.sprite.directions.up),
      left: toDirDraft(rec.sprite.directions.left),
      right: toDirDraft(rec.sprite.directions.right),
    },
  };
}

function parseFrameList(text: string, fallback: number): number[] {
  const nums = text
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((v) => Number.parseInt(v, 10))
    .filter((n) => Number.isInteger(n) && n >= 0);
  return nums.length > 0 ? nums : [fallback];
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("Could not read uploaded file."));
    reader.readAsDataURL(file);
  });
}

function SpritesManagerPage() {
  const [sprites, setSprites] = useState<SpriteRecord[]>([]);
  const [draft, setDraft] = useState<SpriteDraft>(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [previewDir, setPreviewDir] = useState<Direction>("down");
  const [previewWalking, setPreviewWalking] = useState(true);
  const [animStep, setAnimStep] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSprites = useCallback(async (selectId?: string | null) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch("/__cms/api/sprites");
      const data = (await response.json()) as { sprites?: SpriteRecord[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? "Failed to load sprites.");
      const loaded = data.sprites ?? [];
      setSprites(loaded);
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
    void loadSprites();
  }, [loadSprites]);

  useEffect(() => {
    if (!previewWalking) return;
    const timer = window.setInterval(() => setAnimStep((s) => s + 1), 220);
    return () => window.clearInterval(timer);
  }, [previewWalking]);

  const frameW = Math.max(1, Number.parseInt(draft.frameWidth, 10) || 16);
  const frameH = Math.max(1, Number.parseInt(draft.frameHeight, 10) || 16);
  const margin = Math.max(0, Number.parseInt(draft.margin, 10) || 0);
  const spacing = Math.max(0, Number.parseInt(draft.spacing, 10) || 0);
  const columns = Math.max(1, Number.parseInt(draft.columns, 10) || 1);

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
      const imgW = data.width ?? 16;
      const computedCols = Math.max(
        1,
        Math.floor((imgW - margin * 2 + spacing) / (frameW + spacing)),
      );
      setDraft((prev) => ({
        ...prev,
        name: prev.name || baseName,
        id: prev.idTouched ? prev.id : prev.id || slugify(baseName),
        image: data.relativePath!,
        imageUrl: `${data.imageUrl}?t=${Date.now()}`,
        imageWidth: imgW,
        imageHeight: data.height ?? 16,
        columns: String(computedCols),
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
      setErrorMessage("Upload a PNG image before saving the sprite sheet.");
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const buildDir = (d: DirectionDraft): SpriteDirectionConfig => {
        const idle = Math.max(0, Number.parseInt(d.idle, 10) || 0);
        return {
          idle,
          walk: parseFrameList(d.walk, idle),
          ...(d.flipX ? { flipX: true } : {}),
        };
      };
      const payload: SpriteSheetDocument = {
        version: 1,
        id: slugify(draft.id || draft.name),
        name: draft.name.trim() || draft.id,
        image: draft.image,
        imageWidth: draft.imageWidth,
        imageHeight: draft.imageHeight,
        frameWidth: frameW,
        frameHeight: frameH,
        columns,
        margin,
        spacing,
        chromaKey: draft.chromaKey.trim() || null,
        directions: {
          down: buildDir(draft.directions.down),
          up: buildDir(draft.directions.up),
          left: buildDir(draft.directions.left),
          right: buildDir(draft.directions.right),
        },
      };

      const isNew = draft.originalId === null;
      const endpoint = isNew
        ? "/__cms/api/sprites"
        : `/__cms/api/sprites/${encodeURIComponent(draft.originalId!)}`;
      const res = await fetch(endpoint, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as SpriteRecord & { error?: string };
      if (!res.ok || !data.id) throw new Error(data.error ?? "Failed to save sprite sheet.");
      await loadSprites(data.id);
      setStatusMessage(`Saved ${data.filePath}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to save sprite sheet.");
    } finally {
      setSaving(false);
    }
  }, [columns, draft, frameH, frameW, loadSprites, margin, saving, spacing]);

  const handleDelete = async () => {
    if (!draft.originalId || saving) return;
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/__cms/api/sprites/${encodeURIComponent(draft.originalId)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to delete sprite.");
      setConfirmDelete(false);
      await loadSprites();
      setStatusMessage(`Deleted content/sprites/${draft.originalId}.json`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to delete sprite.");
    } finally {
      setSaving(false);
    }
  };

  const previewUrl = draft.imageUrl || (draft.image ? resolveGameImageUrl(draft.image) : "");
  const activeDirDraft = draft.directions[previewDir];
  const activeIdle = Math.max(0, Number.parseInt(activeDirDraft.idle, 10) || 0);
  const activeWalk = parseFrameList(activeDirDraft.walk, activeIdle);
  const activeFrame = previewWalking ? activeWalk[animStep % activeWalk.length] : activeIdle;
  const previewScale = 4;
  const activeCol = activeFrame % columns;
  const activeRow = Math.floor(activeFrame / columns);
  const activeSrcX = margin + activeCol * (frameW + spacing);
  const activeSrcY = margin + activeRow * (frameH + spacing);

  const sheetScale = 4;
  const totalRows =
    draft.imageHeight > 0
      ? Math.max(1, Math.floor((draft.imageHeight - margin * 2 + spacing) / (frameH + spacing)))
      : 1;
  const totalFrames = columns * totalRows;

  return (
    <div
      data-cms-page="sprites"
      className="grid w-full flex-1 grid-cols-1 gap-8 md:grid-cols-[14.5rem_minmax(0,1fr)]"
    >
      <aside className="flex w-full max-w-sm flex-col gap-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-small font-semibold">Sprite sheets</h2>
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
            New sprite
          </button>
        </div>

        {loading ? (
          <p className="text-small">Loading...</p>
        ) : sprites.length === 0 ? (
          <p className="text-small">No sprite sheets yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-rule border-t border-b border-rule">
            {sprites.map((rec) => {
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
                    className={`flex w-full cursor-pointer items-center gap-3 border-l-2 py-2.5 pl-3 text-left transition-colors ${
                      selected ? "border-ink" : "border-transparent hover:border-link-hover"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="block shrink-0 border border-rule"
                      style={{
                        width: 32,
                        height: 32,
                        backgroundImage: `url(${JSON.stringify(rec.imageUrl)})`,
                        backgroundRepeat: "no-repeat",
                        backgroundSize: `${rec.sprite.imageWidth * 2}px ${rec.sprite.imageHeight * 2}px`,
                        backgroundPosition: "0px 0px",
                        imageRendering: "pixelated",
                      }}
                    />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span
                        className={`truncate font-serif text-small ${selected ? "font-semibold" : ""}`}
                      >
                        {rec.sprite.name}
                      </span>
                      <span className="font-mono text-xs tabular-nums">
                        {rec.sprite.frameWidth}×{rec.sprite.frameHeight} · {rec.sprite.columns} cols
                      </span>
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
              {draft.originalId ? draft.name || draft.originalId : "New Sprite Sheet"}
            </h1>
            <p className="font-mono text-xs">content/sprites/{draft.id || "<id>"}.json</p>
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
              {saving ? "Saving..." : "Save sprite"}
            </button>
          </div>
        </div>

        {errorMessage ? (
          <p role="alert" className="border border-rule px-4 py-2.5 text-small">
            {errorMessage}
          </p>
        ) : null}
        {statusMessage ? <p className="text-small">{statusMessage}</p> : null}

        {previewUrl && draft.imageWidth > 0 ? (
          <div className="grid grid-cols-1 gap-6 border border-rule p-5 sm:grid-cols-[auto_1fr]">
            <div className="flex flex-col items-center gap-3">
              <div
                style={{
                  width: frameW * previewScale,
                  height: frameH * previewScale,
                  backgroundImage: `url(${JSON.stringify(previewUrl)})`,
                  backgroundRepeat: "no-repeat",
                  backgroundSize: `${draft.imageWidth * previewScale}px ${draft.imageHeight * previewScale}px`,
                  backgroundPosition: `${-activeSrcX * previewScale}px ${-activeSrcY * previewScale}px`,
                  transform: activeDirDraft.flipX ? "scaleX(-1)" : undefined,
                  imageRendering: "pixelated",
                }}
                className="border border-rule"
              />
              <div className="flex items-center gap-1.5">
                {DIRECTIONS.map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setPreviewDir(dir)}
                    className={`cursor-pointer border px-2 py-0.5 font-mono text-xs ${
                      previewDir === dir ? "border-ink bg-ink text-page" : "border-rule"
                    }`}
                  >
                    {dir}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setPreviewWalking((v) => !v)}
                className="link cursor-pointer text-xs"
              >
                {previewWalking ? "Pause walk" : "Play walk"} (frame {activeFrame})
              </button>
            </div>

            <div className="flex flex-col gap-2 overflow-auto">
              <span className="font-mono text-xs">
                Sheet ({draft.imageWidth}×{draft.imageHeight}px · {totalFrames} frames)
              </span>
              <div
                style={{
                  position: "relative",
                  width: draft.imageWidth * sheetScale,
                  height: draft.imageHeight * sheetScale,
                }}
                className="border border-rule"
              >
                <img
                  src={previewUrl}
                  alt={draft.name || draft.id}
                  style={{
                    width: draft.imageWidth * sheetScale,
                    height: draft.imageHeight * sheetScale,
                    imageRendering: "pixelated",
                    display: "block",
                  }}
                />
                {Array.from({ length: totalFrames }, (_, idx) => {
                  const col = idx % columns;
                  const row = Math.floor(idx / columns);
                  return (
                    <span
                      key={idx}
                      style={{
                        position: "absolute",
                        left: (margin + col * (frameW + spacing)) * sheetScale,
                        top: (margin + row * (frameH + spacing)) * sheetScale,
                        width: frameW * sheetScale,
                        height: frameH * sheetScale,
                        boxShadow: "inset 0 0 0 1px rgba(29,33,28,0.22)",
                      }}
                      className="pointer-events-none flex items-start justify-start p-0.5 font-mono text-[10px]"
                    >
                      {idx}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium">Name</span>
            <input
              type="text"
              value={draft.name}
              placeholder="Resume Player"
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
              value={draft.id}
              placeholder="resume-player"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, id: event.target.value, idTouched: true }))
              }
              className="border border-rule bg-page px-3 py-2 font-mono text-small text-ink focus:border-link-hover focus:outline-none"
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
              placeholder="#65ff00 or #05ff00"
              onChange={(event) => setDraft((prev) => ({ ...prev, chromaKey: event.target.value }))}
              className="border border-rule bg-page px-3 py-2 font-mono text-small text-ink focus:border-link-hover focus:outline-none"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(
            [
              ["frameWidth", "Frame W"],
              ["frameHeight", "Frame H"],
              ["columns", "Columns"],
              ["margin", "Margin"],
              ["spacing", "Spacing"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="text-xs font-medium">{label}</span>
              <input
                type="number"
                min={key === "margin" || key === "spacing" ? 0 : 1}
                value={draft[key]}
                onChange={(event) => setDraft((prev) => ({ ...prev, [key]: event.target.value }))}
                className="border border-rule bg-page px-2.5 py-1.5 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
              />
            </label>
          ))}
        </div>

        <div className="flex flex-col gap-2.5 border-t border-rule pt-4">
          <h2 className="text-small font-semibold">Directional frames</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {DIRECTIONS.map((dir) => {
              const cfg = draft.directions[dir];
              return (
                <div key={dir} className="flex flex-col gap-2 border border-rule p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold uppercase">{dir}</span>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={cfg.flipX}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            directions: {
                              ...prev.directions,
                              [dir]: { ...cfg, flipX: event.target.checked },
                            },
                          }))
                        }
                        className="accent-link-hover"
                      />
                      <span>Flip X</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-[5rem_1fr] gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-xs">Idle</span>
                      <input
                        type="number"
                        min={0}
                        value={cfg.idle}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            directions: {
                              ...prev.directions,
                              [dir]: { ...cfg, idle: event.target.value },
                            },
                          }))
                        }
                        className="border border-rule bg-page px-2 py-1 font-mono text-xs tabular-nums text-ink"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs">Walk frames (CSV)</span>
                      <input
                        type="text"
                        value={cfg.walk}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            directions: {
                              ...prev.directions,
                              [dir]: { ...cfg, walk: event.target.value },
                            },
                          }))
                        }
                        className="border border-rule bg-page px-2 py-1 font-mono text-xs tabular-nums text-ink"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
