import { NextRequest, NextResponse } from "next/server";
import {
  getKeepAliveStatus,
  isKeepAliveEnabled,
  pingMongo,
} from "@/lib/mongo-keepalive";
import { safeEqual } from "@/lib/jwt";
import { envFlag } from "@/lib/env";

/**
 * GET /api/keepalive — pings MongoDB once so it doesn't go to sleep.
 *
 * Meant for an EXTERNAL scheduler (cron-job.org, UptimeRobot, GitHub
 * Actions, Vercel Cron...) on hosts where an in-process timer can't run
 * (serverless). On a normal long-running server you don't need this — the
 * timer started in instrumentation.ts already does the job.
 *
 * Switched on/off by MONGO_KEEPALIVE_ENABLED in .env. Protected by a shared
 * secret so strangers can't use it to hammer your database:
 *   Authorization: Bearer <KEEPALIVE_SECRET>      (the only accepted way)
 * Vercel Cron's CRON_SECRET is accepted too if KEEPALIVE_SECRET isn't set.
 *
 * The old `?key=<secret>` query parameter is OFF by default (audit finding
 * #11: query strings end up in access logs, proxies and browser history).
 * Set KEEPALIVE_ALLOW_QUERY=true in .env only for schedulers that genuinely
 * cannot send headers.
 *
 * When disabled or no secret is configured it answers 404, as if it
 * didn't exist. It never reads or returns any CMS content.
 *
 * NOTE: static route => wins over /api/[collection]; don't name a CMS
 * collection "keepalive".
 */
export async function GET(request: NextRequest) {
  const secret =
    process.env.KEEPALIVE_SECRET?.trim() || process.env.CRON_SECRET?.trim() || "";

  if (!isKeepAliveEnabled() || !secret) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  const allowQuery = envFlag("KEEPALIVE_ALLOW_QUERY", false);
  const provided =
    bearer?.[1] ??
    (allowQuery ? request.nextUrl.searchParams.get("key") ?? "" : "");
  if (!provided || !safeEqual(provided, secret)) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="keepalive"' } }
    );
  }

  const result = await pingMongo();
  return NextResponse.json(
    { ok: result.ok, ms: result.ms, status: getKeepAliveStatus() },
    { status: result.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
