/**
 * Runs once when the Next.js server starts. Used here only to start the
 * optional MongoDB keep-alive timer (see lib/mongo-keepalive.ts) when
 * MONGO_KEEPALIVE_ENABLED=true.
 *
 * The import has to stay INSIDE the NEXT_RUNTIME === "nodejs" block: this
 * file is also compiled for the edge runtime, and that check is what lets
 * the bundler drop the mongodb import there.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Never during `next build`, only when a real server starts.
    if (process.env.NEXT_PHASE === "phase-production-build") return;

    try {
      const { startMongoKeepAlive } = await import("./lib/mongo-keepalive");
      startMongoKeepAlive();
    } catch (error) {
      // A misconfigured .env (e.g. missing MONGODB_URI) must not stop the
      // server from booting — the real error will surface on first request.
      console.error("[mongo-keepalive] could not start:", error);
    }
  }
}
