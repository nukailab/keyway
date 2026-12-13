import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/ui/button";
import "./drive-enclosure.css";
import { PageHeader, RefreshButton } from "@/components/page-layout";
import { formatDateTime } from "@/ui/lib/format";
import { NavigationRow, Row, Section, ValueRow } from "@/ui/list";
import { ListSkeleton } from "@/ui/skeleton";
import { LineChart, Sparkline, StateDot, useScrub } from "./charts";
import type { Infrastructure, InfrastructureData, InfrastructureId } from "./client";
import { chartCeiling, seriesStats } from "./model";
import { viewPath } from "./view-path";

type Group = InfrastructureData["sections"][number];
type Disk = InfrastructureData["disks"][number];
type Result = { data?: Infrastructure; failed: boolean; retry: () => void };

const names: Record<InfrastructureId, string> = {
  idrac: "iDRAC",
  smart: "磁碟 SMART",
  zfs: "ZFS 儲存池",
  kubernetes: "Kubernetes",
  backups: "備份",
};
const states = {
  normal: { label: "正常", tone: "good" },
  warning: { label: "警告", tone: "warn" },
  critical: { label: "嚴重", tone: "bad" },
  unknown: { label: "未知", tone: "none" },
} as const;

const number = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
function reading(value: number | null, unit = "") {
  return value === null ? "—" : number.format(value) + (unit ? " " + unit : "");
}

function snapshot(data: InfrastructureData) {
  if (!data.collectedAt) return "尚未收到硬體資料";
  return (
    (data.stale ? "硬體資料已過期，最後採集於 " : "硬體採集於 ") + formatDateTime(data.collectedAt)
  );
}

function Unavailable({ data, failed, retry }: Result) {
  if (!failed && !data) return <ListSkeleton variant="value" rows={3} />;
  return (
    <Section caption="基礎設施">
      {failed ? (
        <Row label="無法讀取基礎設施" value="重試" onClick={retry} action />
      ) : (
        <Row label={data?.configured ? "尚無監控資料" : "尚未設定基礎設施監控"} />
      )}
    </Section>
  );
}

export function InfrastructureOverview({
  data,
  failed,
  retry,
  open,
}: Result & { open: (id: InfrastructureId) => void }) {
  if (failed || !data?.configured || !data.sections.length)
    return <Unavailable data={data} failed={failed} retry={retry} />;
  return (
    <Section
      caption="基礎設施"
      info="小圖顯示近期趨勢。點選項目可查閱時間與數值，缺少資料的區段留白。"
      footer={snapshot(data)}
    >
      {data.sections.map((group) => {
        const { label, tone } = states[group.state];
        const { points, unit } = group.trend;
        const values = points.map((point) => point.value);
        return (
          <NavigationRow
            key={group.id}
            title={names[group.id]}
            leading={<StateDot tone={tone} className="mx-[3px]" />}
            subtitle={
              group.reason || group.trend.label + " " + reading(values.at(-1) ?? null, unit)
            }
            detailLines={2}
            trailing={
              <span className="flex shrink-0 items-center gap-3">
                <Sparkline values={values} className="w-12 text-chart-2 sm:w-24" />
                <span className={tone === "bad" ? "text-destructive" : "text-muted-foreground"}>
                  {label}
                </span>
              </span>
            }
            href={viewPath({ infrastructure: group.id })}
            onNavigate={() => open(group.id)}
          />
        );
      })}
    </Section>
  );
}

function Trend({ trend, step }: { trend: Group["trend"]; step: number }) {
  const values = trend.points.map((point) => point.value);
  const stats = seriesStats(values);
  const last = trend.points.at(-1);
  const scrub = useScrub(values.length);
  const selected = scrub.index === null ? last : trend.points[scrub.index];
  const format = (value: number | null) => reading(value, trend.unit);
  if (!stats || !last)
    return (
      <Section caption={trend.label}>
        <Row label="尚無趨勢資料" />
      </Section>
    );
  const period = reading((values.length * step) / 3600, "小時");
  return (
    <Section
      caption={trend.label}
      footer={`最低 ${format(stats.min)} · 平均 ${format(stats.mean)} · 最高 ${format(stats.max)}`}
    >
      <li className="px-4 py-3.5">
        <div className="mb-4 flex flex-wrap items-baseline gap-x-3 tabular-nums">
          <strong className="text-xl font-medium">{format(selected?.value ?? null)}</strong>
          {selected && (
            <span className="text-[13px] text-muted-foreground">
              {formatDateTime(selected.time)}
            </span>
          )}
        </div>
        <LineChart
          series={[{ label: trend.label, values, tone: "blue" }]}
          ceiling={stats.max === 0 ? 1 : chartCeiling(values)}
          format={format}
          end={last.time}
          stepSeconds={step}
          readout="none"
          startLabel={period + "前"}
          scrub={scrub}
          summary={`近 ${period}${trend.label}`}
        />
      </li>
    </Section>
  );
}

const slots = Array.from({ length: 16 }, (_, index) => index);
const severity = { critical: 0, warning: 1, unknown: 2, normal: 3 };

function DriveEnclosure({ data }: { data: InfrastructureData }) {
  const [selected, select] = useState<number | null>(null);
  const bays = slots.map((slot) => {
    if (data.stale || !data.collectedAt) return undefined;
    const records = data.disks.filter((disk) => disk.slot === slot);
    return records.length === 1 ? records[0] : undefined;
  });
  const priority = bays.reduce<Disk | undefined>(
    (best, disk) => (disk && (!best || severity[disk.state] < severity[best.state]) ? disk : best),
    undefined,
  );
  const slot = selected ?? priority?.slot ?? 0;
  const disk = bays[slot];
  const { tone, label } = states[disk?.state ?? "unknown"];
  const temp = reading(disk?.temperatureC ?? null, "°C");
  const facts = disk
    ? [
        ["可讀取", disk.readable === null ? "—" : disk.readable ? "是" : "否"],
        ["SMART", disk.passed === null ? "—" : disk.passed ? "通過" : "未通過"],
        ["通電", reading(disk.powerOnHours, "小時")],
        ["累計瑕疵", reading(disk.grownDefects)],
        ["未修正", reading(disk.uncorrected)],
        ["新增錯誤", reading(disk.newErrors)],
      ]
    : [];
  return (
    <Section
      caption="PowerEdge R730"
      info="面向機箱，由左至右為槽位 0 至 15。指示燈代表監控狀態，問號表示未知。新增錯誤計算最近 15 分鐘。"
    >
      <li className="px-4 py-4">
        <div className="r730">
          <div className="r730-face">
            <div className="r730-rail" aria-hidden="true">
              <span>R730</span>
              <b />
              <i />
            </div>
            <div className="r730-bays">
              {slots.map((index) => {
                const state = bays[index]?.state ?? "unknown";
                return (
                  <span
                    key={index}
                    className="r730-tray"
                    aria-hidden="true"
                    data-state={state}
                    data-selected={slot === index}
                  >
                    <span>{index}</span>
                    <i />
                    <b>{state === "unknown" ? "?" : state === "normal" ? "" : "!"}</b>
                  </span>
                );
              })}
              <input
                type="range"
                min={0}
                max={slots.length - 1}
                value={slot}
                onChange={(event) => select(event.currentTarget.valueAsNumber)}
                aria-label="選擇硬碟槽位"
                aria-valuetext={`槽位 ${slot}，${label}，溫度 ${temp}`}
              />
            </div>
          </div>
        </div>
        <div className="my-3 flex items-center justify-between gap-2">
          <Button
            variant="secondary"
            className="size-11 rounded-full"
            size="icon"
            aria-label="上一槽"
            disabled={!slot}
            onClick={() => select(slot - 1)}
          >
            <ChevronLeft />
          </Button>
          <h3
            aria-live="polite"
            aria-atomic="true"
            className="flex flex-wrap items-center justify-center gap-x-3 font-medium tabular-nums"
          >
            槽位 {slot}
            <span className="flex items-center gap-1.5 text-sm">
              <StateDot tone={tone} />
              {label}
            </span>
            <span className="text-sm text-muted-foreground">{temp}</span>
          </h3>
          <Button
            variant="secondary"
            className="size-11 rounded-full"
            size="icon"
            aria-label="下一槽"
            disabled={slot === slots.length - 1}
            onClick={() => select(slot + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
        {disk ? (
          <dl className="grid grid-cols-3 gap-x-2 gap-y-3 tabular-nums lg:grid-cols-6">
            {facts.map(([title, value]) => (
              <div key={title}>
                <dt className="text-xs text-muted-foreground">{title}</dt>
                <dd className="text-sm wrap-anywhere">{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-center text-sm text-muted-foreground">
            {data.stale ? "硬體資料已過期" : "尚無磁碟資料"}
          </p>
        )}
      </li>
    </Section>
  );
}

export function InfrastructureView({
  id,
  data,
  failed,
  refreshing,
  retry,
  onBack,
}: Result & { id: InfrastructureId; refreshing: boolean; onBack: () => void }) {
  const group = data?.configured ? data.sections.find((section) => section.id === id) : undefined;
  const title = names[id];
  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[
          { href: "/status", label: "服務狀態", onNavigate: onBack },
          { href: viewPath({ infrastructure: id }), label: title },
        ]}
        actions={<RefreshButton onClick={retry} refreshing={refreshing} />}
      />
      {failed || !data?.configured || !group ? (
        <Unavailable data={data} failed={failed} retry={retry} />
      ) : (
        <>
          {(id === "smart" || id === "idrac") && <DriveEnclosure data={data} />}
          <Section
            caption="目前狀態"
            footer={
              id === "kubernetes" || id === "backups"
                ? "檢查於 " + formatDateTime(data.checkedAt)
                : snapshot(data)
            }
          >
            <ValueRow
              label={title}
              leading={<StateDot tone={states[group.state].tone} />}
              value={states[group.state].label}
              detail={group.reason}
              detailLines={2}
            />
            {group.metrics.map((metric) => (
              <ValueRow
                key={metric.label}
                label={metric.label}
                value={reading(metric.value, metric.unit)}
              />
            ))}
          </Section>
          <Trend trend={group.trend} step={data.trendStepSeconds} />
        </>
      )}
    </>
  );
}
