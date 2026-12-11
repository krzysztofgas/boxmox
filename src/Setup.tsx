import { FormEvent, useEffect, useRef, useState } from "react";
import { Config, Storage, backupStorage, connect, errorText, nightlyBackup, setNightlyBackup } from "./api";
import { bytes } from "./util";

const empty: Config = { host: "", tokenId: "", secret: "", node: "", storage: "", bridge: "", fingerprint: "" };

type Props = { initial: Config | null; onDone: (config: Config) => void; onCancel?: () => void };

export default function Setup({ initial, onDone, onCancel }: Props) {
  const [form, setForm] = useState<Config>(initial ?? empty);
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [backup, setBackup] = useState<{ on: boolean; storage?: Storage } | null>();
  const [wantBackup, setWantBackup] = useState(false);
  const [backupTouched, setBackupTouched] = useState(false);
  const [saved, setSaved] = useState<Config>();
  const errRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (error) errRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  useEffect(() => {
    if (!initial) return;
    nightlyBackup()
      .then(async (job) => {
        setBackup({ on: !!job, storage: await backupStorage(job?.storage) });
        setWantBackup(!!job);
      })
      .catch(() => setBackup(null));
  }, [initial]);

  const set = <K extends keyof Config>(key: K, value: Config[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (e?: FormEvent, override?: Partial<Config>) => {
    e?.preventDefault();
    const config = { ...form, ...override };
    setForm(config);
    setBusy(true);
    setError(undefined);
    try {
      const saved = await connect(config);
      setSaved(saved);
      if (backupTouched) {
        try {
          await setNightlyBackup(wantBackup);
        } catch (err) {
          setError(`Connected, but the nightly backup could not be turned ${wantBackup ? "on" : "off"}: ${errorText(err)}`);
          return;
        }
      }
      onDone(saved);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const fingerprint = error?.match(/(?:[0-9A-F]{2}:){31}[0-9A-F]{2}/)?.[0];

  return (
    <main className="setup">
      <form className="setup-card rise" onSubmit={submit}>
        <div className="brand">
          <span className="logo" aria-hidden />
          <h1>boxmox</h1>
        </div>
        <p className="muted">
          {initial ? "Connection settings" : "Connect to your Proxmox VE node to manage its containers."}
        </p>

        <label>
          Node address
          <input
            autoFocus
            required
            placeholder="192.168.1.10 or pve.lan:8006"
            value={form.host}
            onChange={(e) => set("host", e.target.value)}
          />
        </label>
        <label>
          API token ID
          <input
            required
            placeholder="root@pam!boxmox"
            value={form.tokenId}
            onChange={(e) => set("tokenId", e.target.value)}
          />
        </label>
        <label>
          API token secret
          <input
            required
            type="password"
            placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            value={form.secret}
            onChange={(e) => set("secret", e.target.value)}
          />
        </label>
        <p className="hint">
          Create a token under Datacenter → Permissions → API Tokens. Uncheck “Privilege Separation”, or give it a role on
          path / (see README).
        </p>

        <label className="check stacked">
          <input
            type="checkbox"
            checked={wantBackup}
            disabled={!!initial && !backup}
            onChange={(e) => {
              setWantBackup(e.target.checked);
              setBackupTouched(true);
            }}
          />
          <span>
            Back up everything every night at 02:00
            <small className="hint">
              {initial && backup === undefined
                ? "Checking backup jobs…"
                : initial && backup === null
                  ? "Could not read the backup jobs on this node."
                  : `Keeps the newest 7 backups of every container and VM${
                      backup?.storage ? ` on ${backup.storage.storage} (${bytes(backup.storage.avail)} free)` : ""
                    }. Older backups on that storage are deleted too, including manual ones and those from other jobs, unless protected.`}
            </small>
          </span>
        </label>

        <button type="button" className="disclosure" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
          <span className="chevron" aria-hidden />
          Advanced settings
        </button>
        <div className={`collapse ${advanced ? "open" : ""}`} inert={!advanced}>
          <div>
            <div className="grid2">
              <label>
                Node name
                <input placeholder="Automatic" value={form.node} onChange={(e) => set("node", e.target.value)} />
              </label>
              <label>
                Network bridge
                <input placeholder="vmbr0" value={form.bridge} onChange={(e) => set("bridge", e.target.value)} />
              </label>
              <label>
                Disk storage
                <input placeholder="Automatic" value={form.storage} onChange={(e) => set("storage", e.target.value)} />
              </label>
            </div>
          </div>
        </div>

        <div className="actions">
          {onCancel && (
            <button type="button" className="ghost" disabled={busy} onClick={() => (saved ? onDone(saved) : onCancel())}>
              Cancel
            </button>
          )}
          <button className="primary" disabled={busy} aria-label={busy ? "Connecting" : undefined}>
            {busy ? <span className="spinner" aria-hidden /> : initial ? "Save" : "Connect"}
          </button>
        </div>

        {error && (
          <div ref={errRef} className="error" role="alert">
            {fingerprint
              ? error.split(fingerprint).flatMap((part, i) =>
                  i ? [<span key={i} className="num">{fingerprint.split(":").flatMap((b, j) => (j ? [":", <wbr key={j} />, b] : [b]))}</span>, part] : [part],
                )
              : error}
            {fingerprint && (
              <button type="button" className="link" disabled={busy} onClick={() => submit(undefined, { fingerprint })}>
                Trust it and retry
              </button>
            )}
          </div>
        )}
      </form>
    </main>
  );
}
