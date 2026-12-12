import { useCallback, useEffect, useState } from "react";
import { Snapshot, deleteSnapshot, errorText, listSnapshots, rollbackSnapshot, takeSnapshot } from "./api";
import HoldButton from "./HoldButton";
import { snapshotName } from "./validate";

type Props = { vmid: number; running: boolean; locked: boolean; onBusy: (busy: boolean) => void; onChange: () => void };

const when = (snaptime?: number) =>
  snaptime
    ? new Date(snaptime * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "Unknown time";

export default function Snapshots({ vmid, running, locked, onBusy, onChange }: Props) {
  const [list, setList] = useState<Snapshot[]>();
  const [busy, setBusy] = useState<string>();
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
                <HoldButton
                  className="ghost"
                  label={`roll back to ${snap.name}, losing newer changes`}
                  disabled={disabled}
                  onConfirm={() => run(`Rolling back to ${snap.name}…`, () => rollbackSnapshot(vmid, snap.name, running))}
                >
                  Hold to roll back
                </HoldButton>
                <HoldButton
                  className="ghost"
                  label={`delete snapshot ${snap.name}`}
                  disabled={disabled}
                  onConfirm={() => run(`Deleting ${snap.name}…`, () => deleteSnapshot(vmid, snap.name))}
                >
                  Hold to delete
                </HoldButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
