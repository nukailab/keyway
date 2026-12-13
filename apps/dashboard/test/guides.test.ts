import { expect, test } from "bun:test";
import { contextOf, navTree, switchTarget } from "../src/app/navigation";
import { routeOf, canOpenRoute } from "../src/app/routes";
import { guidePath, parseGuide, searchGuides } from "../src/features/guides/model";

test("operation guides are shared across authorized contexts, including deep links", () => {
  expect(routeOf("/guides/start")).toBe("/guides");
  expect(canOpenRoute("/guides", [])).toBe(false);
  expect(canOpenRoute("/guides", ["member"])).toBe(true);
  for (const context of ["workspace", "console"] as const) {
    expect(contextOf("/guides", context)).toBe(context);
    expect(switchTarget("/guides", context)).toBe("/guides");
    expect(
      navTree(context, { roles: ["admin", "member"] })
        .flatMap((g) => g.items)
        .some((n) => n.path === "/guides"),
    ).toBe(true);
  }
  expect(parseGuide(guidePath("start"))).toBe("start");
  expect(parseGuide(guidePath(""))).toBe("");
});
test("search checks every term across headings and body, with case and width normalization", () => {
  const a = {
    slug: "welcome",
    title: "登入說明",
    adminOnly: false,
    sections: [{ title: "用戶端", body: "Use your VPN client." }],
  };
  const b = {
    ...a,
    slug: "other",
    title: "VPN 設定",
    sections: [{ title: "帳號", body: "Connect" }],
  };
  expect(searchGuides([a, b], "登入 Ｖｐｎ 用戶")).toEqual([a]);
  expect(searchGuides([a, b], "vpn")).toEqual([a, b]);
  expect(searchGuides([a, b], "xxxx")).toEqual([]);
});
test("support group keeps the same order in both workspaces", () => {
  for (const context of ["workspace", "console"] as const) {
    const tree = navTree(context, { roles: ["admin", "member"] });
    expect(tree.find((g) => g.title === "說明與支援")?.items.map((n) => n.path)).toEqual([
      "/status",
      "/guides",
    ]);
  }
});
