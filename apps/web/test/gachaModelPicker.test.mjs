import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";

import {
  GACHA_ARCHETYPES,
  GACHA_ARCHETYPE_TAGS,
  GACHA_RARITIES,
  GACHA_RARITY_STARS,
  GACHA_SHOWCASE_DECK_SIZE,
  buildGachaCard,
  buildGachaCatalog,
  buildGachaPoolGroups,
  buildGachaShowcaseDeck,
  classifyGachaModel,
  filterGachaCards,
  gachaModelKey,
  gachaPoolInstanceId,
  gachaProviderPoolId,
  rollGachaModel,
} from "../src/components/chat/gachaModelCatalog.logic.ts";

function model(overrides = {}) {
  return {
    slug: "mystery-model",
    name: "Mystery Model",
    driverKind: "opencode",
    instanceId: "opencode-main",
    providerName: "OpenCode Main",
    ...overrides,
  };
}

const CATALOG_CANDIDATES = [
  model({
    slug: "claude-opus-4-5",
    name: "Claude Opus 4.5",
    driverKind: "claudeAgent",
    instanceId: "claude-main",
    providerName: "Claude Main",
    isDefault: true,
    isFavorite: true,
  }),
  model({
    slug: "claude-haiku-4-5",
    name: "Claude Haiku 4.5",
    driverKind: "claudeAgent",
    instanceId: "claude-main",
    providerName: "Claude Main",
  }),
  model({
    slug: "gpt-5-1-codex",
    name: "GPT-5.1 Codex",
    driverKind: "codex",
    instanceId: "codex-main",
    providerName: "Codex Main",
    isFavorite: true,
  }),
  model({
    slug: "gemini-3-flash",
    name: "Gemini 3 Flash",
    driverKind: "antigravity",
    instanceId: "antigravity-main",
    providerName: "Antigravity Main",
  }),
  model({
    slug: "old-classic",
    name: "Old Classic",
    driverKind: "claudeAgent",
    instanceId: "claude-main",
    providerName: "Claude Main",
    isLegacy: true,
  }),
  model({
    slug: "unavailable-one",
    name: "Unavailable One",
    driverKind: "codex",
    instanceId: "codex-main",
    providerName: "Codex Main",
    isUnavailable: true,
  }),
  model({
    slug: "disabled-one",
    name: "Disabled One",
    driverKind: "antigravity",
    instanceId: "antigravity-main",
    providerName: "Antigravity Main",
    isDisabled: true,
  }),
  model({
    slug: "locked-one",
    name: "Locked One",
    driverKind: "claudeAgent",
    instanceId: "claude-main",
    providerName: "Claude Main",
    isLocked: true,
  }),
];

const CATALOG = buildGachaCatalog(CATALOG_CANDIDATES);

const ROLL_CANDIDATES = [
  model({ slug: "alpha", name: "Alpha", instanceId: "a", providerName: "A" }),
  model({ slug: "beta", name: "Beta", instanceId: "b", providerName: "B" }),
  model({ slug: "gamma", name: "Gamma", instanceId: "c", providerName: "C" }),
];

function slugs(cards) {
  return cards.map((card) => card.slug);
}

NodeTest.describe("gacha model rarity classification", () => {
  NodeTest.it(
    "ranks Claude models strictly by capability strength: Fable > Opus > Sonnet > Haiku",
    () => {
      const fable = classifyGachaModel(
        model({
          slug: "claude-fable-1",
          name: "Claude Fable",
          driverKind: "claudeAgent",
          badge: "new",
        }),
      );
      const opus = classifyGachaModel(
        model({
          slug: "claude-opus-5-5",
          name: "Claude Opus 5.5",
          driverKind: "claudeAgent",
          isDefault: true,
        }),
      );
      const sonnet = classifyGachaModel(
        model({
          slug: "claude-sonnet-4-6-thinking",
          name: "Claude Sonnet 4.6 (Thinking)",
          driverKind: "claudeAgent",
          badge: "new",
        }),
      );
      const haiku = classifyGachaModel(
        model({
          slug: "claude-haiku-4-5",
          name: "Claude Haiku 4.5",
          driverKind: "claudeAgent",
          isDefault: true,
        }),
      );

      NodeAssert.deepEqual(
        { rarity: fable.rarity, stars: fable.stars, isUp: fable.isUp },
        { rarity: "SP", stars: 6, isUp: true },
      );
      NodeAssert.deepEqual(
        {
          rarity: opus.rarity,
          stars: opus.stars,
          archetypeTag: opus.archetypeTag,
          isUp: opus.isUp,
        },
        { rarity: "SSR", stars: 5, archetypeTag: "旗舰推理", isUp: true },
      );
      NodeAssert.deepEqual(
        { rarity: sonnet.rarity, stars: sonnet.stars, isUp: sonnet.isUp },
        { rarity: "SR", stars: 4, isUp: false },
      );
      NodeAssert.deepEqual(
        {
          rarity: haiku.rarity,
          stars: haiku.stars,
          archetypeTag: haiku.archetypeTag,
          isUp: haiku.isUp,
        },
        { rarity: "R", stars: 3, archetypeTag: "高速执行", isUp: false },
      );
    },
  );

  NodeTest.it("ranks apex, flagship, specialist, and lightweight models across providers", () => {
    const codexMax = classifyGachaModel(
      model({ slug: "gpt-5-3-codex-max", name: "GPT-5.3 Codex Max", driverKind: "codex" }),
    );
    const codex = classifyGachaModel(
      model({ slug: "gpt-5-1-codex", name: "GPT-5.1 Codex", driverKind: "codex" }),
    );
    const flash = classifyGachaModel(
      model({ slug: "gemini-3-flash", name: "Gemini 3 Flash", driverKind: "antigravity" }),
    );
    const flashLite = classifyGachaModel(
      model({
        slug: "gemini-2-5-flash-lite",
        name: "Gemini 2.5 Flash Lite",
        driverKind: "antigravity",
      }),
    );
    const geminiNextGen = classifyGachaModel(
      model({
        slug: "gemini-4-neon",
        name: "Gemini 4 Neon",
        driverKind: "antigravity",
        isDefault: true,
      }),
    );
    const orchestrator = classifyGachaModel(
      model({
        slug: "gemini-pro-orchestrator-neon",
        name: "Orchestrator (Neon)",
        driverKind: "antigravity",
      }),
    );

    NodeAssert.equal(codexMax.rarity, "SP");
    NodeAssert.deepEqual(
      { rarity: codex.rarity, stars: codex.stars, tag: codex.archetypeTag },
      { rarity: "SSR", stars: 5, tag: "代码专精" },
    );
    NodeAssert.deepEqual(
      { rarity: flash.rarity, stars: flash.stars, tag: flash.archetypeTag },
      { rarity: "SR", stars: 4, tag: "高速执行" },
    );
    NodeAssert.equal(flashLite.rarity, "R");
    NodeAssert.deepEqual(
      { rarity: geminiNextGen.rarity, stars: geminiNextGen.stars, isUp: geminiNextGen.isUp },
      { rarity: "SSR", stars: 5, isUp: true },
    );
    NodeAssert.equal(orchestrator.rarity, "SR");
  });

  NodeTest.it("ranks legacy and custom models as 3-star R without featuring them", () => {
    const legacy = classifyGachaModel(
      model({ slug: "old-classic", isLegacy: true, isDefault: true }),
    );
    const custom = classifyGachaModel(
      model({ slug: "my-custom-model", isCustom: true, badge: "new" }),
    );
    const plain = classifyGachaModel(model());

    NodeAssert.deepEqual(
      { rarity: legacy.rarity, stars: legacy.stars, tag: legacy.archetypeTag },
      { rarity: "R", stars: 3, tag: "经典" },
    );
    NodeAssert.deepEqual(
      { rarity: custom.rarity, stars: custom.stars, tag: custom.archetypeTag },
      { rarity: "R", stars: 3, tag: "自定义" },
    );
    NodeAssert.equal(legacy.isUp, false);
    NodeAssert.equal(custom.isUp, false);
    NodeAssert.equal(plain.rarity, "R");
    NodeAssert.equal(plain.archetype, "classic");
  });

  NodeTest.it("is deterministic for the same candidate", () => {
    NodeAssert.deepEqual(classifyGachaModel(model()), classifyGachaModel(model()));
  });

  NodeTest.it("exposes matching star and tag tables for every tier", () => {
    NodeAssert.deepEqual(GACHA_RARITIES, ["SP", "SSR", "SR", "R"]);
    NodeAssert.deepEqual(GACHA_ARCHETYPES, [
      "flagship-reasoning",
      "code-specialist",
      "speed-runner",
      "classic",
      "custom",
    ]);
    NodeAssert.equal(GACHA_SHOWCASE_DECK_SIZE, 8);
    NodeAssert.deepEqual(GACHA_RARITY_STARS, { SP: 6, SSR: 5, SR: 4, R: 3 });
    NodeAssert.deepEqual(GACHA_ARCHETYPE_TAGS, {
      "flagship-reasoning": "旗舰推理",
      "code-specialist": "代码专精",
      "speed-runner": "高速执行",
      classic: "经典",
      custom: "自定义",
    });
  });
  NodeTest.it("builds display cards with pickability flags", () => {
    const card = buildGachaCard(
      model({
        slug: "locked-model",
        instanceId: "claude-main",
        providerName: undefined,
        isLocked: true,
        isUnavailable: true,
      }),
    );

    NodeAssert.equal(card.key, gachaModelKey("claude-main", "locked-model"));
    NodeAssert.equal(card.instanceName, "claude-main");
    NodeAssert.equal(card.isPickable, false);
    NodeAssert.equal(card.isLocked, true);
    NodeAssert.equal(card.isUnavailable, true);
    NodeAssert.equal(card.isDisabled, false);
  });
});

NodeTest.describe("gacha model pools and filtering", () => {
  NodeTest.it("round-trips provider pool ids and ignores display-only pools", () => {
    NodeAssert.equal(gachaPoolInstanceId(gachaProviderPoolId("claude-main")), "claude-main");
    NodeAssert.equal(gachaPoolInstanceId("all"), null);
    NodeAssert.equal(gachaPoolInstanceId("favorites"), null);
  });
  NodeTest.it("groups all models, favorites, and every provider instance", () => {
    const groups = buildGachaPoolGroups(CATALOG);

    NodeAssert.deepEqual(
      groups.map((group) => ({
        id: group.id,
        kind: group.kind,
        name: group.name,
        count: group.count,
        pickableCount: group.pickableCount,
      })),
      [
        { id: "all", kind: "all", name: "全部", count: 8, pickableCount: 5 },
        { id: "favorites", kind: "favorites", name: "收藏", count: 2, pickableCount: 2 },
        {
          id: gachaProviderPoolId("claude-main"),
          kind: "provider",
          name: "Claude Main",
          count: 4,
          pickableCount: 3,
        },
        {
          id: gachaProviderPoolId("codex-main"),
          kind: "provider",
          name: "Codex Main",
          count: 2,
          pickableCount: 1,
        },
        {
          id: gachaProviderPoolId("antigravity-main"),
          kind: "provider",
          name: "Antigravity Main",
          count: 2,
          pickableCount: 1,
        },
      ],
    );
  });

  NodeTest.it("filters by favorites, provider instance, rarity, and search", () => {
    NodeAssert.deepEqual(slugs(filterGachaCards(CATALOG, { pool: "favorites" })), [
      "claude-opus-4-5",
      "gpt-5-1-codex",
    ]);
    NodeAssert.deepEqual(slugs(filterGachaCards(CATALOG, { pool: "provider:codex-main" })), [
      "gpt-5-1-codex",
    ]);
    NodeAssert.deepEqual(slugs(filterGachaCards(CATALOG, { rarity: "SSR" })), [
      "claude-opus-4-5",
      "gpt-5-1-codex",
    ]);
    NodeAssert.deepEqual(slugs(filterGachaCards(CATALOG, { rarity: "R" })), [
      "claude-haiku-4-5",
      "old-classic",
    ]);
    NodeAssert.deepEqual(slugs(filterGachaCards(CATALOG, { search: "HAIKU" })), [
      "claude-haiku-4-5",
    ]);
    NodeAssert.deepEqual(slugs(filterGachaCards(CATALOG, { search: "旗舰" })), ["claude-opus-4-5"]);
    NodeAssert.deepEqual(filterGachaCards(CATALOG, { search: "no-such-model" }), []);
  });

  NodeTest.it("excludes locked, unavailable, and disabled models from every filtered pool", () => {
    const filtered = filterGachaCards(CATALOG);
    const excludedSlugs = ["locked-one", "unavailable-one", "disabled-one"];

    NodeAssert.equal(filtered.length, 5);
    for (const slug of excludedSlugs) {
      NodeAssert.ok(!filtered.some((card) => card.slug === slug));
    }
  });

  NodeTest.it("keeps only the locked provider driver when one is supplied", () => {
    NodeAssert.deepEqual(slugs(filterGachaCards(CATALOG, { lockedProvider: "codex" })), [
      "gpt-5-1-codex",
    ]);
    NodeAssert.deepEqual(slugs(filterGachaCards(CATALOG, { lockedProvider: "claudeAgent" })), [
      "claude-opus-4-5",
      "claude-haiku-4-5",
      "old-classic",
    ]);
  });

  NodeTest.it("deduplicates models that share an instance and slug", () => {
    const duplicated = buildGachaCatalog([
      ...ROLL_CANDIDATES,
      model({ slug: "alpha", name: "Alpha Again", instanceId: "a", providerName: "A" }),
    ]);

    NodeAssert.equal(duplicated.length, 3);
    NodeAssert.equal(duplicated[0]?.name, "Alpha");
    NodeAssert.equal(duplicated[0]?.key, gachaModelKey("a", "alpha"));
  });
});

NodeTest.describe("gacha single pull", () => {
  NodeTest.it("picks only from available models with an injectable random source", () => {
    const guarded = [
      ...ROLL_CANDIDATES,
      model({ slug: "locked", name: "Locked", instanceId: "locked", isLocked: true }),
      model({
        slug: "unavailable",
        name: "Unavailable",
        instanceId: "unavailable",
        isUnavailable: true,
      }),
      model({ slug: "disabled", name: "Disabled", instanceId: "disabled", isDisabled: true }),
    ];

    NodeAssert.equal(rollGachaModel(guarded, { rng: () => 0 })?.slug, "alpha");
    NodeAssert.equal(rollGachaModel(guarded, { rng: () => 0.5 })?.slug, "beta");
    NodeAssert.equal(rollGachaModel(guarded, { rng: () => 1 })?.slug, "gamma");
  });

  NodeTest.it("supports repeated single pulls with different random values", () => {
    const draws = [0.1, 0.6, 0.9].map((value) =>
      rollGachaModel(ROLL_CANDIDATES, { rng: () => value }),
    );

    NodeAssert.deepEqual(
      draws.map((card) => card?.slug),
      ["alpha", "beta", "gamma"],
    );
  });

  NodeTest.it("avoids the current model with excludeKey", () => {
    const current = rollGachaModel(ROLL_CANDIDATES, { rng: () => 0 });
    NodeAssert.ok(current);
    const next = rollGachaModel(ROLL_CANDIDATES, {
      rng: () => 0,
      excludeKey: current.key,
    });

    NodeAssert.equal(next?.slug, "beta");
    NodeAssert.equal(
      rollGachaModel([ROLL_CANDIDATES[0]], {
        rng: () => 0,
        excludeKey: current.key,
      }),
      null,
    );
  });

  NodeTest.it("returns null for empty or fully excluded pools", () => {
    NodeAssert.equal(rollGachaModel([]), null);
    NodeAssert.equal(
      rollGachaModel(
        [
          model({ slug: "locked", instanceId: "locked", isLocked: true }),
          model({ slug: "unavailable", instanceId: "unavailable", isUnavailable: true }),
        ],
        { rng: () => 0 },
      ),
      null,
    );
    NodeAssert.equal(rollGachaModel(ROLL_CANDIDATES, { pool: "favorites", rng: () => 0 }), null);
  });
});

NodeTest.describe("gacha showcase deck", () => {
  NodeTest.it("leads with featured models and keeps only pickable cards", () => {
    const deck = buildGachaShowcaseDeck(CATALOG_CANDIDATES, { limit: 3 });

    NodeAssert.deepEqual(slugs(deck), ["claude-opus-4-5", "gpt-5-1-codex", "gemini-3-flash"]);
    NodeAssert.ok(deck.every((card) => card.isPickable));
  });

  NodeTest.it("respects the limit, pool, and locked provider", () => {
    NodeAssert.deepEqual(
      slugs(buildGachaShowcaseDeck(CATALOG_CANDIDATES, { limit: 2, pool: "favorites" })),
      ["claude-opus-4-5", "gpt-5-1-codex"],
    );
    NodeAssert.deepEqual(
      slugs(
        buildGachaShowcaseDeck(CATALOG_CANDIDATES, {
          limit: 2,
          lockedProvider: "claudeAgent",
        }),
      ),
      ["claude-opus-4-5", "claude-haiku-4-5"],
    );
    NodeAssert.deepEqual(buildGachaShowcaseDeck(CATALOG_CANDIDATES, { limit: 0 }), []);
  });

  NodeTest.it("returns an empty deck for an empty catalog and is repeatable", () => {
    NodeAssert.deepEqual(buildGachaShowcaseDeck([]), []);
    NodeAssert.deepEqual(
      buildGachaShowcaseDeck(CATALOG_CANDIDATES),
      buildGachaShowcaseDeck(CATALOG_CANDIDATES),
    );
  });
});
