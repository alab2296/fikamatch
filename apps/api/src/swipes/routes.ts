import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../app.js";
import { requireAuth } from "../auth/guard.js";
import type { Queryable } from "../auth/register.js";
import { isBlockedEitherWay } from "../blocks/repository.js";
import { getSwipe, recordSwipe } from "./repository.js";

const body = z.object({
  targetId: z.string().uuid(),
  direction: z.enum(["like", "pass"]),
});

export function registerSwipeRoutes(
  app: FastifyInstance,
  db: Queryable,
  jwtSecret: string,
) {
  const guard = requireAuth(jwtSecret);
  const client = db as Parameters<typeof recordSwipe>[0];

  app.post("/swipes", { preHandler: guard }, async (req, reply) => {
    const parsed = body.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "validation");
    const me = req.auth!.sub;
    const { targetId, direction } = parsed.data;
    if (targetId.toLowerCase() === me) throw new ApiError(400, "validation");

    // Both sides need a profile and neither may be banned. Missing, banned and
    // blocked all answer the same 404, so a block cannot be detected.
    const { rows } = await client.query(
      `SELECT p.user_id FROM profiles p
         JOIN users u ON u.id = p.user_id
        WHERE p.user_id = ANY ($1::uuid[]) AND u.banned_at IS NULL`,
      [[me, targetId]],
    );
    if (rows.length !== 2 || (await isBlockedEitherWay(client, me, targetId)))
      throw new ApiError(404, "not_found");

    const created = await recordSwipe(client, me, targetId, direction);
    // A repeat never changes the first answer; reply with what is stored.
    const stored = await getSwipe(client, me, targetId);
    return reply.status(created ? 201 : 200).send({ targetId, direction: stored });
  });
}
