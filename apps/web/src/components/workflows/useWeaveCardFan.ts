import EmblaCarousel, { type EmblaCarouselType } from "embla-carousel";
import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef, useState } from "react";

// Embla owns the horizontal travel, including momentum, snap positions and drag/click separation.
// Rotate the button inside each slide; rotating the measured slide would distort the next snap.
function paintFan(api: EmblaCarouselType, trackNode: HTMLElement | null) {
  const slides = api.slideNodes();
  const count = slides.length;
  if (count === 0) return;

  const snaps = api.scrollSnapList();
  const rawProgress = api.scrollProgress();
  let position = 0;
  if (snaps.length > 1) {
    const first = snaps[0] ?? 0;
    const last = snaps[snaps.length - 1] ?? 1;
    const span = last - first || 1;
    position = Math.max(0, Math.min(count - 1, ((rawProgress - first) / span) * (count - 1)));
  }

  let centerIdx = 0;
  let minDistance = Number.POSITIVE_INFINITY;

  slides.forEach((slide, index) => {
    const card = slide.firstElementChild as HTMLButtonElement | null;
    if (!card) return;
    const offset = index - position;
    const absOffset = Math.abs(offset);
    if (absOffset < minDistance) {
      minDistance = absOffset;
      centerIdx = index;
    }
    const distance = Math.min(absOffset, 3.2);
    const angle = Math.sign(offset) * Math.min(20, distance * 9.5);
    const yaw = -Math.sign(offset) * Math.min(28, distance * 13);
    const drop = Math.min(34, distance * distance * 9.5);
    const scale = Math.max(0.76, 1.06 - distance * 0.11);
    const dim = Math.min(0.45, distance * 0.18);

    card.style.setProperty("--fan-angle", angle.toFixed(2) + "deg");
    card.style.setProperty("--fan-yaw", yaw.toFixed(2) + "deg");
    card.style.setProperty("--fan-drop", drop.toFixed(2) + "px");
    card.style.setProperty("--fan-scale", scale.toFixed(4));
    card.style.setProperty("--fan-dim", dim.toFixed(3));
    slide.style.zIndex = String(1000 - Math.round(distance * 100));
  });

  slides.forEach((slide, index) => {
    const card = slide.firstElementChild as HTMLButtonElement | null;
    if (!card) return;
    const isCenter = index === centerIdx;
    card.dataset.fanCentered = String(isCenter);
    if (isCenter) {
      const target = trackNode ?? api.rootNode();
      target.dataset.fanCenter = card.dataset.modelPickerProvider;
      if (card.dataset.art) target.dataset.fanArt = card.dataset.art;
    }
  });
}

function clearTimerRef(timerRef: { current: number | null }) {
  if (timerRef.current !== null) {
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }
}

export function useWeaveCardFan(gallery: boolean, count: number, startIndex: number) {
  const track = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const carousel = useRef<EmblaCarouselType | null>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const [activeIndex, setActiveIndex] = useState(startIndex);
  const [spinning, setSpinning] = useState(false);
  const spinTimerRef = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the snap engine measures the real viewport before the fan is painted
  useLayoutEffect(() => {
    const node = viewport.current;
    const host = track.current;
    if (!node || !gallery || !count) return;
    const api = EmblaCarousel(node, {
      align: "center",
      containScroll: false,
      loop: false,
      slidesToScroll: 1,
      startIndex,
      dragThreshold: 5,
      duration: 24,
      watchFocus: false,
      breakpoints: { "(prefers-reduced-motion: reduce)": { duration: 0 } },
    });
    carousel.current = api;
    const paint = () => paintFan(api, host);
    const sync = () => {
      const start = !api.canScrollPrev();
      const end = !api.canScrollNext();
      setEdges((old) => (old.start === start && old.end === end ? old : { start, end }));
      setActiveIndex(api.selectedScrollSnap());
    };
    const down = () => {
      clearTimerRef(spinTimerRef);
      setSpinning(false);
      if (host) host.dataset.dragging = "true";
      node.dataset.dragging = "true";
    };
    const up = () => {
      if (host) delete host.dataset.dragging;
      delete node.dataset.dragging;
    };
    api
      .on("scroll", paint)
      .on("settle", paint)
      .on("reInit", paint)
      .on("select", sync)
      .on("reInit", sync)
      .on("pointerDown", down)
      .on("pointerUp", up);

    let wheelDistance = 0;
    let lastWheel = 0;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta || (delta > 0 ? !api.canScrollNext() : !api.canScrollPrev())) return;
      e.preventDefault();
      clearTimerRef(spinTimerRef);
      setSpinning(false);
      const now = performance.now();
      if (now - lastWheel > 170 || Math.sign(delta) !== Math.sign(wheelDistance)) wheelDistance = 0;
      lastWheel = now;
      wheelDistance += delta * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientWidth : 1);
      if (Math.abs(wheelDistance) < 38) return;
      if (wheelDistance > 0) api.scrollNext();
      else api.scrollPrev();
      wheelDistance = 0;
    };
    const wheelTarget = host ?? node;
    wheelTarget.addEventListener("wheel", wheel, { passive: false });
    paint();
    sync();
    // Re-paint once after initial modal opening transition settles so centering is always exact.
    const settleRaf = window.requestAnimationFrame(() => {
      api.reInit();
      paint();
      sync();
    });
    return () => {
      window.cancelAnimationFrame(settleRaf);
      clearTimerRef(spinTimerRef);
      setSpinning(false);
      wheelTarget.removeEventListener("wheel", wheel);
      up();
      if (host) {
        delete host.dataset.fanCenter;
        delete host.dataset.fanArt;
      }
      carousel.current = null;
      api.destroy();
    };
  }, [count, gallery, startIndex]);

  function spinToRandom(readyIndices: ReadonlyArray<number>) {
    const api = carousel.current;
    if (!api || readyIndices.length === 0) return;
    clearTimerRef(spinTimerRef);
    const current = api.selectedScrollSnap();
    const pool = readyIndices.filter((idx) => idx !== current);
    const target =
      pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)]! : readyIndices[0]!;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || count <= 2) {
      api.scrollTo(target);
      return;
    }
    setSpinning(true);
    const totalSteps = Math.min(6, Math.max(3, count + 1));
    let step = 0;
    let cursor = current;
    const tick = () => {
      step += 1;
      if (step < totalSteps) {
        cursor = (cursor + 1) % count;
        api.scrollTo(cursor);
        spinTimerRef.current = window.setTimeout(tick, 85 + step * 35);
      } else {
        api.scrollTo(target);
        spinTimerRef.current = window.setTimeout(() => {
          spinTimerRef.current = null;
          setSpinning(false);
        }, 240);
      }
    };
    tick();
  }

  return { track, viewport, carousel, edges, activeIndex, spinning, spinToRandom };
}

interface HoloTiltState {
  raf: number | null;
  tx: number;
  ty: number;
  cx: number;
  cy: number;
  active: boolean;
}

const holoTiltStates = new WeakMap<HTMLElement, HoloTiltState>();

function ensureTiltState(el: HTMLElement): HoloTiltState {
  let state = holoTiltStates.get(el);
  if (!state) {
    state = { raf: null, tx: 0.5, ty: 0.5, cx: 0.5, cy: 0.5, active: false };
    holoTiltStates.set(el, state);
  }
  return state;
}

function scheduleTiltPaint(el: HTMLElement) {
  const state = ensureTiltState(el);
  if (state.raf !== null) return;
  const step = () => {
    state.cx += (state.tx - state.cx) * 0.18;
    state.cy += (state.ty - state.cy) * 0.18;

    const dx = state.cx - 0.5;
    const dy = state.cy - 0.5;
    const dist = Math.min(1, Math.hypot(dx, dy) * 2);
    const tiltX = (-dy * 22).toFixed(2);
    const tiltY = (dx * 24).toFixed(2);
    const px = (state.cx * 100).toFixed(2);
    const py = (state.cy * 100).toFixed(2);
    const bgX = (50 + dx * 44).toFixed(2);
    const bgY = (50 + dy * 44).toFixed(2);
    const portraitX = (-dx * 9).toFixed(2);
    const portraitY = (-dy * 7).toFixed(2);

    el.style.setProperty("--pointer-x", `${px}%`);
    el.style.setProperty("--pointer-y", `${py}%`);
    el.style.setProperty("--bg-x", `${bgX}%`);
    el.style.setProperty("--bg-y", `${bgY}%`);
    el.style.setProperty("--tilt-x", `${tiltX}deg`);
    el.style.setProperty("--tilt-y", `${tiltY}deg`);
    el.style.setProperty("--portrait-x", `${portraitX}px`);
    el.style.setProperty("--portrait-y", `${portraitY}px`);
    el.style.setProperty("--pointer-from-center", dist.toFixed(3));
    el.style.setProperty("--holo-opacity", state.active ? "1" : "0");

    const settled = Math.abs(state.tx - state.cx) < 0.002 && Math.abs(state.ty - state.cy) < 0.002;
    if (state.active || !settled) {
      state.raf = window.requestAnimationFrame(step);
    } else {
      state.raf = null;
      el.style.setProperty("--tilt-x", "0deg");
      el.style.setProperty("--tilt-y", "0deg");
      el.style.setProperty("--portrait-x", "0px");
      el.style.setProperty("--portrait-y", "0px");
    }
  };
  state.raf = window.requestAnimationFrame(step);
}

/**
 * Smooth rAF-interpolated 3D holographic pointer tilt (pokemon-cards-css style).
 * Updates CSS custom properties directly on the card element with zero React re-renders.
 */
export function handleHoloCardPointerMove(event: ReactPointerEvent<HTMLElement>) {
  const el = event.currentTarget;
  if (el.closest("[data-dragging='true']")) return;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const state = ensureTiltState(el);
  state.tx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  state.ty = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  state.active = true;
  scheduleTiltPaint(el);
}

export function handleHoloCardPointerLeave(event: ReactPointerEvent<HTMLElement>) {
  const el = event.currentTarget;
  const state = ensureTiltState(el);
  state.tx = 0.5;
  state.ty = 0.5;
  state.active = false;
  scheduleTiltPaint(el);
}
