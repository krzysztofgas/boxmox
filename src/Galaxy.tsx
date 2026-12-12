import { useEffect, useRef } from "react";

const count = 360;
const layers = [
  { depth: 0.25, size: 0.8, color: "#a5b4fc" },
  { depth: 0.55, size: 1.1, color: "#e9d5ff" },
  { depth: 1, size: 1.6, color: "#cffafe" },
];

export default function Galaxy({ still }: { still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const stars = new Float32Array(count * 3);
    for (let i = 0; i < stars.length; i += 3) {
      stars[i] = Math.random();
      stars[i + 1] = Math.random();
      stars[i + 2] = Math.random() * Math.PI * 2;
    }

    let w = 0;
    let h = 0;
    let raf = 0;
    let last = 0;
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      for (let l = 0; l < layers.length; l++) {
        const { depth, size, color } = layers[l];
        ctx.fillStyle = color;
        const dx = t * 4 * depth - px * 36 * depth;
        const dy = t * 1.5 * depth - py * 24 * depth;
        for (let i = l * 3; i < stars.length; i += layers.length * 3) {
          const x = (((stars[i] * w + dx) % w) + w) % w;
          const y = (((stars[i + 1] * h + dy) % h) + h) % h;
          ctx.globalAlpha = (0.3 + 0.5 * depth) * (0.75 + 0.25 * Math.sin(t * 1.3 + stars[i + 2]));
          ctx.fillRect(x, y, size, size);
        }
      }
    };

    const resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      w = innerWidth;
      h = innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (still) draw(0);
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return;
      last = now;
      px += (tx - px) * 0.08;
      py += (ty - py) * 0.08;
      draw(now / 1000);
    };

    const onPointer = (e: PointerEvent) => {
      tx = e.clientX / w - 0.5;
      ty = e.clientY / h - 0.5;
    };

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && document.hasFocus()) raf = requestAnimationFrame(frame);
    };

    resize();
    window.addEventListener("resize", resize);
    if (!still) {
      window.addEventListener("pointermove", onPointer, { passive: true });
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("focus", onVisibility);
      window.addEventListener("blur", onVisibility);
      onVisibility();
    }
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
      window.removeEventListener("blur", onVisibility);
    };
  }, [still]);

  return <canvas ref={ref} className="galaxy" aria-hidden />;
}
