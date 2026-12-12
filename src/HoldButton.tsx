import { CSSProperties, KeyboardEvent, ReactNode, useEffect, useRef, useState } from "react";
import "./HoldButton.css";

type Props = {
  children: ReactNode;
  label: string;
  onConfirm: () => void;
  className?: string;
  disabled?: boolean;
};

const duration = 1200;

const holdKey = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";

export default function HoldButton({ children, label, onConfirm, className = "", disabled }: Props) {
  const [holding, setHolding] = useState(false);
  const [armed, setArmed] = useState(false);
  const confirm = useRef(onConfirm);
  confirm.current = onConfirm;

  useEffect(() => {
    if (!holding) return;
    if (disabled) return setHolding(false);
    const timer = setTimeout(() => {
      setHolding(false);
      confirm.current();
    }, duration);
    return () => clearTimeout(timer);
  }, [holding, disabled]);

  return (
    <button
      type="button"
      className={`hold ${holding ? "holding" : ""} ${className}`}
      style={{ "--hold-duration": `${duration}ms` } as CSSProperties}
      disabled={disabled}
      aria-label={armed ? `Press again to ${label}` : `Hold to ${label}`}
      title={`Hold to ${label}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        setHolding(true);
      }}
      onPointerUp={() => setHolding(false)}
      onPointerLeave={() => setHolding(false)}
      onPointerCancel={() => setHolding(false)}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (!holdKey(e)) return;
        e.preventDefault();
        if (!e.repeat) setHolding(true);
      }}
      onKeyUp={(e) => {
        if (!holdKey(e)) return;
        e.preventDefault();
        setHolding(false);
      }}
      onClick={(e) => {
        if (e.detail) return;
        if (armed) confirm.current();
        setArmed(!armed);
      }}
      onBlur={() => {
        setHolding(false);
        setArmed(false);
      }}
    >
      {children}
    </button>
  );
}
