import { invoke } from "@tauri-apps/api/core";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

export type Config = {
  host: string;
  tokenId: string;
  secret: string;
  node: string;
  storage: string;
  bridge: string;
  fingerprint: string;
};

export type Container = {
  vmid: number;
  name?: string;
  status: "running" | "stopped";
  cpu: number;
  cpus: number;
  mem: number;
  maxmem: number;
  swap?: number;
  maxswap?: number;
  disk: number;
  maxdisk: number;
  uptime: number;
  netin: number;
  netout: number;
  lock?: string;
  template?: number;
};

export type ContainerConfig = Record<string, string | number | undefined>;

export type Interface = { name: string; inet?: string; hwaddr?: string };

export type Storage = {
  storage: string;
  avail: number;
  total: number;
  content: string;
  type: string;
  active?: number;
};

export type Template = {
  template: string;
  headline?: string;
  os?: string;
  version?: string;
  section?: string;
  architecture?: string;
};

export type NodeStatus = {
  cpuinfo: { cpus: number };
  memory: { total: number };
  "current-kernel"?: { machine: string };
};

type Params = Record<string, string | number | boolean | undefined>;

let node = "";

export const getConfig = async () => {
  const config = await invoke<Config | null>("get_config");
  if (config) node = config.node;
  return config;
};

export const connect = async (config: Config) => {
  const saved = await invoke<Config>("connect", { config });
  node = saved.node;
  return saved;
};

export const openConsole = (vmid: number) => invoke<void>("open_console", { vmid });

export const defaultSshKey = () => invoke<string | null>("default_ssh_key");

export const pickSshKey = () => invoke<string | null>("pick_ssh_key");

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const call = <T>(method: string, path: string, params?: Params) =>
  invoke<T>("pve", { method, path, params }).catch((err) => {
    throw new Error(errorText(err));
  });

const nodePath = (path: string) => `/nodes/${encodeURIComponent(node)}${path}`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const taskLabels: Record<string, string> = {
  vzcreate: "Create",
  vzstart: "Start",
  vzshutdown: "Shutdown",
  vzstop: "Stop",
  vzreboot: "Reboot",
  vzdestroy: "Delete",
  vzsnapshot: "Snapshot",
  vzrollback: "Rollback",
  vzdelsnapshot: "Snapshot delete",
  download: "Template download",
};

export const taskTitle = (upid: string, failed: boolean) => {
  const [, , , , , type = "", id = ""] = upid.split(":");
  const subject = /^\d+$/.test(id) ? `CT ${id}` : id;
  return `${taskLabels[type] ?? type} ${subject}`.trim() + (failed ? " failed" : " finished");
};

const notifyTask = async (upid: string, failure?: string) => {
  if (document.hasFocus()) return;
  try {
    if (!(await isPermissionGranted()) && (await requestPermission()) !== "granted") return;
    sendNotification({ title: taskTitle(upid, !!failure), body: failure?.split("\n")[0] });
  } catch {}
};

export const waitTask = async (upid: string) => {
  const started = Date.now();
  let misses = 0;
  for (;;) {
    const task = await call<{ status: string; exitstatus?: string }>(
      "GET",
      nodePath(`/tasks/${encodeURIComponent(upid)}/status`),
    ).catch((err) => {
      if (++misses > 4) throw err;
    });
    if (task) misses = 0;
    if (task?.status === "stopped") {
      let failure: string | undefined;
      if (task.exitstatus !== "OK" && !task.exitstatus?.startsWith("WARNINGS")) {
        const log = await call<{ t: string }[]>("GET", nodePath(`/tasks/${encodeURIComponent(upid)}/log`), {
          limit: 5000,
        }).catch(() => []);
        const tail = log
          .map((l) => l.t)
          .filter((t) => t.trim() && !t.startsWith("TASK ERROR"))
          .slice(-4);
        failure = [task.exitstatus || "Task failed", ...tail].join("\n");
      }
      if (Date.now() - started > 10000) void notifyTask(upid, failure);
      if (failure) throw new Error(failure);
      return;
    }
    await sleep(1000);
  }
};

export const listContainers = async () =>
  (await call<Container[]>("GET", nodePath("/lxc"))).filter((ct) => !ct.template);

export const containerStatus = (vmid: number) => call<Container>("GET", nodePath(`/lxc/${vmid}/status/current`));

export const containerConfig = (vmid: number) => call<ContainerConfig>("GET", nodePath(`/lxc/${vmid}/config`));

export const containerInterfaces = (vmid: number) =>
  call<Interface[] | null>("GET", nodePath(`/lxc/${vmid}/interfaces`)).catch(() => null);

export type Action = "start" | "shutdown" | "reboot" | "stop";

export const runAction = async (vmid: number, action: Action) =>
  waitTask(await call<string>("POST", nodePath(`/lxc/${vmid}/status/${action}`)));

export const destroyContainer = async (vmid: number) =>
  waitTask(
    await call<string>("DELETE", nodePath(`/lxc/${vmid}`), { purge: true, "destroy-unreferenced-disks": true }),
  );

export const updateConfig = async (vmid: number, params: Params) => {
  const result = await call<string | null>("PUT", nodePath(`/lxc/${vmid}/config`), params);
  if (typeof result === "string" && result.startsWith("UPID:")) await waitTask(result);
};

export type Snapshot = { name: string; snaptime?: number; description?: string };

const snapshotPath = (vmid: number, name = "") =>
  nodePath(`/lxc/${vmid}/snapshot${name && `/${encodeURIComponent(name)}`}`);

export const listSnapshots = async (vmid: number) =>
  (await call<Snapshot[]>("GET", snapshotPath(vmid)))
    .filter((s) => s.name !== "current")
    .sort((a, b) => (b.snaptime ?? 0) - (a.snaptime ?? 0));

export const takeSnapshot = async (vmid: number, snapname: string) =>
  waitTask(await call<string>("POST", snapshotPath(vmid), { snapname }));

export const rollbackSnapshot = async (vmid: number, name: string, start: boolean) => {
  await waitTask(await call<string>("POST", `${snapshotPath(vmid, name)}/rollback`));
  if (start) await runAction(vmid, "start");
};

export const deleteSnapshot = async (vmid: number, name: string) =>
  waitTask(await call<string>("DELETE", snapshotPath(vmid, name)));

const backupJob = "boxmox";

export const backupStorage = async (name?: string) =>
  (await storages("backup")).filter((s) => s.active && (!name || s.storage === name)).sort((a, b) => (b.avail ?? 0) - (a.avail ?? 0))[0] as
    | Storage
    | undefined;

export const nightlyBackup = async () =>
  (await call<{ id: string; storage?: string }[]>("GET", "/cluster/backup")).find((job) => job.id === backupJob);

export const setNightlyBackup = async (on: boolean) => {
  if (!!(await nightlyBackup()) === on) return;
  if (!on) return call("DELETE", `/cluster/backup/${backupJob}`);
  const storage = await backupStorage();
  if (!storage) throw new Error("No storage on this node accepts backups");
  await call("POST", "/cluster/backup", {
    id: backupJob,
    schedule: "02:00",
    all: true,
    node,
    storage: storage.storage,
    mode: "snapshot",
    compress: "zstd",
    "prune-backups": "keep-last=7",
    enabled: true,
    comment: "Nightly backup created by boxmox",
  });
};

export const nodeStatus = () => call<NodeStatus>("GET", nodePath("/status"));

export const storages = (content: "rootdir" | "vztmpl" | "backup") =>
  call<Storage[]>("GET", nodePath("/storage"), { content, enabled: true });

export const storedTemplates = (storage: string) =>
  call<{ volid: string }[]>("GET", nodePath(`/storage/${encodeURIComponent(storage)}/content`), {
    content: "vztmpl",
  });

export const catalog = () => call<Template[]>("GET", nodePath("/aplinfo"));

export const downloadTemplate = async (storage: string, template: string) =>
  waitTask(await call<string>("POST", nodePath("/aplinfo"), { storage, template }));

export const nextId = async () => Number(await call<string | number>("GET", "/cluster/nextid"));

export const createContainer = async (params: Params) => waitTask(await call<string>("POST", nodePath("/lxc"), params));

export const ipOf = (ifaces: Interface[] | null, config?: ContainerConfig) => {
  const live = ifaces?.find((i) => i.name !== "lo" && i.inet)?.inet;
  if (live) return live.split("/")[0];
  const net0 = String(config?.net0 ?? "");
  const ip = /(?:^|,)ip=([^,/]+)/.exec(net0)?.[1];
  return ip && ip !== "dhcp" && ip !== "manual" ? ip : undefined;
};

export const waitForIp = async (vmid: number, timeoutMs = 60000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ip = ipOf(await containerInterfaces(vmid));
    if (ip) return ip;
    await sleep(2000);
  }
  return undefined;
};
