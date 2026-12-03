import type {
  ModelSelection,
  ProviderInstanceId,
  ProviderOptionSelection,
} from "@t3tools/contracts";

export type WeaveAgentBackend = "acpx" | "native";

export interface StoredWeaveCollaborationPrefs {
  readonly planner?: ModelSelection | undefined;
  readonly worker?: ModelSelection | undefined;
  readonly testPreset?: string | undefined;
  readonly rounds?: string | undefined;
  readonly goalMode?: boolean | undefined;
  readonly agentBackend?: WeaveAgentBackend | undefined;
}

const STORAGE_KEY_PREFIX = "weave:collaboration-prefs:v1:";

export function weaveCollaborationPrefsKey(environmentId: string): string {
  return `${STORAGE_KEY_PREFIX}${environmentId}`;
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function parseOptionSelection(value: unknown): ProviderOptionSelection | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as { readonly id?: unknown; readonly value?: unknown };
  if (typeof candidate.id !== "string" || candidate.id.trim() === "") return null;
  if (typeof candidate.value !== "string" && typeof candidate.value !== "boolean") return null;
  return { id: candidate.id, value: candidate.value };
}

function parseModelSelection(value: unknown): ModelSelection | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const candidate = value as {
    readonly instanceId?: unknown;
    readonly model?: unknown;
    readonly options?: unknown;
  };
  if (typeof candidate.instanceId !== "string" || candidate.instanceId.trim() === "") {
    return undefined;
  }
  if (typeof candidate.model !== "string" || candidate.model.trim() === "") {
    return undefined;
  }
  const options = Array.isArray(candidate.options)
    ? candidate.options
        .map(parseOptionSelection)
        .filter((entry): entry is ProviderOptionSelection => entry !== null)
    : [];
  return {
    instanceId: candidate.instanceId as ProviderInstanceId,
    model: candidate.model,
    ...(options.length > 0 ? { options } : {}),
  };
}

function parseRounds(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) return undefined;
  return String(parsed);
}

export function loadWeaveCollaborationPrefs(
  environmentId: string,
  options?: {
    readonly storage?: Pick<Storage, "getItem"> | null | undefined;
    readonly validTestPresets?: Readonly<Record<string, unknown>> | undefined;
  },
): StoredWeaveCollaborationPrefs {
  const storage = options?.storage === undefined ? defaultStorage() : options.storage;
  if (!storage) return {};
  try {
    const raw = storage.getItem(weaveCollaborationPrefsKey(environmentId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    const planner = parseModelSelection(record.planner);
    const worker = parseModelSelection(record.worker);
    const rawTestPreset =
      typeof record.testPreset === "string" && record.testPreset.trim() !== ""
        ? record.testPreset
        : undefined;
    const testPreset =
      rawTestPreset !== undefined &&
      (!options?.validTestPresets || Object.hasOwn(options.validTestPresets, rawTestPreset))
        ? rawTestPreset
        : undefined;
    const rounds = parseRounds(record.rounds);
    const goalMode = typeof record.goalMode === "boolean" ? record.goalMode : undefined;
    const agentBackend: WeaveAgentBackend | undefined =
      record.agentBackend === "acpx" || record.agentBackend === "native"
        ? record.agentBackend
        : undefined;
    return {
      ...(planner ? { planner } : {}),
      ...(worker ? { worker } : {}),
      ...(testPreset ? { testPreset } : {}),
      ...(rounds ? { rounds } : {}),
      ...(goalMode !== undefined ? { goalMode } : {}),
      ...(agentBackend ? { agentBackend } : {}),
    };
  } catch {
    return {};
  }
}

export function saveWeaveCollaborationPrefs(
  environmentId: string,
  prefs: StoredWeaveCollaborationPrefs,
  storage: Pick<Storage, "setItem"> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const payload: StoredWeaveCollaborationPrefs = {
      ...(prefs.planner ? { planner: prefs.planner } : {}),
      ...(prefs.worker ? { worker: prefs.worker } : {}),
      ...(prefs.testPreset ? { testPreset: prefs.testPreset } : {}),
      ...(prefs.rounds ? { rounds: prefs.rounds } : {}),
      ...(prefs.goalMode !== undefined ? { goalMode: prefs.goalMode } : {}),
      ...(prefs.agentBackend ? { agentBackend: prefs.agentBackend } : {}),
    };
    storage.setItem(weaveCollaborationPrefsKey(environmentId), JSON.stringify(payload));
  } catch {}
}

export function clearWeaveCollaborationPrefs(
  environmentId: string,
  storage: Pick<Storage, "removeItem"> | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(weaveCollaborationPrefsKey(environmentId));
  } catch {}
}
