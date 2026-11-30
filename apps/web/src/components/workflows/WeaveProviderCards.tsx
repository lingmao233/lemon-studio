import { Toolbar } from "@base-ui/react/toolbar";
import type { ProviderInstanceId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  GalleryHorizontalEndIcon,
  InfoIcon,
  LockKeyholeIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { type CSSProperties, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { observeResize } from "~/lib/observeResize";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";
import { describeUnavailableInstance } from "../chat/ModelPickerSidebar";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import antigravity from "./weave-card-art/antigravity.webp";
import claude from "./weave-card-art/claude.webp";
import codex from "./weave-card-art/codex.webp";
import custom from "./weave-card-art/custom.webp";
import dsh from "./weave-card-art/dsh.webp";
import credits from "./weave-card-art/THIRD-PARTY-NOTICES.txt?url";

const artwork = { antigravity, claude, codex, custom, dsh };
type Art = keyof typeof artwork;

export function roleCardArt(entry: ProviderInstanceEntry, config: unknown): Art {
  if (entry.driverKind === "codex") return "codex";
  if (entry.driverKind === "claudeAgent") return "claude";
  if (entry.driverKind === "antigravity") return "antigravity";
  if (entry.driverKind !== "acpRegistry") return "custom";
  const local = config && typeof config === "object" ? config : null;
  if (local && "gateway" in local) return "custom";
  if (local && "commandPath" in local && typeof local.commandPath === "string") {
    const name = local.commandPath.trim().replace(/^"|"$/gu, "").split(/[\\/]/u).at(-1);
    if (/^(?:dsh(?:\.cmd|\.exe)?|DeepSeek Harness\.exe)$/iu.test(name ?? "")) return "dsh";
    if (/^agy(?:\.cmd|\.exe)?$/iu.test(name ?? "")) return "antigravity";
  }
  switch (entry.acpRegistryAgentId) {
    case "dsh":
      return "dsh";
    case "antigravity-acp":
      return "antigravity";
    case "codex-acp":
      return "codex";
    case "claude-acp":
      return "claude";
    default:
      return "custom";
  }
}

export interface ProviderCardDeck {
  readonly title: string;
  readonly startPinned: boolean;
  readonly artwork: (entry: ProviderInstanceEntry) => Art;
}
export type ProviderCardView = "gallery" | "locked" | "results";

export function WeaveProviderCards(props: {
  deck: ProviderCardDeck;
  view: ProviderCardView;
  entries: ReadonlyArray<ProviderInstanceEntry>;
  selectedInstanceId: ProviderInstanceId | "favorites";
  disabledIds: ReadonlySet<ProviderInstanceId> | undefined;
  selectableUnavailableIds: ReadonlySet<ProviderInstanceId> | undefined;
  onSelect: (id: ProviderInstanceId | "favorites") => void;
  onBrowse: () => void;
  onClose: (() => void) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const selected = props.entries.find((entry) => entry.instanceId === props.selectedInstanceId);
  const gallery = props.view === "gallery";
  const count = props.entries.length;
  const measureEdges = () => {
    const list = track.current;
    if (!list) return;
    const start = list.scrollLeft <= 1;
    const end = list.scrollLeft + list.clientWidth >= list.scrollWidth - 1;
    setEdges((old) => (old.start === start && old.end === end ? old : { start, end }));
  };
  const measureResize = useEffectEvent(measureEdges);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- viewport and track bounds determine which scroll buttons are available
  useLayoutEffect(() => {
    const list = track.current;
    if (!list || !gallery || count === 0) return;
    return observeResize([list, ...list.children], measureResize);
  }, [gallery, count]);
  const scroll = (forward: boolean) => {
    const list = track.current;
    const card = list?.firstElementChild;
    if (!card || !list) return;
    const step = card.getBoundingClientRect().width + parseFloat(getComputedStyle(list).columnGap);
    list.scrollBy({
      left: forward ? step : -step,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };
  return (
    <>
      <div className="weave-cards-head">
        {gallery ? (
          <h2>{props.deck.title}</h2>
        ) : (
          <Button type="button" variant="ghost" size="xs" onClick={props.onBrowse}>
            <GalleryHorizontalEndIcon aria-hidden="true" />
            {gt("Browse provider cards")}
          </Button>
        )}
        <div className="weave-cards-actions">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={gt("Favorites")}
            aria-pressed={props.view === "results" && props.selectedInstanceId === "favorites"}
            onClick={() => props.onSelect("favorites")}
          >
            <StarIcon aria-hidden="true" />
          </Button>
          {gallery && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={gt("Previous provider card")}
                disabled={edges.start}
                onClick={() => scroll(false)}
              >
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={gt("Next provider card")}
                disabled={edges.end}
                onClick={() => scroll(true)}
              >
                <ChevronRightIcon aria-hidden="true" />
              </Button>
            </>
          )}
          <SharedTooltipTrigger
            label={gt("Card artwork credits")}
            render={
              <a
                className="weave-art-credits"
                href={credits}
                download="Model-card-credits.txt"
                aria-label={gt("Card artwork credits")}
              />
            }
          >
            <InfoIcon aria-hidden="true" />
          </SharedTooltipTrigger>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={gt("Close")}
            onClick={props.onClose}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>
      </div>
      {props.view !== "results" && (
        <Toolbar.Root
          ref={track}
          orientation="horizontal"
          className="weave-card-track"
          aria-label={gt("Provider cards")}
          data-model-picker-sidebar="true"
          data-weave-provider-cards=""
          onScroll={measureEdges}
        >
          {(gallery ? props.entries : selected ? [selected] : []).map((entry) => {
            const locked = !gallery && selected?.instanceId === entry.instanceId;
            const kind = props.deck.artwork(entry);
            const duplicateName = props.entries.some(
              (other) =>
                other.instanceId !== entry.instanceId && other.displayName === entry.displayName,
            );
            const accessibleName = duplicateName
              ? `${entry.displayName} · ${entry.instanceId}`
              : entry.displayName;
            const seed =
              kind === "custom" && !entry.accentColor
                ? Array.from(entry.instanceId).reduce(
                    (hash, ch) => (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0,
                    0,
                  )
                : 0;
            const accent =
              entry.accentColor ??
              (kind === "custom"
                ? ["#bd79a8", "#d59365", "#6c9ecc", "#78aa9a", "#a288c4", "#d1a466"][seed % 6]
                : undefined);
            const unavailable = !isProviderInstancePickerReady(entry);
            const contextDisabled = props.disabledIds?.has(entry.instanceId);
            const disabled =
              contextDisabled ||
              (unavailable && !props.selectableUnavailableIds?.has(entry.instanceId));
            const notice = contextDisabled
              ? gt(
                  "{provider} is unavailable in this thread. Start a new thread to switch providers.",
                  { provider: entry.displayName },
                )
              : unavailable
                ? describeUnavailableInstance(entry, messages)
                : accessibleName;
            return (
              <Toolbar.Button
                key={entry.instanceId}
                type="button"
                className="weave-provider-card"
                data-model-picker-provider={entry.instanceId}
                data-art={kind}
                style={accent ? ({ "--weave-accent": accent } as CSSProperties) : undefined}
                disabled={disabled}
                aria-label={disabled ? notice : accessibleName}
                aria-pressed={locked}
                title={notice}
                onClick={() => {
                  if (!locked) props.onSelect(entry.instanceId);
                }}
              >
                <span className="weave-card-sky" aria-hidden="true" />
                <img className="weave-card-portrait" src={artwork[kind]} alt="" draggable={false} />
                {locked && (
                  <span className="weave-card-pin">
                    <LockKeyholeIcon aria-hidden="true" />
                    {gt("Locked")}
                  </span>
                )}
                <span className="weave-card-name">
                  {entry.displayName}
                  {duplicateName && (
                    <small className="block truncate font-normal">{entry.instanceId}</small>
                  )}
                </span>
              </Toolbar.Button>
            );
          })}
        </Toolbar.Root>
      )}
    </>
  );
}
