import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MachineMap } from "../src/features/guides/machine-map";
import { chrome, runFixture, source } from "./browser-fixture";

test("R730 diagram explains identification without asserting live drive state", () => {
  const html = renderToStaticMarkup(<MachineMap />);
  expect(html).toContain("PowerEdge R730");
  expect(html.match(/<g transform="translate\(\d+ 16\)"/g)).toHaveLength(16);
  expect(html).toContain("請勿拔碟");
  expect(html).toContain("僅供定位");
  expect(html).not.toMatch(/<a |<img |<form |\/dev\/|即時讀值/);
});

test.skipIf(!chrome)(
  "the face selector and every hardware region update the same accessible instructions",
  async () => {
    const sizes = ["330,720", "375,812", "820,1180", "1180,820", "1440,900"];
    const results = await runFixture(
      `
import { createRoot } from "react-dom/client";
import { MachineMap } from ${source("features/guides/machine-map.tsx")};
const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
const root = createRoot(document.querySelector("#root"));
root.render(<MachineMap />);
try {
  await tick();
  await tick();
  const button = label => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === label);
  async function choose(label, expected) {
    const target = button(label);
    target.focus();
    target.click();
    await tick();
    const description = document.getElementById(target.getAttribute("aria-controls"));
    if (target !== document.activeElement || target.getAttribute("aria-pressed") !== "true"
      || !description.textContent.includes(expected) || !description.textContent.includes("停手條件")
      || document.querySelectorAll("[aria-pressed=true]").length !== 1) throw Error(label);
  }
  await choose("面板", "LCD");
  await choose("硬碟槽", "序號");
  document.querySelector("[data-value=front]").dispatchEvent(new KeyboardEvent("keydown", { key:"ArrowRight", bubbles:true }));
  await tick();
  if (document.querySelector("[data-value=rear]") !== document.activeElement || button("硬碟槽")) throw Error("keyboard");
  await choose("iDRAC", "管理埠");
  await choose("網路", "橋接");
  await choose("電源", "冗餘");
  document.querySelector("[data-value=front]").click();
  await tick();
  await choose("硬碟槽", "請勿拔碟");
  document.body.dataset.result = "PASS";
} catch(error) { document.body.dataset.result = String(error); }
`,
      sizes,
    );
    expect(results).toEqual(sizes.map(() => "PASS"));
  },
  60000,
);
