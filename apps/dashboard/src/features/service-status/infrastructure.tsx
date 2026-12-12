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

function DiskList({ disks }: { disks: Disk[] }) {
  return (
    <Section caption="磁碟明細" info="新增錯誤計算最近 15 分鐘。破折號表示沒有資料。">
      {!disks.length && <Row label="尚無磁碟資料" />}
      {disks.map((disk) => {
        const { tone, label } = states[disk.state];
        const facts = [
          ["可讀取", disk.readable === null ? "—" : disk.readable ? "是" : "否"],
          ["SMART", disk.passed === null ? "—" : disk.passed ? "通過" : "未通過"],
          ["溫度", reading(disk.temperatureC, "°C")],
          ["通電", reading(disk.powerOnHours, "小時")],
          ["累計瑕疵", reading(disk.grownDefects)],
          ["未修正", reading(disk.uncorrected)],
          ["新增錯誤", reading(disk.newErrors)],
        ];
        return (
          <li key={disk.slot} className="px-4 py-3">
            <h3 className="mb-2 flex items-center gap-2 font-medium">
              <StateDot tone={tone} />
              槽位 {disk.slot}
              <span className="ml-auto text-sm">{label}</span>
            </h3>
            <dl className="grid grid-cols-3 gap-2 tabular-nums sm:grid-cols-4 xl:grid-cols-7">
              {facts.map(([title, value]) => (
                <div key={title}>
                  <dt className="text-xs text-muted-foreground">{title}</dt>
                  <dd className="text-sm">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        );
      })}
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
          {id === "smart" && <DiskList disks={data.disks} />}
        </>
      )}
    </>
  );
}
