import {
  isReasoningControl,
  isReasoningSelect,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ModelSelection, ProviderOptionSelection, ServerSettings } from "@t3tools/contracts";
import {
  createModelSelection,
  pickModelSelection,
  resolveSelectableModel,
} from "@t3tools/shared/model";
import { msg, useGT, useMessages } from "gt-react";
import { GaugeIcon } from "lucide-react";
import { type ComponentProps, type CSSProperties, useState } from "react";
import { cn } from "../../lib/utils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ComposerEffortColumn } from "../chat/ComposerModelEffort";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { roleCardArt, roleCardMeta, roleCardPortrait } from "./WeaveProviderCards";
import {
  CustomModelServiceDialog,
  useCanManageCustomModelServices,
} from "../settings/CustomModelServiceDialog";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function resolveWeaveRoleModel(
  selection: ModelSelection | null,
  entries: ReadonlyArray<ProviderInstanceEntry>,
  explicit?: ReadonlyArray<ProviderOptionSelection>,
) {
  const entry = entries.find((candidate) => candidate.instanceId === selection?.instanceId);
  const slug = entry && resolveSelectableModel(entry.driverKind, selection?.model, entry.models);
  const model = entry?.models.find((candidate) => candidate.slug === slug);
  const descriptors = model?.capabilities?.optionDescriptors ?? [];
  const effort =
    descriptors.find(
      (descriptor) =>
        isReasoningSelect(descriptor) && selectableProviderOptionChoices(descriptor).length > 0,
    ) ??
    descriptors.find(
      (descriptor) => descriptor.type === "boolean" && isReasoningControl(descriptor),
    );
  // A refresh can change the options of the same model while the goal is being edited.
  const option = explicit?.find(
    (candidate) =>
      candidate.id === effort?.id &&
      (effort.type === "boolean"
        ? typeof candidate.value === "boolean"
        : selectableProviderOptionChoices(effort).some((choice) => choice.id === candidate.value)),
  );
  return {
    selection: selection
      ? createModelSelection(selection.instanceId, selection.model, option ? [option] : undefined)
      : null,
    entry,
    model,
    effort,
    option,
  };
}

const levelLabels: Readonly<Record<string, string>> = {
  Off: msg("Off", { $context: "reasoning level" }),
  Minimal: msg("Minimal", { $context: "reasoning level" }),
  Low: msg("Low", { $context: "reasoning level" }),
  Medium: msg("Medium", { $context: "reasoning level" }),
  High: msg("High", { $context: "reasoning level" }),
  Extra: msg("Extra High", { $context: "reasoning level" }),
  "Extra High": msg("Extra High", { $context: "reasoning level" }),
  Max: msg("Max", { $context: "reasoning level" }),
};

export function WeaveRoleModelPicker({
  role,
  onChange,
  compact,
  instances,
  ...picker
}: Pick<
  ComponentProps<typeof ProviderModelPicker>,
  | "environmentId"
  | "workspaceCwd"
  | "instanceEntries"
  | "modelOptionsByInstance"
  | "triggerAriaLabel"
  | "disabled"
> & {
  role: ReturnType<typeof resolveWeaveRoleModel>;
  onChange: (selection: ModelSelection) => void;
  compact: boolean;
  instances: ServerSettings["providerInstances"];
}) {
  const gt = useGT();
  const messages = useMessages();
  const [open, setOpen] = useState(false);
  const [openToCurrentCard, setOpenToCurrentCard] = useState(false);
  const [addingGateway, setAddingGateway] = useState(false);
  const canManageGateways = useCanManageCustomModelServices(picker.environmentId);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useAtomCommand(serverEnvironment.refreshProviders, {
    label: "refresh provider models",
  });
  const { selection, entry, model, effort, option } = role;
  const providerConfig = entry && instances[entry.instanceId]?.config;
  const instanceId =
    selection?.instanceId ??
    picker.instanceEntries.find((candidate) => candidate.enabled)?.instanceId;
  const openGateway = canManageGateways && picker.environmentId && (
    <Button
      type="button"
      size="xs"
      variant="ghost-muted"
      disabled={picker.disabled}
      onClick={() => {
        setOpen(false);
        setAddingGateway(true);
      }}
    >
      {gt("Add custom model service")}
    </Button>
  );
  const gatewayDialog = addingGateway && canManageGateways && picker.environmentId && (
    <CustomModelServiceDialog
      environmentId={picker.environmentId}
      onClose={() => setAddingGateway(false)}
      onSaved={(id, firstModel) => onChange(createModelSelection(id, firstModel))}
    />
  );
  if (!instanceId)
    return (
      <>
        <span className="text-xs text-muted-foreground">{gt("No providers available")}</span>
        {openGateway}
        {gatewayDialog}
      </>
    );
  const label = gt("Reasoning effort");
  const isDsh =
    entry?.driverKind === "acpRegistry" &&
    (roleCardArt(entry, providerConfig) === "dsh" ||
      (providerConfig && typeof providerConfig === "object" && "gateway" in providerConfig));
  const descriptor = effort && {
    ...effort,
    label,
    ...(effort.type === "select"
      ? {
          options: effort.options.map((choice) => ({
            ...choice,
            label:
              choice.label === "Provider default"
                ? gt("Provider default")
                : Object.hasOwn(levelLabels, choice.label)
                  ? messages(levelLabels[choice.label]!)
                  : choice.label,
          })),
        }
      : {}),
  };
  const selectedLabel =
    option &&
    (typeof option.value === "boolean"
      ? option.value
        ? gt("On", { $context: "option state" })
        : gt("Off", { $context: "option state" })
      : descriptor?.type === "select"
        ? descriptor.options.find((choice) => choice.id === option.value)?.label
        : undefined);
  const traits =
    selection && entry && model && descriptor
      ? {
          provider: entry.driverKind,
          instanceId,
          models: [{ ...model, capabilities: { optionDescriptors: [descriptor] } }],
          model: selection.model,
          modelOptions: selection.options,
          allowPromptInjectedEffort: false,
          onModelOptionsChange: (next: ReadonlyArray<ProviderOptionSelection> | undefined) =>
            onChange(createModelSelection(instanceId, selection.model, next)),
        }
      : null;
  const currentArt = entry ? roleCardArt(entry, providerConfig) : null;
  const currentArtMeta = currentArt ? roleCardMeta(currentArt) : null;
  const effortValueLabel = descriptor
    ? (selectedLabel ?? gt("Provider default"))
    : gt("Not reported");
  return (
    <div
      role="group"
      aria-label={picker.triggerAriaLabel}
      data-weave-role-slot=""
      className={cn(
        "flex min-w-0 items-center",
        compact ? "flex-nowrap gap-1" : "flex-wrap gap-x-1.5 gap-y-1",
      )}
      style={
        currentArtMeta
          ? ({
              "--weave-slot-aura": currentArtMeta.aura,
              "--weave-slot-aura-2": currentArtMeta.secondaryAura,
            } as CSSProperties)
          : undefined
      }
    >
      {currentArt && currentArtMeta && (
        <SharedTooltipTrigger
          label={`${entry?.displayName ?? ""} · ${currentArtMeta.epithet}`}
          render={
            <button
              type="button"
              className="weave-role-mini-card"
              data-art={currentArt}
              data-rarity={currentArtMeta.rarity}
              disabled={picker.disabled}
              aria-label={gt("{label}. Show details", {
                label: picker.triggerAriaLabel ?? gt("Providers"),
              })}
              onClick={() => {
                setOpenToCurrentCard(true);
                setOpen(true);
              }}
            />
          }
        >
          <img
            src={roleCardPortrait(currentArt)}
            alt=""
            draggable={false}
            className="weave-role-mini-portrait"
          />
          <span className="weave-role-mini-shine" aria-hidden="true" />
        </SharedTooltipTrigger>
      )}
      <ProviderModelPicker
        {...picker}
        {...(compact
          ? ({ size: "xs", triggerClassName: "min-w-0 shrink max-w-[10.5rem] px-1.5" } as const)
          : {})}
        activeInstanceId={instanceId}
        model={selection?.model ?? ""}
        lockedProvider={null}
        providerCards={{
          title: picker.triggerAriaLabel ?? gt("Providers"),
          startPinned: openToCurrentCard,
          artwork: (item) => roleCardArt(item, instances[item.instanceId]?.config),
        }}
        isComposerOwned={false}
        open={open}
        onOpenChange={(next) => {
          setOpenToCurrentCard(false);
          setOpen(next);
        }}
        footer={
          openGateway ? (
            <div className="weave-picker-footer border-t border-border p-1">{openGateway}</div>
          ) : undefined
        }
        onInstanceModelChange={(nextId, nextModel) =>
          onChange(pickModelSelection(selection, nextId, nextModel))
        }
        effortColumn={
          <>
            {traits ? (
              <ComposerEffortColumn traits={traits} />
            ) : (
              <div className="flex flex-col items-start gap-2 p-3 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{label}</span>
                <p>{gt("This model does not report any reasoning levels.")}</p>
                {Boolean(isDsh) && (
                  <p>
                    {providerConfig &&
                    typeof providerConfig === "object" &&
                    "gateway" in providerConfig
                      ? gt(
                          "Open Settings → Agent providers → Edit custom model service to configure reasoning levels for this model.",
                        )
                      : gt(
                          "In DeepSeek Harness, open Settings → Models, expand this model and configure its reasoning levels. Then refresh the provider in Weave.",
                        )}
                  </p>
                )}
                {picker.environmentId && (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={refreshing}
                    onClick={async () => {
                      if (!picker.environmentId || refreshing) return;
                      setRefreshing(true);
                      try {
                        await refresh({
                          environmentId: picker.environmentId,
                          input: {
                            instanceId,
                            fresh: true,
                            refreshModels: true,
                            ...(picker.workspaceCwd ? { cwd: picker.workspaceCwd } : {}),
                          },
                        });
                      } finally {
                        setRefreshing(false);
                      }
                    }}
                  >
                    {gt("Refresh")}
                  </Button>
                )}
              </div>
            )}
            {selection && option && (
              <Button
                size="xs"
                variant="ghost-muted"
                className="m-1 shrink-0 self-start"
                onClick={() => onChange(createModelSelection(instanceId, selection.model))}
              >
                {gt("Reset to default")}
              </Button>
            )}
          </>
        }
      />
      {gatewayDialog}
      {selection && (
        <SharedTooltipTrigger
          label={`${label} · ${effortValueLabel}`}
          render={
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              disabled={picker.disabled}
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-label={label}
              onClick={() => {
                setOpenToCurrentCard(true);
                setOpen(true);
              }}
              className={cn("min-w-0 whitespace-nowrap", compact ? "shrink-0" : "max-w-full")}
            />
          }
        >
          <GaugeIcon className="size-3.5 shrink-0" />
          <span className="truncate">
            <span className={compact ? "sr-only" : undefined}>{label} · </span>
            {effortValueLabel}
          </span>
        </SharedTooltipTrigger>
      )}
    </div>
  );
}
