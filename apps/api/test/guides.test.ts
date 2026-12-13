import assert from "node:assert/strict";
import test from "node:test";
import { guideContent } from "../src/features/guides/content.ts";

test("operator guides reject ambiguous or missing visibility, duplicate routes and invalid sizes", () => {
  const item = {
    slug: "intro",
    title: "Intro",
    adminOnly: true,
    sections: [{ title: "Home", body: "Open the home page." }],
  };
  assert.deepEqual(guideContent.parse(JSON.stringify([item])), [item]);
  for (const value of [
    [],
    [{ ...item, adminOnly: undefined }],
    [{ ...item, adminOnly: "false" }],
    [{ ...item, slug: "a/b" }],
    [{ ...item, sections: [] }],
    [{ ...item, sections: [{ title: "Home", body: "x".repeat(8001) }] }],
    [item, item],
  ]) {
    assert.equal(guideContent.safeParse(JSON.stringify(value)).success, !value.length);
  }
  assert.equal(guideContent.safeParse("not-json").success, false);
});
test("guide interactions require bounded, text-only steps", () => {
  const step = { label: "Open", detail: "Read" };
  const guide = {
    slug: "test",
    adminOnly: true,
    title: "Guide",
    sections: [{ title: "One", body: "Text" }],
    flow: [step, step, step],
    checks: ["A", "B"],
  };
  assert.deepEqual(guideContent.parse(JSON.stringify([guide])), [guide]);
  for (const patch of [
    { checks: [] },
    { flow: [step] },
    { flow: [step, step, { ...step, html: "markup" }] },
  ])
    assert.equal(guideContent.safeParse(JSON.stringify([{ ...guide, ...patch }])).success, false);
});
