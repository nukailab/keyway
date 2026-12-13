import { afterEach, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { loadInfrastructure, type InfrastructureData } from "../src/features/service-status/client";
import {
  InfrastructureOverview,
  InfrastructureView,
} from "../src/features/service-status/infrastructure";
import { parseView, viewPath } from "../src/features/service-status/view-path";

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});
const checkedAt = "2026-10-01T06:00:00Z";
const example: InfrastructureData = {
  configured: true,
  checkedAt,
  collectedAt: checkedAt,
  stale: false,
  trendStepSeconds: 450,
  sections: [
    {
      id: "smart",
      state: "critical",
      reason: "測試 <b>異常</b>",
      metrics: [{ label: "最高溫度", value: 39, unit: "°C" }],
      trend: {
        label: "最高溫度",
        unit: "°C",
        points: Array.from({ length: 48 }, (_, i) => ({
          time: new Date(Date.parse(checkedAt) - (47 - i) * 450000).toISOString(),
          value: i === 47 ? null : 39,
        })),
      },
    },
  ],
  disks: [
    {
      slot: 4,
      state: "critical",
      passed: false,
      readable: true,
      temperatureC: 39,
      powerOnHours: 500,
      grownDefects: 0,
      uncorrected: null,
      newErrors: 2,
    },
  ],
};

test("infrastructure uses the fixed admin endpoint and parses its response", async () => {
  const { signal } = new AbortController();
  globalThis.fetch = async (path, init) => {
    expect(String(path)).toBe("/api/v1/admin/status/infrastructure");
    expect(init?.signal).toBe(signal);
    expect(init?.credentials).toBe("same-origin");
    return Response.json(example);
  };
  expect(await loadInfrastructure(signal)).toEqual(example);
  globalThis.fetch = async () => Response.json({ error: "forbidden" }, { status: 403 });
  await expect(loadInfrastructure(signal)).rejects.toMatchObject({ status: 403 });
});
test("infrastructure links are limited to the five read-only views", () => {
  for (const id of ["idrac", "smart", "zfs", "kubernetes", "backups"] as const) {
    const view = { infrastructure: id };
    expect(parseView("/status", viewPath(view).slice("/status".length))).toEqual(view);
  }
  expect(parseView("/status", "?infrastructure=unrecognized")).toEqual("services");
});
const overview = (data: InfrastructureData, failed = false) =>
  renderToStaticMarkup(
    <InfrastructureOverview data={data} failed={failed} retry={() => {}} open={() => {}} />,
  );
test("the overview escapes summaries, omits disk details and hides stale results on failure", () => {
  const html = overview(example);
  expect(html).toContain("磁碟 SMART");
  expect(html).toContain("&lt;b&gt;異常&lt;/b&gt;");
  expect(html).not.toContain("槽位");
  expect(overview({ ...example, stale: true })).toContain("資料已過期");
  const error = overview(example, true);
  expect(error).toContain("重試");
  expect(error).not.toContain("磁碟 SMART");
});
test("SMART shows physical slots, a missing last point, and the actual retention period", () => {
  const html = renderToStaticMarkup(
    <InfrastructureView
      id="smart"
      data={example}
      failed={false}
      refreshing={false}
      retry={() => {}}
      onBack={() => {}}
    />,
  );
  expect(html).toContain("槽位 4");
  expect(html).toContain("未通過");
  expect(html).toContain("新增錯誤");
  expect(html).toContain("6 小時前");
  expect(html).toContain("平均 39 °C");
  expect(html).toMatch(/aria-valuetext="[^"]*最高溫度 —"/);
});

test("R730 shows sixteen physical slots, prioritises faults and suppresses ambiguous or stale readings", () => {
  const disk = example.disks[0];
  const render = (data: InfrastructureData) =>
    renderToStaticMarkup(
      <InfrastructureView
        id="idrac"
        data={{ ...data, sections: [{ ...example.sections[0], id: "idrac" }] }}
        failed={false}
        refreshing={false}
        retry={() => {}}
        onBack={() => {}}
      />,
    );
  const html = render({ ...example, disks: [{ ...disk, slot: 0, state: "normal" }, disk] });
  expect(html.match(/class="r730-tray"/g)).toHaveLength(16);
  expect(html).toContain("槽位 4，嚴重，溫度 39 °C");
  expect(html).toContain("未通過");
  for (const data of [
    { ...example, stale: true },
    { ...example, collectedAt: null },
    { ...example, disks: [disk, disk] },
    { ...example, disks: [{ ...disk, slot: 16 }] },
  ]) {
    const missing = render(data);
    expect(missing).toContain("槽位 0，未知，溫度 —");
    expect(missing).not.toContain("未通過");
  }
});
