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
import { getTranslationsSnapshot, GTProvider } from "gt-react";
import { useState, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { __setClientSettingsForTests } from "../../hooks/useSettings";
import { initializeI18n } from "../../i18n/initializeI18n";
import { TEST_PRESETS } from "./weaveCanvas.logic";
import WeaveStartDialog, { WeaveChatComposer } from "./WeaveStartDialog";
import { clearWeaveCollaborationPrefs } from "./weaveCollaborationPrefs";

const environmentId = EnvironmentId.make("local");
const instanceId = ProviderInstanceId.make("codex");
const prior = { instanceId, model: "reasoner" };
const workerInstanceId = ProviderInstanceId.make("claudeAgent");
const dshInstanceId = ProviderInstanceId.make("dsh-local");
const gatewaySlug = JSON.stringify(["weave-gateway", "deepseek-pro"]);
const gateways = [
  { instanceId: ProviderInstanceId.make("gateway_north"), displayName: "Team gateway" },
  { instanceId: ProviderInstanceId.make("gateway_south"), displayName: "Team gateway" },
] as const;
const state = vi.hoisted(() => ({ start: vi.fn(), refresh: vi.fn(), workflowsEnabled: true }));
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
    {
      slug: "reasoner",
      name: "Planning model A",
      isCustom: false,
      capabilities: {
        optionDescriptors: [
          {
            id: "reasoningEffort",
            label: "Reasoning",
            type: "select",
            options: [
              { id: "low", label: "Low", isDefault: true },
              { id: "high", label: "High" },
            ],
          },
        ],
      },
    },
    { slug: "builder", name: "Builder default", isCustom: false, capabilities: null },
  ],
  slashCommands: [],
  skills: [],
};
const providers = Atom.make<ReadonlyArray<ServerProvider>>([
  codex,
  ...gateways.map((gateway) => ({
    ...codex,
    ...gateway,
    driver: ProviderDriverKind.make("acpRegistry"),
    models: [
      {
        slug: gatewaySlug,
        name: "DeepSeek Pro",
        capabilities: codex.models[0]!.capabilities,
        isCustom: false,
      },
    ],
  })),
  {
    ...codex,
    instanceId: dshInstanceId,
    driver: ProviderDriverKind.make("acpRegistry"),
    displayName: "DeepSeek Harness",
    models: [],
    workspaceSnapshots: [
      {
        cwd: "/project",
        checkedAt: codex.checkedAt,
        skills: [],
        slashCommands: [],
        models: [
          { slug: "deepseek-flash", name: "DeepSeek Flash", isCustom: false, capabilities: null },
          {
            slug: "relay/coder",
            name: "Relay coder",
            isCustom: false,
            capabilities: {
              optionDescriptors: [
                {
                  id: "llm.pi.depth",
                  label: "Thought level",
                  type: "select",
                  role: "reasoning",
                  options: [
                    { id: "dsh-balanced", label: "Balanced" },
                    { id: "dsh-deep", label: "Deep" },
                  ],
                },
              ],
            },
          },
        ],
      },
    ],
  },
  {
    ...codex,
    instanceId: workerInstanceId,
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude",
    models: [{ slug: "rapid", name: "Builder rapid", capabilities: null, isCustom: false }],
    workspaceSnapshots: [
      {
        cwd: "/project",
        checkedAt: codex.checkedAt,
        skills: [],
        slashCommands: [],
        models: [
          {
            slug: "gateway/team-builder",
            name: "Team builder",
            capabilities: null,
            isCustom: false,
          },
        ],
      },
    ],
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
    providerInstances: {
      ...DEFAULT_UNIFIED_SETTINGS.providerInstances,
      ...Object.fromEntries(
        gateways.map(({ instanceId: id, displayName }) => [
          id,
          {
            driver: "acpRegistry",
            displayName,
            enabled: true,
            config: {
              source: "local",
              commandPath: "dsh",
              gateway: {
                baseUrl: "https://example.com/v1",
                api: "openai-responses",
                models: [{ id: "deepseek-pro", reasoningLevels: ["low", "high"] }],
              },
            },
          },
        ]),
      ),
      [dshInstanceId]: {
        driver: "acpRegistry",
        displayName: "DeepSeek Harness",
        enabled: true,
        config: { source: "local", commandPath: "dsh" },
      },
    },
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
      refreshProviders: { ...actual.serverEnvironment.refreshProviders, run: state.refresh },
    },
  };
});
vi.mock(import("../../state/session"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironmentScope: (id, scope) => {
      const allowed = actual.useEnvironmentScope(id, scope);
      return scope === "providers:manage" || allowed;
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
  clearWeaveCollaborationPrefs(environmentId);
  state.workflowsEnabled = true;
  state.start.mockReset().mockReturnValue(Effect.succeed({ runId: "run-42" }));
  state.refresh.mockReset().mockReturnValue(Effect.succeed({ providers: [] }));
}

async function openProviderCard(name: string) {
  const card = page.getByRole("button", { name, exact: true });
  const rail = page.getByRole("toolbar", { name: "Provider cards" });
  const cards = Array.from(
    rail.element().querySelectorAll<HTMLButtonElement>("[data-model-picker-provider]"),
  );
  const target = cards.indexOf(card.element() as HTMLButtonElement);
  const center = cards.findIndex((item) => item.dataset.fanCentered === "true");
  const direction = Math.sign(target - center);
  for (let i = center; i !== target; i += direction) {
    await rail
      .getByRole("button", {
        name: direction > 0 ? "Next provider" : "Previous provider",
        exact: true,
      })
      .click();
    await expect
      .element(rail)
      .toHaveAttribute("data-fan-center", cards[i + direction]!.dataset.modelPickerProvider!);
  }
  await card.click();
}

describe("New chat collaboration", () => {
  it.each([390, 1100])(
    "fans cards outward and snaps a mouse drag without changing either role at %dpx",
    async (width) => {
      reset();
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 844);
      await using _viewport = {
        [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
      };
      await using screen = await render(
        <Draft initialProjectId="project" initialPlanner={prior} />,
      );
      const plan = screen.getByRole("button", { name: "Planning model", exact: true });
      const worker = screen.getByRole("button", { name: "Execution model", exact: true });
      await plan.click();
      const rail = page.getByRole("toolbar", { name: "Provider cards" });
      await expect.element(rail).toHaveAttribute("data-fan-center", instanceId);
      const original = rail.element().getAttribute("data-fan-center")!;
      const firstCard = rail
        .element()
        .querySelector<HTMLButtonElement>('[data-fan-centered="true"]')!;
      const cards = Array.from(
        rail.element().querySelectorAll<HTMLElement>("[data-model-picker-provider]"),
      );
      const turn = (card: HTMLElement) =>
        new DOMMatrixReadOnly(getComputedStyle(card).transform).m12;
      // Verify the rendered transforms. The top of each neighbouring card tilts away from the centre.
      await expect
        .poll(() => {
          const center = cards.findIndex((card) => card.dataset.fanCentered === "true");
          if (center <= 0 || center >= cards.length - 1) return false;
          return (
            turn(cards[center - 1]!) < -0.01 &&
            Math.abs(turn(cards[center]!)) < 0.01 &&
            turn(cards[center + 1]!) > 0.01
          );
        })
        .toBe(true);
      const start = firstCard.getBoundingClientRect();
      const frame = window.frameElement?.getBoundingClientRect();
      const middle = start.left + start.width / 2 + (frame?.left ?? 0);
      const y = start.top + start.height / 2 + (frame?.top ?? 0);
      const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", offset: number) =>
        cdp().send("Input.dispatchMouseEvent", {
          type,
          x: middle + offset,
          y,
          button: "left",
          buttons: type === "mouseReleased" ? 0 : 1,
          clickCount: 1,
        });
      await mouse("mousePressed", 0);
      const distance = Math.min(
        start.left + start.width / 2 - 8,
        Math.max(start.width * 0.85, 140),
      );
      for (const step of [0.15, 0.4, 0.7, 1]) await mouse("mouseMoved", -distance * step);
      await mouse("mouseReleased", -distance);
      await expect.element(rail).not.toHaveAttribute("data-fan-center", original);
      await expect.element(page.getByRole("option")).not.toBeInTheDocument();
      const dsh = page.getByRole("button", { name: "DeepSeek Harness", exact: true });
      (dsh.element() as HTMLButtonElement).focus();
      await userEvent.keyboard("{ArrowRight}");
      expect(document.activeElement).not.toBe(dsh.element());
      await userEvent.keyboard("{ArrowLeft}");
      await expect.element(dsh).toHaveFocus();
      await expect
        .element(page.getByRole("option", { name: /DeepSeek Flash/ }))
        .not.toBeInTheDocument();
      await userEvent.keyboard("{Enter}");
      await expect.element(page.getByRole("option", { name: /DeepSeek Flash/ })).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(plan).toHaveTextContent("Planning model A");
      await expect.element(worker).toHaveTextContent("Builder default");
    },
  );
  it("opens a side card's details when its exposed portrait is clicked", async () => {
    reset();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1000, 760);
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
    };
    await using screen = await render(
      <Draft
        initialProjectId="project"
        initialPlanner={{ instanceId: dshInstanceId, model: "relay/coder" }}
      />,
    );
    const plan = screen.getByRole("button", { name: "Planning model", exact: true });
    await plan.click();
    const rail = page.getByRole("toolbar", { name: "Provider cards" });
    await expect.element(rail).toHaveAttribute("data-fan-center", dshInstanceId);
    const buttons = Array.from(
      rail.element().querySelectorAll<HTMLButtonElement>("[data-model-picker-provider]"),
    );
    const current = buttons.findIndex((card) => card.dataset.modelPickerProvider === dshInstanceId);
    const neighbour = buttons[current - 1]!;
    const visiblePortrait = () => {
      const b = neighbour.getBoundingClientRect();
      const y = b.top + b.height * 0.45;
      let exposed: Array<{ x: number; y: number }> = [];
      for (let x = Math.max(b.left + 4, 0); x < b.right; x += 4) {
        if (document.elementFromPoint(x, y)?.closest("button") === neighbour) {
          exposed.push({ x, y });
        } else if (exposed.length >= 7) {
          break;
        } else {
          exposed = [];
        }
      }
      return exposed;
    };
    await expect.poll(() => visiblePortrait().length).toBeGreaterThanOrEqual(7);
    const exposed = visiblePortrait();
    const point = exposed[Math.floor(exposed.length / 2)]!;
    const frame = window.frameElement?.getBoundingClientRect();
    for (const type of ["mousePressed", "mouseReleased"] as const) {
      await cdp().send("Input.dispatchMouseEvent", {
        type,
        x: point.x + (frame?.left ?? 0),
        y: point.y + (frame?.top ?? 0),
        button: "left",
        buttons: type === "mousePressed" ? 1 : 0,
        clickCount: 1,
      });
    }
    await expect.element(page.getByRole("option").first()).toBeVisible();
    const pinned = page.getByRole("button", {
      name: neighbour.getAttribute("aria-label")!,
      exact: true,
    });
    await expect.element(pinned).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("{Escape}");
    await expect.element(plan.getByText("Relay coder", { exact: true })).toBeVisible();
  });
  it("routes the same model ID independently through two locked gateway cards", async () => {
    reset();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1200, 820);
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
    };
    await using screen = await render(
      <Draft initialProjectId="project" initialPlanner={prior} goal="Use both routes" />,
    );
    for (const [role, gateway, effort] of [
      ["Planning model", gateways[0], /^High\b/],
      ["Execution model", gateways[1], /^Low\b/],
    ] as const) {
      await screen.getByRole("button", { name: role, exact: true }).click();
      await page
        .getByRole("button", {
          name: `${gateway.displayName} · ${gateway.instanceId}`,
          exact: true,
        })
        .click();
      await page.getByRole("option", { name: /DeepSeek Pro/ }).click();
      await page.getByRole("radio", { name: effort }).click();
      await userEvent.keyboard("{Escape}");
    }
    await screen.getByRole("button", { name: "Start collaboration" }).click();
    await expect
      .poll(() => state.start.mock.calls[0]?.[1]?.input)
      .toMatchObject({
        planner: {
          instanceId: gateways[0].instanceId,
          model: gatewaySlug,
          options: [{ id: "reasoningEffort", value: "high" }],
        },
        worker: {
          instanceId: gateways[1].instanceId,
          model: gatewaySlug,
          options: [{ id: "reasoningEffort", value: "low" }],
        },
      });
  });
  it("opens the custom service editor from either role without changing the other role", async () => {
    reset();
    await using screen = await render(<Draft initialProjectId="project" initialPlanner={prior} />);
    for (const name of ["Planning model", "Execution model"]) {
      await screen.getByRole("button", { name, exact: true }).click();
      await page.getByRole("button", { name: "Add custom model service", exact: true }).click();
      await expect
        .element(page.getByRole("dialog", { name: "Add custom model service" }))
        .toBeVisible();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect
        .element(page.getByRole("dialog", { name: "Add custom model service" }))
        .not.toBeInTheDocument();
    }
    await expect
      .element(screen.getByRole("button", { name: "Planning model", exact: true }))
      .toHaveTextContent("Planning model A");
    await expect
      .element(screen.getByRole("button", { name: "Execution model", exact: true }))
      .toHaveTextContent("Builder default");
  });
  it("keeps both effort controls and the send button separate in a 320px composer", async () => {
    reset();
    await using screen = await render(
      <div style={{ width: 320 }}>
        <Draft initialProjectId="project" initialPlanner={prior} goal="Test" />
      </div>,
    );
    const send = screen.getByRole("button", { name: "Start collaboration" });
    await expect.element(send).toBeEnabled();
    const sendRect = send.element().getBoundingClientRect();
    for (const name of ["Planning model", "Execution model"]) {
      const group = screen.getByRole("group", { name, exact: true });
      const effort = group.getByRole("button", { name: "Reasoning effort" });
      await expect.element(effort).toBeVisible();
      const rect = effort.element().getBoundingClientRect();
      const bounds = group.element().getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(bounds.left - 1);
      expect(rect.right).toBeLessThanOrEqual(bounds.right + 1);
      expect(rect.bottom <= sendRect.top || rect.right <= sendRect.left).toBe(true);
    }
  });
  it("sends independent native Codex and ACP effort IDs for the two roles", async () => {
    reset();
    await using screen = await render(
      <Draft initialProjectId="project" initialPlanner={prior} goal="Implement the plan" />,
    );
    const plan = screen.getByRole("group", { name: "Planning model", exact: true });
    const worker = screen.getByRole("group", { name: "Execution model", exact: true });
    await plan.getByRole("button", { name: "Planning model. Show details", exact: true }).click();
    await page.getByRole("radio", { name: "High", exact: true }).click();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("radio", { name: "High", exact: true }))
      .not.toBeInTheDocument();
    await expect
      .element(plan.getByRole("button", { name: "Reasoning effort" }))
      .toHaveTextContent("Reasoning effort · High");
    await worker.getByRole("button", { name: "Execution model", exact: true }).click();
    await openProviderCard("DeepSeek Harness");
    await page.getByRole("option", { name: /Relay coder/ }).click();
    await page.getByRole("radio", { name: "Deep", exact: true }).click();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(worker.getByRole("button", { name: "Reasoning effort" }))
      .toHaveTextContent("Reasoning effort · Deep");
    await screen.getByRole("button", { name: "Start collaboration" }).click();
    await expect
      .poll(() => state.start.mock.calls[0]?.[1]?.input)
      .toMatchObject({
        planner: { ...prior, options: [{ id: "reasoningEffort", value: "high" }] },
        worker: {
          instanceId: dshInstanceId,
          model: "relay/coder",
          options: [{ id: "llm.pi.depth", value: "dsh-deep" }],
        },
      });
  });
  it("drops a previous model's effort and lets either role return to the harness default", async () => {
    reset();
    await using screen = await render(
      <Draft initialProjectId="project" initialPlanner={prior} goal="Review the change" />,
    );
    const plan = screen.getByRole("group", { name: "Planning model", exact: true });
    await plan.getByRole("button", { name: "Reasoning effort" }).click();
    await page.getByRole("radio", { name: "High", exact: true }).click();
    await page.getByRole("button", { name: "Reset to default" }).click();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(plan.getByRole("button", { name: "Reasoning effort" }))
      .toHaveTextContent("Reasoning effort · Provider default");
    await plan.getByRole("button", { name: "Planning model", exact: true }).click();
    await page.getByRole("button", { name: "Codex", exact: true }).click();
    await page.getByRole("radio", { name: "High", exact: true }).click();
    await page.getByRole("button", { name: "Browse provider cards", exact: true }).click();
    await openProviderCard("DeepSeek Harness");
    await page.getByRole("option", { name: /DeepSeek Flash/ }).click();
    await expect
      .element(page.getByText("This model does not report any reasoning levels."))
      .toBeVisible();
    await expect.element(page.getByText(/In DeepSeek Harness, open Settings/)).toBeVisible();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect
      .poll(() =>
        state.refresh.mock.calls.some(
          ([, request]) =>
            request?.input?.refreshModels &&
            request.input.instanceId === dshInstanceId &&
            request.input.cwd === "/project",
        ),
      )
      .toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect
      .element(plan.getByRole("button", { name: "Reasoning effort" }))
      .toHaveTextContent("Reasoning effort · Not reported");
    await screen.getByRole("button", { name: "Start collaboration" }).click();
    await expect
      .poll(() => state.start.mock.calls[0]?.[1]?.input.planner)
      .toEqual({ instanceId: dshInstanceId, model: "deepseek-flash" });
    expect(state.start.mock.calls[0]?.[1]?.input.worker).toEqual({ instanceId, model: "builder" });
  });
  it("offers the selected project's model catalog to both roles and sends its exact routing ID", async () => {
    reset();
    const started = vi.fn();
    await using screen = await render(
      <Draft
        initialProjectId="project"
        goal="Review project changes"
        initialPlanner={{ instanceId: workerInstanceId, model: "rapid" }}
        onStarted={started}
      />,
    );
    for (const label of ["Planning model", "Execution model"]) {
      await screen.getByRole("button", { name: label, exact: true }).click();
      if (label === "Planning model") {
        await openProviderCard("Claude");
      } else {
        await userEvent.fill(page.getByPlaceholder("Search models..."), "Team builder");
      }
      await expect
        .element(page.getByRole("option", { name: /Builder rapid/ }))
        .not.toBeInTheDocument();
      await page.getByRole("option", { name: /Team builder/ }).click();
      await userEvent.keyboard("{Escape}");
      await expect
        .element(screen.getByRole("button", { name: label, exact: true }))
        .toHaveTextContent("Team builder");
      await expect
        .element(page.getByRole("option", { name: /Team builder/ }))
        .not.toBeInTheDocument();
    }
    await screen.getByRole("button", { name: "Start collaboration" }).click();
    await expect.poll(() => started.mock.calls.length).toBe(1);
    const selected = { instanceId: workerInstanceId, model: "gateway/team-builder" };
    expect(state.start.mock.calls[0]?.[1]?.input).toMatchObject({
      project: "/project",
      planner: selected,
      worker: selected,
    });
  });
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
    await openProviderCard("Claude");
    await page.getByRole("option", { name: /Builder rapid/ }).click();
    await userEvent.keyboard("{Escape}");
    await screen.getByRole("button", { name: "Collaboration settings" }).click();
    await expect.element(page.getByText("/checkout", { exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Verification command" }).click();
    await page.getByRole("option", { name: TEST_PRESETS["npm-test"], exact: true }).click();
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
        agentBackend: "acpx",
        planner: prior,
        worker: { instanceId: workerInstanceId, model: "rapid" },
        testPreset: "npm-test",
        maxRounds: 2,
        idempotencyKey: expect.any(String),
      },
    });
  });
  it.each(["chat", "dialog"] as const)(
    "runs both roles in goal mode from the %s",
    async (entry) => {
      reset();
      const started = vi.fn();
      await using _screen = await render(
        entry === "chat" ? (
          <Draft initialProjectId="project" onStarted={started} />
        ) : (
          <WeaveStartDialog environmentId={environmentId} onStarted={started} onClose={() => {}} />
        ),
      );
      const toggle = page.getByRole("switch", { name: "Goal mode" });
      const rounds = page.getByRole("spinbutton", { name: "Round limit" });
      const send = page.getByRole("button", { name: "Start collaboration" });
      await expect.element(toggle).not.toBeChecked();
      await page
        .getByRole("textbox", { name: "Goal", exact: true })
        .fill("Implement the requirements");
      if (entry === "chat")
        await page.getByRole("button", { name: "Collaboration settings" }).click();
      await page.getByRole("combobox", { name: "Agent backend" }).click();
      await page.getByRole("option", { name: "T3 Code", exact: true }).click();
      await rounds.fill("0");
      if (entry === "chat") await userEvent.keyboard("{Escape}");
      await expect.element(send).toBeDisabled();
      await toggle.click();
      await expect.element(send).toBeEnabled();
      if (entry === "chat")
        await page.getByRole("button", { name: "Collaboration settings" }).click();
      await expect.element(rounds).not.toBeInTheDocument();
      if (entry === "chat") await userEvent.keyboard("{Escape}");
      await send.click();
      await expect.poll(() => started.mock.calls).toEqual([["run-42"]]);
      const input = state.start.mock.calls[0]?.[1].input;
      expect(input).toMatchObject({
        goalMode: true,
        agentBackend: "native",
        goal: "Implement the requirements",
        planner: { instanceId, model: "builder" },
        worker: { instanceId, model: "builder" },
        testPreset: "auto",
      });
      expect(input).not.toHaveProperty("maxRounds");
    },
  );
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
    expect(state.start.mock.calls[0]?.[1].input).toMatchObject({ maxRounds: 6 });
    expect(state.start.mock.calls[0]?.[1].input).not.toHaveProperty("goalMode");
  });
  it("shows the goal mode switch and its stop guidance in Chinese", async () => {
    reset();
    using _restoreLocale = { [Symbol.dispose]: () => initializeI18n(() => {}) };
    initializeI18n(() => {});
    const translations = await getTranslationsSnapshot("zh");
    await using screen = await render(
      <GTProvider locale="zh" translations={translations}>
        <Draft initialProjectId="project" />
      </GTProvider>,
    );
    await screen.getByRole("switch", { name: "目标模式" }).click();
    await expect.element(screen.getByText(/你可以随时停止协作/)).toBeVisible();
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
