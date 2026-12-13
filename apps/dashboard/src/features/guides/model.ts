import type { components } from "@/api/schema.gen";

export type Guide = components["schemas"]["GuideIndex"]["items"][number];
export const guidesHome = { label: "操作指南", href: "/guides" };
export const guidePath = (slug: string) => (slug ? "/guides/" + slug : guidesHome.href);
export const parseGuide = (path: string) =>
  path.startsWith("/guides/") ? path.slice("/guides/".length) : "";

const normalize = (value: string) => value.normalize("NFKC").toLowerCase();
export function searchGuides(items: Guide[], q: string) {
  const words = normalize(q).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter(({ title, sections, flow = [], checks = [] }) => {
    const text = normalize(
      [
        title,
        ...checks,
        ...flow.flatMap((step) => [step.label, step.detail]),
        ...sections.flatMap((s) => [s.title, s.body]),
      ].join("\n"),
    );
    return words.every((word) => text.includes(word));
  });
}
