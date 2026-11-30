import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { ArticleList } from "../../components/ArticleList";
import { HistorySection } from "../../components/HistorySection";
import { GameBoyShell } from "../../components/game/GameBoyShell";
import { createInput } from "../../engine";
import { formatHistoryDisplayRange, type HistoryEntry } from "../../lib/content/history";
import { CmsLayoutView } from "../../routes/cms";
import { RESUME_ROUTE_META, ResumePageView } from "../../routes/resume";
import {
  RESUME_CMS_NAV_ITEMS,
  getActiveCmsTopTab,
  getActiveResumeCmsSection,
  getActiveResumeMapContext,
  isHistoryCmsPath,
  isResumeCmsPath,
} from "./navigation";

async function renderInRouter(element: React.ReactElement, initialPath = "/cms"): Promise<string> {
  const rootRoute = createRootRoute({
    component: () => element,
  });
  const catchAll = createRoute({
    getParentRoute: () => rootRoute,
    path: "$",
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([catchAll]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
  await router.load();
  return renderToString(<RouterProvider router={router} />);
}

describe("CMS navigation: Posts | Resume | History", () => {
  it("keeps Posts, Resume, and History as three separate top-level CMS sections", () => {
    expect(getActiveCmsTopTab("/cms")).toBe("posts");
    expect(getActiveCmsTopTab("/cms/")).toBe("posts");
    expect(isResumeCmsPath("/cms")).toBe(false);
    expect(isHistoryCmsPath("/cms")).toBe(false);
    expect(getActiveResumeCmsSection("/cms")).toBeNull();

    // History is its own top-level CMS section, NOT under Resume
    expect(getActiveCmsTopTab("/cms/history")).toBe("history");
    expect(getActiveCmsTopTab("/cms/history/deltablue-lead")).toBe("history");
    expect(isHistoryCmsPath("/cms/history")).toBe(true);
    expect(isHistoryCmsPath("/cms/history/twipe")).toBe(true);
    expect(isResumeCmsPath("/cms/history")).toBe(false);
    expect(getActiveResumeCmsSection("/cms/history")).toBeNull();

    const resumeRoutes = [
      ["/cms/maps", "maps"],
      ["/cms/maps/overworld", "maps"],
      ["/cms/maps/overworld/play", "maps"],
      ["/cms/tilesets", "tilesets"],
      ["/cms/sprites", "sprites"],
      ["/cms/dialogue", "dialogue"],
    ] as const;

    for (const [pathname, expectedSection] of resumeRoutes) {
      expect(getActiveCmsTopTab(pathname)).toBe("resume");
      expect(isResumeCmsPath(pathname)).toBe(true);
      expect(isHistoryCmsPath(pathname)).toBe(false);
      expect(getActiveResumeCmsSection(pathname)).toBe(expectedSection);
    }

    expect(getActiveResumeMapContext("/cms/maps")).toBeNull();
    expect(getActiveResumeMapContext("/cms/maps/overworld")).toEqual({
      mapId: "overworld",
      mode: "edit",
    });
    expect(getActiveResumeMapContext("/cms/maps/indoors-hobbies/play")).toEqual({
      mapId: "indoors-hobbies",
      mode: "play",
    });
    expect(RESUME_CMS_NAV_ITEMS.map((item) => item.id)).toEqual([
      "maps",
      "tilesets",
      "sprites",
      "dialogue",
    ]);
  });

  it("renders Posts | Resume | History header and excludes History from Resume sidebar", async () => {
    const postsHtml = await renderInRouter(
      <CmsLayoutView isDev pathname="/cms">
        <div>posts-body</div>
      </CmsLayoutView>,
      "/cms",
    );
    expect(postsHtml).toContain('data-cms-header-width="narrow"');
    expect(postsHtml).toContain('data-cms-tab="posts" aria-current="page"');
    expect(postsHtml).toContain('data-cms-tab="resume"');
    expect(postsHtml).toContain('data-cms-tab="history"');
    expect(postsHtml).not.toContain('data-cms-shell="resume-wide"');

    const historyHtml = await renderInRouter(
      <CmsLayoutView isDev pathname="/cms/history">
        <div>history-body</div>
      </CmsLayoutView>,
      "/cms/history",
    );
    expect(historyHtml).toContain('data-cms-header-width="narrow"');
    expect(historyHtml).toContain('data-cms-tab="history" aria-current="page"');
    expect(historyHtml).not.toContain('data-cms-shell="resume-wide"');

    const dialogueHtml = await renderInRouter(
      <CmsLayoutView isDev pathname="/cms/dialogue">
        <div>dialogue-body</div>
      </CmsLayoutView>,
      "/cms/dialogue",
    );
    expect(dialogueHtml).toContain('data-cms-header-width="wide"');
    expect(dialogueHtml).toContain('data-cms-shell="resume-wide"');
    expect(dialogueHtml).toContain('data-cms-tab="resume" aria-current="page"');
    expect(dialogueHtml).toContain('data-resume-nav="dialogue" aria-current="page"');
    expect(dialogueHtml).not.toContain('data-resume-nav="history"');

    const mapPlayHtml = await renderInRouter(
      <CmsLayoutView isDev pathname="/cms/maps/overworld/play">
        <div>play-body</div>
      </CmsLayoutView>,
      "/cms/maps/overworld/play",
    );
    expect(mapPlayHtml).toContain('data-active-map="overworld"');
    expect(mapPlayHtml).toContain('data-resume-nav="maps" aria-current="page"');
  });

  it("renders the production CMS stub when isDev is false", async () => {
    const prodHtml = await renderInRouter(
      <CmsLayoutView isDev={false} pathname="/cms/maps">
        <div>hidden</div>
      </CmsLayoutView>,
      "/cms/maps",
    );
    expect(prodHtml).toContain("The local Markdown CMS only runs in development");
    expect(prodHtml).not.toContain('data-cms-shell="resume-wide"');
  });
});

describe("Public homepage Résumé section", () => {
  it("formats year-only and full ranges, puts company before role, uses Résumé heading, ink company links, and zero dot separators", async () => {
    expect(formatHistoryDisplayRange("2021", "2025")).toBe("2021 – 2025");
    expect(formatHistoryDisplayRange("2021", "")).toBe("2021 – Present");
    expect(formatHistoryDisplayRange("2025-01-13", "")).toBe("Jan 2025 – Present");
    expect(formatHistoryDisplayRange("2021-05", "2025-01-13")).toBe("May 2021 – Jan 2025");

    const sampleEntries: HistoryEntry[] = [
      {
        slug: "deltablue-lead",
        filePath: "content/history/deltablue-lead.md",
        company: "DeltaBlue",
        title: "Product Development Lead",
        startDate: "2025",
        endDate: "",
        location: "Hasselt, Belgium",
        order: 1,
        links: [{ label: "DeltaBlue", url: "https://delta.blue" }],
        dialogue: "",
        body: "Leading product engineering.",
      },
    ];

    const html = await renderInRouter(
      <>
        <HistorySection entries={sampleEntries} />
        <ArticleList posts={[]} heading="Writing" />
      </>,
      "/",
    );

    const historyPos = html.indexOf('data-home-history="true"');
    const articlesPos = html.indexOf('data-home-articles="true"');
    expect(historyPos).toBeGreaterThan(-1);
    expect(articlesPos).toBeGreaterThan(historyPos);
    expect(html).toContain(">Résumé</h2>");
    expect(html).toContain("2025 – Present");
    expect(html).toContain("Hasselt, Belgium");
    expect(html).toContain("https://delta.blue");
    expect(html).toContain('class="link"');
    expect(html).not.toContain("link-headline");
    expect(html).toContain("Leading product engineering.");

    // Company appears before role
    const companyPos = html.indexOf(">DeltaBlue<");
    const rolePos = html.indexOf(">Product Development Lead<");
    expect(companyPos).toBeGreaterThan(-1);
    expect(rolePos).toBeGreaterThan(companyPos);

    // Never render floating dot separators
    expect(html).not.toContain("·");
    expect(html).not.toContain("•");
  });
});

describe("/resume Game Boy shell & gating", () => {
  it("marks /resume as noindex, nofollow", () => {
    expect(RESUME_ROUTE_META).toContainEqual({ name: "robots", content: "noindex, nofollow" });
  });

  it("renders a clean stub when isDev is false and the Game Boy shell without under-shell hint when isDev is true", async () => {
    const prodHtml = await renderInRouter(<ResumePageView isDev={false} />, "/resume");
    expect(prodHtml).toContain('data-resume-stub="true"');
    expect(prodHtml).toContain("Interactive Resume");
    expect(prodHtml).not.toContain('data-gameboy-shell="true"');

    const devHtml = await renderInRouter(<ResumePageView isDev />, "/resume");
    expect(devHtml).toContain('data-gameboy-shell="true"');
    expect(devHtml).toContain('data-resume-shell-page="true"');
    expect(devHtml).not.toContain('data-resume-stub="true"');
    // Under-shell hint text was moved to the interactive BATT LED popover
    expect(devHtml).not.toContain("Arrows / WASD to walk");
    expect(devHtml).not.toContain("DMG-01");
  });

  it("renders updated branding, accessible BATT LED button, and all 8 controls without D-pad backdrop or overflow clipping", () => {
    const input = createInput();
    const html = renderToString(
      <GameBoyShell input={input}>
        <div data-test="screen" />
      </GameBoyShell>,
    );

    for (const btn of ["up", "down", "left", "right", "a", "b", "start", "select"]) {
      expect(html).toContain(`data-gb-button="${btn}"`);
    }
    expect(html).toContain("MADE WITH HTML, CSS AND REACT");
    expect(html).not.toContain("DOT MATRIX WITH STEREO SOUND");
    expect(html).toContain("Jeroen’s");
    expect(html).not.toContain(">JEROEN<");
    expect(html).toContain("RESUME BOY");
    expect(html).not.toContain("DMG-01");
    expect(html).toContain('data-gameboy-ab-buttons="true"');
    // D-pad must not cast per-arm outer box-shadows or an asymmetric center radial-gradient
    expect(html).not.toContain("0 3px 4px rgba(0,0,0,0.28)");
    expect(html).not.toContain("radial-gradient(circle at 35% 35%");
    expect(html).toContain('data-gameboy-dpad-dimple="true"');
    expect(html).toContain('data-gameboy-battery-btn="true"');
    expect(html).toContain('aria-label="Show controls"');
    expect(html).toContain('data-gameboy-power-label="true"');
    expect(html).toContain('data-gameboy-speaker="true"');
    expect(html).toContain('data-gb-label="b"');
    expect(html).toContain('data-gb-label="a"');
    expect(html).toContain('data-gb-label="select"');
    expect(html).toContain('data-gb-label="start"');
    expect(html).not.toContain("overflow-hidden");
    expect(html).not.toContain("sm:min-h-[630px]");
  });
});
