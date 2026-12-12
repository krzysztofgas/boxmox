import { useEffect } from "react";

export default function Welcome({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  return (
    <main className="welcome" aria-labelledby="welcome-title">
      <span className="warp" aria-hidden />
      <button className="ghost skip" onClick={onDone}>
        Skip
      </button>
      <span className="logo big" aria-hidden />
      <h1 id="welcome-title" aria-label="boxmox">
        {[..."boxmox"].map((c, i) => (
          <span key={i} aria-hidden style={{ animationDelay: `${900 + i * 60}ms` }}>
            {c}
          </span>
        ))}
      </h1>
      <p className="muted">Your Proxmox containers, one calm window away.</p>
      <button className="primary" autoFocus onClick={onDone}>
        Get started
      </button>
    </main>
  );
}
