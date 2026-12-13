import { renderToStaticMarkup } from "react-dom/server";
import { FlowMap } from "../src/features/guides/flow-map";
import { expect, test } from "bun:test";
import { chrome, runFixture, source } from "./browser-fixture";

test.skipIf(!chrome)(
  "guide steps support direct selection, keyboard navigation and guide changes",
  async () => {
    const results = await runFixture(
      `
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { FlowMap } from ${source("features/guides/flow-map.tsx")};
const root = createRoot(document.getElementById("root"));
const steps = ["裝置","WARP","Keyway","Passkey","NAS"].map((label,i)=>({label, detail:"說明"+i}));
const render = items => flushSync(()=>root.render(<FlowMap steps={items}/>));
const prev = ()=>document.querySelector('[aria-label="上一步"]');
const next = ()=>document.querySelector('[aria-label="下一步"]');
const nodes = ()=>document.querySelectorAll("ol button");
function check(i,focus=false){
  const button=nodes()[i];
  if(document.querySelector('[aria-current="step"]')!==button || !document.getElementById(button.getAttribute("aria-controls")).textContent.includes("說明"+i) || (focus && document.activeElement!==button)) throw Error("step "+i);
}
function key(name){
  flushSync(()=>document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:name,bubbles:true})));
}
try {
  render(steps);
  check(0);
  if(!prev().disabled) throw Error("previous enabled");
  flushSync(()=>next().click());
  check(1);
  flushSync(()=>prev().click());
  check(0);
  flushSync(()=>nodes()[2].click());
  check(2);
  nodes()[2].focus();
  key("ArrowRight");
  check(3,true);
  key("ArrowLeft");
  check(2,true);
  key("Home");
  check(0,true);
  key("End");
  check(4,true);
  if(!next().disabled) throw Error("next enabled");
  render(steps.slice(0,3));
  check(0);
  render([]);
  if(document.querySelector("ol")) throw Error("stale guide");
  document.body.dataset.result="PASS";
} catch(error) {document.body.dataset.result=String(error);}
`,
      ["375,812", "820,1180", "1180,820", "1440,900"],
    );
    expect(results).toEqual(["PASS", "PASS", "PASS", "PASS"]);
  },
  60000,
);

test("the guide starts on the first step, renders text safely and hides missing flows", () => {
  const steps = [
    { label: "輸入電子郵件地址", detail: "<b>原始文字</b>" },
    { label: "Keyway", detail: "驗證郵件" },
    { label: "Passkey", detail: "設定裝置" },
  ];
  const html = renderToStaticMarkup(<FlowMap steps={steps} />);
  expect(html).toContain("輸入電子郵件地址");
  expect(html).toContain("&lt;b&gt;原始文字&lt;/b&gt;");
  expect(html).not.toContain("驗證郵件");
  expect(html.match(/aria-current="step"/g)).toHaveLength(1);
  expect(renderToStaticMarkup(<FlowMap steps={[]} />)).toBe("");
});
