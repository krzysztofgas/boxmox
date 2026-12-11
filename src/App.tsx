import { useEffect, useState } from "react";
import { Config, getConfig } from "./api";
import Setup from "./Setup";
import Containers from "./Containers";
import "./App.css";

export default function App() {
  const [config, setConfig] = useState<Config | null>();
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    getConfig().then(setConfig, () => setConfig(null));
  }, []);

  if (config === undefined) return <div className="splash" />;

  if (!config || editing)
    return (
      <Setup
        initial={config}
        onDone={(saved) => {
          setConfig(saved);
          setEditing(false);
        }}
        onCancel={config ? () => setEditing(false) : undefined}
      />
    );

  return <Containers key={config.node + config.host} config={config} onSettings={() => setEditing(true)} />;
}
