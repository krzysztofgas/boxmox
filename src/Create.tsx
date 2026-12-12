import { CSSProperties, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  Config,
  NodeStatus,
  Storage,
  catalog,
  createContainer,
  defaultSshKey,
  downloadTemplate,
  errorText,
  nextId,
  nodeStatus,
  pickSshKey,
  runAction,
  storages,
  storedTemplates,
  waitForIp,
} from "./api";
import {
  fitsArch,
  gatewayError,
  hostnameError,
  keyComment,
  nodeArch,
  normalizeCidr,
  passwordError,
  sshKeyError,
  templateLabel,
} from "./validate";
import Sheet from "./Sheet";

type Os = { id: string; label: string; download?: string };

type Env = { node: NodeStatus; disk?: Storage; templateStorage?: string; systems: Os[] };

type Form = {
  name: string;
  password: string;
  sshKey: string;
  os?: Os;
  cores: number;
  memory: number;
  disk: number;
  staticIp: boolean;
  ip: string;
  gateway: string;
};

type Result = { vmid: number; ip?: string };

const steps = ["Basics", "System", "Resources", "Network", "Review"];

const mobile = /iPhone|iPad|Android/.test(navigator.userAgent);

const GiB = 1024 ** 3;

const arrowKeys: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

const radioArrows = (e: KeyboardEvent<HTMLElement>) => {
  const delta = arrowKeys[e.key];
  if (!delta) return;
  e.preventDefault();
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")];
  const target = radios[(radios.indexOf(e.target as HTMLElement) + delta + radios.length) % radios.length];
  target?.focus();
  target?.click();
};

async function loadEnv(config: Config): Promise<Env> {
  const [node, diskStores, tmplStores, available] = await Promise.all([
    nodeStatus(),
    storages("rootdir"),
    storages("vztmpl"),
    catalog().catch(() => []),
  ]);
  const disk =
    diskStores.find((s) => s.storage === config.storage) ??
    diskStores.find((s) => s.storage === "local-lvm") ??
    [...diskStores].sort((a, b) => b.avail - a.avail)[0];
  const arch = nodeArch(node["current-kernel"]?.machine);
  const stored = (await Promise.all(tmplStores.map((s) => storedTemplates(s.storage).catch(() => []))))
    .flat()
    .filter((t) => fitsArch(t.volid, arch));
  const storedFiles = new Set(stored.map((t) => t.volid.replace(/^.*\//, "")));
  const systems: Os[] = [
    ...stored.map((t) => ({ id: t.volid, label: templateLabel(t.volid) })),
    ...available
      .filter(
        (t) =>
          t.section === "system" &&
          (!arch || !t.architecture || t.architecture === arch) &&
          fitsArch(t.template, arch) &&
          !storedFiles.has(t.template),
      )
      .map((t) => ({ id: t.template, label: t.headline || templateLabel(t.template), download: t.template })),
  ];
  return { node, disk, templateStorage: tmplStores[0]?.storage, systems };
}

export default function Create({ config, onClose }: { config: Config; onClose: (vmid?: number) => void }) {
  const [env, setEnv] = useState<Env>();
  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false);
  const [form, setForm] = useState<Form>({
    name: "",
    password: "",
    sshKey: "",
    cores: 1,
    memory: 1024,
    disk: 8,
    staticIp: false,
    ip: "",
    gateway: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState(false);
  const [progress, setProgress] = useState<string[]>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const [autoKey, setAutoKey] = useState<string>();
  const [keyFileError, setKeyFileError] = useState<string>();
  const stepRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    stepRef.current?.querySelector<HTMLElement>('[tabindex="0"], input, textarea')?.focus();
  }, [step]);

  useEffect(() => {
    defaultSshKey().then((key) => {
      if (!key) return;
      setForm((f) => (f.sshKey ? f : { ...f, sshKey: key }));
      setAutoKey(key);
    }, () => {});
  }, []);

  useEffect(() => {
    loadEnv(config).then(setEnv, (err) => setError(errorText(err)));
  }, [config]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const hasKey = !!form.sshKey.trim();

  const chooseKey = async () => {
    setKeyFileError(undefined);
    try {
      const key = await pickSshKey();
      if (key) set("sshKey", key);
    } catch (err) {
      setKeyFileError(errorText(err));
    }
  };

  const maxCores = env?.node.cpuinfo.cpus ?? 1;
  const maxMemory = Math.max(512, Math.floor((env?.node.memory.total ?? 0) / 1024 ** 2 / 256) * 256);
  const maxDisk = Math.max(2, Math.min(1024, Math.floor((env?.disk?.avail ?? 0) / GiB)));

  const errors = useMemo(() => {
    const cidr = normalizeCidr(form.ip);
    return [
      { name: hostnameError(form.name), password: passwordError(form.password, hasKey), sshKey: sshKeyError(form.sshKey) },
      { os: form.os ? undefined : "Choose an operating system" },
      { disk: env?.disk ? undefined : "No storage for container disks was found on this node" },
      form.staticIp
        ? { ip: cidr ? undefined : "Enter an IPv4 address, for example 192.168.1.50/24", gateway: gatewayError(form.gateway) }
        : {},
      {},
    ].map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as Record<string, string>);
  }, [form, env, hasKey]);

  const stepErrors = errors[step];
  const show = (key: string) => (touched ? stepErrors[key] : undefined);

  const next = () => {
    setTouched(true);
    if (Object.keys(stepErrors).length) {
      requestAnimationFrame(() => {
        const s = stepRef.current;
        (s?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? s?.querySelector<HTMLElement>("[role=radio]"))?.focus();
      });
      return;
    }
    setTouched(false);
    setBack(false);
    setStep(step + 1);
  };

  const create = async () => {
    if (!env?.disk || !form.os) return;
    const log = (line: string) => setProgress((p) => [...(p ?? []), line]);
    setError(undefined);
    setProgress([]);
    let created: number | undefined;
    try {
      let ostemplate = form.os.id;
      if (form.os.download) {
        if (!env.templateStorage) throw new Error("No storage for templates was found on this node");
        log(`Downloading ${form.os.label}`);
        await downloadTemplate(env.templateStorage, form.os.download);
        ostemplate = `${env.templateStorage}:vztmpl/${form.os.download}`;
      }
      log("Creating container");
      const vmid = await nextId();
      const cidr = normalizeCidr(form.ip);
      const ipPart = form.staticIp && cidr ? `ip=${cidr}${form.gateway.trim() ? `,gw=${form.gateway.trim()}` : ""}` : "ip=dhcp";
      await createContainer({
        vmid,
        hostname: form.name,
        ostemplate,
        password: form.password || undefined,
        "ssh-public-keys": form.sshKey.trim() || undefined,
        cores: form.cores,
        memory: form.memory,
        swap: 512,
        rootfs: `${env.disk.storage}:${form.disk}`,
        net0: `name=eth0,bridge=${config.bridge.trim() || "vmbr0"},${ipPart}`,
        unprivileged: true,
        features: "nesting=1",
        onboot: true,
      });
      created = vmid;
      log("Starting container");
      await runAction(vmid, "start").catch((err) => {
        throw new Error(`Container ${vmid} was created but did not start: ${errorText(err)}`);
      });
      let ip = form.staticIp ? cidr?.split("/")[0] : undefined;
      if (!ip) {
        log("Waiting for an IP address");
        ip = await waitForIp(vmid);
      }
      setResult({ vmid, ip });
    } catch (err) {
      setError(errorText(err));
      if (created) setResult({ vmid: created });
      else setProgress(undefined);
    }
  };

  const busy = !!progress && !result;
  const field = (key: string) => ({ "aria-invalid": !!show(key) });

  return (
    <Sheet label="New container" wide locked={busy} onClose={() => onClose()}>
      {(close) => (
        <>
          <header className="sheet-head">
            <h2>{result ? (error ? "Container created" : "Container ready") : "New container"}</h2>
            <button className="ghost icon" aria-label="Close" disabled={busy} onClick={close}>
              <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
                <path d="M3 3l8 8M11 3l-8 8" />
              </svg>
            </button>
          </header>

          {!progress && (
            <ol className="stepper">
              {steps.map((s, i) => (
                <li key={s} className={i === step ? "current" : i < step ? "done" : ""} aria-current={i === step ? "step" : undefined}>
                  {s}
                </li>
              ))}
            </ol>
          )}

          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}

          {result ? (
            <div className="summary rise">
              <div className="check-mark" aria-hidden />
              <dl className="config">
                <div><dt>Name</dt><dd>{form.name}</dd></div>
                <div><dt>ID</dt><dd className="num">{result.vmid}</dd></div>
                <div><dt>System</dt><dd>{form.os?.label}</dd></div>
                <div><dt>CPU</dt><dd className="num">{form.cores} {form.cores === 1 ? "core" : "cores"}</dd></div>
                <div><dt>Memory</dt><dd className="num">{form.memory} MiB</dd></div>
                <div><dt>Disk</dt><dd className="num">{form.disk} GiB on {env?.disk?.storage}</dd></div>
                <div><dt>IP address</dt><dd className="num selectable strong">{result.ip ?? "Not assigned yet"}</dd></div>
                <div><dt>Login</dt><dd className="num selectable">root{result.ip ? `@${result.ip}` : ""}</dd></div>
              </dl>
              <div className="actions">
                <button className="ghost" onClick={close}>
                  Done
                </button>
                <button className="primary" autoFocus onClick={() => onClose(result.vmid)}>
                  Open container
                </button>
              </div>
            </div>
          ) : progress ? (
            <ul className="progress" role="status">
              {progress.map((line, i) => (
                <li key={line} className={i === progress.length - 1 ? "active" : "done"}>
                  {i === progress.length - 1 ? <span className="spinner" /> : <span className="tick" aria-hidden />}
                  {line}
                </li>
              ))}
            </ul>
          ) : !env ? (
            !error && <div className="skeleton block" role="status" aria-label="Loading" />
          ) : (
            <div
              className={back ? "step back" : "step"}
              key={step}
              ref={stepRef}
              onKeyDown={(e) => e.key === "Enter" && e.target instanceof HTMLInputElement && next()}
            >
              {step === 0 && (
                <>
                  <label>
                    Name
                    <input autoFocus placeholder="web-server" value={form.name} onChange={(e) => set("name", e.target.value)} {...field("name")} />
                    {show("name") && <small className="field-error">{show("name")}</small>}
                  </label>
                  <label>
                    <span>
                      Root password {hasKey && <span className="muted">(optional)</span>}
                    </span>
                    <div className="input-row">
                      <input
                        type={showPassword ? "text" : "password"}
                        aria-label="Root password"
                        aria-describedby={show("password") ? "password-error" : undefined}
                        value={form.password}
                        onChange={(e) => set("password", e.target.value)}
                        {...field("password")}
                      />
                      <button type="button" className="ghost" onClick={() => setShowPassword(!showPassword)}>
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                    {show("password") && <small className="field-error" id="password-error">{show("password")}</small>}
                  </label>
                  <label htmlFor="ssh-key">
                    <span className="meter-head">
                      <span>
                        SSH public key <span className="muted">(optional)</span>
                      </span>
                      {!mobile && (
                        <button type="button" className="ghost small" onClick={chooseKey}>
                          Choose file…
                        </button>
                      )}
                    </span>
                    <textarea
                      id="ssh-key"
                      rows={3}
                      placeholder="ssh-ed25519 AAAA…"
                      value={form.sshKey}
                      onChange={(e) => {
                        setKeyFileError(undefined);
                        set("sshKey", e.target.value);
                      }}
                      aria-label="SSH public key"
                      aria-describedby="ssh-hint"
                      aria-invalid={!!(show("sshKey") || keyFileError)}
                    />
                    {(show("sshKey") || keyFileError) && (
                      <small className="field-error" role={keyFileError ? "alert" : undefined}>
                        {show("sshKey") || keyFileError}
                      </small>
                    )}
                    {autoKey && form.sshKey === autoKey && (
                      <small className="hint">
                        Filled in from ~/.ssh/id_ed25519.pub{keyComment(autoKey) ? ` (${keyComment(autoKey)})` : ""}.
                      </small>
                    )}
                    <small className="hint" id="ssh-hint" aria-hidden>
                      Debian and Ubuntu do not let root log in over SSH with a password. Add a key to use SSH.{" "}
                      {hasKey && !form.password
                        ? "Without a password you can only log in with the key."
                        : "The password works on the Proxmox console."}
                    </small>
                  </label>
                </>
              )}

              {step === 1 && (
                <>
                  {env.systems.length === 0 && <p className="muted">No templates are available on this node.</p>}
                  <div className="os-list" role="radiogroup" aria-label="Operating system" onKeyDown={radioArrows}>
                    {env.systems.map((os, i) => (
                      <button
                        key={os.id}
                        role="radio"
                        aria-checked={form.os?.id === os.id}
                        tabIndex={form.os ? (form.os.id === os.id ? 0 : -1) : i === 0 ? 0 : -1}
                        className={`os ${form.os?.id === os.id ? "selected" : ""}`}
                        onClick={() => set("os", os)}
                      >
                        <span>{os.label}</span>
                        <span className="muted">{os.download ? "Download" : "Ready"}</span>
                      </button>
                    ))}
                  </div>
                  {show("os") && <small className="field-error" role="alert">{show("os")}</small>}
                </>
              )}

              {step === 2 && (
                <>
                  <Slider label="CPU cores" value={form.cores} min={1} max={maxCores} step={1} unit={form.cores === 1 ? "core" : "cores"} onChange={(v) => set("cores", v)} />
                  <Slider label="Memory" value={form.memory} min={256} max={maxMemory} step={256} unit="MiB" onChange={(v) => set("memory", v)} />
                  <Slider label="Disk" value={form.disk} min={2} max={maxDisk} step={1} unit="GiB" onChange={(v) => set("disk", v)} />
                  <p className="hint">
                    {env.disk
                      ? `Disk on ${env.disk.storage}, ${Math.floor(env.disk.avail / GiB)} GiB free.`
                      : stepErrors.disk}
                  </p>
                </>
              )}

              {step === 3 && (
                <>
                  <div className="segmented" role="radiogroup" aria-label="IP address" onKeyDown={radioArrows}>
                    <button role="radio" aria-checked={!form.staticIp} tabIndex={form.staticIp ? -1 : 0} className={!form.staticIp ? "selected" : ""} onClick={() => set("staticIp", false)}>
                      Automatic (DHCP)
                    </button>
                    <button role="radio" aria-checked={form.staticIp} tabIndex={form.staticIp ? 0 : -1} className={form.staticIp ? "selected" : ""} onClick={() => set("staticIp", true)}>
                      Custom IP
                    </button>
                  </div>
                  <div className={`collapse ${form.staticIp ? "open" : ""}`} inert={!form.staticIp}>
                    <div className="grid2">
                      <label>
                        IP address
                        <input placeholder="192.168.1.50/24" value={form.ip} onChange={(e) => set("ip", e.target.value)} {...field("ip")} />
                        {show("ip") && <small className="field-error">{show("ip")}</small>}
                      </label>
                      <label>
                        <span>
                          Gateway <span className="muted">(optional)</span>
                        </span>
                        <input placeholder="192.168.1.1" value={form.gateway} onChange={(e) => set("gateway", e.target.value)} {...field("gateway")} />
                        {show("gateway") && <small className="field-error">{show("gateway")}</small>}
                      </label>
                    </div>
                  </div>
                  <p className="hint">Connected to bridge {config.bridge.trim() || "vmbr0"}.</p>
                </>
              )}

              {step === 4 && (
                <dl className="config">
                  <div><dt>Name</dt><dd>{form.name}</dd></div>
                  <div><dt>System</dt><dd>{form.os?.label}{form.os?.download ? " (will download)" : ""}</dd></div>
                  <div><dt>CPU</dt><dd className="num">{form.cores} {form.cores === 1 ? "core" : "cores"}</dd></div>
                  <div><dt>Memory</dt><dd className="num">{form.memory} MiB</dd></div>
                  <div><dt>Disk</dt><dd className="num">{form.disk} GiB on {env.disk?.storage}</dd></div>
                  <div><dt>Network</dt><dd className="num">{form.staticIp ? normalizeCidr(form.ip) : "DHCP"}</dd></div>
                  <div><dt>Login method</dt><dd>{hasKey ? (form.password ? "Key and password" : "Key") : "Password"}</dd></div>
                </dl>
              )}
            </div>
          )}

          {!progress && env && (
            <footer className="actions">
              {step > 0 && (
                <button
                  className="ghost"
                  onClick={() => {
                    setBack(true);
                    setStep(step - 1);
                  }}
                >
                  Back
                </button>
              )}
              {step < steps.length - 1 ? (
                <button className="primary" onClick={next}>
                  Continue
                </button>
              ) : (
                <button className="primary" onClick={create}>
                  Create container
                </button>
              )}
            </footer>
          )}
        </>
      )}
    </Sheet>
  );
}

type SliderProps = { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void };

function Slider({ label, value, min, max, step, unit, onChange }: SliderProps) {
  const clamped = Math.min(Math.max(value, min), max);
  useEffect(() => {
    if (clamped !== value) onChange(clamped);
  }, [clamped, value, onChange]);
  return (
    <label className="slider">
      <span className="meter-head">
        <span>{label}</span>
        <span className="num strong">
          {clamped} {unit}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={clamped}
        style={{ "--fill": `${max > min ? ((clamped - min) / (max - min)) * 100 : 100}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
