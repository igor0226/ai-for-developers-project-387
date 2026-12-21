import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

const meetingTypes = [
  {
    id: "intro",
    title: "Знакомство",
    description: "Короткий разговор",
    duration: 20,
    isActive: true,
  },
  {
    id: "planning",
    title: "Планирование",
    duration: 45,
    isActive: true,
  },
  {
    id: "inactive",
    title: "Неактивная встреча",
    duration: 30,
    isActive: false,
  },
];

const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");

function installGeolocation(accuracy = 50, longitude = 37.62, latitude = 55.75) {
  const getCurrentPosition = vi.fn<(success: (position: GeolocationPosition) => void) => void>(
    (success) => {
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
    },
  );
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
  return getCurrentPosition;
}

function placesResponse(overrides: Record<string, unknown> = {}) {
  return {
    areaName: "Москва",
    places: [
      {
        id: "cafe-pushkin",
        name: "Кафе Пушкинъ",
        address: "Тверская ул., 26",
        longitude: 37.61,
        latitude: 55.76,
        type: "cafe",
        distanceMeters: 270,
      },
      {
        id: "park-gorky",
        name: "Парк Горького",
        longitude: 37.6,
        latitude: 55.73,
        type: "park",
        distanceMeters: 1250,
      },
      {
        id: "restaurant-1",
        name: "Ресторан «Огонёк»",
        address: "Пятницкая ул., 1",
        longitude: 37.63,
        latitude: 55.74,
        type: "restaurant",
        distanceMeters: 980,
      },
      {
        id: "beach-1",
        name: "Пляж «Серебряный бор»",
        address: "Серебряный бор",
        longitude: 37.65,
        latitude: 55.78,
        type: "beach",
        distanceMeters: 1990,
      },
    ],
    ...overrides,
  };
}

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

function jsonResponse(body: unknown, ok = true) {
  return new Response(JSON.stringify(body), {
    status: ok ? 200 : 500,
    headers: { "Content-Type": "application/json" },
  });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "object" && input !== null && "url" in input) {
    return String(input.url);
  }
  return String(input);
}

function openBookingPage() {
  vi.stubGlobal(
    "Request",
    class {
      readonly url: string;

      constructor(input: RequestInfo | URL) {
        this.url = String(input);
      }
    },
  );
  window.history.replaceState({}, "", "/booking");
  return render(<App />);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (originalGeolocation) {
    Object.defineProperty(navigator, "geolocation", originalGeolocation);
  } else {
    Reflect.deleteProperty(navigator, "geolocation");
  }
});

describe("guest calendar", () => {
  it("shows loading, active meeting types, and loads availability after type selection", async () => {
    let resolveTypes!: (response: Response) => void;
    let resolveAvailability!: (response: Response) => void;
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      if (requestUrl(input).includes("/meeting-types")) {
        return new Promise<Response>((resolve) => {
          resolveTypes = resolve;
        });
      }
      return new Promise<Response>((resolve) => {
        resolveAvailability = resolve;
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();

    expect(screen.getByText("Загружаем типы встреч…")).toBeVisible();
    await waitFor(() => expect(resolveTypes).toBeTypeOf("function"));
    resolveTypes(jsonResponse(meetingTypes));

    const meetingTypeButton = await screen.findByRole("button", {
      name: /Знакомство.*20 минут/,
    });
    expect(screen.queryByText("Неактивная встреча")).not.toBeInTheDocument();

    fireEvent.click(meetingTypeButton);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.objectContaining({
          url: expect.stringContaining("/api/v1/guest/availability?meetingTypeId=intro"),
        }),
      ),
    );
    expect(screen.getByText("Загружаем свободные слоты…")).toBeVisible();
    await waitFor(() => expect(resolveAvailability).toBeTypeOf("function"));
    resolveAvailability(jsonResponse(availability()));
    expect(await screen.findByText("Выберите дату")).toBeVisible();
  });

  it("shows the empty-slot state for a selected date", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        Promise.resolve(
          jsonResponse(
            requestUrl(input).includes("/meeting-types") ? meetingTypes : availability(),
          ),
        ),
      ),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));

    expect(await screen.findByText("На эту дату свободных слотов нет.")).toBeVisible();
  });

  it("lets a guest select a date and a free start without shifting the owner's calendar date", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        Promise.resolve(
          jsonResponse(
            requestUrl(input).includes("/meeting-types")
              ? meetingTypes
              : availability([{ startAt: "2026-12-14T09:05:00+05:30" }]),
          ),
        ),
      ),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));

    const dateButton = await screen.findByRole("button", {
      name: /понедельник, 14 декабря/i,
    });
    expect(dateButton).toHaveTextContent("14");
    const calendar = screen.getByRole("region", { name: "Даты и свободные слоты" });
    expect(
      within(calendar).getByRole("button", { name: /понедельник, 14 декабря/i }),
    ).toBeVisible();
    expect(
      within(calendar).getByRole("button", { name: /воскресенье, 27 декабря/i }),
    ).toBeVisible();
    fireEvent.click(dateButton);

    const slot = await screen.findByRole("button", { name: "09:05" });
    fireEvent.click(slot);
    expect(slot).toHaveAttribute("aria-pressed", "true");
    expect(
      within(calendar).getByRole("button", {
        name: /понедельник, 14 декабря/i,
      }),
    ).toHaveTextContent("понедельник, 14 декабря");
    expect(within(calendar).getByRole("button", { name: "09:05" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("groups a long slot list by hour and provides hour jump links", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        Promise.resolve(
          jsonResponse(
            requestUrl(input).includes("/meeting-types")
              ? meetingTypes
              : availability([
                  { startAt: "2026-12-14T09:05:00+05:30" },
                  { startAt: "2026-12-14T09:10:00+05:30" },
                  { startAt: "2026-12-14T10:00:00+05:30" },
                  { startAt: "2026-12-14T10:05:00+05:30" },
                ]),
          ),
        ),
      ),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));

    const hourNavigation = screen.getByRole("navigation", { name: "Переход к часу" });
    expect(within(hourNavigation).getByRole("link", { name: "09:00" })).toHaveAttribute(
      "href",
      "#slot-hour-09",
    );
    expect(within(hourNavigation).getByRole("link", { name: "10:00" })).toHaveAttribute(
      "href",
      "#slot-hour-10",
    );

    const morningHour = screen.getByRole("region", { name: "09:00" });
    const nextHour = screen.getByRole("region", { name: "10:00" });
    expect(within(morningHour).getByRole("button", { name: "09:05" })).toBeVisible();
    expect(within(morningHour).getByRole("button", { name: "09:10" })).toBeVisible();
    expect(within(nextHour).getByRole("button", { name: "10:00" })).toBeVisible();
    expect(within(nextHour).getByRole("button", { name: "10:05" })).toBeVisible();
  });

  it("confirms a booking with its snapshot and selected time", async () => {
    let resolveBooking!: (response: Response) => void;
    const createdBooking = {
      bookingId: "booking-123",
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
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        if (requestUrl(input).includes("/bookings")) {
          return new Promise<Response>((resolve) => {
            resolveBooking = resolve;
          });
        }
        return Promise.resolve(
          jsonResponse(
            requestUrl(input).includes("/meeting-types")
              ? meetingTypes
              : availability([{ startAt: "2026-12-14T09:05:00+05:30" }]),
          ),
        );
      }),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));
    fireEvent.click(await screen.findByRole("button", { name: "Подтвердить бронирование" }));

    expect(await screen.findByRole("button", { name: "Создаём бронирование…" })).toBeDisabled();
    resolveBooking(
      new Response(JSON.stringify(createdBooking), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    expect(screen.getByText("БРОНИРОВАНИЕ СОЗДАНО")).toBeVisible();
    expect(
      within(screen.getByRole("region", { name: "Встреча подтверждена" })).getByText("Знакомство"),
    ).toBeVisible();
    expect(screen.getByText(/понедельник, 14 декабря, 09:05–09:25/)).toBeVisible();
    expect(screen.getByText("Номер бронирования: booking-123")).toBeVisible();
    expect(screen.queryByLabelText(/имя|email/i)).not.toBeInTheDocument();
  });

  it("explains a booking conflict and lets the guest refresh and reselect", async () => {
    let availabilityRequestCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.includes("/bookings")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                code: "SLOT_UNAVAILABLE",
                message: "The selected time is no longer available.",
              }),
              {
                status: 409,
                headers: { "Content-Type": "application/json" },
              },
            ),
          );
        }
        if (url.includes("/meeting-types")) {
          return Promise.resolve(jsonResponse(meetingTypes));
        }
        availabilityRequestCount += 1;
        return Promise.resolve(
          jsonResponse(
            availabilityRequestCount === 1
              ? availability([{ startAt: "2026-12-14T09:05:00+05:30" }])
              : availability(),
          ),
        );
      }),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));
    fireEvent.click(await screen.findByRole("button", { name: "Подтвердить бронирование" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Это время уже занято.");
    fireEvent.click(await screen.findByRole("button", { name: "Обновить свободные слоты" }));
    await waitFor(() => expect(availabilityRequestCount).toBe(2));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "09:05" })).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Выберите дату")).toBeVisible();
  });

  it("uses booking language when booking fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        Promise.resolve(
          requestUrl(input).includes("/meeting-types")
            ? jsonResponse(meetingTypes)
            : requestUrl(input).includes("/bookings")
              ? jsonResponse({ message: "temporarily unavailable" }, false)
              : jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
        ),
      ),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));
    fireEvent.click(await screen.findByRole("button", { name: "Подтвердить бронирование" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось создать бронирование. Попробуйте ещё раз.",
    );
  });

  it("shows a clear error when the guest meeting types cannot be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(jsonResponse({ message: "network unavailable" }, false))),
    );
    openBookingPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось загрузить типы встреч.");
  });

  it("shows a clear error when availability cannot be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        Promise.resolve(
          requestUrl(input).includes("/meeting-types")
            ? jsonResponse(meetingTypes)
            : jsonResponse({ message: "temporarily unavailable" }, false),
        ),
      ),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось загрузить свободные слоты.",
    );
  });

  it("shows the optional place step for any active type after a slot and requests geolocation only on click", async () => {
    const getCurrentPosition = installGeolocation();
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/guest/places")) {
        return Promise.resolve(jsonResponse(placesResponse()));
      }
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();

    fireEvent.click(await screen.findByRole("button", { name: /Планирование.*45 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    expect(screen.queryByRole("button", { name: "Найти места рядом" })).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        "Координаты используются только для поиска мест рядом через Mapbox и не сохраняются в бронировании",
      ),
    ).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));

    expect(await screen.findByRole("button", { name: "Найти места рядом" })).toBeVisible();
    expect(
      screen.getByText(
        "Координаты используются только для поиска мест рядом через Mapbox и не сохраняются в бронировании",
      ),
    ).toBeVisible();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(
      fetchMock.mock.calls.some(([input]) => requestUrl(input).includes("/guest/places")),
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Найти места рядом" }));

    await waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole("heading", {
        name: "Вот какие места могут подойти для видеовстречи в Москва",
      }),
    ).toBeVisible();
    const placesCalls = fetchMock.mock.calls.filter(([input]) =>
      requestUrl(input).includes("/guest/places"),
    );
    expect(placesCalls).toHaveLength(1);
    const placesUrl = new URL(requestUrl(placesCalls[0][0]), "http://localhost");
    expect(placesUrl.pathname).toBe("/api/v1/guest/places");
    expect(placesUrl.searchParams.get("longitude")).toBe("37.62");
    expect(placesUrl.searchParams.get("latitude")).toBe("55.75");
  });

  it("shows the approximate-location warning, area heading, list labels, addresses, and distances", async () => {
    installGeolocation(1500, 37.62, 55.75);
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.includes("/meeting-types")) {
          return Promise.resolve(jsonResponse(meetingTypes));
        }
        if (url.includes("/guest/places")) {
          return Promise.resolve(jsonResponse(placesResponse()));
        }
        return Promise.resolve(
          jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
        );
      }),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));
    fireEvent.click(await screen.findByRole("button", { name: "Найти места рядом" }));

    expect(
      await screen.findByText("Местоположение определено приблизительно (≈ 1,5 км)"),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", {
        name: "Вот какие места могут подойти для видеовстречи в Москва",
      }),
    ).toBeVisible();
    const placesList = screen.getByRole("list", { name: "Найденные места" });
    expect(within(placesList).getAllByRole("listitem")).toHaveLength(4);
    expect(within(placesList).getByText("Кафе Пушкинъ")).toBeVisible();
    expect(within(placesList).getByText("Кафе")).toBeVisible();
    expect(within(placesList).getByText("Парк")).toBeVisible();
    expect(within(placesList).getByText("Ресторан")).toBeVisible();
    expect(within(placesList).getByText("Пляж")).toBeVisible();
    expect(within(placesList).getByText("Тверская ул., 26")).toBeVisible();
    expect(within(placesList).getByText("270 м")).toBeVisible();
    expect(within(placesList).getByText("1,3 км")).toBeVisible();
    expect(within(placesList).getByText("980 м")).toBeVisible();
    expect(within(placesList).getByText("2 км")).toBeVisible();
  });

  it("uses a neutral heading and no accuracy warning when areaName is absent and location is accurate", async () => {
    installGeolocation(50, 37.62, 55.75);
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.includes("/meeting-types")) {
          return Promise.resolve(jsonResponse(meetingTypes));
        }
        if (url.includes("/guest/places")) {
          return Promise.resolve(
            jsonResponse(
              placesResponse({
                areaName: undefined,
                places: [
                  {
                    id: "park-1",
                    name: "Летний парк",
                    longitude: 37.6,
                    latitude: 55.7,
                    type: "park",
                    distanceMeters: 500,
                  },
                ],
              }),
            ),
          );
        }
        return Promise.resolve(
          jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
        );
      }),
    );
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));
    fireEvent.click(await screen.findByRole("button", { name: "Найти места рядом" }));

    expect(
      await screen.findByRole("heading", {
        name: "Вот какие места могут подойти для видеовстречи",
      }),
    ).toBeVisible();
    expect(screen.queryByText(/приблизительно/i)).not.toBeInTheDocument();
    const placesList = screen.getByRole("list", { name: "Найденные места" });
    expect(within(placesList).getByText("Летний парк")).toBeVisible();
    expect(within(placesList).getByText("Парк")).toBeVisible();
    expect(within(placesList).getByText("500 м")).toBeVisible();
  });
});
