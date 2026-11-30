import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { GameBoyShell } from "../../components/game/GameBoyShell";
import { createInput } from "../../engine";
import { CmsLayoutView } from "../../routes/cms";
import { RESUME_ROUTE_META, ResumePageView } from "../../routes/resume";
import {
  RESUME_CMS_NAV_ITEMS,
  getActiveResumeCmsSection,
  getActiveResumeMapContext,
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

describe("CMS Resume navigation & wide shell", () => {
  it("treats all Resume child routes as active under the Resume tab and keeps Posts separate", () => {
    expect(isResumeCmsPath("/cms")).toBe(false);
    expect(isResumeCmsPath("/cms/")).toBe(false);
    expect(getActiveResumeCmsSection("/cms")).toBeNull();

    const resumeRoutes = [
      ["/cms/maps", "maps"],
      ["/cms/maps/overworld", "maps"],
      ["/cms/maps/overworld/play", "maps"],
      ["/cms/tilesets", "tilesets"],
      ["/cms/sprites", "sprites"],
      ["/cms/dialogue", "dialogue"],
      ["/cms/history", "history"],
      ["/cms/history/deltablue-lead", "history"],
    ] as const;

    for (const [pathname, expectedSection] of resumeRoutes) {
      expect(isResumeCmsPath(pathname)).toBe(true);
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
      "history",
    ]);
  });

  it("renders Posts | Resume top nav with narrow header on /cms and wide sidebar shell on Resume routes", async () => {
    const postsHtml = await renderInRouter(
      <CmsLayoutView isDev pathname="/cms">
        <div>posts-body</div>
      </CmsLayoutView>,
      "/cms",
    );
    expect(postsHtml).toContain('data-cms-header-width="narrow"');
    expect(postsHtml).toContain('data-cms-tab="posts"');
    expect(postsHtml).toContain('data-cms-tab="resume"');
    expect(postsHtml).not.toContain('data-cms-shell="resume-wide"');
    expect(postsHtml).not.toContain('data-resume-nav="history"');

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
    expect(dialogueHtml).toContain('data-resume-nav="history"');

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

describe("/resume Game Boy shell & gating", () => {
  it("marks /resume as noindex, nofollow", () => {
    expect(RESUME_ROUTE_META).toContainEqual({ name: "robots", content: "noindex, nofollow" });
  });

  it("renders a clean stub when isDev is false and the Game Boy shell when isDev is true", async () => {
    const prodHtml = await renderInRouter(<ResumePageView isDev={false} />, "/resume");
    expect(prodHtml).toContain('data-resume-stub="true"');
    expect(prodHtml).toContain("Interactive Resume");
    expect(prodHtml).not.toContain('data-gameboy-shell="true"');

    const devHtml = await renderInRouter(<ResumePageView isDev />, "/resume");
    expect(devHtml).toContain('data-gameboy-shell="true"');
    expect(devHtml).toContain('data-resume-shell-page="true"');
    expect(devHtml).not.toContain('data-resume-stub="true"');
  });

  it("renders all 8 Game Boy controls and responsive mobile/desktop sizing classes", () => {
    const input = createInput();
    const html = renderToString(
      <GameBoyShell input={input}>
        <div data-test="screen" />
      </GameBoyShell>,
    );

    for (const btn of ["up", "down", "left", "right", "a", "b", "start", "select"]) {
      expect(html).toContain(`data-gb-button="${btn}"`);
    }
    expect(html).toContain("w-[95vw]");
    expect(html).toContain("h-[80dvh]");
    expect(html).toContain("sm:w-[424px]");
  });
});
