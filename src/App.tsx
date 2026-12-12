import { useCallback, useEffect, useState } from "react";
import { Config, getConfig } from "./api";
import { setPrefs, usePrefs, useSystemReducedMotion } from "./prefs";
import Setup from "./Setup";
import Containers from "./Containers";
import Galaxy from "./Galaxy";
import Welcome from "./Welcome";
import "./App.css";

export default function App() {
  const [config, setConfig] = useState<Config | null>();
  const [editing, setEditing] = useState(false);
  const prefs = usePrefs();
  const reduced = useSystemReducedMotion() || prefs.motion === "reduced";
  const welcomed = useCallback(() => setPrefs({ welcomed: true }), []);

  useEffect(() => {
    getConfig().then(
      (saved) => {
        if (saved) setPrefs({ welcomed: true });
        setConfig(saved);
      },
      () => setConfig(null),
    );
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("reduced-motion", reduced);
  }, [reduced]);

  const view =
    config === undefined ? (
      <div className="splash" />
    ) : !prefs.welcomed ? (
      <Welcome onDone={welcomed} />
    ) : !config || editing ? (
      <Setup
        initial={config}
        onDone={(saved) => {
          setConfig(saved);
          setEditing(false);
        }}
        onCancel={config ? () => setEditing(false) : undefined}
      />
    ) : (
      <Containers key={config.node + config.host} config={config} onSettings={() => setEditing(true)} />
    );

  return (
    <>
      {prefs.stars && <Galaxy still={reduced} />}
      {view}
    </>
  );
}
