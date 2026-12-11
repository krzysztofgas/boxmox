import { useEffect, useRef, useState } from "react";
import {
  Action,
  ContainerConfig,
  containerConfig,
  containerInterfaces,
  containerStatus,
  destroyContainer,
  errorText,
  ipOf,
  openConsole,
  runAction,
  updateConfig,
} from "./api";
import { bytes, percent, uptime, usePoll } from "./util";
import { Meter, StatusPill } from "./Containers";
import Sheet from "./Sheet";
import Snapshots from "./Snapshots";

const configRows: [string, string][] = [
  ["hostname", "Hostname"],
  ["ostype", "OS"],
  ["cores", "Cores"],
  ["memory", "Memory (MiB)"],
  ["swap", "Swap (MiB)"],
  ["rootfs", "Root disk"],
  ["net0", "Network"],
  ["unprivileged", "Unprivileged"],
  ["features", "Features"],
];

const actionLabels: Record<Action | "delete", string> = {
  start: "Starting…",
  shutdown: "Shutting down…",
  reboot: "Rebooting…",
  stop: "Stopping…",
  delete: "Deleting…",
};

export default function Detail({ vmid, name, onClose }: { vmid: number; name?: string; onClose: () => void }) {
  const live = usePoll(
    () => Promise.all([containerStatus(vmid), containerInterfaces(vmid)]).then(([status, ifaces]) => ({ status, ifaces })),
    2000,
  );
  const [config, setConfig] = useState<ContainerConfig>();
  const [busy, setBusy] = useState<Action | "delete">();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string>();
  const [savingBoot, setSavingBoot] = useState(false);
  const [copied, setCopied] = useState<string>();
  const [snapBusy, setSnapBusy] = useState(false);
  const locked = !!busy || snapBusy;
  const toolbar = useRef<HTMLFieldSetElement>(null);

  useEffect(() => {
    if (!busy) toolbar.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [busy]);

  useEffect(() => {
    containerConfig(vmid).then(setConfig, (err) => setError(errorText(err)));
  }, [vmid]);

  const ct = live.data?.status;
  const running = ct?.status === "running";
  const ip = ipOf(live.data?.ifaces ?? null, config);
  const onboot = Number(config?.onboot ?? 0) === 1;

  const toggleBoot = async () => {
    setSavingBoot(true);
    setError(undefined);
    try {
      await updateConfig(vmid, { onboot: !onboot });
      setConfig(await containerConfig(vmid));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSavingBoot(false);
    }
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? undefined : c)), 1500);
    } catch {
      setError("Could not copy to the clipboard");
    }
  };

  return (
    <Sheet label={`Container ${vmid}`} onClose={onClose} locked={locked}>
      {(close) => {
        const act = async (action: Action | "delete") => {
          setBusy(action);
          setError(undefined);
          try {
            if (action === "delete") {
              await destroyContainer(vmid);
              close();
              return;
            }
            await runAction(vmid, action);
            await Promise.all([live.refresh(), containerConfig(vmid).then(setConfig)]);
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(undefined);
            setConfirmDelete(false);
          }
        };

        return (
          <>
            <header className="sheet-head">
              <div>
                <h2>{ct?.name || name || config?.hostname || `CT ${vmid}`}</h2>
                <span className="muted num">#{vmid}</span>
              </div>
              <div className="actions">
                {ct && <StatusPill status={ct.status} lock={ct.lock} />}
                <button className="ghost icon" aria-label="Close" disabled={locked} onClick={close}>
                  <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
                    <path d="M3 3l8 8M11 3l-8 8" />
                  </svg>
                </button>
              </div>
            </header>

            <fieldset className="toolbar" disabled={snapBusy} ref={toolbar}>
              {busy ? (
                <span className="busy" role="status">
                  <span className="spinner" aria-hidden />
                  {actionLabels[busy]}
                </span>
              ) : running ? (
                <>
                  <button
                    title="Opens the Proxmox console in your browser"
                    onClick={() => openConsole(vmid).catch((err) => setError(errorText(err)))}
                  >
                    Console
                  </button>
                  <button onClick={() => act("shutdown")}>Shut down</button>
                  <button onClick={() => act("reboot")}>Reboot</button>
                  <button className="ghost" onClick={() => act("stop")}>
                    Force stop
                  </button>
                </>
              ) : ct ? (
                <>
                  <button className="primary" disabled={confirmDelete} onClick={() => act("start")}>
                    Start
                  </button>
                  {confirmDelete ? (
                    <>
                      <button className="ghost" autoFocus onClick={() => setConfirmDelete(false)}>
                        Cancel
                      </button>
                      <button className="danger" onClick={(e) => e.detail < 2 && act("delete")}>
                        Delete permanently
                      </button>
                    </>
                  ) : (
                    <button className="ghost" onClick={() => setConfirmDelete(true)}>
                      Delete
                    </button>
                  )}
                </>
              ) : null}
            </fieldset>

            {(error || live.error) && (
              <div className="error" role="alert">
                {error || live.error}
              </div>
            )}

            {ct ? (
              <div className="fade">
                <div className="tiles">
                  <div className="tile">
                    <span className="muted">IP address</span>
                    <strong className="num selectable">{ip ?? (running ? "Waiting…" : "—")}</strong>
                    <span className="copy-row" style={ip ? undefined : { visibility: "hidden" }}>
                      <button className="ghost small" onClick={() => ip && copy("ip", ip)}>
                        {copied === "ip" ? "Copied" : "Copy IP"}
                      </button>
                      <button className="ghost small" onClick={() => ip && copy("ssh", `ssh root@${ip}`)}>
                        {copied === "ssh" ? "Copied" : "Copy SSH"}
                      </button>
                    </span>
                  </div>
                  <div className="tile">
                    <span className="muted">Uptime</span>
                    <strong className="num">{running ? uptime(ct.uptime) : "—"}</strong>
                  </div>
                  <div className="tile">
                    <span className="muted">Network in</span>
                    <strong className="num">{bytes(ct.netin)}</strong>
                  </div>
                  <div className="tile">
                    <span className="muted">Network out</span>
                    <strong className="num">{bytes(ct.netout)}</strong>
                  </div>
                </div>

                <div className="meters">
                  <Meter
                    label="CPU"
                    value={running ? ct.cpu * 100 : 0}
                    detail={`${running ? (ct.cpu * 100).toFixed(1) : 0}% of ${ct.cpus} cores`}
                  />
                  <Meter label="Memory" value={percent(ct.mem, ct.maxmem)} detail={`${bytes(ct.mem)} / ${bytes(ct.maxmem)}`} />
                  <Meter label="Swap" value={percent(ct.swap, ct.maxswap)} detail={`${bytes(ct.swap)} / ${bytes(ct.maxswap)}`} />
                  <Meter label="Disk" value={percent(ct.disk, ct.maxdisk)} detail={`${bytes(ct.disk)} / ${bytes(ct.maxdisk)}`} />
                </div>

                <Snapshots
                  vmid={vmid}
                  running={running}
                  locked={!!busy}
                  onBusy={setSnapBusy}
                  onChange={() => {
                    live.refresh();
                    containerConfig(vmid).then(setConfig, (err) => setError(errorText(err)));
                  }}
                />

                {config && (
                  <dl className="config">
                    <div>
                      <dt>Start at boot</dt>
                      <dd>
                        <button
                          role="switch"
                          aria-checked={onboot}
                          aria-label="Start at boot"
                          className="switch"
                          disabled={savingBoot || locked}
                          onClick={toggleBoot}
                        >
                          <i aria-hidden />
                        </button>
                      </dd>
                    </div>
                    {configRows
                      .filter(([key]) => config[key] !== undefined)
                      .map(([key, label]) => (
                        <div key={key}>
                          <dt>{label}</dt>
                          <dd className="selectable">
                            {key === "unprivileged"
                              ? config[key]
                                ? "Yes"
                                : "No"
                              : String(config[key])
                                  .split(",")
                                  .flatMap((part, i) => (i ? [",", <wbr key={i} />, part] : [part]))}
                          </dd>
                        </div>
                      ))}
                  </dl>
                )}
              </div>
            ) : (
              !live.error && <div className="skeleton block" role="status" aria-label="Loading" />
            )}
          </>
        );
      }}
    </Sheet>
  );
}
