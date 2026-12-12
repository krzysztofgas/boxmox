import { useEffect, useState } from "react";
import { Config, Container, containerInterfaces, ipOf, listContainers } from "./api";
import { bytes, percent, uptime, usePoll } from "./util";
import Detail from "./Detail";
import Create from "./Create";
import Preferences from "./Preferences";
import Update from "./Update";
import { usePrefs } from "./prefs";

export function Meter({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <span className="num">{detail}</span>
      </div>
      <div className="bar" role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

export function StatusPill({ status, lock }: { status: string; lock?: string }) {
  return (
    <span className={`pill ${status}`}>
      <i aria-hidden />
      {lock ? lock : status === "running" ? "Running" : "Stopped"}
    </span>
  );
}

const mac = navigator.userAgent.includes("Mac");

type Row = Container & { ip?: string };

const loadRows = async (): Promise<Row[]> => {
  const list = await listContainers();
  const ips = await Promise.all(
    list.map((ct) => (ct.status === "running" ? containerInterfaces(ct.vmid).then((i) => ipOf(i)) : undefined)),
  );
  return list.map((ct, i) => ({ ...ct, ip: ips[i] }));
};

const summary = (ct: Row) =>
  `${ct.name || `CT ${ct.vmid}`}, #${ct.vmid}, ${ct.lock ? `${ct.status}, ${ct.lock}` : ct.status}${ct.ip ? `, ${ct.ip}` : ""}${
    ct.status === "running" ? `, CPU ${(ct.cpu * 100).toFixed(0)}%` : ""
  }, memory ${bytes(ct.mem)} of ${bytes(ct.maxmem)}`;

type ItemProps = { ct: Row; index: number; onOpen: () => void };

function ListRow({ ct, index, onOpen }: ItemProps) {
  const running = ct.status === "running";
  return (
    <button
      className={`row ${running ? "" : "off"}`}
      style={{ animationDelay: `${Math.min(index, 10) * 25}ms` }}
      aria-label={summary(ct)}
      onClick={onOpen}
    >
      <span className="row-name">
        <strong title={ct.name}>{ct.name || `CT ${ct.vmid}`}</strong>
        <span className="muted num">#{ct.vmid}</span>
      </span>
      <StatusPill status={ct.status} lock={ct.lock} />
      <span className="num muted">{ct.ip ?? "No IP"}</span>
      <span className="row-meter">
        <span className="num">{running ? `${(ct.cpu * 100).toFixed(0)}%` : "—"}</span>
        <span className="bar" aria-hidden>
          <i style={{ width: `${running ? ct.cpu * 100 : 0}%` }} />
        </span>
      </span>
      <span className="row-meter">
        <span className="num">{bytes(ct.mem)}</span>
        <span className="bar" aria-hidden>
          <i style={{ width: `${percent(ct.mem, ct.maxmem)}%` }} />
        </span>
      </span>
      <span className="num muted">{running ? uptime(ct.uptime) : "—"}</span>
    </button>
  );
}

function Card({ ct, index, onOpen }: ItemProps) {
  const running = ct.status === "running";
  return (
    <button
      className={`card ${running ? "" : "off"}`}
      style={{ animationDelay: `${Math.min(index, 6) * 40}ms` }}
      aria-label={summary(ct)}
      onClick={onOpen}
    >
      <div className="card-head">
        <div>
          <h2 title={ct.name}>{ct.name || `CT ${ct.vmid}`}</h2>
          <span className="muted num">#{ct.vmid}</span>
        </div>
        <StatusPill status={ct.status} lock={ct.lock} />
      </div>
      <Meter label="CPU" value={running ? ct.cpu * 100 : 0} detail={running ? `${(ct.cpu * 100).toFixed(0)}% of ${ct.cpus}` : `${ct.cpus} cores`} />
      <Meter label="Memory" value={percent(ct.mem, ct.maxmem)} detail={`${bytes(ct.mem)} / ${bytes(ct.maxmem)}`} />
      <Meter label="Disk" value={percent(ct.disk, ct.maxdisk)} detail={`${bytes(ct.disk)} / ${bytes(ct.maxdisk)}`} />
      <div className="card-foot muted">
        <span className="num">{ct.ip ?? "No IP"}</span>
        <span>Uptime {running ? uptime(ct.uptime) : "—"}</span>
      </div>
    </button>
  );
}

export default function Containers({ config, onSettings }: { config: Config; onSettings: () => void }) {
  const prefs = usePrefs();
  const { data, error, refresh } = usePoll(loadRows, prefs.refreshSeconds * 1000);
  const [open, setOpen] = useState<number>();
  const [creating, setCreating] = useState(false);
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = mac ? e.metaKey : e.ctrlKey;
      const key = e.key.toLowerCase();
      if (e.key === "F5" || (mod && key === "r")) {
        e.preventDefault();
        refresh();
      } else if (mod && key === "n" && open === undefined && !creating && !settings) {
        e.preventDefault();
        setCreating(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [refresh, open, creating, settings]);
  const sorted = data && [...data].sort((a, b) => a.vmid - b.vmid);
  const running = data?.filter((c) => c.status === "running").length ?? 0;

  return (
    <main className="shell">
      <div inert={open !== undefined || creating || settings}>
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden />
          <h1>boxmox</h1>
          <span className="muted" title={config.node}>
            {config.node}
          </span>
        </div>
        <div className="actions">
          {!!data?.length && (
            <span className="muted num">
              {running} of {data.length} running
            </span>
          )}
          <button className="ghost icon" aria-label="Settings" title="Settings" onClick={() => setSettings(true)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
              <path d="M2 4h7M13 4h1M2 12h1M7 12h7" />
              <circle cx="11" cy="4" r="2" />
              <circle cx="5" cy="12" r="2" />
            </svg>
          </button>
          <button
            className="primary"
            aria-keyshortcuts={mac ? "Meta+N" : "Control+N"}
            title={mac ? "New container (⌘N)" : "New container (Ctrl+N)"}
            onClick={() => setCreating(true)}
          >
            New container
          </button>
        </div>
      </header>

      {error && (
        <div className={sorted ? "error banner toast" : "error banner"} role="alert">
          <span>{error}</span>
          <button className="link" onClick={refresh}>
            Retry
          </button>
        </div>
      )}

      {!sorted && !error && (
        <div className="grid" role="status" aria-label="Loading containers">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card skeleton" />
          ))}
        </div>
      )}

      {sorted?.length === 0 && (
        <div className="empty rise">
          <span className="logo big" aria-hidden />
          <h2>No containers yet</h2>
          <p className="muted">Create your first LXC container in a few steps.</p>
          <button className="primary" onClick={() => setCreating(true)}>
            New container
          </button>
        </div>
      )}

      {!!sorted?.length &&
        (prefs.layout === "list" ? (
          <div key="list" className="list">
            {sorted.map((ct, i) => (
              <ListRow key={ct.vmid} ct={ct} index={i} onOpen={() => setOpen(ct.vmid)} />
            ))}
          </div>
        ) : (
          <div key="grid" className="grid">
            {sorted.map((ct, i) => (
              <Card key={ct.vmid} ct={ct} index={i} onOpen={() => setOpen(ct.vmid)} />
            ))}
          </div>
        ))}
      <Update />
      </div>

      {open !== undefined && (
        <Detail
          vmid={open}
          name={sorted?.find((c) => c.vmid === open)?.name}
          onClose={() => {
            setOpen(undefined);
            refresh();
          }}
        />
      )}
      {settings && (
        <Preferences
          config={config}
          onClose={() => setSettings(false)}
          onConnection={onSettings}
        />
      )}
      {creating && (
        <Create
          config={config}
          onClose={(vmid) => {
            setCreating(false);
            refresh();
            if (vmid) setOpen(vmid);
          }}
        />
      )}
    </main>
  );
}
