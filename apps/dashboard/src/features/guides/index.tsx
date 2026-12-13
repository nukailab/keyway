import { useState, useRef } from "react";
import { FlowMap } from "./flow-map";
import { MachineMap } from "./machine-map";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CirclePlay,
  UserRoundCheck,
  HardDriveDownload,
  SquareTerminal,
  MonitorCog,
  Cpu,
  Wrench,
  Router,
  Database,
  RotateCcw,
  BookOpen,
  FileText,
  FolderClosed,
  HardDrive,
  History,
  KeyRound,
  Network,
  Search,
  Server,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { request } from "@/api/client";
import { parseAs, schemas, type Me } from "@/api/contract";
import { PageHeader } from "@/components/page-layout";
import { ListToolbar } from "@/components/list-toolbar";
import { ViewTransition } from "@/components/view-transition";
import { inline } from "@/features/announcements/markdown";
import { useListQuery } from "@/hooks/use-list-query";
import { useNestedPages } from "@/lib/nested-pages";
import { ChoiceRow, GroupAction, NavigationRow, Section } from "@/ui/list";
import { EmptyState, PageState } from "@/ui/page-layout";
import { ListSkeleton } from "@/ui/skeleton";
import { guidePath, guidesHome, parseGuide, searchGuides, type Guide } from "./model";

const defaults = { q: "" };
const guideIcons = new Map<string, LucideIcon>([
  ["start", CirclePlay],
  ["identity", UserRoundCheck],
  ["smb", HardDriveDownload],
  ["ssh", SquareTerminal],
  ["idrac", MonitorCog],
  ["r730", Cpu],
  ["hardware-maintenance", Wrench],
  ["edge", Router],
  ["disk-health", Database],
  ["monitoring", Activity],
  ["pve-admin", Server],
  ["vpn", KeyRound],
  ["nas", FolderClosed],
  ["pve", Server],
  ["status", Activity],
  ["infra", HardDrive],
  ["k8s", Network],
  ["recovery", History],
]);

function GuideList({ items, open }: { items: Guide[]; open: (slug: string) => void }) {
  const [query, update] = useListQuery(defaults);
  const matches = searchGuides(items, query.q);
  if (!items.length) return <EmptyState icon={<BookOpen />} title="尚無操作指南" />;
  return (
    <>
      <ListToolbar
        search={{ value: query.q, onChange: (q) => update({ q }), placeholder: "搜尋標題或內文" }}
      />
      {matches.length === 0 ? <EmptyState icon={<Search />} title="找不到符合的指南" /> : null}
      {[false, true].map((adminOnly) => {
        const group = matches.filter((item) => item.adminOnly === adminOnly);
        return group.length ? (
          <Section key={String(adminOnly)} caption={adminOnly ? "管理維運" : "使用說明"}>
            {group.map((item) => (
              <NavigationRow
                key={item.slug}
                title={item.title}
                icon={guideIcons.get(item.slug) ?? (adminOnly ? ShieldCheck : FileText)}
                subtitle={item.sections
                  .slice(0, 2)
                  .map((s) => s.title)
                  .join(" · ")}
                href={guidePath(item.slug)}
                onNavigate={() => open(item.slug)}
              />
            ))}
          </Section>
        ) : null;
      })}
    </>
  );
}

function Checklist({ checks }: { checks: string[] }) {
  const [done, setDone] = useState<number[]>([]);
  return (
    <Section
      caption={"完成檢查 · " + done.length + " / " + checks.length}
      action={
        <GroupAction icon={RotateCcw} disabled={!done.length} onClick={() => setDone([])}>
          重設
        </GroupAction>
      }
      footer="勾選只用於自我核對，離開本篇後會清除。"
    >
      {checks.map((item, i) => (
        <ChoiceRow
          key={i}
          label={item}
          selected={done.includes(i)}
          onSelect={() =>
            setDone((current) =>
              current.includes(i) ? current.filter((n) => n !== i) : [...current, i],
            )
          }
        />
      ))}
    </Section>
  );
}

function GuideArticle({ guide }: { guide: Guide }) {
  const article = useRef<HTMLElement>(null);
  return (
    <article ref={article} aria-label={guide.title}>
      {guide.flow && <FlowMap steps={guide.flow} />}
      {guide.adminOnly && guide.slug === "r730" && <MachineMap />}
      <Section label="章節目錄">
        <li className="px-4">
          <select
            className="w-full min-h-12 bg-transparent text-link"
            aria-label="跳至章節"
            value=""
            onChange={(event) => {
              const section =
                article.current?.querySelectorAll<HTMLElement>("[data-chapter]")[
                  Number(event.target.value)
                ];
              section?.focus({ preventScroll: true });
              section?.scrollIntoView({ block: "start" });
            }}
          >
            <option value="" disabled>
              跳至章節
            </option>
            {guide.sections.map((section, i) => (
              <option key={i} value={i}>
                {i + 1} · {section.title}
              </option>
            ))}
          </select>
        </li>
      </Section>
      {guide.sections.map((section, index) => (
        <div className="scroll-mt-28 mt-6" key={index} data-chapter="" tabIndex={-1}>
          <Section caption={section.title}>
            <li className="px-4 py-3 leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">
              {inline(section.body)}
            </li>
          </Section>
        </div>
      ))}
      {guide.checks && <Checklist checks={guide.checks} />}
    </article>
  );
}

export default function GuidesPage({
  me,
  root,
}: {
  me: Pick<Me, "id" | "roles">;
  root: { href: string; label: string };
}) {
  const { view, go, back } = useNestedPages(parseGuide, guidePath);
  const admin = me.roles.includes("admin");
  const result = useQuery({
    queryKey: ["guides", me.id, admin],
    queryFn: async ({ signal }) =>
      parseAs(schemas.GuideIndex)(await request("/guides", { signal })),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const items = result.isError
    ? []
    : (result.data?.items ?? []).filter((item) => admin || !item.adminOnly);
  const selected = items.find((item) => item.slug === view);
  const title = view ? (selected?.title ?? "指南") : guidesHome.label;
  return (
    <ViewTransition key={me.id + String(admin)} viewKey={guidePath(view)} depth={view ? 1 : 0}>
      <PageHeader
        title={title}
        breadcrumbs={
          view
            ? [
                root,
                { ...guidesHome, onNavigate: () => back("") },
                { href: guidePath(view), label: title },
              ]
            : [root, guidesHome]
        }
      />
      {result.isError || !result.data ? (
        <PageState
          status={result.isError ? "error" : "loading"}
          message={result.isError ? "暫時無法讀取指南。" : undefined}
          onRetry={() => void result.refetch()}
          skeleton={<ListSkeleton variant="navigation" rows={4} />}
        />
      ) : !view ? (
        <GuideList items={items} open={go} />
      ) : !selected ? (
        <EmptyState icon={<BookOpen />} title="找不到這份指南" />
      ) : (
        <GuideArticle key={selected.slug} guide={selected} />
      )}
    </ViewTransition>
  );
}
