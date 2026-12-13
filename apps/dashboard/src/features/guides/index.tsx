import { useQuery } from "@tanstack/react-query";
import {
  Activity,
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
import { NavigationRow, Section } from "@/ui/list";
import { EmptyState, PageState } from "@/ui/page-layout";
import { ListSkeleton } from "@/ui/skeleton";
import { guidePath, guidesHome, parseGuide, searchGuides, type Guide } from "./model";

const defaults = { q: "" };
const guideIcons = new Map<string, LucideIcon>([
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
        <article aria-label={selected.title}>
          {selected.sections.map((section, index) => (
            <Section key={index} caption={section.title}>
              <li className="px-4 py-3 leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">
                {inline(section.body)}
              </li>
            </Section>
          ))}
        </article>
      )}
    </ViewTransition>
  );
}
