import { KeyboardEvent } from "react";
import { Config } from "./api";
import { Prefs, refreshOptions, setPrefs, usePrefs, useSystemReducedMotion } from "./prefs";
import Sheet from "./Sheet";

type Option<T> = { value: T; label: string };

function Choice<T>({ label, value, options, disabled, onChange }: { label: string; value: T; options: Option<T>[]; disabled?: boolean; onChange: (v: T) => void }) {
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!delta || disabled) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.value === value);
    const next = (i + delta + options.length) % options.length;
    onChange(options[next].value);
    e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
  };
  return (
    <div className="segmented" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }} onKeyDown={move}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={o.value === value ? "selected" : ""}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

type Props = { config: Config; onClose: () => void; onConnection: () => void };

export default function Preferences({ config, onClose, onConnection }: Props) {
  const prefs = usePrefs();
  const systemReduced = useSystemReducedMotion();

  return (
    <Sheet label="Settings" onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-head">
            <h2>Settings</h2>
            <button className="ghost" onClick={close}>
              Done
            </button>
          </div>

          <section className="panel-section" aria-labelledby="pref-appearance">
            <h3 id="pref-appearance">Appearance</h3>
            <div className="pref">
              <span>Layout</span>
              <Choice<Prefs["layout"]>
                label="Layout"
                value={prefs.layout}
                options={[
                  { value: "grid", label: "Boxes" },
                  { value: "list", label: "List" },
                ]}
                onChange={(layout) => setPrefs({ layout })}
              />
            </div>
            <div className="pref">
              <span>Motion</span>
              <Choice<Prefs["motion"]>
                label="Motion"
                value={systemReduced ? "reduced" : prefs.motion}
                disabled={systemReduced}
                options={[
                  { value: "full", label: "Full" },
                  { value: "reduced", label: "Reduced" },
                ]}
                onChange={(motion) => setPrefs({ motion })}
              />
              {systemReduced && <p className="hint">Your system asks for reduced motion.</p>}
            </div>
            <div className="pref inline">
              <span id="pref-stars">Starfield background</span>
              <button
                role="switch"
                aria-checked={prefs.stars}
                aria-labelledby="pref-stars"
                className="switch"
                onClick={() => setPrefs({ stars: !prefs.stars })}
              >
                <i aria-hidden />
              </button>
            </div>
          </section>

          <section className="panel-section" aria-labelledby="pref-data">
            <h3 id="pref-data">Data</h3>
            <div className="pref">
              <span>Refresh every</span>
              <Choice
                label="Refresh interval"
                value={prefs.refreshSeconds}
                options={refreshOptions.map((s) => ({ value: s, label: `${s} s` }))}
                onChange={(refreshSeconds) => setPrefs({ refreshSeconds })}
              />
            </div>
          </section>

          <section className="panel-section" aria-labelledby="pref-connection">
            <div className="section-head">
              <h3 id="pref-connection">Connection</h3>
              <button onClick={onConnection}>Edit connection</button>
            </div>
            <dl className="config">
              <div>
                <dt>Node address</dt>
                <dd className="selectable">{config.host}</dd>
              </div>
              <div>
                <dt>Node</dt>
                <dd>{config.node}</dd>
              </div>
              <div>
                <dt>API token</dt>
                <dd className="selectable">{config.tokenId}</dd>
              </div>
            </dl>
          </section>

          <button className="ghost replay" onClick={() => setPrefs({ welcomed: false })}>
            Replay welcome
          </button>
        </>
      )}
    </Sheet>
  );
}
