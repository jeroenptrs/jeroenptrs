import type { Direction, MapObject } from "../../engine";

export type ScriptDirection = Direction | "player";

export type InteractAction =
  | { type: "face"; npcId: string; dir: ScriptDirection }
  | { type: "say"; dialogueId?: string };

export interface ParsedInteractScript {
  actions: InteractAction[];
  errors: string[];
}

export interface FacingChange {
  objectId: number;
  facing: Direction;
  /** True when applied temporarily by `facePlayerOnTalk` and restored when dialogue closes. */
  temporary: boolean;
}

export interface InteractDialogueResult {
  speaker: string;
  text: string;
}

export interface InteractExecutionResult {
  facingChanges: FacingChange[];
  dialogue: InteractDialogueResult | null;
  errors: string[];
}

const VALID_DIRECTIONS: ReadonlySet<string> = new Set(["up", "down", "left", "right"]);
const VALID_SCRIPT_DIRECTIONS: ReadonlySet<string> = new Set([
  "up",
  "down",
  "left",
  "right",
  "player",
]);

/**
 * Normalizes a Tiled `spriteId` property. Empty strings and `"none"` (any case)
 * mean "render no overlaid sprite" (e.g. baked background sign tiles).
 */
export function normalizeSpriteId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "none") return "";
  return trimmed;
}

export function isDirection(value: unknown): value is Direction {
  return typeof value === "string" && VALID_DIRECTIONS.has(value);
}

export function resolveObjectDefaultFacing(obj: Pick<MapObject, "properties">): Direction {
  const raw = obj.properties.facing;
  return isDirection(raw) ? raw : "down";
}

/**
 * Computes the cardinal direction from `from` (e.g. NPC center) toward `to`
 * (e.g. player center).
 */
export function directionToward(
  from: { x: number; y: number },
  to: { x: number; y: number },
): Direction {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx < 0 ? "left" : "right";
  }
  return dy < 0 ? "up" : "down";
}

/**
 * Resolves an NPC target by its `npcId` property, object `name`, or numeric `id`
 * (case-insensitive).
 */
export function resolveNpcTarget(npcs: readonly MapObject[], npcId: string): MapObject | undefined {
  const needle = npcId.trim().toLowerCase();
  if (!needle) return undefined;

  for (const npc of npcs) {
    const propId = npc.properties.npcId;
    if (typeof propId === "string" && propId.trim().toLowerCase() === needle) {
      return npc;
    }
  }
  for (const npc of npcs) {
    if (npc.name.trim().toLowerCase() === needle) {
      return npc;
    }
  }
  for (const npc of npcs) {
    if (String(npc.id) === needle) {
      return npc;
    }
  }
  return undefined;
}

function parseJsonScript(raw: string): ParsedInteractScript {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      actions: [],
      errors: [`Invalid JSON script: ${error instanceof Error ? error.message : "parse error"}`],
    };
  }
  if (!Array.isArray(parsed)) {
    return { actions: [], errors: ["JSON script must be an array of action objects."] };
  }

  const actions: InteractAction[] = [];
  const errors: string[] = [];

  parsed.forEach((entry, index) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      errors.push(`Action #${index + 1}: expected an object.`);
      return;
    }
    const obj = entry as Record<string, unknown>;
    if (obj.type === "face") {
      const npcId = typeof obj.npcId === "string" ? obj.npcId.trim() : "";
      const dir = typeof obj.dir === "string" ? obj.dir.trim().toLowerCase() : "";
      if (!npcId) {
        errors.push(`Action #${index + 1}: "face" requires a non-empty "npcId".`);
        return;
      }
      if (!VALID_SCRIPT_DIRECTIONS.has(dir)) {
        const rawDir = typeof obj.dir === "string" ? obj.dir : JSON.stringify(obj.dir ?? "");
        errors.push(
          `Action #${index + 1}: "face" dir must be up, down, left, right, or player (got "${rawDir}").`,
        );
        return;
      }
      actions.push({ type: "face", npcId, dir: dir as ScriptDirection });
      return;
    }

    if (obj.type === "say") {
      const dialogueId =
        typeof obj.dialogueId === "string" && obj.dialogueId.trim()
          ? obj.dialogueId.trim()
          : undefined;
      actions.push(dialogueId ? { type: "say", dialogueId } : { type: "say" });
      return;
    }

    const rawType = typeof obj.type === "string" ? obj.type : JSON.stringify(obj.type ?? "");
    errors.push(`Action #${index + 1}: unknown action type "${rawType}".`);
  });

  return { actions, errors };
}

/**
 * Parses an `onInteract` script string into typed actions.
 *
 * Canonical compact syntax (statements separated by `;` or newlines, `#` comments allowed):
 * - `face <npcId> <up|down|left|right|player>`
 * - `say` or `say <dialogueId>`
 *
 * Also accepts a JSON array of action objects (`[{"type":"face","npcId":"jeroen","dir":"down"}]`).
 */
export function parseInteractScript(raw: string | undefined | null): ParsedInteractScript {
  if (!raw || !raw.trim()) {
    return { actions: [], errors: [] };
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    return parseJsonScript(trimmed);
  }

  const actions: InteractAction[] = [];
  const errors: string[] = [];

  const statements = trimmed
    .split(/[\r\n;]+/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);

  statements.forEach((stmt, index) => {
    const tokens = stmt.split(/\s+/);
    const cmd = (tokens[0] ?? "").toLowerCase();

    if (cmd === "face") {
      if (tokens.length !== 3) {
        errors.push(
          `Statement #${index + 1} ("${stmt}"): expected "face <npcId> <up|down|left|right|player>".`,
        );
        return;
      }
      const npcId = tokens[1] ?? "";
      const dir = (tokens[2] ?? "").toLowerCase();
      if (!VALID_SCRIPT_DIRECTIONS.has(dir)) {
        errors.push(
          `Statement #${index + 1} ("${stmt}"): direction must be up, down, left, right, or player.`,
        );
        return;
      }
      actions.push({ type: "face", npcId, dir: dir as ScriptDirection });
      return;
    }

    if (cmd === "say") {
      if (tokens.length > 2) {
        errors.push(`Statement #${index + 1} ("${stmt}"): expected "say" or "say <dialogueId>".`);
        return;
      }
      const dialogueId = tokens[1]?.trim();
      actions.push(dialogueId ? { type: "say", dialogueId } : { type: "say" });
      return;
    }

    errors.push(`Statement #${index + 1} ("${stmt}"): unknown command "${cmd}".`);
  });

  return { actions, errors };
}

/**
 * Formats typed interact actions back into the canonical compact `onInteract` syntax.
 */
export function formatInteractScript(actions: readonly InteractAction[]): string {
  return actions
    .map((action) => {
      if (action.type === "face") {
        return `face ${action.npcId} ${action.dir}`;
      }
      return action.dialogueId ? `say ${action.dialogueId}` : "say";
    })
    .join("; ");
}

function resolveDialogueText(
  dialogueId: string | undefined,
  target: MapObject,
  allInteractables: readonly MapObject[],
  dialoguesById?: Readonly<Record<string, string>>,
): string {
  if (!dialogueId) {
    return typeof target.properties.dialogue === "string" ? target.properties.dialogue : "";
  }
  if (dialoguesById && typeof dialoguesById[dialogueId] === "string") {
    return dialoguesById[dialogueId];
  }
  const needle = dialogueId.trim().toLowerCase();
  const matchedObj = allInteractables.find((obj) => {
    const propDialogueId = obj.properties.dialogueId;
    const propNpcId = obj.properties.npcId;
    return (
      (typeof propDialogueId === "string" && propDialogueId.trim().toLowerCase() === needle) ||
      (typeof propNpcId === "string" && propNpcId.trim().toLowerCase() === needle) ||
      obj.name.trim().toLowerCase() === needle
    );
  });
  if (matchedObj && typeof matchedObj.properties.dialogue === "string") {
    return matchedObj.properties.dialogue;
  }
  return "";
}

function objectCenter(obj: MapObject): { x: number; y: number } {
  const width = Math.max(8, obj.width || 16);
  const height = Math.max(8, obj.height || 16);
  return {
    x: obj.x + width / 2,
    y: obj.y + height / 2,
  };
}

/**
 * Pure runtime evaluator for an object interaction.
 *
 * Runs any `onInteract` script actions (`face`, `say`), applies `facePlayerOnTalk`
 * on NPCs when not already directed by the script, and resolves the dialogue to open.
 * Lives entirely in the game/content layer — never imported by `src/engine/`.
 */
export function runInteractScript(options: {
  target: MapObject;
  npcs: readonly MapObject[];
  allInteractables?: readonly MapObject[];
  playerCenter: { x: number; y: number };
  dialoguesById?: Readonly<Record<string, string>>;
}): InteractExecutionResult {
  const { target, npcs, playerCenter, dialoguesById } = options;
  const allInteractables = options.allInteractables ?? npcs;

  const rawScript =
    typeof target.properties.onInteract === "string" ? target.properties.onInteract : "";
  const parsed = parseInteractScript(rawScript);

  const facingChanges: FacingChange[] = [];
  const scriptedNpcIds = new Set<number>();
  let explicitSay = false;
  let resolvedText = "";

  for (const action of parsed.actions) {
    if (action.type === "face") {
      const npc = resolveNpcTarget(npcs, action.npcId);
      if (!npc) continue;
      const facing =
        action.dir === "player" ? directionToward(objectCenter(npc), playerCenter) : action.dir;
      facingChanges.push({ objectId: npc.id, facing, temporary: false });
      scriptedNpcIds.add(npc.id);
    } else if (action.type === "say") {
      explicitSay = true;
      const candidate = resolveDialogueText(
        action.dialogueId,
        target,
        allInteractables,
        dialoguesById,
      );
      if (candidate.trim()) {
        resolvedText = candidate;
      }
    }
  }

  if (!explicitSay) {
    const fallback =
      typeof target.properties.dialogue === "string" ? target.properties.dialogue : "";
    if (fallback.trim()) {
      resolvedText = fallback;
    }
  }

  if (
    target.type === "npc" &&
    target.properties.facePlayerOnTalk === true &&
    !scriptedNpcIds.has(target.id)
  ) {
    facingChanges.push({
      objectId: target.id,
      facing: directionToward(objectCenter(target), playerCenter),
      temporary: true,
    });
  }

  const dialogue = resolvedText.trim()
    ? {
        speaker: target.name || (target.type === "sign" ? "Sign" : "NPC"),
        text: resolvedText,
      }
    : null;

  return {
    facingChanges,
    dialogue,
    errors: parsed.errors,
  };
}

/**
 * Returns whether an interactable object can respond to player interaction
 * (either has dialogue text or a non-empty `onInteract` script).
 */
export function isObjectInteractable(obj: Pick<MapObject, "properties">): boolean {
  const dialogue =
    typeof obj.properties.dialogue === "string" ? obj.properties.dialogue.trim() : "";
  if (dialogue.length > 0) return true;
  const script =
    typeof obj.properties.onInteract === "string" ? obj.properties.onInteract.trim() : "";
  return script.length > 0;
}
