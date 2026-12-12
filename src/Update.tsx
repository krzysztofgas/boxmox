import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { check, Update as Available } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { errorText } from "./api";

const linux = /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);

export default function Update() {
  const [update, setUpdate] = useState<Available>();
  const [selfUpdate, setSelfUpdate] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState<string>();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const look = () =>
      check().then(
        (found) => {
          if (!found) return;
          clearInterval(timer);
          setUpdate(found);
          invoke<boolean>("can_self_update").then(setSelfUpdate, () => setSelfUpdate(false));
        },
        () => {},
      );
    const timer = setInterval(look, 6 * 3600 * 1000);
    look();
    return () => clearInterval(timer);
  }, []);

  if (!update || dismissed) return null;

  const install = async () => {
    setError(undefined);
    setProgress(0);
    let total = 0;
    let received = 0;
    try {
      await update.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        else if (e.event === "Progress") {
          received += e.data.chunkLength;
          if (total) setProgress(Math.min(100, (received / total) * 100));
        } else setProgress(100);
      });
      await relaunch();
    } catch (err) {
      setError(errorText(err));
      setProgress(undefined);
    }
  };

  const busy = progress !== undefined;

  return (
    <aside className="update" aria-label="Update">
      <div className="update-head">
        <span className="dot" aria-hidden />
        <span role="status">boxmox {update.version} is available</span>
        {!busy && (
          <button className="ghost icon" aria-label="Dismiss" title="Dismiss" onClick={() => setDismissed(true)}>
            <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
              <path d="M2 2l8 8M10 2l-8 8" />
            </svg>
          </button>
        )}
      </div>
      {busy && (
        <div className="bar" role="progressbar" aria-label="Downloading update" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${progress}%` }} />
        </div>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {selfUpdate ? (
        <button className="primary" disabled={busy} onClick={install}>
          {busy ? "Updating…" : "Update and restart"}
        </button>
      ) : (
        <>
          {linux && <p className="hint">Installed with pacman: run pnpm app:install to update.</p>}
          <button
            className="primary"
            onClick={() => invoke("open_releases").catch((err) => setError(errorText(err)))}
          >
            View release
          </button>
        </>
      )}
    </aside>
  );
}
