import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { HostSnapshot, TelemetryServerStatus, VitalsSettings } from "../shared/vitals";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function authorizeBearer(req: IncomingMessage, expectedToken: string): boolean {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return false;
  const provided = header.slice("Bearer ".length).trim();
  if (!provided) return false;
  return timingSafeEqual(sha256(provided), sha256(expectedToken));
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

export interface TelemetryHttpServer {
  reconcile(settings: VitalsSettings): Promise<void>;
  status(): TelemetryServerStatus;
  stop(): Promise<void>;
}

export function createTelemetryHttpServer(getSnapshot: () => HostSnapshot): TelemetryHttpServer {
  let server: Server | null = null;
  let activeKey: string | null = null;
  let currentStatus: TelemetryServerStatus = {
    running: false,
    url: null,
    error: null,
  };
  let transition = Promise.resolve();

  const closeCurrent = async () => {
    const existing = server;
    server = null;
    activeKey = null;
    if (!existing) return;
    await new Promise<void>((resolve) => {
      existing.close(() => resolve());
    });
  };

  const applySettings = async (settings: VitalsSettings) => {
    if (!settings.telemetryServerEnabled) {
      await closeCurrent();
      currentStatus = { running: false, url: null, error: null };
      return;
    }

    const token = settings.telemetryServerToken.trim();
    if (!token) {
      await closeCurrent();
      currentStatus = {
        running: false,
        url: null,
        error: "Set a bearer token before starting the telemetry HTTP server.",
      };
      return;
    }

    const host = settings.telemetryServerHost.trim() || "127.0.0.1";
    const port = settings.telemetryServerPort;
    if (/\s/.test(host) || port < 1024 || port > 65535) {
      await closeCurrent();
      currentStatus = {
        running: false,
        url: null,
        error: "Invalid telemetry server host or port.",
      };
      return;
    }

    const nextKey = `${host}:${port}:${token}`;
    if (server && activeKey === nextKey) return;

    await closeCurrent();

    const nextServer = createServer((req, res) => {
      if (req.method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      const pathname = (req.url ?? "/").split("?", 1)[0];
      if (pathname !== "/" && pathname !== "/vitals") {
        sendJson(res, 404, { error: "Not found" });
        return;
      }
      if (!authorizeBearer(req, token)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }
      sendJson(res, 200, getSnapshot());
    });

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      nextServer.once("error", (err) => {
        server = null;
        activeKey = null;
        currentStatus = {
          running: false,
          url: null,
          error: err.message,
        };
        try {
          nextServer.close();
        } catch {
          // Ignore close error on failed bind.
        }
        done();
      });

      nextServer.listen(port, host, () => {
        server = nextServer;
        activeKey = nextKey;
        const displayHost = host.includes(":") ? `[${host}]` : host;
        currentStatus = {
          running: true,
          url: `http://${displayHost}:${port}/vitals`,
          error: null,
        };
        done();
      });
    });
  };

  return {
    reconcile(settings) {
      transition = transition.then(() => applySettings(settings)).catch(() => {});
      return transition;
    },
    status() {
      return currentStatus;
    },
    async stop() {
      transition = transition
        .then(async () => {
          await closeCurrent();
          currentStatus = { running: false, url: null, error: null };
        })
        .catch(() => {});
      await transition;
    },
  };
}
