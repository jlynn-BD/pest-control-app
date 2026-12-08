import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

// Who and which request a piece of work belongs to, available anywhere during that
// request (the storage layer logs it without every caller passing it in). The id is
// also sent back as the X-Request-Id header, so a person's report of an error can be
// matched to the log lines of that exact request.
export interface RequestContext {
  requestId: string;
  userId?: string;
  role?: string;
  name?: string;
  ip?: string | null;
  userAgent?: string | null;
}

const als = new AsyncLocalStorage<RequestContext>();

export function requestContext(req: Request, res: Response, next: NextFunction) {
  const incoming = req.headers["x-request-id"];
  const requestId = typeof incoming === "string" && /^[\w-]{6,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader("X-Request-Id", requestId);
  als.run({ requestId, ip: req.ip ?? null, userAgent: (req.headers["user-agent"] ?? "").toString().slice(0, 200) || null }, () => next());
}

export function currentContext(): RequestContext | undefined {
  return als.getStore();
}

// Called once sign-in is checked, so later log lines carry the person.
export function setContextUser(user: { id: string; role: string; name?: string }) {
  const store = als.getStore();
  if (!store) return;
  store.userId = user.id;
  store.role = user.role;
  store.name = user.name;
}

// Callbacks fired by streams (e.g. the upload parser) can run outside the request's
// context; this carries it across.
export function bindContext<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  const store = als.getStore();
  return (...args: A) => (store ? als.run(store, () => fn(...args)) : fn(...args));
}
