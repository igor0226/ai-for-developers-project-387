import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";

type Coordinates = {
  longitude: number;
  latitude: number;
};

export type StubMapboxPlace = {
  id: string;
  name: string;
  address?: string;
  longitude: number;
  latitude: number;
  type: "cafe" | "park" | "restaurant" | "beach";
  distanceMeters: number;
};

export type StubMapboxPlacesFixture = {
  origin: Coordinates;
  areaName?: string;
  places: StubMapboxPlace[];
};

export type TestMapboxPlacesStub = {
  baseUrl: string;
  requests: Coordinates[];
  uninstall: () => Promise<void>;
};

const EXTERNAL_MAPBOX_PATTERN = /^https?:\/\/[^/]*\.mapbox\.com\//;
const CATEGORY_PREFIX = "/search/searchbox/v1/category/";
const REVERSE_PATH = "/search/searchbox/v1/reverse";

function sameCoordinates(left: Coordinates, right: Coordinates): boolean {
  return (
    Math.abs(left.longitude - right.longitude) <= 0.000001 &&
    Math.abs(left.latitude - right.latitude) <= 0.000001
  );
}

function parseNumberPair(value: string | null, separator: string): Coordinates | null {
  if (!value) {
    return null;
  }
  const [first, second] = value.split(separator);
  const longitude = Number(first);
  const latitude = Number(second);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return null;
  }
  return { longitude, latitude };
}

function placeFeature(place: StubMapboxPlace) {
  const properties: Record<string, unknown> = {
    mapbox_id: place.id,
    name: place.name,
    coordinates: { longitude: place.longitude, latitude: place.latitude },
  };
  if (place.address) {
    properties.full_address = place.address;
  }
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [place.longitude, place.latitude] },
    properties,
  };
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  response.end(payload);
}

function resolveStubPort(): number {
  const configured = process.env.E2E_MAPBOX_STUB_PORT;
  if (configured) {
    const port = Number(configured);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`E2E_MAPBOX_STUB_PORT must be a valid port, got "${configured}"`);
    }
    return port;
  }
  return Number(process.env.BACKEND_PORT ?? 8081) + 10000;
}

async function startMapboxStubServer(
  fixture: StubMapboxPlacesFixture,
  requests: Coordinates[],
): Promise<{ server: Server; baseUrl: string }> {
  const host = process.env.E2E_MAPBOX_STUB_HOST ?? "127.0.0.1";
  const port = resolveStubPort();
  const recordRequest = (requested: Coordinates) => {
    if (!requests.some((existing) => sameCoordinates(existing, requested))) {
      requests.push(requested);
    }
  };

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname.startsWith(CATEGORY_PREFIX)) {
      const category = decodeURIComponent(url.pathname.slice(CATEGORY_PREFIX.length));
      const requested = parseNumberPair(url.searchParams.get("proximity"), ",");
      if (requested) {
        recordRequest(requested);
      }
      const matchedOrigin =
        requested !== null && sameCoordinates(requested, fixture.origin);
      const places = matchedOrigin
        ? fixture.places.filter((place) => place.type === category)
        : [];
      sendJson(response, 200, {
        type: "FeatureCollection",
        features: places.map(placeFeature),
      });
      return;
    }
    if (url.pathname === REVERSE_PATH) {
      const longitude = Number(url.searchParams.get("longitude"));
      const latitude = Number(url.searchParams.get("latitude"));
      const requested =
        Number.isFinite(longitude) && Number.isFinite(latitude)
          ? { longitude, latitude }
          : null;
      if (requested) {
        recordRequest(requested);
      }
      const matchedOrigin =
        requested !== null && sameCoordinates(requested, fixture.origin);
      const features =
        matchedOrigin && fixture.areaName
          ? [
              {
                type: "Feature",
                properties: { feature_type: "place", name: fixture.areaName },
              },
            ]
          : [];
      sendJson(response, 200, { type: "FeatureCollection", features });
      return;
    }
    sendJson(response, 404, { message: "not found" });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://${host}:${address.port}` };
}

async function closeServer(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
    server.closeAllConnections();
  });
}

/**
 * Test-controlled Mapbox upstream stub for server-side E2E tests.
 *
 * The real backend application calls this local HTTP server through MAPBOX_BASE_URL,
 * so the guest places API is exercised end-to-end without external network access or
 * real Mapbox tokens. Requests are fulfilled from fixtures keyed by the geolocation
 * coordinates sent by the guest. Browser requests to external Mapbox map hosts are also
 * kept local in case a developer's environment embeds a public Mapbox token.
 */
export async function installTestMapboxStub(
  page: Page,
  fixture: StubMapboxPlacesFixture,
): Promise<TestMapboxPlacesStub> {
  const requests: Coordinates[] = [];
  const { server, baseUrl } = await startMapboxStubServer(fixture, requests);

  await page.route(EXTERNAL_MAPBOX_PATTERN, async (route) => {
    if (route.request().url().includes("/styles/")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ version: 8, name: "test-style", sources: {}, layers: [] }),
      });
      return;
    }
    await route.fulfill({ status: 204, body: "" });
  });

  return {
    baseUrl,
    requests,
    async uninstall() {
      await page.unroute(EXTERNAL_MAPBOX_PATTERN);
      await closeServer(server);
    },
  };
}
