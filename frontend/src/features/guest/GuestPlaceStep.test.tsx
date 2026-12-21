import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { ApiRequestMock } from "../../test/apiRequestMock";

const meetingTypes = [
  {
    id: "intro",
    title: "Знакомство",
    description: "Короткий разговор",
    duration: 20,
    isActive: true,
  },
  {
    id: "consultation",
    title: "Консультация",
    duration: 30,
    isActive: true,
  },
];

const placesResponse = {
  areaName: "Москва",
  places: [
    {
      id: "cafe-1",
      name: "Кофейня у парка",
      address: "ул. Тверская, 1",
      longitude: 37.6,
      latitude: 55.75,
      type: "cafe",
      distanceMeters: 450,
    },
    {
      id: "park-1",
      name: "Городской парк",
      longitude: 37.61,
      latitude: 55.76,
      type: "park",
      distanceMeters: 1200,
    },
  ],
};

function availability(slots: { startAt: string }[] = []) {
  const start = new Date("2026-12-14T00:00:00Z");
  const days = Array.from({ length: 14 }, (_, dayIndex) => {
    const date = new Date(start.getTime() + dayIndex * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    return { date, slots: dayIndex === 0 ? slots : [] };
  });
  return {
    startDate: days[0].date,
    endDate: days[13].date,
    days,
  };
}

function availabilityByDay(slotsByDay: Record<number, { startAt: string }[]>) {
  const start = new Date("2026-12-14T00:00:00Z");
  const days = Array.from({ length: 14 }, (_, dayIndex) => {
    const date = new Date(start.getTime() + dayIndex * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    return { date, slots: slotsByDay[dayIndex] ?? [] };
  });
  return {
    startDate: days[0].date,
    endDate: days[13].date,
    days,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "object" && input !== null && "url" in input) {
    return String(input.url);
  }
  return String(input);
}

const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");

type GeolocationStub = (
  success: PositionCallback,
  error?: PositionErrorCallback | null,
  options?: PositionOptions,
) => void;

function stubGeolocation(getCurrentPosition: GeolocationStub) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
}

function openBookingPage() {
  vi.stubGlobal("Request", ApiRequestMock);
  window.history.replaceState({}, "", "/booking");
  return render(<App />);
}

function stubBookingFetch(
  places: (url: string) => Promise<Response> = () => Promise.resolve(jsonResponse(placesResponse)),
) {
  const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
    const url = requestUrl(input);
    if (url.includes("/meeting-types")) {
      return Promise.resolve(jsonResponse(meetingTypes));
    }
    if (url.includes("/places")) {
      return places(url);
    }
    return Promise.resolve(jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function selectFirstSlot() {
  fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
  fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
  fireEvent.click(await screen.findByRole("button", { name: "09:05" }));
}

function resolveGeolocation(
  success: PositionCallback,
  longitude: number,
  latitude: number,
  accuracy: number,
) {
  success({
    coords: {
      accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      latitude,
      longitude,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp: Date.now(),
    toJSON: () => ({}),
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (originalGeolocation) {
    Object.defineProperty(navigator, "geolocation", originalGeolocation);
  } else {
    delete (navigator as { geolocation?: unknown }).geolocation;
  }
});

describe("guest place search step", () => {
  it("shows the optional place step only after a free slot is selected for any active meeting type", async () => {
    const getCurrentPosition = vi.fn<GeolocationStub>();
    stubGeolocation(getCurrentPosition);
    stubBookingFetch();
    openBookingPage();

    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));

    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    expect(within(step).getByRole("button", { name: "Найти места рядом" })).toBeVisible();
    expect(
      within(step).getByText(
        "Координаты используются только для поиска мест рядом через Mapbox и не сохраняются в бронировании",
      ),
    ).toBeVisible();
    expect(getCurrentPosition).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Консультация.*30 минут/ }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));

    expect(screen.getByRole("region", { name: "Подбор места встречи" })).toBeVisible();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("requests geolocation only on button click and shows the area heading and place list", async () => {
    let successCallback: PositionCallback | undefined;
    const getCurrentPosition = vi.fn<(success: PositionCallback) => void>((success) => {
      successCallback = success;
    });
    stubGeolocation(getCurrentPosition);
    const fetchMock = stubBookingFetch();
    openBookingPage();
    await selectFirstSlot();

    expect(getCurrentPosition).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.objectContaining({
          url: expect.stringContaining("/api/v1/guest/places?"),
        }),
      ),
    );
    expect(
      await screen.findByRole("heading", {
        name: "Вот какие места могут подойти для видеовстречи в Москва",
      }),
    ).toBeVisible();
    const placesRequest = fetchMock.mock.calls
      .map(([input]) => requestUrl(input))
      .find((url) => url.includes("/api/v1/guest/places"));
    expect(placesRequest).toContain("longitude=37.6");
    expect(placesRequest).toContain("latitude=55.75");
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);

    const list = screen.getByRole("list", { name: "Найденные места" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);

    expect(within(items[0]).getByText("Кофейня у парка")).toBeVisible();
    expect(within(items[0]).getByText("Кафе")).toBeVisible();
    expect(within(items[0]).getByText("ул. Тверская, 1")).toBeVisible();
    expect(within(items[0]).getByText("450 м")).toBeVisible();
    expect(
      screen.queryByText("Местоположение определено приблизительно", { exact: false }),
    ).not.toBeInTheDocument();

    expect(within(items[1]).getByText("Городской парк")).toBeVisible();
    expect(within(items[1]).getByText("Парк")).toBeVisible();
    expect(within(items[1]).getByText("1,2 км")).toBeVisible();
    expect(within(items[1]).queryByText("ул. Тверская, 1")).not.toBeInTheDocument();
  });

  it("lets the guest select one place, replace it, and clear the selection without hiding the step", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    stubBookingFetch();
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);

    const list = await screen.findByRole("list", { name: "Найденные места" });
    const cafe = within(list).getByRole("button", { name: /Кофейня у парка/ });
    const park = within(list).getByRole("button", { name: /Городской парк/ });
    expect(cafe).toHaveAttribute("aria-pressed", "false");
    expect(park).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(cafe);
    expect(cafe).toHaveAttribute("aria-pressed", "true");
    expect(park).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(park);
    expect(cafe).toHaveAttribute("aria-pressed", "false");
    expect(park).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Снять выбор" }));
    expect(cafe).toHaveAttribute("aria-pressed", "false");
    expect(park).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("region", { name: "Подбор места встречи" })).toBeVisible();
    expect(screen.getByRole("list", { name: "Найденные места" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Найти места рядом" })).toBeVisible();
  });

  it("warns when the browser location is less accurate than one kilometre", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    stubBookingFetch();
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));

    resolveGeolocation(successCallback!, 37.6, 55.75, 1500);

    expect(
      await screen.findByText("Местоположение определено приблизительно (≈ 1,5 км)"),
    ).toBeVisible();
    expect(screen.getByRole("list", { name: "Найденные места" })).toBeVisible();
  });

  it("uses a neutral heading when reverse geocoding did not determine an area", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    stubBookingFetch(() =>
      Promise.resolve(
        jsonResponse({
          places: [placesResponse.places[0]],
        }),
      ),
    );
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));

    resolveGeolocation(successCallback!, 37.6, 55.75, 50);

    expect(
      await screen.findByRole("heading", {
        name: "Вот какие места могут подойти для видеовстречи",
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", {
        name: /Вот какие места могут подойти для видеовстречи в /,
      }),
    ).not.toBeInTheDocument();
  });

  it("submits the selected place snapshot with the booking and shows it in confirmation", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    const createdBooking = {
      bookingId: "booking-place",
      meetingTypeSnapshot: {
        id: "intro",
        title: "Знакомство",
        description: "Короткий разговор",
        duration: 20,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:05:00+05:30",
      endAt: "2026-12-14T09:25:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/places")) {
        return Promise.resolve(jsonResponse(placesResponse));
      }
      if (url.includes("/bookings")) {
        const requestBody = JSON.parse(String((input as ApiRequestMock).body)) as {
          place?: unknown;
        };
        return Promise.resolve(jsonResponse({ ...createdBooking, place: requestBody.place }, 201));
      }
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);
    const list = await screen.findByRole("list", { name: "Найденные места" });
    fireEvent.click(within(list).getByRole("button", { name: /Кофейня у парка/ }));
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));

    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequest = fetchMock.mock.calls
      .map(([input]) => input)
      .find((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock;
    const body = JSON.parse(String(bookingRequest.body)) as {
      place?: Record<string, unknown>;
    };
    expect(body.place).toEqual({
      id: "cafe-1",
      name: "Кофейня у парка",
      address: "ул. Тверская, 1",
      longitude: 37.6,
      latitude: 55.75,
      type: "cafe",
      source: "mapbox",
    });
    expect(body.place).not.toHaveProperty("distanceMeters");

    const confirmation = screen.getByRole("region", { name: "Встреча подтверждена" });
    expect(within(confirmation).getByText("Место встречи")).toBeVisible();
    expect(within(confirmation).getByText("Кофейня у парка")).toBeVisible();
    expect(within(confirmation).getByText("Кафе")).toBeVisible();
    expect(within(confirmation).getByText("ул. Тверская, 1")).toBeVisible();
  });

  it("lets the guest skip the place step and hides it for the booking attempt", async () => {
    stubGeolocation(vi.fn());
    stubBookingFetch();
    openBookingPage();
    await selectFirstSlot();

    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    fireEvent.click(within(step).getByRole("button", { name: "Пропустить — выбрать без места" }));

    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Подобрать место/ })).not.toBeInTheDocument();
  });

  it("clears the selected place when skipping and confirms booking without a place", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    const createdBooking = {
      bookingId: "booking-skip",
      meetingTypeSnapshot: {
        id: "intro",
        title: "Знакомство",
        description: "Короткий разговор",
        duration: 20,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:05:00+05:30",
      endAt: "2026-12-14T09:25:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/places")) {
        return Promise.resolve(jsonResponse(placesResponse));
      }
      if (url.includes("/bookings")) {
        return Promise.resolve(jsonResponse(createdBooking, 201));
      }
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);
    const list = await screen.findByRole("list", { name: "Найденные места" });
    fireEvent.click(within(list).getByRole("button", { name: /Кофейня у парка/ }));
    fireEvent.click(screen.getByRole("button", { name: "Пропустить — выбрать без места" }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));

    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequest = fetchMock.mock.calls
      .map(([input]) => input)
      .find((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock;
    const body = JSON.parse(String(bookingRequest.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("place");
    const confirmation = screen.getByRole("region", { name: "Встреча подтверждена" });
    expect(within(confirmation).queryByText("Место встречи")).not.toBeInTheDocument();
  });

  it("resets the place draft when the date changes and starts fresh after a new slot", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    const createdBooking = {
      bookingId: "booking-date-change",
      meetingTypeSnapshot: {
        id: "intro",
        title: "Знакомство",
        description: "Короткий разговор",
        duration: 20,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-15T10:05:00+05:30",
      endAt: "2026-12-15T10:25:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/places")) {
        return Promise.resolve(jsonResponse(placesResponse));
      }
      if (url.includes("/bookings")) {
        const requestBody = JSON.parse(String((input as ApiRequestMock).body)) as {
          place?: unknown;
        };
        return Promise.resolve(jsonResponse({ ...createdBooking, place: requestBody.place }, 201));
      }
      return Promise.resolve(
        jsonResponse(
          availabilityByDay({
            0: [{ startAt: "2026-12-14T09:05:00+05:30" }],
            1: [{ startAt: "2026-12-15T10:05:00+05:30" }],
          }),
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);
    const list = await screen.findByRole("list", { name: "Найденные места" });
    fireEvent.click(within(list).getByRole("button", { name: /Кофейня у парка/ }));

    fireEvent.click(screen.getByRole("button", { name: /вторник, 15 декабря/i }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "10:05" }));
    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    expect(within(step).getByRole("button", { name: "Найти места рядом" })).toBeVisible();
    expect(screen.queryByRole("list", { name: "Найденные места" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequest = fetchMock.mock.calls
      .map(([input]) => input)
      .find((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock;
    const body = JSON.parse(String(bookingRequest.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("place");
  });

  it("resets the place draft when clicking the selected date clears the slot", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    const createdBooking = {
      bookingId: "booking-date-toggle",
      meetingTypeSnapshot: {
        id: "intro",
        title: "Знакомство",
        description: "Короткий разговор",
        duration: 20,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:05:00+05:30",
      endAt: "2026-12-14T09:25:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/places")) {
        return Promise.resolve(jsonResponse(placesResponse));
      }
      if (url.includes("/bookings")) {
        const requestBody = JSON.parse(String((input as ApiRequestMock).body)) as {
          place?: unknown;
        };
        return Promise.resolve(jsonResponse({ ...createdBooking, place: requestBody.place }, 201));
      }
      return Promise.resolve(
        jsonResponse(
          availabilityByDay({
            0: [{ startAt: "2026-12-14T09:05:00+05:30" }, { startAt: "2026-12-14T09:10:00+05:30" }],
          }),
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);
    const list = await screen.findByRole("list", { name: "Найденные места" });
    fireEvent.click(within(list).getByRole("button", { name: /Кофейня у парка/ }));

    fireEvent.click(screen.getByRole("button", { name: /понедельник, 14 декабря/i }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "09:05" }));
    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    expect(within(step).getByRole("button", { name: "Найти места рядом" })).toBeVisible();
    expect(screen.queryByRole("list", { name: "Найденные места" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequest = fetchMock.mock.calls
      .map(([input]) => input)
      .find((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock;
    const body = JSON.parse(String(bookingRequest.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("place");
  });

  it("resets the place draft when the free slot changes", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    const createdBooking = {
      bookingId: "booking-slot-change",
      meetingTypeSnapshot: {
        id: "intro",
        title: "Знакомство",
        description: "Короткий разговор",
        duration: 20,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:10:00+05:30",
      endAt: "2026-12-14T09:30:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/places")) {
        return Promise.resolve(jsonResponse(placesResponse));
      }
      if (url.includes("/bookings")) {
        const requestBody = JSON.parse(String((input as ApiRequestMock).body)) as {
          place?: unknown;
        };
        return Promise.resolve(jsonResponse({ ...createdBooking, place: requestBody.place }, 201));
      }
      return Promise.resolve(
        jsonResponse(
          availabilityByDay({
            0: [{ startAt: "2026-12-14T09:05:00+05:30" }, { startAt: "2026-12-14T09:10:00+05:30" }],
          }),
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);
    const list = await screen.findByRole("list", { name: "Найденные места" });
    fireEvent.click(within(list).getByRole("button", { name: /Кофейня у парка/ }));

    fireEvent.click(screen.getByRole("button", { name: "09:10" }));
    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    expect(within(step).getByRole("button", { name: "Найти места рядом" })).toBeVisible();
    expect(screen.queryByRole("list", { name: "Найденные места" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequest = fetchMock.mock.calls
      .map(([input]) => input)
      .find((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock;
    const body = JSON.parse(String(bookingRequest.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("place");
  });

  it("resets the place draft when the meeting type changes", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    const createdBooking = {
      bookingId: "booking-type-change",
      meetingTypeSnapshot: {
        id: "consultation",
        title: "Консультация",
        description: "",
        duration: 30,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:05:00+05:30",
      endAt: "2026-12-14T09:35:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/places")) {
        return Promise.resolve(jsonResponse(placesResponse));
      }
      if (url.includes("/bookings")) {
        const requestBody = JSON.parse(String((input as ApiRequestMock).body)) as {
          place?: unknown;
        };
        return Promise.resolve(jsonResponse({ ...createdBooking, place: requestBody.place }, 201));
      }
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);
    const list = await screen.findByRole("list", { name: "Найденные места" });
    fireEvent.click(within(list).getByRole("button", { name: /Кофейня у парка/ }));

    fireEvent.click(screen.getByRole("button", { name: /Консультация.*30 минут/ }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(screen.getByRole("button", { name: "09:05" }));
    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    expect(within(step).getByRole("button", { name: "Найти места рядом" })).toBeVisible();
    expect(screen.queryByRole("list", { name: "Найденные места" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequest = fetchMock.mock.calls
      .map(([input]) => input)
      .find((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock;
    const body = JSON.parse(String(bookingRequest.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("place");
  });

  it("keeps the place step skipped across date, slot, and type changes and resets it after booking", async () => {
    stubGeolocation(vi.fn());
    const createdBooking = {
      bookingId: "booking-after-skip",
      meetingTypeSnapshot: {
        id: "consultation",
        title: "Консультация",
        description: "",
        duration: 30,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:05:00+05:30",
      endAt: "2026-12-14T09:35:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/bookings")) {
        return Promise.resolve(jsonResponse(createdBooking, 201));
      }
      return Promise.resolve(
        jsonResponse(
          availabilityByDay({
            0: [{ startAt: "2026-12-14T09:05:00+05:30" }, { startAt: "2026-12-14T09:10:00+05:30" }],
            1: [{ startAt: "2026-12-15T10:05:00+05:30" }],
          }),
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Пропустить — выбрать без места" }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /вторник, 15 декабря/i }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "10:05" }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Консультация.*30 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(screen.getByRole("button", { name: "09:05" }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequest = fetchMock.mock.calls
      .map(([input]) => input)
      .find((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock;
    const body = JSON.parse(String(bookingRequest.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("place");

    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    expect(within(step).getByRole("button", { name: "Найти места рядом" })).toBeVisible();
  });

  it("resets the place draft when booking fails with a conflict", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    let availabilityRequestCount = 0;
    let bookingRequestCount = 0;
    const createdBooking = {
      bookingId: "booking-after-conflict",
      meetingTypeSnapshot: {
        id: "intro",
        title: "Знакомство",
        description: "Короткий разговор",
        duration: 20,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:10:00+05:30",
      endAt: "2026-12-14T09:30:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/places")) {
        return Promise.resolve(jsonResponse(placesResponse));
      }
      if (url.includes("/bookings")) {
        bookingRequestCount += 1;
        if (bookingRequestCount === 1) {
          return Promise.resolve(
            jsonResponse(
              { code: "SLOT_UNAVAILABLE", message: "The selected time is occupied." },
              409,
            ),
          );
        }
        const requestBody = JSON.parse(String((input as ApiRequestMock).body)) as {
          place?: unknown;
        };
        return Promise.resolve(jsonResponse({ ...createdBooking, place: requestBody.place }, 201));
      }
      availabilityRequestCount += 1;
      return Promise.resolve(
        jsonResponse(
          availability(
            availabilityRequestCount === 1
              ? [{ startAt: "2026-12-14T09:05:00+05:30" }]
              : [
                  { startAt: "2026-12-14T09:05:00+05:30" },
                  { startAt: "2026-12-14T09:10:00+05:30" },
                ],
          ),
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);
    const list = await screen.findByRole("list", { name: "Найденные места" });
    fireEvent.click(within(list).getByRole("button", { name: /Кофейня у парка/ }));

    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Это время уже занято.");
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Обновить свободные слоты" }));
    await waitFor(() => expect(availabilityRequestCount).toBe(2));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(screen.getByRole("button", { name: "09:10" }));
    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    expect(within(step).getByRole("button", { name: "Найти места рядом" })).toBeVisible();
    expect(screen.queryByRole("list", { name: "Найденные места" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequests = fetchMock.mock.calls
      .map(([input]) => input)
      .filter((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock[];
    const secondBody = JSON.parse(String(bookingRequests[1].body)) as Record<string, unknown>;
    expect(secondBody).not.toHaveProperty("place");
  });

  it("keeps the place step skipped after a booking conflict", async () => {
    stubGeolocation(vi.fn());
    let availabilityRequestCount = 0;
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/bookings")) {
        return Promise.resolve(
          jsonResponse(
            { code: "SLOT_UNAVAILABLE", message: "The selected time is occupied." },
            409,
          ),
        );
      }
      availabilityRequestCount += 1;
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Пропустить — выбрать без места" }));
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Это время уже занято.");

    fireEvent.click(screen.getByRole("button", { name: "Обновить свободные слоты" }));
    await waitFor(() => expect(availabilityRequestCount).toBe(2));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(screen.getByRole("button", { name: "09:05" }));
    expect(screen.queryByRole("region", { name: "Подбор места встречи" })).not.toBeInTheDocument();
  });

  it("resets the place draft after a successful booking", async () => {
    let successCallback: PositionCallback | undefined;
    stubGeolocation((success) => {
      successCallback = success;
    });
    let bookingRequestCount = 0;
    const createdBooking = {
      bookingId: "booking-success-reset",
      meetingTypeSnapshot: {
        id: "intro",
        title: "Знакомство",
        description: "Короткий разговор",
        duration: 20,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:05:00+05:30",
      endAt: "2026-12-14T09:25:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/places")) {
        return Promise.resolve(jsonResponse(placesResponse));
      }
      if (url.includes("/bookings")) {
        bookingRequestCount += 1;
        const requestBody = JSON.parse(String((input as ApiRequestMock).body)) as {
          place?: unknown;
        };
        return Promise.resolve(
          jsonResponse(
            {
              ...createdBooking,
              bookingId: `booking-success-reset-${bookingRequestCount}`,
              place: requestBody.place,
            },
            201,
          ),
        );
      }
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));
    await waitFor(() => expect(successCallback).toBeTypeOf("function"));
    resolveGeolocation(successCallback!, 37.6, 55.75, 50);
    const list = await screen.findByRole("list", { name: "Найденные места" });
    fireEvent.click(within(list).getByRole("button", { name: /Кофейня у парка/ }));
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();

    const step = screen.getByRole("region", { name: "Подбор места встречи" });
    expect(within(step).getByRole("button", { name: "Найти места рядом" })).toBeVisible();
    expect(screen.queryByRole("list", { name: "Найденные места" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    await waitFor(() => expect(bookingRequestCount).toBe(2));
    const bookingRequests = fetchMock.mock.calls
      .map(([input]) => input)
      .filter((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock[];
    const secondBody = JSON.parse(String(bookingRequests[1].body)) as Record<string, unknown>;
    expect(secondBody).not.toHaveProperty("place");
  });

  it("submits no place and omits the place block when booking without a selected place", async () => {
    const createdBooking = {
      bookingId: "booking-no-place",
      meetingTypeSnapshot: {
        id: "intro",
        title: "Знакомство",
        description: "Короткий разговор",
        duration: 20,
      },
      guestProfileId: "guest-profile",
      startAt: "2026-12-14T09:05:00+05:30",
      endAt: "2026-12-14T09:25:00+05:30",
    };
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/bookings")) {
        return Promise.resolve(jsonResponse(createdBooking, 201));
      }
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    await selectFirstSlot();
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));

    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingRequest = fetchMock.mock.calls
      .map(([input]) => input)
      .find((input) => requestUrl(input).includes("/bookings")) as ApiRequestMock;
    const body = JSON.parse(String(bookingRequest.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("place");

    const confirmation = screen.getByRole("region", { name: "Встреча подтверждена" });
    expect(within(confirmation).queryByText("Место встречи")).not.toBeInTheDocument();
  });
});
