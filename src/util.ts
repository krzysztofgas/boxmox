import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "./api";

const units = ["B", "KiB", "MiB", "GiB", "TiB"];

export const bytes = (n = 0) => {
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i && n < 10 ? 1 : 0)} ${units[i]}`;
};

export const percent = (used = 0, total = 0) => (total > 0 ? Math.min(100, (used / total) * 100) : 0);

export const uptime = (s = 0) => {
  if (s <= 0) return "—";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m` : "<1m";
};

export function usePoll<T>(load: () => Promise<T>, ms: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const loadRef = useRef(load);
  loadRef.current = load;

  const refresh = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setError(undefined);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: number;
    const tick = async () => {
      await refresh();
      if (alive) timer = window.setTimeout(tick, ms);
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [refresh, ms]);

  return { data, error, refresh };
}
