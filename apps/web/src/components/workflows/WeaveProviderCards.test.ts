import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { roleCardArt } from "./WeaveProviderCards";

describe("role card artwork", () => {
  const gateway = {
    source: "local",
    commandPath: "dsh",
    gateway: {
      api: "openai-responses",
      baseUrl: "http://localhost/v1",
      models: [{ id: "test" }],
    },
  };
  const cases: Array<{
    name: string;
    driver?: string;
    agent?: string;
    config?: unknown;
    displayName?: string;
    art: string;
  }> = [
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
    ...(
      [
        ["ds", "dsh"],
        ["DSH", "dsh"],
        ["DeepSeek Harness", "dsh"],
        ["Claude", "claude"],
        ["Codex", "codex"],
        ["Gemini", "antigravity"],
        ["Antigravity", "antigravity"],
        ["Team relay", "custom"],
      ] as const
    ).map(([displayName, art]) => ({
      name: `custom gateway named ${displayName}`,
      displayName,
      config: gateway,
      art,
    })),
    { name: "unrecognized registry agent named DeepSeek Harness", agent: "other", art: "custom" },
  ];

  it.each(cases)(
    "uses the correct portrait for $name",
    ({ driver, agent, config, art, displayName }) => {
      const [entry] = deriveProviderInstanceEntries([
        {
          instanceId: ProviderInstanceId.make("test-provider"),
          driver: ProviderDriverKind.make(driver ?? "acpRegistry"),
          displayName: displayName ?? "DeepSeek Harness",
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
    },
  );
});
