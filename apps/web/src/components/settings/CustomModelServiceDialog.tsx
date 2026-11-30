import {
  deriveAvailableInstanceId,
  deriveInstanceId,
} from "@t3tools/client-runtime/provider-instance-ids";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthProvidersManageScope,
  isManagedDriverAllowed,
  ProviderInstanceId,
  WeaveGatewayCatalogError,
  type EnvironmentId,
  type ProviderInstanceConfig,
} from "@t3tools/contracts";
import {
  WEAVE_GATEWAY_API_KEY,
  WEAVE_GATEWAY_ROUTE,
  type WeaveGatewayModel,
  type WeaveGatewaySettings,
} from "@t3tools/provider-acp-registry/settings";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages } from "gt-react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useId, useRef, useState } from "react";
import {
  useEnvironmentSettings,
  usePersistEnvironmentProviderInstanceMutation,
} from "../../hooks/useSettings";
import { randomUUID } from "../../lib/utils";
import { managedInstanceLocks, useManagedPolicy } from "../../state/managedPolicy";
import { useEnvironmentScope } from "../../state/session";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SecretInput } from "./SecretInput";
import {
  gatewayCredentials,
  gatewayDriver,
  normalizedGatewayUrl,
  readGateway,
  reasoningLevels,
} from "./customModelService";

export function useCanManageCustomModelServices(environmentId: EnvironmentId | null) {
  const policy = useManagedPolicy(environmentId);
  const allowed = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const locks = managedInstanceLocks(policy, gatewayDriver);
  return (
    allowed &&
    isManagedDriverAllowed(policy, gatewayDriver) &&
    !locks?.wholeEnvironment &&
    !locks?.environmentNames.has(WEAVE_GATEWAY_API_KEY) &&
    !["source", "commandPath", "commandArgs", "gateway"].some((field) =>
      locks?.configKeys.has(field),
    )
  );
}

type Row = { key: string; model: WeaveGatewayModel };
const newRow = (model: WeaveGatewayModel = { id: "" }): Row => ({ key: randomUUID(), model });
const isCatalogError = Schema.is(WeaveGatewayCatalogError);
const protocolNames = {
  "openai-completions": "OpenAI Chat Completions",
  "openai-responses": "OpenAI Responses",
} as const;
const reasoningNames = {
  minimal: msg("Minimal", { $context: "reasoning level" }),
  low: msg("Low", { $context: "reasoning level" }),
  medium: msg("Medium", { $context: "reasoning level" }),
  high: msg("High", { $context: "reasoning level" }),
  xhigh: msg("Extra High", { $context: "reasoning level" }),
};

export function CustomModelServiceDialog({
  environmentId,
  instanceId,
  onClose,
  onSaved,
}: {
  environmentId: EnvironmentId;
  instanceId?: ProviderInstanceId;
  onClose: () => void;
  onSaved: (id: ProviderInstanceId, firstModel: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const prefix = useId();
  const settings = useEnvironmentSettings(environmentId);
  const instance = instanceId ? settings.providerInstances[instanceId] : undefined;
  const original = readGateway(instance);
  const allowed = useCanManageCustomModelServices(environmentId);
  const persist = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const discover = useAtomCommand(serverEnvironment.listWeaveGatewayModels, {
    reportFailure: false,
  });
  const refresh = useAtomCommand(serverEnvironment.refreshProviders, { reportFailure: false });
  const [name, setName] = useState(instance?.displayName ?? "");
  const [base, setBase] = useState(original?.baseUrl ?? "");
  const [api, setApi] = useState<WeaveGatewaySettings["api"]>(
    original?.api ?? "openai-completions",
  );
  const [key, setKey] = useState("");
  const [withoutKey, setWithoutKey] = useState(false);
  const [rows, setRows] = useState(() =>
    original?.models.length ? original.models.map(newRow) : [newRow()],
  );
  const [catalog, setCatalog] = useState<readonly string[] | null>(null);
  const [pending, setPending] = useState<"list" | "save" | null>(null);
  const [problem, setProblem] = useState("");
  const lock = useRef(false);
  const url = normalizedGatewayUrl(base);
  const credentials = gatewayCredentials(instance, url ?? "", key.trim(), withoutKey);
  const ids = rows.map(({ model }) => model.id.trim());
  const duplicate = new Set(ids.filter(Boolean)).size !== ids.filter(Boolean).length;
  const ready =
    allowed && (!instanceId || !!original) && !!url && credentials.valid && pending === null;
  const modelTooLong = ids.some((id) => JSON.stringify([WEAVE_GATEWAY_ROUTE, id]).length > 128);
  const canSave =
    ready && !!name.trim() && ids.length > 0 && ids.every(Boolean) && !duplicate && !modelTooLong;
  const editRow = (row: Row, model: WeaveGatewayModel) =>
    setRows((old) => old.map((item) => (item.key === row.key ? { ...item, model } : item)));
  const fetchModels = async () => {
    if (!ready || !url || lock.current) return;
    lock.current = true;
    setPending("list");
    setProblem("");
    const result = await discover({
      environmentId,
      input: {
        baseUrl: url,
        ...(key.trim() && !withoutKey ? { apiKey: key.trim() } : {}),
        ...(credentials.reuse && instanceId ? { instanceId } : {}),
      },
    });
    lock.current = false;
    setPending(null);
    if (result._tag === "Failure") {
      setCatalog(null);
      const failure = squashAtomCommandFailure(result);
      const error = isCatalogError(failure) ? failure : undefined;
      if (error?.reason === "invalid_url") {
        setProblem(
          gt(
            "Enter an HTTP or HTTPS base URL without credentials, query parameters, or a fragment.",
          ),
        );
      } else if (error?.reason === "key_unavailable") {
        setProblem(
          gt(
            "The saved API key is unavailable. Enter a replacement or choose to continue without a key.",
          ),
        );
      } else if (error?.reason === "saved_key_mismatch") {
        setProblem(gt("For the new URL, enter a key or choose to continue without one."));
      } else if (error?.status) {
        setProblem(
          gt(
            "The model service returned HTTP {status}. Check the URL and API key, or enter model IDs manually.",
            { status: error.status },
          ),
        );
      } else {
        setProblem(
          gt(
            "Could not fetch models. Check the base URL and API key, or enter model IDs manually.",
          ),
        );
      }
      return;
    }
    setCatalog(result.value.models);
  };
  const save = async () => {
    if (!canSave || !url || lock.current) return;
    lock.current = true;
    setPending("save");
    setProblem("");
    const id =
      instanceId ??
      ProviderInstanceId.make(
        deriveAvailableInstanceId(
          (text) => deriveInstanceId("gateway", text) || "gateway",
          name,
          new Set(Object.keys(settings.providerInstances)),
        ),
      );
    const models = rows.map(({ model }) => ({
      id: model.id.trim(),
      ...(model.name?.trim() ? { name: model.name.trim() } : {}),
      ...(model.reasoningLevels?.length ? { reasoningLevels: model.reasoningLevels } : {}),
    }));
    const config = instance?.config && typeof instance.config === "object" ? instance.config : {};
    const next: ProviderInstanceConfig = {
      ...instance,
      driver: gatewayDriver,
      enabled: instance?.enabled ?? true,
      displayName: name.trim(),
      config: {
        source: "local",
        commandPath: "dsh",
        commandArgs: ["--profile", "acp"],
        ...config,
        gateway: { baseUrl: url, api, models },
      },
      environment: credentials.environment,
    };
    const result = await persist({
      operation: instanceId ? "upsert" : "create",
      instanceId: id,
      instance: next,
    });
    if (result._tag === "Failure") {
      setProblem(gt("Could not save the custom model service."));
      lock.current = false;
      setPending(null);
      return;
    }
    void refresh({
      environmentId,
      input: { instanceId: id, fresh: true, reloadSecrets: true, refreshModels: true },
    });
    onSaved(id, JSON.stringify([WEAVE_GATEWAY_ROUTE, models[0]!.id]));
    onClose();
  };
  const unused = catalog?.filter((item) => !ids.includes(item)) ?? [];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !lock.current) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            {instanceId ? gt("Edit custom model service") : gt("Add custom model service")}
          </DialogTitle>
          <DialogDescription>
            {gt(
              "Connect an OpenAI-compatible service through DeepSeek Harness in this environment.",
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={pending !== null || !allowed} className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor={prefix + "-name"}>{gt("Service name")}</Label>
              <Input id={prefix + "-name"} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={prefix + "-url"}>{gt("Base URL")}</Label>
              <Input
                id={prefix + "-url"}
                maxLength={2048}
                value={base}
                placeholder="https://example.com/v1"
                spellCheck={false}
                onChange={(e) => {
                  setBase(e.target.value);
                  setCatalog(null);
                  setProblem("");
                }}
              />
              {base.trim() && !url && (
                <p className="text-xs text-destructive">
                  {gt(
                    "Enter an HTTP or HTTPS base URL without credentials, query parameters, or a fragment.",
                  )}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor={prefix + "-api"}>{gt("API protocol")}</Label>
              <Select
                value={api}
                onValueChange={(next) => {
                  if (next) setApi(next);
                }}
              >
                <SelectTrigger id={prefix + "-api"} aria-label={gt("API protocol")}>
                  <SelectValue>{protocolNames[api]}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {(["openai-completions", "openai-responses"] as const).map((p) => (
                    <SelectItem key={p} value={p}>
                      {protocolNames[p]}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor={prefix + "-key"}>{gt("API key")}</Label>
              <SecretInput
                id={prefix + "-key"}
                maxLength={16384}
                configured={credentials.hasStoredKey && !withoutKey}
                placeholder={gt("Optional")}
                disabled={withoutKey}
                value={key}
                onChange={(e) => {
                  setKey(e.target.value);
                  setCatalog(null);
                  setProblem("");
                }}
              />
              {credentials.hasStoredKey && (
                <Label>
                  <Checkbox
                    checked={withoutKey}
                    onCheckedChange={(checked) => {
                      setWithoutKey(!!checked);
                      setKey("");
                      setCatalog(null);
                    }}
                  />
                  {gt("Use without an API key")}
                </Label>
              )}
              {!credentials.valid && (
                <p className="text-xs text-destructive">
                  {gt("For the new URL, enter a key or choose to continue without one.")}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!ready}
                onClick={() => void fetchModels()}
              >
                {pending === "list" ? gt("Fetching models…") : gt("Fetch models")}
              </Button>
              {unused.length > 0 && (
                <Select<string>
                  disabled={rows.length >= 256 && ids.every(Boolean)}
                  value={null}
                  onValueChange={(value) => {
                    if (!value || ids.includes(value)) return;
                    const blank = rows.find((row) => !row.model.id.trim());
                    if (blank) editRow(blank, { ...blank.model, id: value });
                    else setRows([...rows, newRow({ id: value })]);
                  }}
                >
                  <SelectTrigger aria-label={gt("Discovered models")}>
                    <SelectValue>{gt("Discovered models")}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {unused.map((model) => (
                      <SelectItem key={model} value={model}>
                        {model}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              )}
              {catalog !== null && !unused.length && (
                <span className="text-xs text-muted-foreground">
                  {catalog.length
                    ? gt("All discovered models have been added.")
                    : gt("No models found. Enter a model ID manually.")}
                </span>
              )}
            </div>
            {rows.map((row) => (
              <div key={row.key} className="space-y-3 rounded-md border border-border p-3">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <Label htmlFor={row.key + "-id"}>{gt("Model ID")}</Label>
                    <Input
                      id={row.key + "-id"}
                      value={row.model.id}
                      spellCheck={false}
                      onChange={(e) => editRow(row, { ...row.model, id: e.target.value })}
                    />
                  </div>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={gt("Remove model")}
                    onClick={() => setRows((old) => old.filter((item) => item.key !== row.key))}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={row.key + "-name"}>{gt("Display name")}</Label>
                  <Input
                    id={row.key + "-name"}
                    placeholder={gt("Optional")}
                    value={row.model.name ?? ""}
                    onChange={(e) => editRow(row, { ...row.model, name: e.target.value })}
                  />
                </div>
                <div role="group" aria-label={gt("Reasoning levels")} className="space-y-1">
                  <span className="text-xs text-muted-foreground">
                    {gt("Reasoning levels (optional)")}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {reasoningLevels.map((level) => {
                      const current = row.model.reasoningLevels ?? [];
                      const checked = current.includes(level);
                      return (
                        <Button
                          type="button"
                          size="xs"
                          key={level}
                          aria-pressed={checked}
                          variant={checked ? "secondary" : "outline"}
                          onClick={() =>
                            editRow(row, {
                              ...row.model,
                              reasoningLevels: reasoningLevels.filter((choice) =>
                                choice === level ? !checked : current.includes(choice),
                              ),
                            })
                          }
                        >
                          {messages(reasoningNames[level])}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
            {duplicate && (
              <p className="text-xs text-destructive">
                {gt("Each model ID must be unique within this service.")}
              </p>
            )}
            {modelTooLong && (
              <p className="text-xs text-destructive">
                {gt("A model ID is too long for DeepSeek Harness.")}
              </p>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost-muted"
              disabled={rows.length >= 256}
              onClick={() => setRows((old) => [...old, newRow()])}
            >
              <PlusIcon />
              {gt("Add model")}
            </Button>
          </fieldset>
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending !== null} onClick={onClose}>
            {gt("Cancel")}
          </Button>
          <Button type="button" disabled={!canSave} onClick={() => void save()}>
            {gt("Save")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
