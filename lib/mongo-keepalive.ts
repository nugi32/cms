import { getDb } from "./mongodb";
import { envFlag, envInt } from "./env";

/**
 * Optional MongoDB keep-alive ("ping before it goes to sleep").
 *
 * Controlled from .env:
 *   MONGO_KEEPALIVE_ENABLED=true|false     (default false)
 *   MONGO_KEEPALIVE_INTERVAL_SEC=240       (default 240, minimum 30)
 *
 * Two ways it runs — pick whichever matches where you host the app:
 *
 *  1. In-process timer (instrumentation.ts -> startMongoKeepAlive).
 *     Works on anything that keeps ONE long-lived Node process
 *     (`next start`, Docker, VPS, Railway, Render, ...).
 *
 *  2. HTTP endpoint (app/api/keepalive/route.ts -> pingMongo).
 *     For serverless hosts (Vercel) where timers don't survive between
 *     requests: point an external scheduler (cron-job.org, UptimeRobot,
 *     GitHub Actions, Vercel Cron on a paid plan) at it.
 */

interface KeepAliveState {
  timer?: ReturnType<typeof setInterval>;
  inFlight?: Promise<PingResult>;
  lastPingAt?: number;
  lastOk?: boolean;
  lastMs?: number;
  lastError?: string;
}

export interface PingResult {
  ok: boolean;
  ms: number;
  error?: string;
}

// On `global` so dev HMR / duplicate module instances share one timer.
const g = globalThis as typeof globalThis & { _mongoKeepAlive?: KeepAliveState };
const state: KeepAliveState = (g._mongoKeepAlive ??= {});

export function isKeepAliveEnabled(): boolean {
  return envFlag("MONGO_KEEPALIVE_ENABLED", false);
}

export function getKeepAliveIntervalSec(): number {
  return envInt("MONGO_KEEPALIVE_INTERVAL_SEC", 240, { min: 30 });
}

export function getKeepAliveStatus() {
  return {
    enabled: isKeepAliveEnabled(),
    intervalSec: getKeepAliveIntervalSec(),
    timerRunning: Boolean(state.timer),
    lastPingAt: state.lastPingAt ? new Date(state.lastPingAt).toISOString() : null,
    lastOk: state.lastOk ?? null,
    lastMs: state.lastMs ?? null,
    lastError: state.lastError ?? null,
  };
}

/**
 * Sends one `ping` command to MongoDB. Never throws. If a ping is already
 * running (a waking database can take 30s+ to answer) it reuses that one
 * instead of piling up more.
 */
export function pingMongo(): Promise<PingResult> {
  if (state.inFlight) return state.inFlight;

  const run = async (): Promise<PingResult> => {
    const started = Date.now();
    try {
      const db = await getDb();
      await db.command({ ping: 1 });
      const ms = Date.now() - started;
      state.lastPingAt = Date.now();
      state.lastOk = true;
      state.lastMs = ms;
      state.lastError = undefined;
      return { ok: true, ms };
    } catch (error) {
      const ms = Date.now() - started;
      const message = error instanceof Error ? error.message : String(error);
      state.lastPingAt = Date.now();
      state.lastOk = false;
      state.lastMs = ms;
      state.lastError = message;
      console.warn(`[mongo-keepalive] ping failed after ${ms}ms: ${message}`);
      return { ok: false, ms, error: message };
    }
  };

  state.inFlight = run().finally(() => {
    state.inFlight = undefined;
  });
  return state.inFlight;
}

/** Starts the in-process timer. Safe to call more than once. */
export function startMongoKeepAlive(): void {
  if (!isKeepAliveEnabled()) return;
  if (state.timer) return;

  const intervalMs = getKeepAliveIntervalSec() * 1000;

  // Warm the connection right away, then keep it warm.
  void pingMongo().then((r) => {
    if (r.ok) console.log(`[mongo-keepalive] started, first ping ${r.ms}ms`);
  });

  state.timer = setInterval(() => void pingMongo(), intervalMs);
  // Never keep the process alive just for this timer.
  state.timer.unref?.();
}
