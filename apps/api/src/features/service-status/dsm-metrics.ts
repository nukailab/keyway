import { createServer } from "node:http";
import { z } from "zod";
import type { Config } from "../../lib/config.ts";
import { dsmRequest, withDsm } from "../nas/dsm.ts";

type Metrics = Record<string, number>;
type Read = (
  api: string,
  method: "info" | "get",
  params: Record<string, string>,
) => Promise<unknown>;

// DSM reports some byte counts as decimal strings. Missing values are never zero.
const quantity = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^\d+(\.\d+)?$/)
      .transform(Number),
  ])
  .pipe(z.number().nonnegative());
const count = quantity.pipe(z.int().nonnegative());
const volumes = z.object({
  vol_info: z
    .array(z.object({ status: z.string().min(1), total_size: count, used_size: count }))
    .min(1),
});
function storage(data: unknown): Metrics {
  const { vol_info: list } = volumes.parse(data);
  let used = 0,
    capacity = 0;
  for (const volume of list) {
    if (!volume.total_size || volume.used_size > volume.total_size) throw Error();
    capacity += volume.total_size;
    used += volume.used_size;
  }
  return {
    volumes: list.length,
    volumes_not_normal: list.filter((v) => v.status !== "normal").length,
    volume_capacity_bytes: count.parse(capacity),
    volume_used_bytes: count.parse(used),
    volume_free_bytes: capacity - used,
  };
}

const utilization = z.object({
  space: z.object({
    total: z.object({
      utilization: quantity.pipe(z.number().max(100)),
      read_byte: quantity,
      write_byte: quantity,
      read_access: quantity,
      write_access: quantity,
    }),
  }),
  smb: z
    .object({ smb_cmd: z.array(z.object({ device: z.string(), cmd_ps: quantity })) })
    .catch({ smb_cmd: [] }),
});
function io(data: unknown): Metrics {
  const {
    space: { total: v },
    smb,
  } = utilization.parse(data);
  const metrics: Metrics = {
    volume_read_bytes_per_second: v.read_byte,
    volume_write_bytes_per_second: v.write_byte,
    volume_read_iops: v.read_access,
    volume_write_iops: v.write_access,
    volume_io_utilization_ratio: v.utilization / 100,
  };
  for (const op of ["read", "write"]) {
    const rows = smb.smb_cmd.filter((row) => row.device === "smb2_" + op);
    if (rows.length === 1) metrics["smb2_" + op + "_commands_per_second"] = rows[0]!.cmd_ps;
  }
  return metrics;
}

const smbSettings = z.object({
  enable_samba: z.boolean(),
  enable_perf_chart: z.boolean().optional(),
});
function smb(data: unknown): Metrics {
  const settings = smbSettings.parse(data);
  return {
    smb_enabled: Number(settings.enable_samba),
    ...(settings.enable_perf_chart === undefined
      ? {}
      : { smb_performance_enabled: Number(settings.enable_perf_chart) }),
  };
}

const protocols = z
  .object({ protocol: z.string().optional(), type: z.string().optional() })
  .refine((row) => Boolean(row.protocol || row.type));
const sessions = z.object({ total: count, items: z.array(protocols) });
const isSmb = (label?: string) =>
  /^(smb|cifs|samba|smbd)(?:[ _-]?[123](?:\.\d+)*)?(?:\s|$)/i.test(label?.trim() ?? "");
function connections(data: unknown): Metrics {
  const { total, items } = sessions.parse(data);
  if (items.length !== total) throw Error();
  return { smb_connections: items.filter((i) => isSmb(i.protocol) || isSmb(i.type)).length };
}

// Only these four reads are allowed. No raw values, device names, users or client labels.
const sources = [
  ["storage", "SYNO.Core.System", "info", { type: "storage_v2" }, storage],
  ["io", "SYNO.Core.System.Utilization", "get", {}, io],
  ["smb", "SYNO.Core.FileServ.SMB", "get", {}, smb],
  ["connections", "SYNO.Core.CurrentConnection", "get", {}, connections],
] as const;
function unavailable(): Metrics {
  return { up: 0, ...Object.fromEntries(sources.map(([name]) => [name + "_up", 0])) };
}
export async function collectDsmMetrics(read: Read): Promise<Metrics> {
  const result = unavailable();
  for (const [name, api, method, params, project] of sources) {
    try {
      Object.assign(result, project(await read(api, method, params)));
      result[name + "_up"] = 1;
    } catch {
      // Partial data remains usable. Never log an upstream response or a parse failure.
    }
  }
  result.up = Number(sources.every(([name]) => result[name + "_up"] === 1));
  return result;
}
function render(metrics: Metrics) {
  return Object.entries(metrics)
    .map(([name, value]) => `# TYPE nuk_dsm_${name} gauge\nnuk_dsm_${name} ${value}\n`)
    .join("");
}
const down = render(unavailable());

// Requests never contact DSM. Refresh at most once at a time, independently of scrape volume.
export function dsmCache(load: () => Promise<Metrics>, now = Date.now) {
  let running: Promise<void> | undefined;
  let snapshot: { time: number; text: string } | undefined;
  function refresh() {
    running ??= Promise.resolve()
      .then(load)
      .then((data) => {
        snapshot = { time: now(), text: render(data) };
      })
      .catch(() => {
        snapshot = undefined;
      })
      .finally(() => {
        running = undefined;
      });
    return running;
  }
  function metrics() {
    const age = snapshot ? now() - snapshot.time : Infinity;
    return snapshot && age >= 0 && age < 150_000 ? snapshot.text : down;
  }
  return { metrics, refresh, idle: () => running };
}

export function dsmListener(metrics: () => string) {
  return createServer({ requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
    if (req.method !== "GET" || req.url !== "/metrics/dsm") {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(metrics());
  });
}

export function startDsmMetrics(config: Config) {
  if (!config.NUK_DSM_METRICS_ENABLED || !config.NAS_API_ORIGIN) return;
  const cache = dsmCache(() =>
    withDsm(config, (session) =>
      collectDsmMetrics((api, method, params) => dsmRequest(config, api, method, params, session)),
    ),
  );
  const listener = dsmListener(cache.metrics);
  let timer: NodeJS.Timeout | undefined;
  listener.on("error", () => console.error("DSM metrics listener unavailable"));
  listener.listen(9307, "127.0.0.1", () => {
    void cache.refresh();
    timer = setInterval(cache.refresh, 60_000);
    timer.unref();
  });
  return {
    stop() {
      listener.close();
      clearInterval(timer);
      return cache.idle();
    },
  };
}
