import { useSyncExternalStore } from "react";

export type Prefs = {
  layout: "grid" | "list";
  motion: "full" | "reduced";
  stars: boolean;
  refreshSeconds: number;
  welcomed: boolean;
};

export const refreshOptions = [2, 3, 5, 10];

export function parsePrefs(raw: string | null): Prefs {
  let v: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw ?? "{}");
    if (parsed && typeof parsed === "object") v = parsed;
  } catch {}
  return {
    layout: v.layout === "list" ? "list" : "grid",
    motion: v.motion === "reduced" ? "reduced" : "full",
    stars: v.stars !== false,
    refreshSeconds: refreshOptions.includes(v.refreshSeconds as number) ? (v.refreshSeconds as number) : 3,
    welcomed: v.welcomed === true,
  };
}

const key = "boxmox.prefs";
const listeners = new Set<() => void>();
let current: Prefs | undefined;

const read = () => (current ??= parsePrefs(localStorage.getItem(key)));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function setPrefs(patch: Partial<Prefs>) {
  current = { ...read(), ...patch };
  try {
    localStorage.setItem(key, JSON.stringify(current));
  } catch {}
  listeners.forEach((l) => l());
}

export const usePrefs = () => useSyncExternalStore(subscribe, read);

const reduceQuery = () => matchMedia("(prefers-reduced-motion: reduce)");

const subscribeSystem = (listener: () => void) => {
  const query = reduceQuery();
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

export const useSystemReducedMotion = () => useSyncExternalStore(subscribeSystem, () => reduceQuery().matches);
