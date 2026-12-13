import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import {
  collectDsmMetrics,
  dsmCache,
  dsmListener,
  startDsmMetrics,
} from "../src/features/service-status/dsm-metrics.ts";
import { readConfig } from "../src/lib/config.ts";

function fixture(): Record<string, unknown> {
  return {
    "SYNO.Core.System": {
      vol_info: [
        { status: "normal", total_size: "10", used_size: 3 },
        { status: "warning", total_size: 20, used_size: 8 },
      ],
    },
    "SYNO.Core.System.Utilization": {
      space: {
        total: { read_byte: 10, write_byte: 20, read_access: 1, write_access: 4, utilization: 33 },
      },
      smb: {
        smb_cmd: [
          { device: "smb2_write", cmd_ps: 9 },
          { device: "smb2_read", cmd_ps: 3 },
        ],
      },
    },
    "SYNO.Core.FileServ.SMB": { enable_samba: true, enable_perf_chart: true },
    "SYNO.Core.CurrentConnection": {
      total: 3,
      items: [
        { protocol: "SMB", who: "PRIVATE", from: "PRIVATE" },
        { protocol: "HTTPS", who: "PRIVATE" },
        { type: "CIFS" },
      ],
    },
  };
}

test("the separate listener is disabled by default", () => {
  const config = readConfig({
    DATABASE_URL: "postgres://localhost/example",
    PUBLIC_ORIGIN: "https://id.example.com",
    OTP_SECRET: "o".repeat(32),
  });
  assert.equal(config.NUK_DSM_METRICS_ENABLED, false);
  assert.equal(
    startDsmMetrics({ ...config, NAS_API_ORIGIN: "https://nas.example.com" }),
    undefined,
  );
  assert.equal(startDsmMetrics({ ...config, NUK_DSM_METRICS_ENABLED: true }), undefined);
});
test("four reads yield numeric aggregates without device, account or connection labels", async () => {
  const source = fixture();
  const out = await collectDsmMetrics(async (api, method) => {
    assert.ok(["info", "get"].includes(method));
    return source[api];
  });
  assert.equal(out.up, 1);
  assert.equal(out.volume_capacity_bytes, 30);
  assert.equal(out.volume_free_bytes, 19);
  assert.equal(out.volumes_not_normal, 1);
  assert.equal(out.volume_io_utilization_ratio, 0.33);
  assert.equal(out.smb_connections, 2);
  assert.equal(out.smb2_read_commands_per_second, 3);
  assert.equal(out.smb2_write_commands_per_second, 9);
  assert.equal(Object.keys(out).length, 20);
  const cache = dsmCache(async () => out);
  await cache.refresh();
  assert.doesNotMatch(cache.metrics(), /PRIVATE|\{|\}/);
  assert.match(cache.metrics(), /nuk_dsm_smb_connections 2\n/);
});
test("invalid storage and partial connection lists never report healthy zeros", async () => {
  const source = fixture();
  source["SYNO.Core.CurrentConnection"] = { total: 5, items: [] };
  source["SYNO.Core.System"] = { vol_info: [{ status: "normal", used_size: 20, total_size: 10 }] };
  const out = await collectDsmMetrics(async (api) => source[api]);
  assert.equal(out.up, 0);
  assert.equal(out.storage_up, 0);
  assert.equal(out.connections_up, 0);
  assert.equal(out.smb_connections, undefined);
  assert.equal(out.volume_used_bytes, undefined);
  assert.equal(out.io_up, 1);
});
test("polls do not overlap, stale snapshots expire and auth failures remain private", async () => {
  let calls = 0,
    now = 0;
  const cache = dsmCache(
    async () => {
      calls++;
      if (calls > 1) throw Error("PRIVATE");
      return { up: 1, volumes: 3 };
    },
    () => now,
  );
  assert.match(cache.metrics(), /nuk_dsm_up 0/);
  await Promise.all([cache.refresh(), cache.refresh()]);
  assert.equal(calls, 1);
  assert.match(cache.metrics(), /nuk_dsm_volumes 3/);
  now = 150000;
  assert.doesNotMatch(cache.metrics(), /nuk_dsm_volumes/);
  assert.equal(calls, 1);
  await cache.refresh();
  assert.doesNotMatch(cache.metrics(), /PRIVATE|nuk_dsm_volumes/);
  assert.match(cache.metrics(), /nuk_dsm_up 0/);
});
test("the private listener only serves GET on the exact metrics path", async () => {
  const listener = dsmListener(() => "nuk_dsm_up 0\n");
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  try {
    const addr = listener.address();
    assert.ok(addr && typeof addr !== "string");
    const base = "http://127.0.0.1:" + addr.port;
    const url = base + "/metrics/dsm";
    assert.equal((await fetch(url, { method: "POST" })).status, 404);
    assert.equal((await fetch(url + "?target=other")).status, 404);
    assert.equal((await fetch(base + "/")).status, 404);
    assert.equal(await (await fetch(url)).text(), "nuk_dsm_up 0\n");
  } finally {
    listener.close();
  }
});
