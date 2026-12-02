import { Toolbar } from "@base-ui/react/toolbar";
import type { ProviderInstanceId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GalleryHorizontalEndIcon,
  InfoIcon,
  ShuffleIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { type CSSProperties, useState } from "react";
import {
  handleHoloCardPointerLeave,
  handleHoloCardPointerMove,
  useWeaveCardFan,
} from "./useWeaveCardFan";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";
import { syncBrowserChromeTheme } from "../../hooks/useTheme";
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
export type RoleCardArtKind = keyof typeof artwork;
type Art = RoleCardArtKind;

export interface RoleCardMeta {
  readonly rarity: "SP" | "SSR" | "SR";
  readonly stars: number;
  readonly epithet: string;
  readonly aura: string;
  readonly secondaryAura: string;
}

const ROLE_CARD_META: Readonly<Record<Art, RoleCardMeta>> = {
  antigravity: {
    rarity: "SP",
    stars: 5,
    epithet: "星渊 · 跃迁者",
    aura: "#9b7aff",
    secondaryAura: "#f28fd4",
  },
  claude: {
    rarity: "SSR",
    stars: 5,
    epithet: "绯月 · 宫廷大小姐",
    aura: "#e86f4c",
    secondaryAura: "#f4c97a",
  },
  codex: {
    rarity: "SSR",
    stars: 5,
    epithet: "苍穹 · 银龙",
    aura: "#5ee2c4",
    secondaryAura: "#c2b0ff",
  },
  dsh: {
    rarity: "SSR",
    stars: 5,
    epithet: "深海 · 鲸歌",
    aura: "#4db8ff",
    secondaryAura: "#9ad8ff",
  },
  custom: {
    rarity: "SR",
    stars: 4,
    epithet: "秘境 · 档案师",
    aura: "#c48ef5",
    secondaryAura: "#e8c78a",
  },
};

function WeaveTarotMoon() {
  return (
    <svg
      className="weave-card-moon"
      viewBox="0 0 300 435"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Ambient lunar mist disc */}
      <circle className="weave-moon-halo" cx="150" cy="158" r="96" />
      {/* Outer gilded celestial ring */}
      <circle
        className="weave-moon-orbit"
        cx="150"
        cy="158"
        r="92"
        pathLength={1}
        strokeWidth="1.2"
      />
      {/* Luminous outer crescent arc */}
      <path
        className="weave-moon-crescent"
        d="M 150 74 A 84 84 0 1 0 218 208 A 70 70 0 1 1 150 74 Z"
      />
      {/* Glowing lunar orb core */}
      <circle className="weave-moon-core" cx="156" cy="158" r="68" />
      {/* Subtle misty cloud arcs inside the moon */}
      <path
        className="weave-moon-cloud"
        d="M 96 142 C 118 128, 146 132, 168 124 C 188 117, 206 122, 218 134"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        className="weave-moon-cloud"
        d="M 104 176 C 128 164, 152 172, 180 162 C 198 156, 210 160, 220 168"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

function WeaveTarotRibbons() {
  return (
    <svg
      className="weave-card-ribbons"
      viewBox="0 0 300 435"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Soft luminous ribbon glows */}
      <path
        className="weave-ribbon-glow"
        pathLength={1}
        d="M -12 308 C 52 252, 128 286, 178 336 C 216 374, 258 360, 312 316"
      />
      <path
        className="weave-ribbon-glow weave-ribbon-delay-1"
        pathLength={1}
        d="M -8 358 C 68 320, 126 302, 188 342 C 234 372, 272 396, 308 384"
      />
      <path
        className="weave-ribbon-glow weave-ribbon-delay-2"
        pathLength={1}
        d="M 28 272 C 88 310, 146 370, 226 356 C 266 349, 286 322, 272 296"
      />
      {/* Crisp luminous filigree core filaments */}
      <path
        className="weave-ribbon-core"
        pathLength={1}
        d="M -12 308 C 52 252, 128 286, 178 336 C 216 374, 258 360, 312 316"
      />
      <path
        className="weave-ribbon-core weave-ribbon-delay-1"
        pathLength={1}
        d="M -8 358 C 68 320, 126 302, 188 342 C 234 372, 272 396, 308 384"
      />
      <path
        className="weave-ribbon-core weave-ribbon-delay-2"
        pathLength={1}
        d="M 28 272 C 88 310, 146 370, 226 356 C 266 349, 286 322, 272 296"
      />
      {/* Delicate gold filigree swirl accent on bottom-left */}
      <path
        className="weave-ribbon-gold"
        pathLength={1}
        d="M 16 392 C 42 354, 88 348, 124 376 C 148 394, 184 402, 214 388"
      />
    </svg>
  );
}

function WeaveTarotFrame() {
  return (
    <svg
      className="weave-card-tarot-frame"
      viewBox="0 0 300 435"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Outer antique-gold double border */}
      <path
        className="weave-tarot-line"
        pathLength={1}
        d="M 22 14 H 112 M 188 14 H 278 M 286 22 V 413 M 278 421 H 22 M 14 413 V 22"
        strokeWidth="1.25"
      />
      <path
        className="weave-tarot-line weave-tarot-line-inner"
        pathLength={1}
        d="M 28 24 H 104 M 196 24 H 272 M 276 34 V 398 M 266 411 H 34 M 24 398 V 34"
        strokeWidth="0.85"
      />

      {/* Ornate Art-Nouveau top corner arches */}
      <path
        className="weave-tarot-line"
        pathLength={1}
        d="M 14 22 C 14 14, 22 14, 22 14 M 14 54 C 14 32, 30 22, 54 22 C 40 34, 34 46, 24 68"
        strokeWidth="1.15"
      />
      <path
        className="weave-tarot-line"
        pathLength={1}
        d="M 286 22 C 286 14, 278 14, 278 14 M 286 54 C 286 32, 270 22, 246 22 C 260 34, 266 46, 276 68"
        strokeWidth="1.15"
      />
      {/* Upper cathedral wing arches sweeping toward the center crest */}
      <path
        className="weave-tarot-line"
        pathLength={1}
        d="M 24 72 C 40 44, 68 38, 108 32 M 276 72 C 260 44, 232 38, 192 32"
        strokeWidth="1"
      />

      {/* Crowned Winged Celestial Star Emblem (top center) */}
      <g className="weave-tarot-crest">
        {/* Left & right gilded wings */}
        <path
          className="weave-tarot-line"
          pathLength={1}
          d="M 134 26 C 122 16, 106 14, 96 22 C 106 24, 114 28, 124 34 C 114 34, 104 36, 98 42 C 110 42, 124 40, 136 34"
          strokeWidth="1.15"
        />
        <path
          className="weave-tarot-line"
          pathLength={1}
          d="M 166 26 C 178 16, 194 14, 204 22 C 194 24, 186 28, 176 34 C 186 34, 196 36, 202 42 C 190 42, 176 40, 164 34"
          strokeWidth="1.15"
        />
        {/* Medallion halo behind star */}
        <circle className="weave-tarot-medallion" cx="150" cy="27" r="14" strokeWidth="1.1" />
        {/* Radiant 4-point celestial star */}
        <path
          className="weave-tarot-star"
          d="M 150 9 L 154.5 22.5 L 168 27 L 154.5 31.5 L 150 45 L 145.5 31.5 L 132 27 L 145.5 22.5 Z"
        />
        <circle className="weave-tarot-star-core" cx="150" cy="27" r="2.6" />
      </g>

      {/* Side vertical diamond filigree pendants */}
      <path
        className="weave-tarot-gem"
        d="M 19 102 L 22 108 L 19 114 L 16 108 Z M 281 102 L 284 108 L 281 114 L 278 108 Z"
      />
      <path
        className="weave-tarot-gem"
        d="M 19 214 L 21.5 219 L 19 224 L 16.5 219 Z M 281 214 L 283.5 219 L 281 224 L 278.5 219 Z"
      />

      {/* Bottom Art-Nouveau fan corners */}
      <path
        className="weave-tarot-line"
        pathLength={1}
        d="M 14 413 C 14 421, 22 421, 22 421 M 14 388 A 28 28 0 0 1 42 421 M 14 402 L 34 402 M 22 421 L 28 394"
        strokeWidth="1.1"
      />
      <path
        className="weave-tarot-line"
        pathLength={1}
        d="M 286 413 C 286 421, 278 421, 278 421 M 286 388 A 28 28 0 0 0 258 421 M 286 402 L 266 402 M 278 421 L 272 394"
        strokeWidth="1.1"
      />
    </svg>
  );
}

const BURST_PARTICLES = Array.from({ length: 12 }, (_, idx) => {
  const angle = idx * 30;
  const radius = idx % 2 === 0 ? 108 : 74;
  return {
    id: idx,
    angle,
    radius,
    delay: (idx % 4) * 18,
    size: idx % 3 === 0 ? 11 : 7,
  };
});

export function roleCardPortrait(kind: Art): string {
  return artwork[kind];
}

export function roleCardMeta(kind: Art): RoleCardMeta {
  return ROLE_CARD_META[kind];
}

export function applyWeaveShellTheme(art: Art) {
  if (typeof document === "undefined") return;
  const meta = ROLE_CARD_META[art];
  const root = document.documentElement;
  root.setAttribute("data-weave-planner-theme", art);
  root.style.setProperty("--weave-shell-aura", meta.aura);
  root.style.setProperty("--weave-shell-aura-2", meta.secondaryAura);
  try {
    window.localStorage.setItem("weave:planner-theme", art);
  } catch {}
  syncBrowserChromeTheme();
  void Promise.resolve(window.desktopBridge?.setTheme?.("dark")).catch(() => undefined);
}

export function roleCardArt(entry: ProviderInstanceEntry, config: unknown): Art {
  if (entry.driverKind === "codex") return "codex";
  if (entry.driverKind === "claudeAgent") return "claude";
  if (entry.driverKind === "antigravity") return "antigravity";
  if (entry.driverKind !== "acpRegistry") return "custom";
  const local = config && typeof config === "object" ? config : null;
  if (local && "gateway" in local) {
    const name = entry.displayName.trim();
    if (/^(?:ds|dsh|deep[ -]?seek|深度求索)(?:$|[\s._/-])/iu.test(name)) return "dsh";
    if (/^codex(?:$|[\s._/-])/iu.test(name)) return "codex";
    if (/^claude(?:$|[\s._/-])/iu.test(name)) return "claude";
    if (/^(?:antigravity|gemini|反重力)(?:$|[\s._/-])/iu.test(name)) return "antigravity";
    return "custom";
  }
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
  const gallery = props.view === "gallery";
  const selectedIndex = props.entries.findIndex(
    (entry) => entry.instanceId === props.selectedInstanceId,
  );
  const selected = props.entries[selectedIndex];
  const count = props.entries.length;
  // Rotate the presentation order once around the selected service. Even the first provider
  // in the saved catalogue can open between two neighbours without cloning any controls.
  const center = count > 2 ? Math.floor((count - 1) / 2) : Math.max(0, selectedIndex);
  const start = count ? (Math.max(0, selectedIndex) - center + count) % count : 0;
  const cards = gallery
    ? [...props.entries.slice(start), ...props.entries.slice(0, start)]
    : selected
      ? [selected]
      : [];
  const { track, viewport, carousel, edges, activeIndex, spinning, spinToRandom } = useWeaveCardFan(
    gallery,
    count,
    center,
  );
  const [burstKey, setBurstKey] = useState(0);

  const readyCardIndices = cards.reduce<number[]>((acc, entry, idx) => {
    const unavailable = !isProviderInstancePickerReady(entry);
    const contextDisabled = props.disabledIds?.has(entry.instanceId);
    const disabled =
      contextDisabled || (unavailable && !props.selectableUnavailableIds?.has(entry.instanceId));
    if (!disabled) acc.push(idx);
    return acc;
  }, []);

  const focusedEntry = gallery ? (cards[activeIndex] ?? selected ?? cards[0]) : selected;
  const stageArt: Art = focusedEntry ? props.deck.artwork(focusedEntry) : "antigravity";
  const stageMeta = ROLE_CARD_META[stageArt];

  const handleCardActivate = (instanceId: ProviderInstanceId, locked: boolean) => {
    setBurstKey((n) => n + 1);
    if (locked) return;
    props.onSelect(instanceId);
  };

  return (
    <>
      <div
        className="weave-cards-head"
        style={
          {
            "--weave-stage-aura": stageMeta.aura,
            "--weave-stage-aura-2": stageMeta.secondaryAura,
          } as CSSProperties
        }
      >
        {gallery ? (
          <div className="weave-cards-title-group">
            <span className="weave-cards-crest" aria-hidden="true">
              ✦
            </span>
            <h2>{props.deck.title}</h2>
            {focusedEntry && (
              <span className="weave-cards-focused-pill">
                <span className="weave-rarity-mini" data-rarity={stageMeta.rarity}>
                  {stageMeta.rarity}
                </span>
                <span className="truncate">{focusedEntry.displayName}</span>
              </span>
            )}
          </div>
        ) : (
          <Button type="button" variant="ghost" size="xs" onClick={props.onBrowse}>
            <GalleryHorizontalEndIcon aria-hidden="true" />
            {gt("Browse provider cards")}
          </Button>
        )}
        <div className="weave-cards-actions">
          {gallery && readyCardIndices.length > 1 && (
            <SharedTooltipTrigger
              label={gt("随机召唤一名可用角色")}
              render={
                <button
                  type="button"
                  className="weave-gacha-roll-btn"
                  disabled={spinning}
                  onClick={() => spinToRandom(readyCardIndices)}
                />
              }
            >
              <ShuffleIcon aria-hidden="true" className={spinning ? "animate-spin" : undefined} />
              <span>{gt("随机召唤")}</span>
            </SharedTooltipTrigger>
          )}
          {props.view === "locked" && props.onClose && (
            <button type="button" className="weave-gacha-confirm-btn" onClick={props.onClose}>
              <CheckIcon aria-hidden="true" />
              <span>{gt("完成配置")}</span>
            </button>
          )}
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
          {gallery && count > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={gt("Previous provider")}
                disabled={edges.start}
                onClick={() => carousel.current?.scrollPrev()}
              >
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={gt("Next provider")}
                disabled={edges.end}
                onClick={() => carousel.current?.scrollNext()}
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
          data-stage-art={stageArt}
          data-spinning={spinning ? "true" : undefined}
          style={
            {
              "--weave-stage-aura": stageMeta.aura,
              "--weave-stage-aura-2": stageMeta.secondaryAura,
            } as CSSProperties
          }
        >
          <span className="weave-stage-rings" aria-hidden="true" />
          {burstKey > 0 && !gallery && (
            <div key={burstKey} className="weave-summon-burst" aria-hidden="true">
              <span className="weave-summon-ring" />
              <span className="weave-summon-ring weave-summon-ring-outer" />
              <span className="weave-summon-core-flash" />
              {BURST_PARTICLES.map((p) => (
                <span
                  key={p.id}
                  className="weave-summon-spark"
                  style={
                    {
                      "--spark-angle": `${p.angle}deg`,
                      "--spark-dist": `${p.radius}px`,
                      "--spark-delay": `${p.delay}ms`,
                      "--spark-size": `${p.size}px`,
                    } as CSSProperties
                  }
                />
              ))}
            </div>
          )}

          {/* Dedicated Embla viewport: its ONLY child must be .weave-fan-hand so snap & centering stay exact */}
          <div ref={viewport} className="weave-card-viewport">
            <div className="weave-fan-hand">
              {cards.map((entry, index) => {
                const locked = !gallery && selected?.instanceId === entry.instanceId;
                const kind = props.deck.artwork(entry);
                const meta = ROLE_CARD_META[kind];
                const duplicateName = props.entries.some(
                  (other) =>
                    other.instanceId !== entry.instanceId &&
                    other.displayName === entry.displayName,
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
                  <div className="weave-fan-slide" key={entry.instanceId}>
                    <Toolbar.Button
                      type="button"
                      className="weave-provider-card"
                      data-model-picker-provider={entry.instanceId}
                      data-art={kind}
                      data-rarity={meta.rarity}
                      data-summoned={locked && burstKey > 0 ? "true" : undefined}
                      style={
                        {
                          ...(accent ? { "--weave-accent": accent } : {}),
                          "--weave-aura-2": meta.secondaryAura,
                          "--reveal-delay": `${Math.min(3, Math.abs(index - center)) * 120}ms`,
                        } as CSSProperties
                      }
                      disabled={disabled}
                      aria-label={disabled ? notice : accessibleName}
                      aria-pressed={locked}
                      title={notice}
                      onPointerMove={disabled ? undefined : handleHoloCardPointerMove}
                      onPointerLeave={disabled ? undefined : handleHoloCardPointerLeave}
                      onFocus={(event) => {
                        if (gallery && event.currentTarget.matches(":focus-visible")) {
                          carousel.current?.scrollTo(index, true);
                        }
                      }}
                      onKeyDown={(event) => {
                        if (!gallery || disabled || (event.key !== "Enter" && event.key !== " "))
                          return;
                        // Embla suppresses the next mouse click after a drag. Activate keyboard
                        // selections independently, including when that drag ended off the card.
                        event.preventDefault();
                        if (!event.repeat) handleCardActivate(entry.instanceId, false);
                      }}
                      onClick={() => handleCardActivate(entry.instanceId, locked)}
                    >
                      <span className="weave-card-aurora" aria-hidden="true" />
                      <WeaveTarotMoon />
                      <span className="weave-card-portrait-wrap" aria-hidden="true">
                        <img
                          className="weave-card-portrait"
                          src={artwork[kind]}
                          alt=""
                          draggable={false}
                        />
                      </span>
                      <WeaveTarotRibbons />
                      <span className="weave-card-motes" aria-hidden="true" />
                      <span className="weave-card-holo" aria-hidden="true" />
                      <span className="weave-card-glare" aria-hidden="true" />
                      <WeaveTarotFrame />
                      <span className="weave-card-top-bar" aria-hidden="true">
                        <span className="weave-card-rarity" data-rarity={meta.rarity}>
                          {meta.rarity}
                        </span>
                        <span className="weave-card-stars">{"★".repeat(meta.stars)}</span>
                      </span>
                      <span className="weave-card-name">
                        <span className="weave-card-epithet" aria-hidden="true">
                          {meta.epithet}
                        </span>
                        <span className="weave-card-title">{entry.displayName}</span>
                        {duplicateName && (
                          <small className="block truncate font-normal opacity-80">
                            {entry.instanceId}
                          </small>
                        )}
                      </span>
                    </Toolbar.Button>
                  </div>
                );
              })}
            </div>
          </div>

          {gallery && count > 1 && (
            <>
              <button
                type="button"
                tabIndex={-1}
                className="weave-stage-nav weave-stage-nav-prev"
                aria-label={gt("Previous provider")}
                disabled={edges.start}
                onClick={(event) => {
                  event.stopPropagation();
                  carousel.current?.scrollPrev();
                }}
              >
                <ChevronLeftIcon aria-hidden="true" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                className="weave-stage-nav weave-stage-nav-next"
                aria-label={gt("Next provider")}
                disabled={edges.end}
                onClick={(event) => {
                  event.stopPropagation();
                  carousel.current?.scrollNext();
                }}
              >
                <ChevronRightIcon aria-hidden="true" />
              </button>
              <div className="weave-stage-footer">
                <div className="weave-stage-dots" aria-hidden="true">
                  {cards.map((entry, idx) => (
                    <button
                      key={entry.instanceId}
                      type="button"
                      tabIndex={-1}
                      className="weave-stage-dot"
                      data-active={idx === activeIndex ? "true" : undefined}
                      onClick={(event) => {
                        event.stopPropagation();
                        carousel.current?.scrollTo(idx);
                      }}
                    />
                  ))}
                </div>
                <p className="weave-stage-hint">
                  {gt("拖动、滚轮或点击两侧箭头滑动 · 点击彩卡召唤并装配模型")}
                </p>
              </div>
            </>
          )}
        </Toolbar.Root>
      )}
    </>
  );
}
