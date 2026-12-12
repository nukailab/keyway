import assert from "node:assert/strict";
import test from "node:test";
import {
  infrastructureQueries as q,
  readInfrastructure,
  infrastructureSchema,
} from "../src/features/service-status/infrastructure.ts";
import type { Prometheus, Sample } from "../src/features/service-status/prometheus.ts";

const now = 1_800_000_000;
const lab = (name: string, value: number, labels: Record<string, string> = {}): Sample => ({
  labels: { __name__: "lab_" + name, instance: "private-host", ...labels },
  value,
});
const disk = (slot: number) => ({ slot: String(slot), disk: "private-drive-" + slot });
function fixture() {
  const raw = [
    lab("collection_timestamp_seconds", now - 60),
    ...["sensors", "storage", "disks"].map((source) => lab("collector_ok", 1, { source })),
    lab("idrac_sensor_ok", 1, { sensor: "private-sensor" }),
    lab("idrac_redundant", 1),
    lab("idrac_power_watts", 120),
    lab("idrac_temperature_celsius", 40),
    lab("idrac_fan_rpm", 2000),
    lab("disks_readable", 16),
    ...Array.from({ length: 16 }, (_, slot) => [
      lab("disk_readable", 1, disk(slot)),
      lab("disk_smart_passed", 1, disk(slot)),
      lab("disk_power_on_hours", 100, disk(slot)),
      lab("disk_temperature_celsius", 30, disk(slot)),
      lab("disk_uncorrected_total", 3, { ...disk(slot), operation: "read" }),
      lab("disk_uncorrected_total", 1, { ...disk(slot), operation: "write" }),
      lab("disk_grown_defects", 0, disk(slot)),
    ]).flat(),
    ...Object.entries({
      online: 1,
      used_bytes: 25,
      size_bytes: 100,
      errors: 0,
      scan_errors: 0,
    }).map(([name, value]) => lab("zfs_" + name, value, { pool: "private-pool" })),
  ];
  const counts: Record<string, number> = {
    nodes: 3,
    ready: 3,
    running: 8,
    unavailable: 0,
    jobs: 1,
    succeeded: 1,
    scheduled: 1,
    outstanding: 0,
    age: 1,
  };
  const changes = Array.from({ length: 16 }, (_, slot) => ({ labels: disk(slot), value: 0 }));
  const defects = Array.from({ length: 16 }, (_, slot) => ({ labels: disk(slot), value: 0 }));
  const client: Prometheus = {
    async query(query, time) {
      assert.equal(time, now);
      if (query === q.current) return raw;
      if (query === q.summary)
        return Object.entries(counts).map(([signal, value]) => ({ labels: { signal }, value }));
      if (query === q.changes) return changes;
      if (query === q.defects) return defects;
      throw new Error("unexpected query");
    },
    async queryRange(query, start, end, step) {
      assert.equal(query, q.trends);
      assert.equal(end, now);
      assert.equal(step, 450);
      assert.equal(start, end - 47 * 450);
      return [
        {
          labels: { signal: "smart", node: "private-host" },
          points: [
            { time: start, value: 28 },
            { time: end, value: 30 },
          ],
        },
      ];
    },
  };
  return {
    raw,
    counts,
    changes,
    defects,
    read: async () => {
      const value = await readInfrastructure(client, now);
      infrastructureSchema.parse(value);
      assert.doesNotMatch(JSON.stringify(value), /private-/);
      return value;
    },
  };
}

test("fixed site queries preserve historical gaps without exporting source labels", async () => {
  for (const query of [q.current, q.changes, q.defects, q.trends])
    assert.match(query, /job="keyway-hardware"/);
  for (const query of [q.summary, q.trends]) assert.match(query, /label_keyway_backup="true"/);
  const data = await fixture().read();
  assert.equal(data.stale, false);
  assert.deepEqual(
    data.sections.map((s) => s.state),
    Array(5).fill("normal"),
  );
  assert.equal(data.disks.length, 16);
  assert.deepEqual(data.disks[0], {
    slot: 0,
    state: "normal",
    readable: true,
    passed: true,
    temperatureC: 30,
    powerOnHours: 100,
    grownDefects: 0,
    uncorrected: 4,
    newErrors: 0,
  });
  const points = data.sections.find((s) => s.id === "smart")!.trend.points;
  assert.deepEqual(
    points.map((p) => p.value),
    [28, ...Array(46).fill(null), 30],
  );
  assert.equal(points.at(-1)?.time, data.checkedAt);
});

test("only a new error on the same drive, a defect increase or a failed SMART result is critical", async () => {
  const f = fixture();
  f.changes[1]!.value = 2;
  f.defects[2]!.value = 1;
  f.changes[3]!.labels.disk = "private-replaced";
  f.changes[3]!.value = 3;
  f.raw.find((s) => s.labels.slot === "4" && s.labels.__name__ === "lab_disk_smart_passed")!.value =
    0;
  f.raw.find((s) => s.labels.slot === "5" && s.labels.__name__ === "lab_disk_readable")!.value = 0;
  const data = await f.read();
  assert.deepEqual(
    data.disks.filter((d) => d.state === "critical").map((d) => d.slot),
    [1, 2, 4, 5],
  );
  assert.equal(data.disks[3]?.newErrors, null);
  assert.equal(data.disks[5]?.passed, null);
  assert.equal(data.sections.find((s) => s.id === "smart")?.state, "critical");
});

test("stale samples and unknown backup evidence never become healthy readings", async () => {
  const f = fixture();
  f.raw[0]!.value = now - 301;
  delete f.counts.succeeded;
  const data = await f.read();
  assert.equal(data.stale, true);
  assert.ok(data.disks.every((d) => d.state === "unknown" && d.readable === null));
  assert.deepEqual(
    data.sections.map((s) => s.state),
    ["unknown", "unknown", "unknown", "normal", "unknown"],
  );
});

test("a failed collector, degraded redundancy, full pool and delayed backup are distinguishable", async () => {
  const f = fixture();
  f.raw.find((r) => r.labels.source === "disks")!.value = 0;
  f.raw.find((r) => r.labels.__name__ === "lab_idrac_redundant")!.value = 0;
  const used = f.raw.find((r) => r.labels.__name__ === "lab_zfs_used_bytes")!;
  used.value = 90;
  f.counts.ready = 2;
  f.counts.outstanding = 1;
  const data = await f.read();
  assert.deepEqual(
    data.sections.map((s) => s.state),
    ["critical", "warning", "warning", "critical", "warning"],
  );
  f.raw.find((r) => r.labels.__name__ === "lab_zfs_scan_errors")!.value = 1;
  assert.equal((await f.read()).sections.find((s) => s.id === "zfs")?.state, "critical");
});

test("incomplete backup, node and storage observations do not signal normal operation", async () => {
  const f = fixture();
  delete f.counts.scheduled;
  delete f.counts.unavailable;
  f.raw.find((r) => r.labels.__name__ === "lab_zfs_online")!.value = null;
  f.raw.find((r) => r.labels.__name__ === "lab_idrac_sensor_ok")!.value = null;
  f.raw.push(lab("disk_readable", 1, { slot: "0", disk: "private-conflict" }));
  assert.deepEqual(
    (await f.read()).sections.map((s) => s.state),
    Array(5).fill("unknown"),
  );
});
