import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

const bookings = [
  {
    bookingId: "booking-west",
    meetingTypeSnapshot: {
      id: "planning",
      title: "Планирование",
      duration: 20,
    },
    guestProfileId: "guest-profile",
    startAt: "2026-12-14T00:05:00+14:00",
    endAt: "2026-12-14T00:25:00+14:00",
    meetingPlace: {
      id: "place-1",
      name: "Кафе у парка",
      address: "ул. Тверская, 1",
      latitude: 55.7558,
      longitude: 37.6173,
      type: "cafe",
      source: "mapbox",
    },
  },
  {
    bookingId: "booking-east",
    meetingTypeSnapshot: {
      id: "consultation",
      title: "Консультация",
      duration: 30,
    },
    guestProfileId: "guest-profile",
    startAt: "2026-12-15T11:40:00-03:00",
    endAt: "2026-12-15T12:10:00-03:00",
  },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function openOwnerBookingsPage() {
  vi.stubGlobal(
    "Request",
    class {
      readonly url: string;

      constructor(input: RequestInfo | URL) {
        this.url = String(input);
      }
    },
  );
  window.history.replaceState({}, "", "/owner/bookings");
  return render(<App />);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("owner upcoming bookings", () => {
  it("shows loading while the bookings request is pending", async () => {
    let resolveBookings!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveBookings = resolve;
          }),
      ),
    );
    openOwnerBookingsPage();

    expect(screen.getByText("Загружаем встречи…")).toBeVisible();
    await waitFor(() => expect(resolveBookings).toBeTypeOf("function"));
    resolveBookings(jsonResponse([]));
    expect(await screen.findByText("Предстоящих встреч нет.")).toBeVisible();
  });

  it("shows future bookings with the owner's local date, time, and meeting type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(jsonResponse(bookings))),
    );
    openOwnerBookingsPage();

    expect(await screen.findByRole("heading", { name: "Предстоящие встречи" })).toBeVisible();
    const appointments = screen.getByRole("region", { name: "Предстоящие встречи" });
    expect(within(appointments).getByText("14 декабря 2026 г.")).toBeVisible();
    expect(within(appointments).getByText("00:05–00:25")).toBeVisible();
    expect(within(appointments).getByText("Планирование")).toBeVisible();
    expect(within(appointments).getByText("15 декабря 2026 г.")).toBeVisible();
    expect(within(appointments).getByText("11:40–12:10")).toBeVisible();
    expect(within(appointments).getByText("Консультация")).toBeVisible();
    expect(
      within(appointments).getByText("Место встречи: Кафе у парка, ул. Тверская, 1"),
    ).toBeVisible();
    expect(within(appointments).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("guest-profile")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /отменить|перенести/i })).not.toBeInTheDocument();
  });

  it("shows a clear empty state when there are no upcoming bookings", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(jsonResponse([]))),
    );
    openOwnerBookingsPage();

    expect(await screen.findByText("Предстоящих встреч нет.")).toBeVisible();
  });

  it("shows a load error and allows retrying", async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ message: "Unavailable" }, 500))
      .mockResolvedValueOnce(jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);
    openOwnerBookingsPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось загрузить встречи. Попробуйте ещё раз.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Повторить загрузку" }));

    await waitFor(() => expect(screen.getByText("Предстоящих встреч нет.")).toBeVisible());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
