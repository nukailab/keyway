import assert from "node:assert/strict";
import { createApp } from "../src/app.ts";
import { readConfig } from "../src/lib/config.ts";
import { createDb } from "../src/lib/db.ts";
import { sessionCookieName, sessionDigest, sessionToken } from "../src/lib/security.ts";
import { testDatabaseUrl } from "./test-database.ts";

const db = createDb(testDatabaseUrl().href);
const memberGuide = {
  slug: "start",
  title: "Getting started",
  adminOnly: false,
  sections: [{ title: "Welcome", body: "Read this first." }],
};
const adminGuide = {
  slug: "ops",
  title: "Operations",
  adminOnly: true,
  sections: [{ title: "Private", body: "admin-only-content" }],
};
const config = readConfig({
  ...process.env,
  DATABASE_URL: testDatabaseUrl().href,
  KEYWAY_GUIDES_JSON: JSON.stringify([memberGuide, adminGuide]),
});
const api = createApp({ db, config, mailer: null });
const hour = 3_600_000;
async function person(name: string, roles: string[] = ["member"]) {
  for (const key of roles)
    await db.role.upsert({ where: { key }, create: { key, label: key }, update: {} });
  const user = await db.user.create({
    data: {
      username: name,
      email: `${name}@keyway.test`,
      displayName: name,
      status: "ACTIVE",
      activatedAt: new Date(),
      roles: { create: roles.map((key) => ({ role: { connect: { key } } })) },
    },
  });
  const token = sessionToken();
  await db.session.create({
    data: {
      userId: user.id,
      tokenHash: sessionDigest(token),
      authMethod: "PASSKEY",
      expiresAt: new Date(Date.now() + hour),
    },
  });
  return { ...user, token };
}

async function read(token?: string) {
  return api.request("/api/v1/guides?adminOnly=true", {
    headers: {
      origin: config.PUBLIC_ORIGIN,
      ...(token ? { cookie: sessionCookieName(config.PUBLIC_ORIGIN) + "=" + token } : {}),
    },
  });
}
try {
  const admin = await person("guide-admin", ["admin", "member"]);
  const member = await person("guide-member");
  const guest = await person("guide-guest", []);
  assert.equal((await read()).status, 401);
  assert.equal((await read(guest.token)).status, 403);
  const response = await read(admin.token);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { items: [memberGuide, adminGuide] });
  assert.deepEqual(await (await read(member.token)).json(), { items: [memberGuide] });
  await db.userRole.deleteMany({ where: { userId: admin.id, role: { key: "admin" } } });
  assert.deepEqual(await (await read(admin.token)).json(), { items: [memberGuide] });
} finally {
  await db.$disconnect();
}
