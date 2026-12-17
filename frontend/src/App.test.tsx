import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

beforeEach(() => {
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App", () => {
  it("introduces the service and links to the booking page", () => {
    render(<App />);

    expect(
      screen.getByRole("heading", { name: /Меньше переписки.*Больше времени на разговор/s }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Удобное время — без долгих согласований" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Посмотреть страницу записи" })).toHaveAttribute(
      "href",
      "/booking",
    );
    expect(screen.getByRole("link", { name: "Для владельца" })).toHaveAttribute("href", "/owner");
  });

  it("opens the guest calendar on the booking page", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        }),
      ),
    );
    window.history.replaceState({}, "", "/booking");
    render(<App />);

    expect(screen.getByRole("heading", { name: "Страница записи" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Выберите тип встречи" })).toBeInTheDocument();
    expect(screen.getByText("Загружаем типы встреч…")).toBeVisible();
  });

  it("shows owner navigation to both management pages", () => {
    window.history.replaceState({}, "", "/owner");
    render(<App />);

    expect(screen.getByRole("heading", { name: "Настройки владельца" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Недельная доступность/ })).toHaveAttribute(
      "href",
      "/owner/availability",
    );
    expect(screen.getByRole("link", { name: /Типы встреч/ })).toHaveAttribute(
      "href",
      "/owner/meeting-types",
    );
    expect(screen.getByRole("link", { name: /Предстоящие встречи/ })).toHaveAttribute(
      "href",
      "/owner/bookings",
    );
  });

  it("opens meeting type management at its own route", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        }),
      ),
    );
    window.history.replaceState({}, "", "/owner/meeting-types");
    render(<App />);

    expect(screen.getByRole("heading", { name: "Типы встреч" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Настройки владельца" })).toHaveAttribute(
      "href",
      "/owner",
    );
  });
});
