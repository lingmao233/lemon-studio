import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { AppRoot } from "~/AppRoot";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  PROJECT_ID,
  threadWithHistory,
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

it("starts collaboration from empty chats and drafts, keeping existing conversations and switching modes with the same goal", async () => {
  const empty = threadWithHistory("unused", 0);
  const used = threadWithHistory("previously-used", 1);
  using _environment = installFakeEnvironment([empty, used], {
    workflowsEnabled: true,
    acceptCommands: true,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const requests: unknown[] = [];
  using _start = answerRpc("workflows.startWeave", (input) => {
    requests.push(input);
    return Effect.succeed({ runId: "two-model-run" });
  });
  const draftId = DraftId.make("draft-collaboration");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("thread-collaboration-draft"),
      envMode: "local",
    });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${empty.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const goal = page.getByRole("textbox", { name: "Goal" });
  const worker = page.getByRole("button", { name: "Execution model" });
  const planner = page.getByRole("button", { name: "Planning model" });
  await expect.element(goal).toBeVisible();
  await expect.element(planner).toBeVisible();
  await goal.fill("Keep my empty-chat draft");
  await worker.click();
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await page.getByRole("option", { name: /GPT-5\.5/ }).click();
  await page.getByRole("button", { name: "Single-model chat" }).click();
  await expect
    .element(page.getByTestId("composer-editor"))
    .toHaveTextContent("Keep my empty-chat draft");
  await page.getByRole("button", { name: "Two-model collaboration" }).click();
  await expect.element(goal).toHaveValue("Keep my empty-chat draft");
  await expect.element(worker).toHaveTextContent("GPT-5.5");
  await router.navigate({ href: `/${ENVIRONMENT_ID}/${used.id}` });
  await expect.element(page.getByText("Answer 0 for previously-used.")).toBeVisible();
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  await expect.element(planner).not.toBeInTheDocument();
  await router.navigate({ href: `/draft/${draftId}` });
  await expect.element(goal).toHaveValue("");
  await goal.fill("Test the selected project");
  await worker.click();
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await page.getByRole("option", { name: /GPT-5\.5/ }).click();
  await page.getByRole("button", { name: "Start collaboration" }).click();
  await vi.waitFor(() =>
    expect(requests).toEqual([
      expect.objectContaining({
        goal: "Test the selected project",
        project: "/workspace/render",
        planner: { instanceId: "codex", model: "gpt-5.4" },
        worker: { instanceId: "codex", model: "gpt-5.5" },
      }),
    ]),
  );
  await vi.waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      env: ENVIRONMENT_ID,
      run: "two-model-run",
    }),
  );
  expect(router.state.location.pathname).toBe("/workflows");
  expect(dispatchedCommands().some((command) => command.type === "message.dispatch")).toBe(false);
});
