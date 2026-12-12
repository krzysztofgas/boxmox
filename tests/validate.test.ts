import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fitsArch,
  gatewayError,
  hostnameError,
  keyComment,
  nodeArch,
  normalizeCidr,
  passwordError,
  snapshotName,
  sshKeyError,
  templateLabel,
} from "../src/validate.ts";

test("hostname", () => {
  assert.equal(hostnameError("web-01"), undefined);
  assert.ok(hostnameError("-web"));
  assert.ok(hostnameError("web.lan"));
  assert.ok(hostnameError(""));
});

test("cidr", () => {
  assert.equal(normalizeCidr("10.0.0.5"), "10.0.0.5/24");
  assert.equal(normalizeCidr(" 10.0.0.5/16 "), "10.0.0.5/16");
  assert.equal(normalizeCidr("10.0.0.256"), undefined);
  assert.equal(normalizeCidr("10.0.0.5/33"), undefined);
  assert.equal(normalizeCidr("10.0.0/24"), undefined);
  assert.equal(normalizeCidr("10.0.0.5/7"), undefined);
  assert.equal(normalizeCidr("10.0.0.5/8"), "10.0.0.5/8");
  assert.equal(normalizeCidr("10.0.01.5"), undefined);
  assert.equal(normalizeCidr("10.0.0.0"), "10.0.0.0/24");
});

test("gateway and ssh key", () => {
  assert.equal(gatewayError(""), undefined);
  assert.ok(gatewayError("10.0.0"));
  assert.ok(gatewayError("10.0.0.01"));
  assert.equal(sshKeyError("ssh-ed25519 AAAA user@host"), undefined);
  assert.ok(sshKeyError("hello"));
});

test("template label", () => {
  assert.equal(templateLabel("local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst"), "Debian 12 standard");
});

test("template architecture", () => {
  const arch = nodeArch("x86_64");
  assert.equal(arch, "amd64");
  assert.equal(fitsArch("local:vztmpl/debian-13-standard_13.6-1_arm64.tar.zst", arch), false);
  assert.equal(fitsArch("debian-13-standard_13.6-1_amd64.tar.zst", arch), true);
  assert.equal(fitsArch("custom.tar.gz", arch), true);
  assert.equal(fitsArch("debian-13-standard_13.6-1_arm64.tar.zst", undefined), true);
});

test("snapshot name is a valid PVE config id", () => {
  const name = snapshotName(new Date(2026, 0, 5, 3, 4, 9));
  assert.equal(name, "snap_20260105_030409");
  assert.match(name, /^[a-z][a-z0-9_-]{0,39}$/i);
});

test("password is optional only with an ssh key", () => {
  assert.ok(passwordError("", false));
  assert.ok(passwordError("abcd", false));
  assert.equal(passwordError("abcde", false), undefined);
  assert.equal(passwordError("", true), undefined);
  assert.ok(passwordError("abcd", true));
  assert.equal(passwordError("abcde", true), undefined);
});

test("ssh key comment", () => {
  assert.equal(keyComment("ssh-ed25519 AAAA chris@laptop\n"), "chris@laptop");
  assert.equal(keyComment("ssh-ed25519 AAAA my work key"), "my work key");
  assert.equal(keyComment("ssh-ed25519 AAAA"), undefined);
});
