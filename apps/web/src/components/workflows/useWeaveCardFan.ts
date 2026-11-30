import EmblaCarousel, { type EmblaCarouselType } from "embla-carousel";
import { useLayoutEffect, useRef, useState } from "react";

// Embla owns the horizontal travel, including momentum, snap positions and drag/click separation.
// Rotate the button inside each slide; rotating the measured slide would distort the next snap.
function paintFan(api: EmblaCarouselType) {
  const slides = api.slideNodes();
  const position = Math.max(
    0,
    Math.min(slides.length - 1, api.scrollProgress() * (slides.length - 1)),
  );
  const center = Math.round(position);
  slides.forEach((slide, index) => {
    const card = slide.firstElementChild as HTMLButtonElement | null;
    if (!card) return;
    const offset = index - position;
    const distance = Math.min(Math.abs(offset), 3.5);
    const angle = Math.sign(offset) * Math.min(34, distance * 14);
    card.style.setProperty("--fan-angle", angle.toFixed(2) + "deg");
    card.style.setProperty("--fan-yaw", (-angle * 0.34).toFixed(2) + "deg");
    card.style.setProperty("--fan-drop", Math.min(32, distance * distance * 8).toFixed(2) + "px");
    card.style.setProperty("--fan-scale", String(1 - distance * 0.043));
    card.dataset.fanCentered = String(index === center);
    slide.style.zIndex = String(1000 - Math.round(distance * 100));
    if (index === center) api.rootNode().dataset.fanCenter = card.dataset.modelPickerProvider;
  });
}

export function useWeaveCardFan(gallery: boolean, count: number, startIndex: number) {
  const viewport = useRef<HTMLDivElement>(null);
  const carousel = useRef<EmblaCarouselType | null>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the snap engine measures the real viewport before the fan is painted
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node || !gallery || !count) return;
    const api = EmblaCarousel(node, {
      align: "center",
      containScroll: false,
      slidesToScroll: 1,
      startIndex,
      dragThreshold: 6,
      watchFocus: false,
      breakpoints: { "(prefers-reduced-motion: reduce)": { duration: 0 } },
    });
    carousel.current = api;
    const sync = () => {
      const start = !api.canScrollPrev();
      const end = !api.canScrollNext();
      setEdges((old) => (old.start === start && old.end === end ? old : { start, end }));
    };
    const down = () => {
      node.dataset.dragging = "true";
    };
    const up = () => {
      delete node.dataset.dragging;
    };
    api
      .on("scroll", paintFan)
      .on("settle", paintFan)
      .on("reInit", paintFan)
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
      const now = performance.now();
      if (now - lastWheel > 160 || Math.sign(delta) !== Math.sign(wheelDistance)) wheelDistance = 0;
      lastWheel = now;
      wheelDistance += delta * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientWidth : 1);
      if (Math.abs(wheelDistance) < 54) return;
      if (wheelDistance > 0) api.scrollNext();
      else api.scrollPrev();
      wheelDistance = 0;
    };
    node.addEventListener("wheel", wheel, { passive: false });
    paintFan(api);
    sync();
    return () => {
      node.removeEventListener("wheel", wheel);
      up();
      delete node.dataset.fanCenter;
      carousel.current = null;
      api.destroy();
    };
  }, [count, gallery, startIndex]);
  return { viewport, carousel, edges };
}
