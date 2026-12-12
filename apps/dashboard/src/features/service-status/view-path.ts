import { LayoutList, Timer, TriangleAlert } from "lucide-react";
import { ranges, type Range, type InfrastructureId } from "./client";

export const serviceTabs = [
  { value: "overview", label: "概覽", icon: LayoutList },
  { value: "latency", label: "回應時間", icon: Timer },
  { value: "incidents", label: "中斷紀錄", icon: TriangleAlert },
] as const;

export type ServiceTab = (typeof serviceTabs)[number]["value"];
type Detail = { id: string; range: Range; tab: ServiceTab };
const infrastructureIds = [
  "idrac",
  "smart",
  "zfs",
  "kubernetes",
  "backups",
] as const satisfies readonly InfrastructureId[];
export type StatusView = Detail | { infrastructure: InfrastructureId } | "services" | "incidents";

export function parseView(_pathname: string, search = window.location.search): StatusView {
  const query = new URLSearchParams(search);
  const infrastructure = infrastructureIds.find((id) => id === query.get("infrastructure"));
  if (infrastructure) return { infrastructure };
  const id = query.get("service");
  if (!id || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(id))
    return query.get("tab") === "incidents" ? "incidents" : "services";
  const range = ranges.find((value) => value === query.get("range")) ?? "24h";
  const tab = serviceTabs.find((item) => item.value === query.get("tab"))?.value ?? "overview";
  return { id, range, tab };
}

export function viewPath(view: StatusView) {
  if (view === "services") return "/status";
  if (view === "incidents") return "/status?tab=incidents";
  if ("infrastructure" in view) return "/status?infrastructure=" + view.infrastructure;
  const query = new URLSearchParams({ service: view.id });
  if (view.range !== "24h") query.set("range", view.range);
  if (view.tab !== "overview") query.set("tab", view.tab);
  return "/status?" + query.toString();
}
