import type { Page, Route } from "@playwright/test";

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
  requests: Coordinates[];
  uninstall: () => Promise<void>;
};

const GUEST_PLACES_PATTERN = /\/api\/v1\/guest\/places(?:\?|$)/;
const EXTERNAL_MAPBOX_PATTERN = /^https?:\/\/[^/]*\.mapbox\.com\//;

function sameCoordinates(left: Coordinates, right: Coordinates): boolean {
  return (
    Math.abs(left.longitude - right.longitude) <= 0.000001 &&
    Math.abs(left.latitude - right.latitude) <= 0.000001
  );
}

async function fulfillGuestPlaces(
  route: Route,
  fixture: StubMapboxPlacesFixture,
  requested: Coordinates,
) {
  if (!sameCoordinates(fixture.origin, requested)) {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ places: [] }),
    });
    return;
  }

  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      ...(fixture.areaName ? { areaName: fixture.areaName } : {}),
      places: fixture.places,
    }),
  });
}

/**
 * Test-controlled Mapbox stub for browser E2E tests.
 *
 * CI runs the Docker app without Mapbox tokens and without external network access.
 * This route fulfils the guest places request from local fixtures keyed by the
 * geolocation coordinates, and keeps any Mapbox GL JS style/telemetry requests local
 * even if a developer's environment happens to include a public token.
 */
export async function installTestMapboxStub(
  page: Page,
  fixture: StubMapboxPlacesFixture,
): Promise<TestMapboxPlacesStub> {
  const requests: Coordinates[] = [];

  await page.route(GUEST_PLACES_PATTERN, async (route) => {
    const url = new URL(route.request().url());
    const requested = {
      longitude: Number(url.searchParams.get("longitude")),
      latitude: Number(url.searchParams.get("latitude")),
    };
    requests.push(requested);
    await fulfillGuestPlaces(route, fixture, requested);
  });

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
    requests,
    async uninstall() {
      await page.unroute(GUEST_PLACES_PATTERN);
      await page.unroute(EXTERNAL_MAPBOX_PATTERN);
    },
  };
}
