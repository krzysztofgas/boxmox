import { ReactNode, useCallback, useEffect, useRef, useState } from "react";

type Props = { label: string; onClose: () => void; wide?: boolean; locked?: boolean; children: (close: () => void) => ReactNode };

export default function Sheet({ label, onClose, wide, locked, children }: Props) {
  const [closing, setClosing] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const [opener] = useState(() => document.activeElement as HTMLElement | null);

  useEffect(() => {
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    return () => (opener?.isConnected ? opener : document.querySelector<HTMLElement>(".topbar .primary"))?.focus();
  }, [opener]);

  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus();
  });

  const close = useCallback(() => {
    setClosing(true);
    setTimeout(onClose, 220);
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !locked && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, locked]);

  return (
    <div className={`backdrop ${closing ? "closing" : ""}`} onMouseDown={(e) => e.detail < 2 && e.target === e.currentTarget && !locked && close()}>
      <section ref={ref} tabIndex={-1} className={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal aria-label={label}>
        {children(close)}
      </section>
    </div>
  );
}
