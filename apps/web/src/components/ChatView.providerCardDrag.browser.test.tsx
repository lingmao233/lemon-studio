import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page } from "vite-plus/test/browser";
import { AppRoot } from "~/AppRoot";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import "~/index.css";
import {
  CLAUDE_PROVIDER,
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  PROJECT_ID,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

it("keeps card details open after dragging across the fan in a project draft", async () => {
  using _environment = installFakeEnvironment([], {
    workflowsEnabled: true,
    providers: [
      CODEX_PROVIDER,
      CLAUDE_PROVIDER,
      {
        ...CODEX_PROVIDER,
        instanceId: "gateway_ds",
        driver: "acpRegistry",
        displayName: "ds",
        models: [
          { slug: "deepseek-pro", name: "DeepSeek Pro", isCustom: false, capabilities: null },
        ],
      },
    ],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-fan-drag");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("thread-fan-drag"),
      envMode: "local",
    });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1180, 820);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const planner = page.getByRole("button", { name: "Planning model", exact: true });
  await planner.click();
  const rail = page.getByRole("toolbar", { name: "Provider cards" });
  await expect.element(rail).toHaveAttribute("data-fan-center", "codex");
  const bounds = rail.element().getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const x = (offset: number) => bounds.left + bounds.width * offset + (frame?.left ?? 0);
  const y = bounds.top + bounds.height * 0.5 + (frame?.top ?? 0);
  const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", offset: number) =>
    cdp().send("Input.dispatchMouseEvent", {
      type,
      x: x(offset),
      y,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
    });
  // Start on the exposed surface beside the last card. Releasing over a card produces
  // a trusted click on their common ancestor, which Embla suppresses after a drag.
  const hand = rail.element().querySelector(".weave-fan-hand")!;
  const grip = [0.95, 0.9, 0.85, 0.8, 0.75].find(
    (offset) =>
      document.elementFromPoint(
        bounds.left + bounds.width * offset,
        bounds.top + bounds.height / 2,
      ) === hand,
  );
  expect(grip).toBeDefined();
  await mouse("mousePressed", grip!);
  for (const step of [0.05, 0.12, 0.2, 0.3, 0.4]) await mouse("mouseMoved", grip! - step);
  await mouse("mouseReleased", grip! - 0.4);
  await expect.element(rail).not.toHaveAttribute("data-fan-center", "codex");
  await expect.element(planner).toHaveAttribute("aria-expanded", "true");
  // Browsing does not select a model. Returning to Codex and opening its details
  // should keep the menu open until the user clicks outside it.
  await page.getByRole("button", { name: "Previous provider card" }).click();
  await expect.element(rail).toHaveAttribute("data-fan-center", "codex");
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await expect.element(planner).toHaveAttribute("aria-expanded", "true");
  const model = page.getByRole("option", { name: /GPT-5\.5/ });
  await model.click();
  await expect.element(planner).toHaveAttribute("aria-expanded", "true");
  await expect.element(planner).toHaveTextContent("GPT-5.5");
  const outside = { x: window.innerWidth - 12, y: window.innerHeight - 12 };
  expect(
    document.elementFromPoint(outside.x, outside.y)?.closest("[data-slot=popover-popup]"),
  ).toBeNull();
  for (const type of ["mousePressed", "mouseReleased"] as const) {
    await cdp().send("Input.dispatchMouseEvent", {
      type,
      x: outside.x + (frame?.left ?? 0),
      y: outside.y + (frame?.top ?? 0),
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
    });
  }
  await expect.element(rail).not.toBeInTheDocument();
  await expect.element(planner).toHaveAttribute("aria-expanded", "false");
});
