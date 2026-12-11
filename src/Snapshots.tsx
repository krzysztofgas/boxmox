import { useCallback, useEffect, useState } from "react";
import { Snapshot, deleteSnapshot, errorText, listSnapshots, rollbackSnapshot, takeSnapshot } from "./api";
import { snapshotName } from "./validate";

type Pending = { name: string; action: "rollback" | "delete" };

type Props = { vmid: number; running: boolean; locked: boolean; onBusy: (busy: boolean) => void; onChange: () => void };

const when = (snaptime?: number) =>
  snaptime
    ? new Date(snaptime * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "Unknown time";

export default function Snapshots({ vmid, running, locked, onBusy, onChange }: Props) {
  const [list, setList] = useState<Snapshot[]>();
  const [busy, setBusy] = useState<string>();
  const [pending, setPending] = useState<Pending>();
  const [error, setError] = useState<string>();

  const load = useCallback(
    () => listSnapshots(vmid).then(setList, (err) => setError((current) => current ?? errorText(err))),
    [vmid],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => onBusy(!!busy), [busy, onBusy]);

  const disabled = !!busy || locked;

  const run = async (label: string, task: () => Promise<void>) => {
    setBusy(label);
    setPending(undefined);
    setError(undefined);
    try {
      await task();
    } catch (err) {
      setError(errorText(err));
    } finally {
      await load();
      setBusy(undefined);
      onChange();
    }
  };

  const confirm = (snap: Snapshot) =>
    pending?.action === "rollback"
      ? run(`Rolling back to ${snap.name}…`, () => rollbackSnapshot(vmid, snap.name, running))
      : run(`Deleting ${snap.name}…`, () => deleteSnapshot(vmid, snap.name));

  return (
    <section className="panel-section">
      <div className="section-head" aria-live="polite">
        <h3>Snapshots</h3>
        {busy ? (
          <span className="busy">
            <span className="spinner" aria-hidden />
            <span title={busy}>{busy}</span>
          </span>
        ) : (
          <button disabled={disabled} onClick={() => run("Taking snapshot…", () => takeSnapshot(vmid, snapshotName(new Date())))}>
            Take snapshot
          </button>
        )}
      </div>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {list?.length === 0 && (
        <p className="hint">
          No snapshots yet. Take one before risky changes such as upgrades. Snapshots live on the same disk as the
          container, so they are not backups.
        </p>
      )}

      {!!list?.length && (
        <ul className="snap-list">
          {list.map((snap) => (
            <li key={snap.name}>
              <div>
                <strong className="num selectable">{snap.name}</strong>
                <span className="muted num">{when(snap.snaptime)}</span>
              </div>
              <div className="actions">
                {pending?.name === snap.name ? (
                  <>
                    <button className="danger" disabled={disabled} onClick={() => confirm(snap)}>
                      {pending.action === "rollback" ? "Roll back, losing newer changes" : "Delete snapshot"}
                    </button>
                    <button className="ghost" onClick={() => setPending(undefined)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button className="ghost" disabled={disabled} onClick={() => setPending({ name: snap.name, action: "rollback" })}>
                      Roll back
                    </button>
                    <button className="ghost" disabled={disabled} onClick={() => setPending({ name: snap.name, action: "delete" })}>
                      Delete
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
