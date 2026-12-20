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
    id: "inactive",
    title: "Неактивная встреча",
    duration: 30,
    isActive: false,
  },
];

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
  Reflect.deleteProperty(navigator, "geolocation");
});

function stubGeolocation({ denied = false }: { denied?: boolean } = {}) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: vi.fn<Geolocation["getCurrentPosition"]>((success, failure) => {
        if (denied) {
          failure?.({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
          return;
        }
        success({
          coords: { latitude: 55.7558, longitude: 37.6173 } as GeolocationCoordinates,
          timestamp: 1,
        } as GeolocationPosition);
      }),
    },
  });
}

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

  it("finds nearby places after slot selection, shows the area, and saves the chosen place", async () => {
    const requestBodies: string[] = [];
    vi.stubGlobal(
      "Request",
      class {
        readonly url: string;
        readonly body: string;

        constructor(input: RequestInfo | URL, init?: RequestInit) {
          this.url = String(input);
          this.body = typeof init?.body === "string" ? init.body : "";
          if (this.body) {
            requestBodies.push(this.body);
          }
        }
      },
    );
    stubGeolocation();
    const places = Array.from({ length: 11 }, (_, index) => ({
      id: `place-${index}`,
      name: `Место ${index}`,
      address: `ул. Тверская, ${index + 1}`,
      latitude: 55.756 + index * 0.0001,
      longitude: 37.6173,
      type: index % 2 === 0 ? "cafe" : "park",
      source: "mapbox",
    }));
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/meeting-places")) {
        return Promise.resolve(jsonResponse({ area: "Москва", places }));
      }
      if (url.includes("/bookings")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              bookingId: "booking-place",
              meetingTypeSnapshot: {
                id: "intro",
                title: "Знакомство",
                duration: 20,
              },
              guestProfileId: "guest-profile",
              startAt: "2026-12-14T09:05:00+05:30",
              endAt: "2026-12-14T09:25:00+05:30",
              meetingPlace: places[0],
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState({}, "", "/booking");
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    expect(screen.queryByText("Место встречи")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));

    expect(
      await screen.findByText("Вот какие места могут подойти для видеовстречи в Москва"),
    ).toBeVisible();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.objectContaining({
          url: expect.stringContaining(
            "/api/v1/guest/meeting-places?latitude=55.7558&longitude=37.6173",
          ),
        }),
      ),
    );
    const foundList = screen.getByRole("list", { name: "Найденные места" });
    expect(within(foundList).getAllByRole("button")).toHaveLength(10);
    expect(within(foundList).queryByText("Место 10")).not.toBeInTheDocument();

    const firstPlace = within(foundList).getByRole("button", { name: /Место 0/ });
    fireEvent.click(firstPlace);
    expect(firstPlace).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));

    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
    const bookingBody = requestBodies
      .map((body) => JSON.parse(body) as { meetingPlace?: unknown })
      .find((body) => body.meetingPlace);
    expect(bookingBody?.meetingPlace).toEqual(places[0]);
    expect(screen.getByText(/Место встречи: Кафе · Место 0, ул. Тверская, 1/)).toBeVisible();
  });

  it("keeps booking available when geolocation is denied", async () => {
    stubGeolocation({ denied: true });
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = requestUrl(input);
      if (url.includes("/meeting-types")) {
        return Promise.resolve(jsonResponse(meetingTypes));
      }
      if (url.includes("/bookings")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              bookingId: "booking-no-place",
              meetingTypeSnapshot: { id: "intro", title: "Знакомство", duration: 20 },
              guestProfileId: "guest-profile",
              startAt: "2026-12-14T09:05:00+05:30",
              endAt: "2026-12-14T09:25:00+05:30",
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        jsonResponse(availability([{ startAt: "2026-12-14T09:05:00+05:30" }])),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    openBookingPage();
    fireEvent.click(await screen.findByRole("button", { name: /Знакомство.*20 минут/ }));
    fireEvent.click(await screen.findByRole("button", { name: /понедельник, 14 декабря/i }));
    fireEvent.click(await screen.findByRole("button", { name: "09:05" }));

    expect(
      await screen.findByText(/Доступ к геолокации запрещён/, { selector: "p" }),
    ).toBeVisible();
    expect(
      fetchMock.mock.calls.some(([input]) => requestUrl(input).includes("/meeting-places")),
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить бронирование" }));
    expect(await screen.findByText("Встреча подтверждена")).toBeVisible();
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
});
