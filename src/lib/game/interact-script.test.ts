import { describe, expect, it } from "vite-plus/test";
import type { MapObject } from "../../engine";
import {
  directionToward,
  formatInteractScript,
  isObjectInteractable,
  normalizeSpriteId,
  parseInteractScript,
  resolveNpcTarget,
  resolveObjectDefaultFacing,
  runInteractScript,
} from "./interact-script";

function makeObj(partial: Partial<MapObject> & { id: number; type: string }): MapObject {
  return {
    id: partial.id,
    name: partial.name ?? `${partial.type}-${partial.id}`,
    type: partial.type,
    x: partial.x ?? 0,
    y: partial.y ?? 0,
    width: partial.width ?? 16,
    height: partial.height ?? 16,
    properties: partial.properties ?? {},
  };
}

describe("normalizeSpriteId & default facing", () => {
  it("treats empty, whitespace, and 'none' (any case) as no sprite", () => {
    expect(normalizeSpriteId(undefined)).toBe("");
    expect(normalizeSpriteId("")).toBe("");
    expect(normalizeSpriteId("   ")).toBe("");
    expect(normalizeSpriteId("none")).toBe("");
    expect(normalizeSpriteId("NONE")).toBe("");
    expect(normalizeSpriteId("  male-npc  ")).toBe("male-npc");
  });

  it("reads default facing from properties with 'down' fallback", () => {
    expect(resolveObjectDefaultFacing(makeObj({ id: 1, type: "npc" }))).toBe("down");
    expect(
      resolveObjectDefaultFacing(makeObj({ id: 1, type: "npc", properties: { facing: "left" } })),
    ).toBe("left");
    expect(
      resolveObjectDefaultFacing(makeObj({ id: 1, type: "npc", properties: { facing: "north" } })),
    ).toBe("down");
  });
});

describe("parseInteractScript & formatInteractScript", () => {
  it("parses compact semicolon and newline-separated actions", () => {
    const parsed = parseInteractScript("face jeroen down; say education-note");
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([
      { type: "face", npcId: "jeroen", dir: "down" },
      { type: "say", dialogueId: "education-note" },
    ]);
    expect(formatInteractScript(parsed.actions)).toBe("face jeroen down; say education-note");
  });

  it("parses multiline scripts with comments and bare say", () => {
    const parsed = parseInteractScript("# look at player\nface npc-4 player\nsay\n");
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([
      { type: "face", npcId: "npc-4", dir: "player" },
      { type: "say" },
    ]);
  });

  it("accepts JSON array fallback syntax", () => {
    const parsed = parseInteractScript(
      JSON.stringify([
        { type: "face", npcId: "jeroen", dir: "right" },
        { type: "say", dialogueId: "intro" },
      ]),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([
      { type: "face", npcId: "jeroen", dir: "right" },
      { type: "say", dialogueId: "intro" },
    ]);
  });

  it("reports validation errors for invalid commands, directions, or JSON", () => {
    expect(parseInteractScript("face jeroen diagonal").errors).toHaveLength(1);
    expect(parseInteractScript("dance jeroen").errors).toHaveLength(1);
    expect(parseInteractScript("face onlyone").errors).toHaveLength(1);
    expect(parseInteractScript("[not-json").errors).toHaveLength(1);
    expect(parseInteractScript('[{"type":"face","npcId":"","dir":"down"}]').errors).toHaveLength(1);
  });
});

describe("directionToward & resolveNpcTarget", () => {
  it("computes all four cardinal directions toward player", () => {
    const npc = { x: 100, y: 100 };
    expect(directionToward(npc, { x: 80, y: 100 })).toBe("left");
    expect(directionToward(npc, { x: 120, y: 100 })).toBe("right");
    expect(directionToward(npc, { x: 100, y: 80 })).toBe("up");
    expect(directionToward(npc, { x: 100, y: 120 })).toBe("down");
  });

  it("resolves NPC targets by npcId, name, or numeric id case-insensitively", () => {
    const npcs = [
      makeObj({ id: 3, name: "npc-3", type: "npc", properties: { npcId: "jeroen" } }),
      makeObj({ id: 4, name: "CounterGuide", type: "npc" }),
    ];
    expect(resolveNpcTarget(npcs, "JEROEN")?.id).toBe(3);
    expect(resolveNpcTarget(npcs, "counterguide")?.id).toBe(4);
    expect(resolveNpcTarget(npcs, "4")?.id).toBe(4);
    expect(resolveNpcTarget(npcs, "missing")).toBeUndefined();
  });
});

describe("runInteractScript", () => {
  it("runs a fixed-direction face action on a room NPC and falls back to object dialogue", () => {
    const jeroen = makeObj({
      id: 3,
      name: "npc-3",
      type: "npc",
      x: 96,
      y: 40,
      properties: { npcId: "jeroen", facing: "left", facePlayerOnTalk: true },
    });
    const sign = makeObj({
      id: 6,
      name: "sign-6",
      type: "sign",
      x: 72,
      y: 24,
      properties: {
        dialogue: "At different work places...",
        onInteract: "face jeroen down",
      },
    });

    // Player stands to the LEFT of Jeroen — fixed script must still turn Jeroen DOWN, not left.
    const result = runInteractScript({
      target: sign,
      npcs: [jeroen],
      allInteractables: [jeroen, sign],
      playerCenter: { x: 80, y: 40 },
    });

    expect(result.errors).toEqual([]);
    expect(result.facingChanges).toEqual([{ objectId: 3, facing: "down", temporary: false }]);
    expect(result.dialogue).toEqual({
      speaker: "sign-6",
      text: "At different work places...",
    });
  });

  it("turns an NPC toward the player temporarily when facePlayerOnTalk is true", () => {
    const counterNpc = makeObj({
      id: 4,
      name: "npc-4",
      type: "npc",
      x: 120,
      y: 96,
      properties: {
        npcId: "jeroen",
        facing: "left",
        facePlayerOnTalk: true,
        dialogue: "I started at Twipe...",
      },
    });

    const fromAbove = runInteractScript({
      target: counterNpc,
      npcs: [counterNpc],
      playerCenter: { x: 128, y: 84 },
    });
    expect(fromAbove.facingChanges).toEqual([{ objectId: 4, facing: "up", temporary: true }]);
    expect(fromAbove.dialogue?.text).toBe("I started at Twipe...");

    const fromLeft = runInteractScript({
      target: counterNpc,
      npcs: [counterNpc],
      playerCenter: { x: 112, y: 104 },
    });
    expect(fromLeft.facingChanges).toEqual([{ objectId: 4, facing: "left", temporary: true }]);
  });

  it("does not turn an NPC when facePlayerOnTalk is false or omitted", () => {
    const staticNpc = makeObj({
      id: 8,
      name: "npc-8",
      type: "npc",
      x: 16,
      y: 72,
      properties: { facing: "right", dialogue: "Meow?" },
    });

    const result = runInteractScript({
      target: staticNpc,
      npcs: [staticNpc],
      playerCenter: { x: 24, y: 96 },
    });
    expect(result.facingChanges).toEqual([]);
    expect(result.dialogue?.text).toBe("Meow?");
  });

  it("supports explicit say <dialogueId> lookups and script-only interactables", () => {
    const npc = makeObj({ id: 3, name: "npc-3", type: "npc", properties: { npcId: "jeroen" } });
    const trigger = makeObj({
      id: 20,
      name: "plaque",
      type: "sign",
      properties: { onInteract: "face jeroen up; say custom-note" },
    });

    expect(isObjectInteractable(trigger)).toBe(true);
    const result = runInteractScript({
      target: trigger,
      npcs: [npc],
      playerCenter: { x: 0, y: 0 },
      dialoguesById: { "custom-note": "Custom script text" },
    });
    expect(result.facingChanges).toEqual([{ objectId: 3, facing: "up", temporary: false }]);
    expect(result.dialogue).toEqual({ speaker: "plaque", text: "Custom script text" });
  });
});
