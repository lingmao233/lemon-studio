import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { roleCardArt } from "./WeaveProviderCards";

describe("role card artwork", () => {
  const cases = [
    { name: "native Antigravity", driver: "antigravity", art: "antigravity" },
    { name: "registry Antigravity", agent: "antigravity-acp", art: "antigravity" },
    { name: "registry Claude", agent: "claude-acp", art: "claude" },
    { name: "registry Codex", agent: "codex-acp", art: "codex" },
    {
      name: "local Antigravity CLI",
      config: { source: "local", commandPath: '"C:\\Program Files\\Antigravity\\agy.exe"' },
      art: "antigravity",
    },
    {
      name: "local DSH CLI",
      config: { source: "local", commandPath: "dsh.cmd" },
      art: "dsh",
    },
    {
      name: "custom gateway named DeepSeek Harness using DSH",
      config: {
        source: "local",
        commandPath: "dsh",
        gateway: {
          api: "openai-responses",
          baseUrl: "http://localhost/v1",
          models: [{ id: "test" }],
        },
      },
      art: "custom",
    },
    { name: "unrecognized registry agent named DeepSeek Harness", agent: "other", art: "custom" },
  ] satisfies Array<{
    name: string;
    driver?: string;
    agent?: string;
    config?: unknown;
    art: string;
  }>;

  it.each(cases)("uses the correct portrait for $name", ({ driver, agent, config, art }) => {
    const [entry] = deriveProviderInstanceEntries([
      {
        instanceId: ProviderInstanceId.make("test-provider"),
        driver: ProviderDriverKind.make(driver ?? "acpRegistry"),
        displayName: "DeepSeek Harness",
        enabled: true,
        installed: true,
        version: null,
        status: "ready",
        auth: { status: "authenticated" },
        checkedAt: "2026-01-01T00:00:00Z",
        models: [],
        slashCommands: [],
        skills: [],
      },
    ]);
    expect(roleCardArt({ ...entry!, acpRegistryAgentId: agent }, config)).toBe(art);
  });
});
