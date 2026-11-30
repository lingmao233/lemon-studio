import {
  DEFAULT_UNIFIED_SETTINGS,
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";
import { useState, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { __setClientSettingsForTests } from "../../hooks/useSettings";
import { WeaveChatComposer } from "./WeaveStartDialog";

const environmentId = EnvironmentId.make("local");
const instanceId = ProviderInstanceId.make("codex");
const prior = { instanceId, model: "reasoner" };
const workerInstanceId = ProviderInstanceId.make("claudeAgent");
const state = vi.hoisted(() => ({ start: vi.fn(), workflowsEnabled: true }));
const allowed = Atom.make(true);
const codex: ServerProvider = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-11-01T00:00:00.000Z",
  models: [
    { slug: "reasoner", name: "Planning model A", isCustom: false, capabilities: null },
    { slug: "builder", name: "Builder default", isCustom: false, capabilities: null },
  ],
  slashCommands: [],
  skills: [],
};
const providers = Atom.make<ReadonlyArray<ServerProvider>>([
  codex,
  {
    ...codex,
    instanceId: workerInstanceId,
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude",
    models: [{ slug: "rapid", name: "Builder rapid", capabilities: null, isCustom: false }],
  },
]);

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { id: "project", environmentId, title: "Example", workspaceRoot: "/project" },
    { id: "checkout", environmentId, title: "Worktree", workspaceRoot: "/checkout" },
    {
      id: "another",
      environmentId: EnvironmentId.make("remote"),
      title: "Remote",
      workspaceRoot: "/foreign",
    },
  ]) as never,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => ({
    ...DEFAULT_UNIFIED_SETTINGS,
    workflowsEnabled: state.workflowsEnabled,
    defaultModelSelection: { instanceId, model: "builder" },
  })) as never,
}));
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      startWeaveRun: {
        ...actual.serverEnvironment.startWeaveRun,
        permissionAtom: () => allowed,
        run: state.start,
      },
      providersValueAtom: (() => providers) as never,
    },
  };
});

type Options = Partial<ComponentProps<typeof WeaveChatComposer>>;
function Draft(props: Options) {
  const [goal, setGoal] = useState("");
  return (
    <WeaveChatComposer
      environmentId={environmentId}
      onStarted={() => {}}
      goal={goal}
      onGoalChange={setGoal}
      {...props}
    />
  );
}

function reset() {
  state.workflowsEnabled = true;
  state.start.mockReset().mockReturnValue(Effect.succeed({ runId: "run-42" }));
}

describe("New chat collaboration", () => {
  it("starts one run in the selected checkout with independent models and verification settings", async () => {
    reset();
    const started = vi.fn();
    await using screen = await render(
      <Draft
        initialProjectId="project"
        workspaceRoot="/checkout"
        initialPlanner={prior}
        onStarted={started}
      />,
    );
    await expect
      .element(screen.getByRole("button", { name: "Planning model", exact: true }))
      .toHaveTextContent("Planning model A");
    await screen.getByRole("button", { name: "Execution model", exact: true }).click();
    await page.getByRole("button", { name: /^Claude/ }).click();
    await page.getByRole("option", { name: /Builder rapid/ }).click();
    await screen.getByRole("button", { name: "Collaboration settings" }).click();
    await expect.element(page.getByText("/checkout", { exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Verification command" }).click();
    await page.getByRole("option", { name: "npm test", exact: true }).click();
    await userEvent.fill(page.getByRole("spinbutton", { name: "Round limit" }), "2");
    await userEvent.keyboard("{Escape}");
    const goal = screen.getByRole("textbox", { name: "Goal" });
    await userEvent.fill(goal, "  Test a change  ");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(state.start).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => started.mock.calls).toEqual([["run-42"]]);
    expect(state.start).toHaveBeenCalledOnce();
    expect(state.start.mock.calls[0]?.[1]).toMatchObject({
      environmentId,
      input: {
        project: "/checkout",
        goal: "Test a change",
        planner: prior,
        worker: { instanceId: workerInstanceId, model: "rapid" },
        testPreset: "npm-test",
        maxRounds: 2,
        idempotencyKey: expect.any(String),
      },
    });
  });
  it("keeps plain Enter as a newline when the user sends with Ctrl or Command and Enter", async () => {
    reset();
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sendShortcut: "mod-enter" });
    using _settings = {
      [Symbol.dispose]: () => __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS),
    };
    const started = vi.fn();
    await using screen = await render(<Draft initialProjectId="project" onStarted={started} />);
    const goal = screen.getByRole("textbox", { name: "Goal" });
    await userEvent.fill(goal, "First line");
    await userEvent.keyboard("{Enter}Second line");
    await expect.element(goal).toHaveValue("First line\nSecond line");
    expect(state.start).not.toHaveBeenCalled();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect.poll(() => started.mock.calls).toEqual([["run-42"]]);
    expect(state.start).toHaveBeenCalledOnce();
  });
  it("requires an explicit project and never falls back to the root for an unregistered checkout", async () => {
    reset();
    await using screen = await render(<Draft goal="Test" />);
    const send = screen.getByRole("button", { name: "Start collaboration" });
    await expect.element(send).toBeDisabled();
    await screen.getByRole("combobox", { name: "Project" }).click();
    await page.getByRole("option", { name: /Example/ }).click();
    await expect.element(send).toBeEnabled();
    await screen.rerender(
      <Draft goal="Test" initialProjectId="project" workspaceRoot="/foreign" />,
    );
    await expect.element(send).toBeDisabled();
    await expect.element(screen.getByRole("alert")).toBeVisible();
    state.workflowsEnabled = false;
    await screen.rerender(<Draft goal="Test" initialProjectId="project" />);
    await expect.element(send).toBeDisabled();
    await expect.element(screen.getByRole("link", { name: "Labs" })).toBeVisible();
    expect(state.start).not.toHaveBeenCalled();
  });
});
