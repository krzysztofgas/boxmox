import { test } from "node:test";
import assert from "node:assert/strict";
import { taskTitle } from "../src/api.ts";

test("taskTitle", () => {
  assert.equal(taskTitle("UPID:pve:0001:0002:6B1BE836:vzcreate:100:root@pam:", false), "Create CT 100 finished");
  assert.equal(
    taskTitle("UPID:pve:0001:0002:6B1BE832:download:debian-13-standard_13.6-1_amd64.tar.zst:root@pam:", true),
    "Template download debian-13-standard_13.6-1_amd64.tar.zst failed",
  );
  assert.equal(taskTitle("UPID:pve:0001:0002:6B1BE836:vzmigrate:101:root@pam:", false), "vzmigrate CT 101 finished");
});
