import { useCallback, useEffect, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { slugify } from "../../../lib/content/registry";
import {
  DEFAULT_MAP_HEIGHT,
  DEFAULT_MAP_WIDTH,
  DEFAULT_PLAYER_SPRITE_ID,
  DEFAULT_TILESET_ID,
  MAX_MAP_DIMENSION,
  MIN_MAP_DIMENSION,
  type MapSummary,
  type SpriteRecord,
  type TilesetRecord,
} from "../../../lib/game/tiled-schema";

export const Route = createFileRoute("/cms/maps/")({
  head: () => ({
    meta: [{ title: "Maps — Local CMS" }],
  }),
  component: MapsListPage,
});

function MapsListPage() {
  const navigate = useNavigate();
  const [maps, setMaps] = useState<MapSummary[]>([]);
  const [tilesets, setTilesets] = useState<TilesetRecord[]>([]);
  const [sprites, setSprites] = useState<SpriteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newId, setNewId] = useState("");
  const [idTouched, setIdTouched] = useState(false);
  const [newWidth, setNewWidth] = useState(String(DEFAULT_MAP_WIDTH));
  const [newHeight, setNewHeight] = useState(String(DEFAULT_MAP_HEIGHT));
  const [newTilesetId, setNewTilesetId] = useState<string>(DEFAULT_TILESET_ID);
  const [newPlayerSpriteId, setNewPlayerSpriteId] = useState<string>(DEFAULT_PLAYER_SPRITE_ID);
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [mapsRes, tsRes, spRes] = await Promise.all([
        fetch("/__cms/api/maps"),
        fetch("/__cms/api/tilesets"),
        fetch("/__cms/api/sprites"),
      ]);
      const mapsData = (await mapsRes.json()) as { maps?: MapSummary[]; error?: string };
      if (!mapsRes.ok) throw new Error(mapsData.error ?? "Failed to load maps.");
      setMaps(mapsData.maps ?? []);

      if (tsRes.ok) {
        const tsData = (await tsRes.json()) as { tilesets?: TilesetRecord[] };
        setTilesets(tsData.tilesets ?? []);
      }
      if (spRes.ok) {
        const spData = (await spRes.json()) as { sprites?: SpriteRecord[] };
        setSprites(spData.sprites ?? []);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not reach local CMS API.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const width = Number.parseInt(newWidth, 10) || DEFAULT_MAP_WIDTH;
      const height = Number.parseInt(newHeight, 10) || DEFAULT_MAP_HEIGHT;
      const response = await fetch("/__cms/api/maps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          id: newId.trim() || undefined,
          width,
          height,
          tilesetId: newTilesetId,
          playerSpriteId: newPlayerSpriteId,
        }),
      });
      const data = (await response.json()) as {
        id?: string;
        error?: string;
      };
      if (!response.ok || !data.id) {
        throw new Error(data.error ?? "Failed to create map.");
      }
      await navigate({ to: "/cms/maps/$mapId", params: { mapId: data.id } });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to create map.");
    } finally {
      setCreating(false);
    }
  };

  const handleDuplicate = async (source: MapSummary) => {
    if (busyId) return;
    setBusyId(source.id);
    setErrorMessage(null);
    setStatusMessage(null);
    setConfirmDeleteId(null);

    try {
      const existingIds = new Set(maps.map((item) => item.id));
      let copyIndex = 1;
      let candidateId = `${source.id}-copy`;
      while (existingIds.has(candidateId)) {
        copyIndex += 1;
        candidateId = `${source.id}-copy-${copyIndex}`;
      }
      const candidateName =
        copyIndex === 1 ? `${source.name} Copy` : `${source.name} Copy ${copyIndex}`;

      const response = await fetch("/__cms/api/maps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          duplicateFrom: source.id,
          id: candidateId,
          name: candidateName,
        }),
      });
      const data = (await response.json()) as {
        filePath?: string;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to duplicate map.");
      }
      await loadData();
      setStatusMessage(`Duplicated to ${data.filePath ?? candidateId}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to duplicate map.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (mapId: string) => {
    if (busyId) return;
    setBusyId(mapId);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/__cms/api/maps/${encodeURIComponent(mapId)}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to delete map.");
      }
      setConfirmDeleteId(null);
      await loadData();
      setStatusMessage(`Deleted content/maps/${mapId}.tmj`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Failed to delete map.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      data-cms-page="maps"
      className="grid w-full flex-1 grid-cols-1 gap-8 md:grid-cols-[16.5rem_minmax(0,1fr)]"
    >
      <aside className="flex w-full max-w-sm flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-small font-semibold">New map</h2>
          <p className="text-xs">
            Saved as Tiled JSON under <code className="font-mono">content/maps/*.tmj</code>.
          </p>
        </div>

        <form onSubmit={(event) => void handleCreate(event)} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium">Map name</span>
            <input
              type="text"
              required
              value={newName}
              placeholder="New Room"
              onChange={(event) => {
                const value = event.target.value;
                setNewName(value);
                if (!idTouched) {
                  setNewId(slugify(value));
                }
              }}
              className="w-full border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-small font-medium">ID</span>
            <input
              type="text"
              required
              value={newId}
              placeholder="new-room"
              onChange={(event) => {
                setIdTouched(true);
                setNewId(event.target.value);
              }}
              className="w-full border border-rule bg-page px-3 py-2 font-mono text-small text-ink focus:border-link-hover focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-small font-medium">Width (tiles)</span>
              <input
                type="number"
                min={MIN_MAP_DIMENSION}
                max={MAX_MAP_DIMENSION}
                value={newWidth}
                onChange={(event) => setNewWidth(event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-small font-medium">Height (tiles)</span>
              <input
                type="number"
                min={MIN_MAP_DIMENSION}
                max={MAX_MAP_DIMENSION}
                value={newHeight}
                onChange={(event) => setNewHeight(event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 font-mono text-small tabular-nums text-ink focus:border-link-hover focus:outline-none"
              />
            </label>
          </div>

          {tilesets.length > 0 ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-small font-medium">Tileset</span>
              <select
                value={newTilesetId}
                onChange={(event) => setNewTilesetId(event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none"
              >
                {tilesets.map((ts) => (
                  <option key={ts.id} value={ts.id}>
                    {ts.tileset.name} ({ts.tileset.tilewidth}×{ts.tileset.tileheight})
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {sprites.length > 0 ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-small font-medium">Player sprite</span>
              <select
                value={newPlayerSpriteId}
                onChange={(event) => setNewPlayerSpriteId(event.target.value)}
                className="w-full border border-rule bg-page px-3 py-2 text-small text-ink focus:border-link-hover focus:outline-none"
              >
                {sprites.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.sprite.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <button
            type="submit"
            disabled={creating}
            className="cursor-pointer border border-ink bg-ink px-4 py-2 text-small font-medium text-page transition-colors hover:border-link-hover hover:bg-link-hover disabled:opacity-50"
          >
            {creating ? "Creating..." : "Create map"}
          </button>
        </form>
      </aside>

      <section className="flex min-w-0 max-w-3xl flex-col gap-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-rule pb-4">
          <div className="flex flex-col gap-0.5">
            <h1 className="font-serif text-title font-medium tracking-tight text-headline">
              Resume Maps
            </h1>
            <p className="font-mono text-xs">content/maps/*.tmj (Tiled JSON + external .tsj)</p>
          </div>
          <span className="text-small tabular-nums">
            {maps.length} {maps.length === 1 ? "map" : "maps"}
          </span>
        </div>

        {errorMessage ? (
          <p role="alert" className="border border-rule px-4 py-2.5 text-small">
            {errorMessage}
          </p>
        ) : null}

        {statusMessage ? <p className="text-small">{statusMessage}</p> : null}

        {loading ? (
          <p className="text-small">Loading maps...</p>
        ) : maps.length === 0 ? (
          <p className="text-small">
            No maps yet. Create one from the sidebar to start painting tiles.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-rule border-t border-b border-rule">
            {maps.map((item) => {
              const isBusy = busyId === item.id;
              const confirming = confirmDeleteId === item.id;

              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-baseline justify-between gap-4 py-4"
                >
                  <div className="flex flex-col gap-1">
                    <Link
                      to="/cms/maps/$mapId"
                      params={{ mapId: item.id }}
                      className="link link-headline font-serif text-heading font-medium tracking-tight"
                    >
                      {item.name}
                    </Link>
                    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs tabular-nums">
                      <span className="font-mono">{item.filePath}</span>
                      <span>
                        {item.width}×{item.height} ({item.tileWidth}×{item.tileHeight}px tiles)
                      </span>
                      <span>{item.objectCount} objects</span>
                      {item.hasCollision ? <span>collision</span> : null}
                    </p>
                    {item.note ? <p className="text-xs italic">{item.note}</p> : null}
                  </div>

                  <div className="flex flex-wrap items-baseline gap-4 text-small">
                    <Link to="/cms/maps/$mapId" params={{ mapId: item.id }} className="link">
                      Edit
                    </Link>
                    <Link to="/cms/maps/$mapId/play" params={{ mapId: item.id }} className="link">
                      Play
                    </Link>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDuplicate(item)}
                      className="link cursor-pointer disabled:opacity-50"
                    >
                      Duplicate
                    </button>
                    {confirming ? (
                      <span className="flex items-baseline gap-3">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(item.id)}
                          className="link cursor-pointer font-semibold"
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="link cursor-pointer"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="link cursor-pointer disabled:opacity-50"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
