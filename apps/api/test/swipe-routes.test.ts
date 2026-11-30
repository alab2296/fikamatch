import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { signToken } from "../src/auth/tokens.js";
import { blockUser } from "../src/blocks/repository.js";
import { createTestDb, type TestDb } from "./helpers/db.js";

const secret = "test-secret-long-enough-123";
let tdb: TestDb;
let app: ReturnType<typeof buildApp>;
const ids: Record<string, string> = {};

async function addUser(name: string, withProfile = true) {
  const u = await tdb.client.query(
    `INSERT INTO users (email, password_hash, birth_date) VALUES ($1, 'x', '1990-01-01') RETURNING id`,
    [`${name}@example.se`],
  );
  ids[name] = u.rows[0].id;
  if (withProfile)
    await tdb.client.query(
      `INSERT INTO profiles (user_id, display_name, gender, city_id)
       VALUES ($1, $2, 'woman', (SELECT id FROM cities ORDER BY id LIMIT 1))`,
      [ids[name], name],
    );
}

const swipe = (targetId: unknown, direction: unknown = "like", who = "a") =>
  app.inject({
    method: "POST",
    url: "/swipes",
    payload: { targetId, direction },
    headers: {
      authorization:
        "Bearer " + signToken({ sub: ids[who]!, role: "user", kind: "access" }, secret),
    },
  });

const rowCount = async () =>
  (await tdb.client.query("SELECT count(*)::int AS n FROM swipes")).rows[0].n;

beforeAll(async () => {
  tdb = await createTestDb();
  app = buildApp(undefined, { db: tdb.client, jwtSecret: secret });
  for (const n of ["a", "b", "c", "banned", "blocker", "blocked"]) await addUser(n);
  await addUser("bare", false);
  await tdb.client.query("UPDATE users SET banned_at = now() WHERE id = $1", [
    ids.banned,
  ]);
  await blockUser(tdb.client, ids.blocker!, ids.a!);
  await blockUser(tdb.client, ids.a!, ids.blocked!);
});
afterAll(async () => {
  await tdb.drop();
});

describe("POST /swipes", () => {
  it("requires a sign-in", async () => {
    const res = await app.inject({ method: "POST", url: "/swipes", payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it("rejects bad input and self-swipes", async () => {
    expect((await swipe("nope")).statusCode).toBe(400);
    expect((await swipe(ids.b, "maybe")).statusCode).toBe(400);
    expect((await swipe(ids.a)).statusCode).toBe(400);
    expect((await swipe(ids.a!.toUpperCase())).statusCode).toBe(400);
    expect(await rowCount()).toBe(0);
  });

  it("gives the same 404 for unknown, bare, banned and blocked people", async () => {
    const targets = [randomUUID(), ids.bare, ids.banned, ids.blocker, ids.blocked];
    for (const t of targets) {
      const res = await swipe(t);
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe("not_found");
    }
    expect((await swipe(ids.b, "like", "bare")).statusCode).toBe(404);
    expect(await rowCount()).toBe(0);
  });

  it("is idempotent and keeps the first answer", async () => {
    const first = await swipe(ids.b, "like");
    expect(first.statusCode).toBe(201);
    expect(first.json()).toEqual({ targetId: ids.b, direction: "like" });
    const again = await swipe(ids.b, "pass");
    expect(again.statusCode).toBe(200);
    expect(again.json().direction).toBe("like");
    expect(await rowCount()).toBe(1);
  });

  it("writes one row when the same swipe arrives many times at once", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => swipe(ids.c, "pass")),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(await rowCount()).toBe(2);
  });
});
