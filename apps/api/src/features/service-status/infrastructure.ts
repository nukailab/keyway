import { z } from "@hono/zod-openapi";
import type { Prometheus, Sample, Series } from "./prometheus.ts";

import { byLabel, iso, minute, slotValues } from "./series.ts";

const TREND_SLOTS = 48;
const TREND_STEP_SECONDS = (6 * 3600) / TREND_SLOTS;
const number = z.number().nullable();
const state = z.enum(["normal", "warning", "critical", "unknown"]);
const diskSchema = z
  .object({
    slot: z.number().int(),
    state,
    readable: z.boolean().nullable(),
    passed: z.boolean().nullable(),
    temperatureC: number,
    powerOnHours: number,
    grownDefects: number,
    uncorrected: number,
    newErrors: number,
  })
  .openapi("InfrastructureDisk");
const sectionSchema = z
  .object({
    id: z.enum(["idrac", "smart", "zfs", "kubernetes", "backups"]),
    state,
    reason: z.string().nullable(),
    metrics: z.array(z.object({ label: z.string(), value: number, unit: z.string() })),
    trend: z.object({
      label: z.string(),
      unit: z.string(),
      points: z.array(z.object({ time: z.iso.datetime(), value: number })),
    }),
  })
  .openapi("InfrastructureSection");
export const infrastructureSchema = z
  .union([
    z.object({ configured: z.literal(false) }),
    z.object({
      configured: z.literal(true),
      checkedAt: z.iso.datetime(),
      collectedAt: z.iso.datetime().nullable(),
      stale: z.boolean(),
      trendStepSeconds: z.number().int(),
      sections: z.array(sectionSchema),
      disks: z.array(diskSchema),
    }),
  ])
  .openapi("InfrastructureMonitoring");
type Disk = z.infer<typeof diskSchema>;
type Section = z.infer<typeof sectionSchema>;
type Value = number | null;

// Site collector signals only. No PromQL, hostnames or metric names come from requests.
const current =
  '{job="keyway-hardware",__name__=~"lab_(collection_timestamp_seconds|collector_ok|disks_readable|disk_(readable|smart_passed|temperature_celsius|power_on_hours|grown_defects|uncorrected_total)|idrac_(sensor_ok|redundant|temperature_celsius|fan_rpm|power_watts)|zfs_(online|size_bytes|used_bytes|errors|scan_errors))"}';
// Only opt-in backup CronJobs. A missing kube-state-metrics label is not a successful backup.
const jobs =
  'max by (namespace,cronjob) (kube_cronjob_labels{label_keyway_backup="true"}) and (max by (namespace,cronjob) (kube_cronjob_spec_suspend) == 0)';
const successes =
  "max by (namespace,cronjob) (kube_cronjob_status_last_successful_time > 0) and (" + jobs + ")";
const comparison =
  "(max by (namespace,cronjob) (kube_cronjob_status_last_schedule_time > 0) > bool (" +
  successes +
  "))";
const nodes = 'min by (node) (kube_node_status_condition{condition="Ready",status="true"})';
const backupAge = "clamp_min((time() - min(" + successes + ")) / 3600, 0)";
const summaryQueries = {
  nodes: "count(" + nodes + ")",
  ready: "sum(" + nodes + ")",
  running: 'sum(max by (namespace,pod) (kube_pod_status_phase{phase="Running"}))',
  unavailable: "sum(max by (namespace,deployment) (kube_deployment_status_replicas_unavailable))",
  jobs: "count(" + jobs + ")",
  succeeded: "count(" + successes + ")",
  age: backupAge,
  scheduled: "count(" + comparison + ")",
  outstanding: "sum(" + comparison + ")",
};
const fresh =
  ' and on() (max(lab_collection_timestamp_seconds{job="keyway-hardware"}) >= time() - 300)';
const trends = {
  idrac: 'max(lab_idrac_power_watts{job="keyway-hardware"})' + fresh,
  smart: 'max(lab_disk_temperature_celsius{job="keyway-hardware"})' + fresh,
  zfs:
    '100 * max(lab_zfs_used_bytes{job="keyway-hardware"} / (lab_zfs_size_bytes{job="keyway-hardware"} > 0))' +
    fresh,
  kubernetes: summaryQueries.ready,
  backups: backupAge,
};
// All expressions passed here produce at most one unlabeled series. Give them stable keys.
function combine(expressions: Record<string, string>) {
  return Object.entries(expressions)
    .map(
      ([key, expr]) => "label_replace((" + expr + '), "signal", "' + key + '", "__name__", ".*")',
    )
    .join(" or ");
}
export const infrastructureQueries = {
  current,
  summary: combine(summaryQueries),
  trends: combine(trends),
  changes: 'sum by (slot,disk) (increase(lab_disk_uncorrected_total{job="keyway-hardware"}[15m]))',
  defects: 'max by (slot,disk) (delta(lab_disk_grown_defects{job="keyway-hardware"}[15m]))',
};

function single(rows: Sample[]): Value {
  return rows.length === 1 ? rows[0]!.value : null;
}
const flag = (v: Value) => (v === 1 ? true : v === 0 ? false : null);
const rounded = (v: Value) => (v === null ? null : Math.round(v * 100) / 100);
const values = (samples: Sample[]) =>
  samples.flatMap((row) => (row.value === null ? [] : [row.value]));
function extreme(samples: Sample[], operation: typeof Math.max = Math.max) {
  const numbers = values(samples);
  return numbers.length ? operation(...numbers) : null;
}
const sum = (rows: Sample[]) =>
  rows.length && rows.every((row) => row.value !== null)
    ? rows.reduce((n, row) => n + row.value!, 0)
    : null;
function slots(samples: Sample[], changes: Sample[], defects: Sample[]): Disk[] {
  return Array.from({ length: 16 }, (_, slot) => {
    const matches = samples.filter((r) => r.labels.slot === String(slot));
    const reads = matches.filter((r) => r.labels.__name__ === "lab_disk_readable");
    const disk = reads.length === 1 ? reads[0]!.labels.disk : undefined;
    const readable = disk ? flag(single(reads)) : null;
    const atSlot = (row: Sample) => row.labels.disk === disk && row.labels.slot === String(slot);
    const metric = (name: string) =>
      matches.filter(
        (row) => readable && atSlot(row) && row.labels.__name__ === "lab_disk_" + name,
      );
    const passed = flag(single(metric("smart_passed")));
    // The collector keeps cumulative counters. Only increases on this same drive are new.
    const increase = readable ? single(changes.filter(atSlot)) : null;
    const growth = readable ? single(defects.filter(atSlot)) : null;
    const newErrors =
      increase === null ? null : increase > 0 ? Math.max(1, Math.round(increase)) : 0;
    const bad = passed === false || readable === false || (newErrors ?? 0) > 0 || (growth ?? 0) > 0;
    return {
      slot,
      readable,
      passed,
      state: bad ? "critical" : passed === true ? "normal" : "unknown",
      temperatureC: single(metric("temperature_celsius")),
      powerOnHours: single(metric("power_on_hours")),
      grownDefects: single(metric("grown_defects")),
      uncorrected: sum(metric("uncorrected_total")),
      newErrors,
    };
  });
}

function history(series: Series[], end: number, id: Section["id"], label: string, unit: string) {
  const rows = series.filter((row) => row.labels.signal === id);
  const points = slotValues(
    rows.length === 1 ? rows[0] : undefined,
    end,
    TREND_STEP_SECONDS,
    TREND_SLOTS,
    rounded,
  );
  return {
    label,
    unit,
    points: points.map((value, i) => ({
      time: iso(end - (points.length - i - 1) * TREND_STEP_SECONDS),
      value,
    })),
  };
}

export async function readInfrastructure(client: Prometheus, now = Math.floor(Date.now() / 1000)) {
  const end = minute(now);
  const q = infrastructureQueries;
  const [raw, summary, changes, defects, series] = await Promise.all([
    client.query(q.current, now),
    client.query(q.summary, now),
    client.query(q.changes, now),
    client.query(q.defects, now),
    client.queryRange(
      q.trends,
      end - (TREND_SLOTS - 1) * TREND_STEP_SECONDS,
      end,
      TREND_STEP_SECONDS,
    ),
  ]);
  const stamp = single(raw.filter((r) => r.labels.__name__ === "lab_collection_timestamp_seconds"));
  const collectedAt = stamp !== null && stamp > 0 && stamp <= now + 60 ? iso(stamp) : null;
  const stale = !collectedAt || !stamp || now - stamp > 300;
  const collectors = byLabel(
    raw.filter((r) => r.labels.__name__ === "lab_collector_ok"),
    "source",
  );
  const ready = (source: string) => !stale && collectors.get(source) === 1;
  const group = (source: string, name: string) =>
    ready(source) ? raw.filter((r) => r.labels.__name__ === "lab_" + name) : [];
  const sensor = (name: string) => group("sensors", "idrac_" + name);
  const pool = (name: string) => group("storage", "zfs_" + name);
  const disks = slots(ready("disks") ? raw : [], changes, defects);
  const sensors = sensor("sensor_ok"),
    redundancy = sensor("redundant");
  const faults = values(sensors).filter((n) => n === 0).length;
  const readable = single(group("disks", "disks_readable"));
  const online = pool("online");
  const used = byLabel(pool("used_bytes"), "pool");
  const ratios = pool("size_bytes").flatMap(({ labels, value }) => {
    const bytes = used.get(labels.pool!);
    return value && value > 0 && bytes != null ? [(100 * bytes) / value] : [];
  });
  const fullness = ratios.length ? Math.max(...ratios) : null;
  const errors = sum(pool("errors")),
    scanErrors = sum(pool("scan_errors"));
  const counts = byLabel(summary, "signal");
  const count = (key: keyof typeof summaryQueries) => counts.get(key) ?? null;
  const nodes = count("nodes"),
    available = count("ready"),
    missing = count("unavailable");
  const jobs = count("jobs"),
    successful = count("succeeded");
  const metric = (label: string, value: Value, unit: string) => ({
    label,
    value: rounded(value),
    unit,
  });
  const unknown = ["unknown", "尚無完整資料"] as const;
  const ok = ["normal", null] as const;
  type Health = readonly [Section["state"], string | null];
  const hardware = (source: string, health: Health): Health =>
    stale
      ? ["unknown", "硬體資料缺失或已過期"]
      : collectors.get(source) === 0
        ? ["warning", "收集器執行失敗"]
        : !ready(source)
          ? unknown
          : health;
  function section(
    id: Section["id"],
    health: Health,
    metrics: Section["metrics"],
    label: string,
    unit: string,
  ): Section {
    return {
      id,
      state: health[0],
      reason: health[1],
      metrics,
      trend: history(series, end, id, label, unit),
    };
  }
  const sections = [
    section(
      "idrac",
      hardware(
        "sensors",
        faults || values(redundancy).includes(0)
          ? ["critical", "感測器或備援異常"]
          : !sensors.length ||
              !redundancy.length ||
              [...sensors, ...redundancy].some((r) => flag(r.value) === null)
            ? unknown
            : ok,
      ),
      [
        metric("最高溫度", extreme(sensor("temperature_celsius")), "°C"),
        metric("最高功率讀值", extreme(sensor("power_watts")), "W"),
        metric("最低風扇轉速", extreme(sensor("fan_rpm"), Math.min), "RPM"),
        metric("異常感測器", values(sensors).length ? faults : null, "個"),
      ],
      "最高功率讀值",
      "W",
    ),
    section(
      "smart",
      hardware(
        "disks",
        disks.some((d) => d.state === "critical")
          ? ["critical", "磁碟無法讀取、SMART 未通過或有新增錯誤"]
          : readable !== null && readable !== 16
            ? ["critical", "可讀磁碟數量異常"]
            : readable === null || disks.some((d) => d.state === "unknown")
              ? unknown
              : ok,
      ),
      [
        metric("可讀磁碟", readable, "顆"),
        metric("SMART 通過", readable === null ? null : disks.filter((d) => d.passed).length, "顆"),
        metric("最高溫度", extreme(group("disks", "disk_temperature_celsius")), "°C"),
      ],
      "最高溫度",
      "°C",
    ),
    section(
      "zfs",
      hardware(
        "storage",
        values(online).includes(0) || (errors ?? 0) > 0 || (scanErrors ?? 0) > 0
          ? ["critical", "儲存池離線或發現資料錯誤"]
          : (fullness ?? 0) > 85
            ? ["warning", "儲存池使用率超過 85%"]
            : !online.length ||
                online.some((row) => flag(row.value) === null) ||
                ratios.length !== online.length ||
                errors === null ||
                pool("errors").length !== online.length
              ? unknown
              : ok,
      ),
      [
        metric("線上儲存池", sum(online), "個"),
        metric("最高使用率", fullness, "%"),
        metric("資料錯誤", errors, "次"),
        metric("掃描錯誤", scanErrors, "次"),
      ],
      "最高使用率",
      "%",
    ),
    section(
      "kubernetes",
      nodes !== null && available !== null && available < nodes
        ? ["critical", "有節點尚未就緒"]
        : (missing ?? 0) > 0
          ? ["warning", "部分部署副本無法使用"]
          : !nodes || available === null || missing === null || count("running") === null
            ? unknown
            : ok,
      [
        metric("就緒節點", available, "個"),
        metric("節點總數", nodes, "個"),
        metric("執行中 Pod", count("running"), "個"),
        metric("不可用副本", missing, "個"),
      ],
      "就緒節點",
      "個",
    ),
    section(
      "backups",
      !jobs || successful === null || count("age") === null
        ? unknown
        : successful < jobs
          ? ["warning", "部分排程缺少成功紀錄"]
          : count("scheduled") !== jobs || count("outstanding") === null
            ? unknown
            : (count("outstanding") ?? 0) > 0
              ? ["warning", "最新排程尚無成功紀錄"]
              : ok,
      [
        metric("啟用排程", jobs, "項"),
        metric("有成功紀錄", successful, "項"),
        metric("最久未成功備份", count("age"), "小時"),
      ],
      "最久未成功備份",
      "小時",
    ),
  ];
  return {
    configured: true as const,
    checkedAt: iso(now),
    collectedAt,
    stale,
    trendStepSeconds: TREND_STEP_SECONDS,
    sections,
    disks,
  };
}
