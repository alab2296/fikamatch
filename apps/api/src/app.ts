import Fastify from "fastify";
import type { Config } from "./config.js";
import { registerLoginRoute } from "./auth/login.js";
import { registerProfileRoutes } from "./profiles/routes.js";
import { registerPreferenceRoutes } from "./preferences/routes.js";
import { registerLocationRoutes } from "./location/routes.js";
import { registerPhotoRoutes } from "./photos/routes.js";
import { registerConsentRoutes } from "./consents/routes.js";
import { registerBlockRoutes } from "./blocks/routes.js";
import { registerFeedRoutes } from "./feed/routes.js";
import { registerSwipeRoutes } from "./swipes/routes.js";
import type { PhotoStorage } from "./storage/provider.js";
import { registerAuthRoutes, type Queryable } from "./auth/register.js";
import {
  defaultLocale,
  detectLocale,
  translate,
  type Locale,
  type MessageKey,
} from "./i18n/index.js";

declare module "fastify" {
  interface FastifyRequest {
    locale: Locale;
  }
}

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
  ) {
    super(code);
  }
}

export function buildApp(
  config?: Pick<Config, "LOG_LEVEL">,
  deps: { db?: Queryable; jwtSecret?: string; storage?: PhotoStorage } = {},
) {
  const app = Fastify({
    logger: {
      level: config?.LOG_LEVEL ?? "silent",
      redact: ["req.headers.authorization", "req.headers.cookie"],
    },
  });

  app.decorateRequest("locale", defaultLocale);
  app.addHook("onRequest", async (req) => {
    req.locale = detectLocale(req.headers["accept-language"]);
  });

  app.setNotFoundHandler((req, reply) => {
    reply.status(404).send(errorBody(req.locale, "not_found"));
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) {
      return reply.status(err.statusCode).send(errorBody(req.locale, err.code));
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      req.log.error(err);
      return reply.status(500).send(errorBody(req.locale, "internal"));
    }
    return reply.status(status).send(errorBody(req.locale, "validation"));
  });

  app.get("/health", async () => ({ status: "ok" }));

  if (deps.db) registerAuthRoutes(app, deps.db);
  if (deps.db && deps.jwtSecret) {
    registerLoginRoute(app, deps.db, deps.jwtSecret);
    registerProfileRoutes(app, deps.db, deps.jwtSecret);
    registerPreferenceRoutes(app, deps.db, deps.jwtSecret);
    registerLocationRoutes(app, deps.db, deps.jwtSecret);
    registerConsentRoutes(app, deps.db, deps.jwtSecret);
    registerBlockRoutes(app, deps.db, deps.jwtSecret);
    registerFeedRoutes(app, deps.db, deps.jwtSecret);
    registerSwipeRoutes(app, deps.db, deps.jwtSecret);
    if (deps.storage) registerPhotoRoutes(app, deps.db, deps.jwtSecret, deps.storage);
  }

  return app;
}

function errorBody(locale: Locale, code: string) {
  return { code, message: translate(locale, `error.${code}` as MessageKey) };
}
