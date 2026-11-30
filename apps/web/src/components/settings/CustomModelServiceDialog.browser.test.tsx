import { EnvironmentId, ProviderInstanceId, type ProviderInstanceConfig } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { serverEnvironment } from "../../state/server";
import { CustomModelServiceDialog } from "./CustomModelServiceDialog";
import { gatewayDriver } from "./customModelService";

const state = vi.hoisted(() => ({
  instances: {} as Record<string, ProviderInstanceConfig>,
  save: vi.fn(),
  fetch: vi.fn(),
  refresh: vi.fn(),
  done: vi.fn(),
  close: vi.fn(),
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => ({ providerInstances: state.instances })) as never,
  usePersistEnvironmentProviderInstanceMutation: () => state.save,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));
vi.mock(import("../../state/managedPolicy"), async (original) => ({
  ...(await original()),
  useManagedPolicy: () => undefined,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (command) =>
    command.label === serverEnvironment.listWeaveGatewayModels.label ? state.fetch : state.refresh,
}));

const environmentId = EnvironmentId.make("remote-device");
const previous = ProviderInstanceId.make("gateway_local");
const savedKey = { name: "WEAVE_GATEWAY_API_KEY", value: "", valueRedacted: true, sensitive: true };
const other = { name: "APP_LANGUAGE", value: "zh", sensitive: false };
const existing = {
  driver: gatewayDriver,
  enabled: true,
  displayName: "Local",
  config: {
    source: "local",
    commandPath: "dsh",
    commandArgs: ["--profile", "acp"],
    gateway: {
      baseUrl: "https://old.test/v1/",
      api: "openai-completions",
      models: [{ id: "manual" }],
    },
  },
  environment: [other, savedKey],
} satisfies ProviderInstanceConfig;
const dialog = (instanceId?: ProviderInstanceId) => (
  <CustomModelServiceDialog
    environmentId={environmentId}
    {...(instanceId && { instanceId })}
    onSaved={state.done}
    onClose={state.close}
  />
);
const button = (name: string) => page.getByRole("button", { name, exact: true });

function setup() {
  vi.clearAllMocks();
  state.instances = { [previous]: existing };
  state.fetch.mockResolvedValue({
    _tag: "Success",
    value: { models: ["manual", "remote-model", "unused"] },
  });
  state.save.mockResolvedValue({ _tag: "Success" });
  state.refresh.mockResolvedValue({ _tag: "Success" });
}

describe("custom model service", () => {
  it("combines manual and selected catalog models in a new independent provider", async () => {
    setup();
    await using _screen = await render(dialog());
    await page.getByLabelText("Service name").fill("Local");
    await page.getByLabelText("Base URL").fill("https://local.test/v1/");
    await page.getByLabelText("API key", { exact: true }).fill("test-value");
    await page.getByRole("combobox", { name: "API protocol" }).click();
    await page.getByRole("option", { name: "OpenAI Responses" }).click();
    await page.getByLabelText("Model ID").fill("manual");
    await page.getByLabelText("Display name").fill("Custom manual");
    await button("High").click();
    await button("Fetch models").click();
    expect(state.fetch).toHaveBeenCalledWith({
      environmentId,
      input: { baseUrl: "https://local.test/v1", apiKey: "test-value" },
    });
    await page.getByRole("combobox", { name: "Discovered models" }).click();
    await page.getByRole("option", { name: "remote-model" }).click();
    await button("Save").click();
    expect(state.save).toHaveBeenCalledWith({
      operation: "create",
      instanceId: "gateway_local_2",
      instance: {
        ...existing,
        config: {
          ...existing.config,
          gateway: {
            baseUrl: "https://local.test/v1",
            api: "openai-responses",
            models: [
              { id: "manual", name: "Custom manual", reasoningLevels: ["high"] },
              { id: "remote-model" },
            ],
          },
        },
        environment: [{ name: "WEAVE_GATEWAY_API_KEY", sensitive: true, value: "test-value" }],
      },
    });
    expect(state.done).toHaveBeenCalledWith("gateway_local_2", '["weave-gateway","manual"]');
    expect(state.refresh).toHaveBeenCalledWith({
      environmentId,
      input: {
        instanceId: "gateway_local_2",
        fresh: true,
        reloadSecrets: true,
        refreshModels: true,
      },
    });
  });

  it("reuses a saved secret on the original endpoint and requires a choice before changing hosts", async () => {
    setup();
    await using _screen = await render(dialog(previous));
    await expect.element(page.getByLabelText("API key", { exact: true })).toHaveValue("");
    await button("Fetch models").click();
    expect(state.fetch).toHaveBeenCalledWith({
      environmentId,
      input: { baseUrl: "https://old.test/v1", instanceId: previous },
    });
    await page.getByLabelText("Base URL").fill("http://localhost:6543/v1");
    await expect.element(button("Fetch models")).toBeDisabled();
    await expect.element(button("Save")).toBeDisabled();
    await page.getByRole("checkbox", { name: "Use without an API key" }).click();
    await button("Fetch models").click();
    expect(state.fetch).toHaveBeenLastCalledWith({
      environmentId,
      input: { baseUrl: "http://localhost:6543/v1" },
    });
    await button("Save").click();
    expect(state.save).toHaveBeenCalledWith({
      operation: "upsert",
      instanceId: previous,
      instance: {
        ...existing,
        config: {
          ...existing.config,
          gateway: { ...existing.config.gateway, baseUrl: "http://localhost:6543/v1" },
        },
        environment: [other],
      },
    });
  });
});
