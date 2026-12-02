export const GACHA_RARITIES = ["SP", "SSR", "SR", "R"] as const;
export type GachaRarity = (typeof GACHA_RARITIES)[number];
export type GachaRarityFilter = GachaRarity | "all";

export type GachaStars = 3 | 4 | 5 | 6;

export const GACHA_RARITY_STARS: Record<GachaRarity, GachaStars> = {
  SP: 6,
  SSR: 5,
  SR: 4,
  R: 3,
};

export const GACHA_RARITY_WEIGHT: Record<GachaRarity, number> = {
  SP: 4,
  SSR: 3,
  SR: 2,
  R: 1,
};

export const GACHA_ARCHETYPES = [
  "flagship-reasoning",
  "code-specialist",
  "speed-runner",
  "classic",
  "custom",
] as const;
export type GachaArchetype = (typeof GACHA_ARCHETYPES)[number];

export const GACHA_ARCHETYPE_TAGS: Record<GachaArchetype, string> = {
  "flagship-reasoning": "旗舰推理",
  "code-specialist": "代码专精",
  "speed-runner": "高速执行",
  classic: "经典",
  custom: "自定义",
};

export interface GachaModelCandidate {
  readonly slug: string;
  readonly name: string;
  readonly driverKind: string;
  readonly instanceId?: string | undefined;
  readonly providerName?: string | undefined;
  readonly badge?: string | undefined;
  readonly isDefault?: boolean | undefined;
  readonly isLegacy?: boolean | undefined;
  readonly isCustom?: boolean | undefined;
  readonly isUnavailable?: boolean | undefined;
  readonly isFavorite?: boolean | undefined;
  readonly isLocked?: boolean | undefined;
  readonly isDisabled?: boolean | undefined;
}

export interface GachaModelClassification {
  readonly rarity: GachaRarity;
  readonly stars: GachaStars;
  readonly archetype: GachaArchetype;
  readonly archetypeTag: string;
  readonly isUp: boolean;
}

export interface GachaModelCard extends GachaModelClassification {
  readonly key: string;
  readonly instanceId: string;
  readonly instanceName: string;
  readonly slug: string;
  readonly name: string;
  readonly driverKind: string;
  readonly isDefault: boolean;
  readonly isNew: boolean;
  readonly isFavorite: boolean;
  readonly isLocked: boolean;
  readonly isUnavailable: boolean;
  readonly isDisabled: boolean;
  readonly isPickable: boolean;
}

export type GachaPoolSelection = "all" | "favorites" | `provider:${string}`;
export type GachaPoolKind = "all" | "favorites" | "provider";

export interface GachaPoolGroup {
  readonly id: GachaPoolSelection;
  readonly kind: GachaPoolKind;
  readonly instanceId?: string | undefined;
  readonly name: string;
  readonly count: number;
  readonly pickableCount: number;
}

export interface GachaCatalogQuery {
  readonly pool?: GachaPoolSelection | undefined;
  readonly rarity?: GachaRarityFilter | undefined;
  readonly search?: string | undefined;
  /** The provider driver the active thread is locked to; cards from other drivers are filtered out. */
  readonly lockedProvider?: string | null | undefined;
}

export interface GachaRollOptions extends GachaCatalogQuery {
  readonly rng?: (() => number) | undefined;
  readonly excludeKey?: string | null | undefined;
}

export interface GachaShowcaseDeckOptions extends GachaCatalogQuery {
  readonly limit?: number | undefined;
}

export const GACHA_SHOWCASE_DECK_SIZE = 8;

const SPEED_TOKENS: ReadonlySet<string> = new Set([
  "mini",
  "flash",
  "haiku",
  "fast",
  "turbo",
  "spark",
  "lite",
  "instant",
  "nano",
]);

const CODE_TOKENS: ReadonlySet<string> = new Set(["code", "coder", "codex", "composer", "swe"]);
const CODE_DRIVER_KINDS: ReadonlySet<string> = new Set(["codex", "cursor", "kiro"]);

const APEX_TOKENS: ReadonlySet<string> = new Set([
  "fable",
  "mythos",
  "oracle",
  "ultra",
  "apex",
  "heavy",
  "speciale",
  "deepthink",
  "frontier",
]);

const FLAGSHIP_TOKENS: ReadonlySet<string> = new Set([
  "opus",
  "pro",
  "max",
  "reasoning",
  "reasoner",
  "thinking",
  "think",
  "o1",
  "o3",
  "o4",
  "r1",
]);

const BALANCED_TOKENS: ReadonlySet<string> = new Set([
  "sonnet",
  "flash",
  "codex",
  "coder",
  "code",
  "composer",
  "swe",
  "chat",
  "plus",
  "medium",
  "balanced",
  "standard",
  "turbo",
  "spark",
  "fast",
]);

const LIGHTWEIGHT_TOKENS: ReadonlySet<string> = new Set([
  "haiku",
  "nano",
  "lite",
  "tiny",
  "small",
  "micro",
  "instant",
]);

const APEX_PATTERN =
  /\b(?:pro[\s._-]*max|codex[\s._-]*max|deep[\s._-]*think|o[134][\s._-]*pro|gpt[\s._-]*5(?:[.\s_-]*\d+)?[\s._-]*pro|deepseek[\s._-]*(?:r2|v4))\b/u;
const FLAGSHIP_PATTERN =
  /\b(?:gpt[\s._-]*5|gpt[\s._-]*4\.5|deepseek[\s._-]*v3|grok[\s._-]*4|gemini[\s._-]*(?:[3-9]|\d{2,}))\b/u;
const BALANCED_PATTERN = /\b(?:gpt[\s._-]*4(?:\.1|o)|grok[\s._-]*3)\b/u;

function normalizedModelText(candidate: GachaModelCandidate): string {
  return `${candidate.slug} ${candidate.name}`.toLowerCase();
}

function modelTokens(text: string): ReadonlySet<string> {
  const tokens = text.split(/[^a-z0-9]+/u);
  return new Set(tokens.filter((token) => token.length > 0));
}

function hasAnyToken(tokens: ReadonlySet<string>, expected: ReadonlySet<string>): boolean {
  for (const token of expected) {
    if (tokens.has(token)) return true;
  }
  return false;
}

function resolveArchetype(
  candidate: GachaModelCandidate,
  tokens: ReadonlySet<string>,
  driverKind: string,
): GachaArchetype {
  if (candidate.isCustom === true) return "custom";
  if (candidate.isLegacy === true) return "classic";
  if (hasAnyToken(tokens, SPEED_TOKENS)) return "speed-runner";
  if (hasAnyToken(tokens, CODE_TOKENS) || CODE_DRIVER_KINDS.has(driverKind))
    return "code-specialist";
  if (
    hasAnyToken(tokens, APEX_TOKENS) ||
    hasAnyToken(tokens, FLAGSHIP_TOKENS) ||
    tokens.has("sonnet") ||
    candidate.badge === "new" ||
    candidate.isDefault === true
  ) {
    return "flagship-reasoning";
  }
  return "classic";
}

function resolveRarity(
  candidate: GachaModelCandidate,
  tokens: ReadonlySet<string>,
  text: string,
): GachaRarity {
  if (candidate.isCustom === true || candidate.isLegacy === true) return "R";

  // Explicit Claude strength hierarchy first: Fable (SP) > Opus (SSR) > Sonnet (SR) > Haiku (R)
  if (tokens.has("fable")) return "SP";
  if (tokens.has("opus")) return "SSR";
  if (tokens.has("sonnet")) return "SR";
  if (tokens.has("haiku")) return "R";

  // Explicit lightweight / nano / lite tiers stay R (e.g. flash-lite, gpt-5-nano)
  if (hasAnyToken(tokens, LIGHTWEIGHT_TOKENS)) return "R";

  // Mini variants: reasoning/next-gen minis (o3-mini, o4-mini, codex-mini, gpt-5-mini) => SR; older minis => R
  if (tokens.has("mini")) {
    if (
      tokens.has("o1") ||
      tokens.has("o3") ||
      tokens.has("o4") ||
      tokens.has("codex") ||
      /\bgpt[\s._-]*5\b/u.test(text)
    ) {
      return "SR";
    }
    return "R";
  }

  // Apex tier (SP): Mythos / Ultra / Heavy / Pro Max / Codex Max / o3-pro / Deep Think / DeepSeek R2
  if (hasAnyToken(tokens, APEX_TOKENS) || APEX_PATTERN.test(text)) return "SP";

  // Flash models sit in SR unless downgraded by lite/mini above
  if (tokens.has("flash")) return "SR";

  // Orchestrator wrappers stay specialist SR so they do not outrank primary flagship models
  if (tokens.has("orchestrator")) return "SR";

  // Flagship tier (SSR): Pro / Max / Reasoner / Thinking / o3 / o4 / GPT-5 / Gemini 3+ / DeepSeek R1 / V3 / Grok 4
  if (hasAnyToken(tokens, FLAGSHIP_TOKENS) || FLAGSHIP_PATTERN.test(text)) return "SSR";

  // Balanced & specialist tier (SR): Codex / Coder / Chat / GPT-4.1 / GPT-4o / Turbo / Fast
  if (hasAnyToken(tokens, BALANCED_TOKENS) || BALANCED_PATTERN.test(text)) return "SR";

  return "R";
}

export function classifyGachaModel(candidate: GachaModelCandidate): GachaModelClassification {
  const driverKind = candidate.driverKind.trim().toLowerCase();
  const text = normalizedModelText(candidate);
  const tokens = modelTokens(text);
  const archetype = resolveArchetype(candidate, tokens, driverKind);
  const rarity = resolveRarity(candidate, tokens, text);
  return {
    rarity,
    stars: GACHA_RARITY_STARS[rarity],
    archetype,
    archetypeTag: GACHA_ARCHETYPE_TAGS[archetype],
    isUp:
      (rarity === "SP" || rarity === "SSR") &&
      (candidate.badge === "new" || candidate.isDefault === true),
  };
}

export function gachaModelKey(instanceId: string, slug: string): string {
  return `${instanceId}:${slug}`;
}

export function buildGachaCard(candidate: GachaModelCandidate): GachaModelCard {
  const instanceId = candidate.instanceId?.trim() || candidate.driverKind.trim() || "default";
  const isUnavailable = candidate.isUnavailable === true;
  const isLocked = candidate.isLocked === true;
  const isDisabled = candidate.isDisabled === true;
  return {
    key: gachaModelKey(instanceId, candidate.slug),
    instanceId,
    instanceName: candidate.providerName?.trim() || instanceId,
    slug: candidate.slug,
    name: candidate.name,
    driverKind: candidate.driverKind,
    ...classifyGachaModel(candidate),
    isDefault: candidate.isDefault === true,
    isNew: candidate.badge === "new",
    isFavorite: candidate.isFavorite === true,
    isLocked,
    isUnavailable,
    isDisabled,
    isPickable: !isUnavailable && !isLocked && !isDisabled,
  };
}

export function buildGachaCatalog(candidates: readonly GachaModelCandidate[]): GachaModelCard[] {
  const cards: GachaModelCard[] = [];
  const seenKeys = new Set<string>();
  for (const candidate of candidates) {
    const card = buildGachaCard(candidate);
    if (seenKeys.has(card.key)) continue;
    seenKeys.add(card.key);
    cards.push(card);
  }
  return cards;
}

export function gachaProviderPoolId(instanceId: string): GachaPoolSelection {
  return `provider:${instanceId}`;
}

export function gachaPoolInstanceId(pool: GachaPoolSelection): string | null {
  const prefix = "provider:";
  return pool.startsWith(prefix) ? pool.slice(prefix.length) : null;
}

function countPickable(cards: readonly GachaModelCard[]): number {
  let count = 0;
  for (const card of cards) {
    if (card.isPickable) count += 1;
  }
  return count;
}

export function buildGachaPoolGroups(cards: readonly GachaModelCard[]): GachaPoolGroup[] {
  const favorites = cards.filter((card) => card.isFavorite);
  const groups: GachaPoolGroup[] = [
    {
      id: "all",
      kind: "all",
      name: "全部",
      count: cards.length,
      pickableCount: countPickable(cards),
    },
    {
      id: "favorites",
      kind: "favorites",
      name: "收藏",
      count: favorites.length,
      pickableCount: countPickable(favorites),
    },
  ];

  const cardsByInstance = new Map<string, GachaModelCard[]>();
  for (const card of cards) {
    const bucket = cardsByInstance.get(card.instanceId);
    if (bucket) bucket.push(card);
    else cardsByInstance.set(card.instanceId, [card]);
  }

  for (const [instanceId, instanceCards] of cardsByInstance) {
    groups.push({
      id: gachaProviderPoolId(instanceId),
      kind: "provider",
      instanceId,
      name: instanceCards[0]?.instanceName ?? instanceId,
      count: instanceCards.length,
      pickableCount: countPickable(instanceCards),
    });
  }

  return groups;
}

function matchesPool(card: GachaModelCard, pool: GachaPoolSelection): boolean {
  if (pool === "all") return true;
  if (pool === "favorites") return card.isFavorite;
  const instanceId = gachaPoolInstanceId(pool);
  return instanceId !== null && card.instanceId === instanceId;
}

function normalizeSearch(search: string | undefined): string {
  return search?.trim().toLowerCase() ?? "";
}

function matchesSearch(card: GachaModelCard, search: string): boolean {
  return (
    card.name.toLowerCase().includes(search) ||
    card.slug.toLowerCase().includes(search) ||
    card.driverKind.toLowerCase().includes(search) ||
    card.instanceId.toLowerCase().includes(search) ||
    card.instanceName.toLowerCase().includes(search) ||
    card.archetypeTag.includes(search)
  );
}

export function filterGachaCards(
  cards: readonly GachaModelCard[],
  query: GachaCatalogQuery = {},
): GachaModelCard[] {
  const pool = query.pool ?? "all";
  const rarity = query.rarity ?? "all";
  const search = normalizeSearch(query.search);
  const lockedProvider = query.lockedProvider?.trim().toLowerCase() || null;
  return cards.filter((card) => {
    if (!card.isPickable) return false;
    if (lockedProvider !== null && card.driverKind.trim().toLowerCase() !== lockedProvider) {
      return false;
    }
    if (!matchesPool(card, pool)) return false;
    if (rarity !== "all" && card.rarity !== rarity) return false;
    if (search.length > 0 && !matchesSearch(card, search)) return false;
    return true;
  });
}

export function rollGachaModel(
  candidates: readonly GachaModelCandidate[],
  options: GachaRollOptions = {},
): GachaModelCard | null {
  const excludedKey = options.excludeKey?.trim() || null;
  const pool = filterGachaCards(buildGachaCatalog(candidates), options).filter(
    (card) => excludedKey === null || card.key !== excludedKey,
  );
  if (pool.length === 0) return null;
  const random = options.rng?.() ?? Math.random();
  const normalized = Number.isFinite(random) ? Math.min(Math.max(random, 0), 0.999999999) : 0;
  return pool[Math.floor(normalized * pool.length)] ?? null;
}

function compareShowcaseCards(left: GachaModelCard, right: GachaModelCard): number {
  if (left.isUp !== right.isUp) return left.isUp ? -1 : 1;
  const rarityDelta = GACHA_RARITY_WEIGHT[right.rarity] - GACHA_RARITY_WEIGHT[left.rarity];
  if (rarityDelta !== 0) return rarityDelta;
  if (left.isFavorite !== right.isFavorite) return left.isFavorite ? -1 : 1;
  if (left.key === right.key) return 0;
  return left.key < right.key ? -1 : 1;
}

function resolveDeckLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return GACHA_SHOWCASE_DECK_SIZE;
  return Math.max(0, Math.floor(limit));
}

export function buildGachaShowcaseDeck(
  candidates: readonly GachaModelCandidate[],
  options: GachaShowcaseDeckOptions = {},
): GachaModelCard[] {
  const limit = resolveDeckLimit(options.limit);
  if (limit === 0) return [];
  return filterGachaCards(buildGachaCatalog(candidates), options)
    .toSorted(compareShowcaseCards)
    .slice(0, limit);
}
