import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { ApiRequestMock } from "./test/apiRequestMock";

const emptySchedule = { utcOffset: "+00:00", intervals: [] };

beforeEach(() => {
  window.history.replaceState({}, "", "/owner/availability");
  vi.stubGlobal("Request", ApiRequestMock);
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("owner availability page", () => {
  it("loads an empty schedule, lets the owner save weekly intervals, and confirms success", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify(emptySchedule), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockImplementationOnce(async (input) => {
        const request = input as ApiRequestMock;
        expect(request.method).toBe("PUT");
        expect(JSON.parse(String(request.body))).toEqual({
          utcOffset: "-04:30",
          intervals: [{ weekday: 2, start: "10:00", end: "12:30" }],
        });
        return new Response(
          JSON.stringify({
            utcOffset: "-04:30",
            intervals: [{ weekday: 2, start: "10:00", end: "12:30" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

    render(<App />);

    expect(screen.getByText("Загружаем расписание…")).toBeInTheDocument();
    expect(await screen.findByText("Расписание пока пустое")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Недельная доступность" })).toBeVisible();

    fireEvent.change(screen.getByLabelText("Фиксированное смещение UTC"), {
      target: { value: "-04:30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Добавить интервал" }));

    const interval = screen.getByRole("group", { name: "Интервал 1" });
    fireEvent.change(within(interval).getByLabelText("День недели"), {
      target: { value: "2" },
    });
    fireEvent.change(within(interval).getByLabelText("Начало"), {
      target: { value: "10:00" },
    });
    fireEvent.change(within(interval).getByLabelText("Окончание"), {
      target: { value: "12:30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить расписание" }));

    expect(await screen.findByText("Расписание сохранено.")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[0][0] as ApiRequestMock).url).toBe("/api/v1/owner/availability");
    expect((fetchMock.mock.calls[1][0] as ApiRequestMock).url).toBe("/api/v1/owner/availability");
  });

  it("shows a clear error if the schedule cannot be loaded", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("", { status: 503 }));

    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось загрузить расписание. Попробуйте обновить страницу.",
    );
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  });

  it("explains when saving the schedule fails", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify(emptySchedule), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(new Response("", { status: 400 }));

    render(<App />);

    await screen.findByText("Расписание пока пустое");
    fireEvent.click(screen.getByRole("button", { name: "Сохранить расписание" }));

    expect(await screen.findByText(/Не удалось сохранить расписание/)).toBeVisible();
  });
});
