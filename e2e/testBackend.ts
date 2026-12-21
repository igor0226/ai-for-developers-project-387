import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { Page, Route } from "@playwright/test";

export type TestBackend = {
  baseUrl: string;
  stop: () => Promise<void>;
};

const HEALTH_TIMEOUT_MS = 120_000;
const STOP_TIMEOUT_MS = 5_000;

function resolveBackendJar(): string {
  const libsDirectory = path.resolve(process.cwd(), "backend/build/libs");
  let entries: string[];
  try {
    entries = readdirSync(libsDirectory);
  } catch (error) {
    throw new Error(
      `Unable to read backend build output at ${libsDirectory}. Run ./backend/gradlew -p backend bootJar first.`,
      { cause: error },
    );
  }

  const jars = entries
    .filter((name) => name.endsWith(".jar") && !name.endsWith("-plain.jar"))
    .map((name) => {
      const jarPath = path.join(libsDirectory, name);
      return { jarPath, mtimeMs: statSync(jarPath).mtimeMs };
    })
    .sort((left, right) => right.mtimeMs - left.mtimeMs);

  if (jars.length === 0) {
    throw new Error(
      `No executable backend jar found in ${libsDirectory}. Run ./backend/gradlew -p backend bootJar first.`,
    );
  }
  return jars[0].jarPath;
}

async function findFreeLoopbackPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address() as AddressInfo;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
  return address.port;
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

async function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (hasExited(child)) {
    return true;
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      cleanup();
      resolve(true);
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off("exit", onExit);
    };
    child.once("exit", onExit);
  });
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (hasExited(child)) {
    return;
  }
  child.kill("SIGTERM");
  if (await waitForExit(child, STOP_TIMEOUT_MS)) {
    return;
  }
  child.kill("SIGKILL");
  await waitForExit(child, STOP_TIMEOUT_MS);
}

async function waitForHealth(
  baseUrl: string,
  child: ChildProcess,
  spawnFailure: () => Error | null,
  readLogs: () => string,
): Promise<void> {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const failure = spawnFailure();
    if (failure) {
      throw new Error(`Failed to start test backend: ${failure.message}\n${readLogs()}`);
    }
    if (hasExited(child)) {
      throw new Error(
        `Test backend exited before becoming healthy (code=${child.exitCode}, signal=${child.signalCode}).\n${readLogs()}`,
      );
    }
    try {
      const response = await fetch(`${baseUrl}/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok) {
        const payload = (await response.json()) as { status?: string };
        if (payload.status === "ok") {
          return;
        }
      }
    } catch {
      // The server may not be listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(
    `Test backend did not become healthy at ${baseUrl} within 120 seconds.\n${readLogs()}`,
  );
}

/**
 * Starts an isolated tokenful backend process from the executable Spring Boot jar,
 * pointed at the supplied Mapbox stub base URL.
 */
export async function startTestBackend(mapboxBaseUrl: string): Promise<TestBackend> {
  const jarPath = resolveBackendJar();
  const port = await findFreeLoopbackPort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const child = spawn("java", ["-jar", jarPath], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      SERVER_PORT: String(port),
      MAPBOX_ACCESS_TOKEN: "e2e-test-token",
      MAPBOX_BASE_URL: mapboxBaseUrl,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  const appendOutput = (chunk: Buffer) => {
    output = `${output}${chunk.toString()}`.slice(-8_000);
  };
  child.stdout?.on("data", appendOutput);
  child.stderr?.on("data", appendOutput);

  let spawnError: Error | null = null;
  child.once("error", (error) => {
    spawnError = error;
  });

  try {
    await waitForHealth(
      baseUrl,
      child,
      () => spawnError,
      () => output,
    );
  } catch (error) {
    await stopChild(child);
    throw error;
  }

  return {
    baseUrl,
    stop: () => stopChild(child),
  };
}

/**
 * Routes browser requests for /api/** to the spawned test backend with server-side fetch,
 * keeping requests same-origin for the page while using the real backend API.
 */
export async function routeApiToBackend(
  page: Page,
  backendBaseUrl: string,
): Promise<() => Promise<void>> {
  const pattern = /^https?:\/\/[^/]+\/api(?:\/|$)/;
  const handler = async (route: Route) => {
    const requestUrl = new URL(route.request().url());
    const targetUrl = `${backendBaseUrl}${requestUrl.pathname}${requestUrl.search}`;
    const response = await route.fetch({ url: targetUrl });
    await route.fulfill({ response });
  };
  await page.route(pattern, handler);
  return () => page.unroute(pattern, handler);
}
