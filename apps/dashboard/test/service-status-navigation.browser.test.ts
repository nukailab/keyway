import { expect, test } from "bun:test";
import { chrome, runFixture, source } from "./browser-fixture";

test.skipIf(!chrome)(
  "hardware routes share the status stage without probes, including app back and reduced motion",
  async () => {
    const results = await runFixture(
      `
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from ${JSON.stringify(Bun.resolveSync("@tanstack/react-query", import.meta.dir + "/.."))};
import { installNavigation } from ${source("ui/navigation/history.ts")};
import { StatusPage } from ${source("features/service-status/index.tsx")};
const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const media = window.matchMedia.bind(window);
let reduced = false;
window.matchMedia = (query) => query.includes("prefers-reduced-motion")
  ? { matches: reduced, addEventListener() {}, removeEventListener() {} } : media(query);
history.replaceState(null, "", "/status");
installNavigation();
const client = new QueryClient({defaultOptions: { queries: { refetchOnMount: false }}});
const me = {id:"test", roles:["admin"]};
const now = new Date().toISOString();
const services = ["status", me.id, true];
client.setQueryData(services, { configured: true, view: "admin", services: [] });
client.setQueryData(["status", me.id, "active-alerts", true], []);
client.setQueryData(["status", me.id, "infrastructure", true], {
  configured: true, checkedAt: now, collectedAt: now, stale: false, trendStepSeconds: 450, disks: [],
  sections: [{id: "idrac", state: "normal", metrics: [], trend: {label: "Power", unit: "W", points: []}}],
});
const root = createRoot(document.querySelector("#root"));
root.render(<QueryClientProvider client={client}><StatusPage me={me}/></QueryClientProvider>);
async function check(key, motion) {
  const selector = '[data-view-key="' + key + '"]';
  for (let i=0; i<100; i++) {
    const node = document.querySelector(selector);
    if (node) {
      if (node.dataset.stageMotion !== motion)
        throw Error(key + ": expected " + motion + ", got " + node.dataset.stageMotion);
      if (motion === "still" && node.getAnimations().length) throw Error("Unexpected animation");
      return;
    }
    await pause(15);
  }
  throw Error("Missing " + key + " at " + location.href);
}
const open = () => document.querySelector('a[href="/status?infrastructure=idrac"]').click();
const close = () => document.querySelector('a[href="/status"]').click();
try {
  await check("services", "still");
  open();
  await check("hardware/idrac", "forward");
  close();
  await check("services", "back");
  client.setQueryData(services, {configured: false});
  await pause(50);
  open();
  await check("hardware/idrac", "forward");
  history.back();
  await check("services", "still");
  reduced = true;
  open();
  await check("hardware/idrac", "still");
  close();
  await check("services", "still");
  document.body.dataset.result="PASS";
} catch(error) {document.body.dataset.result=String(error);}
`,
      ["375,812", "820,1180", "1180,820", "1440,900"],
    );
    expect(results).toEqual(["PASS", "PASS", "PASS", "PASS"]);
  },
  60000,
);
