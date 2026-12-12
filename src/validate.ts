export const hostnameError = (name: string) =>
  /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(name)
    ? undefined
    : "Use letters, digits and hyphens, without a hyphen at the start or end";

export const passwordError = (password: string, hasKey: boolean) =>
  password.length >= 5 || (hasKey && !password)
    ? undefined
    : password || hasKey
      ? "Use at least 5 characters"
      : "Use at least 5 characters, or add an SSH key";

export const keyComment = (key: string) => key.trim().split(/\s+/).slice(2).join(" ") || undefined;

export const sshKeyError = (key: string) =>
  !key.trim() || /^(ssh-|ecdsa-|sk-)\S+ \S+/.test(key.trim()) ? undefined : "This does not look like an SSH public key";

const ipv4 = (ip: string) => {
  const parts = ip.split(".");
  return parts.length === 4 && parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255);
};

export const normalizeCidr = (value: string) => {
  const [ip, prefix = "24", ...rest] = value.trim().split("/");
  if (rest.length || !ipv4(ip) || !/^\d{1,2}$/.test(prefix) || Number(prefix) > 32 || Number(prefix) < 8) return undefined;
  return `${ip}/${Number(prefix)}`;
};

export const gatewayError = (gateway: string) =>
  !gateway.trim() || ipv4(gateway.trim()) ? undefined : "Enter a valid IPv4 address";

const debianArch: Record<string, string> = { x86_64: "amd64", aarch64: "arm64" };

export const nodeArch = (machine?: string) => (machine ? (debianArch[machine] ?? machine) : undefined);

export const fitsArch = (file: string, arch?: string) => {
  const own = /_(amd64|arm64|i386|armhf|riscv64)\./.exec(file)?.[1];
  return !arch || !own || own === arch;
};

const pad = (n: number) => String(n).padStart(2, "0");

export const snapshotName = (d: Date) =>
  `snap_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

export const templateLabel = (file: string) =>
  file
    .replace(/^.*\//, "")
    .split("_")[0]
    .replace(/-/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
