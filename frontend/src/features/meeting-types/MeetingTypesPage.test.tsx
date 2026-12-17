import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestMock } from "@/test/apiRequestMock";
import App from "../../App";

type MeetingType = {
  id: string;
  title: string;
  description?: string;
  duration: number;
  isActive: boolean;
};

const meetingTypes: MeetingType[] = [];

function response(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

function requestDetails(input: RequestInfo | URL, init?: RequestInit) {
  const request = input as ApiRequestMock;
  return {
    url: request.url ?? String(input),
    method: init?.method ?? request.method ?? "GET",
    body: init?.body ?? request.body,
  };
}

beforeEach(() => {
  meetingTypes.splice(0, meetingTypes.length);
  window.history.replaceState({}, "", "/owner/meeting-types");
  vi.stubGlobal("Request", ApiRequestMock);
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const { url, method, body } = requestDetails(input, init);

      if (url === "/api/v1/owner/meeting-types" && method === "GET") {
        return response([...meetingTypes]);
      }

      if (url === "/api/v1/owner/meeting-types" && method === "POST") {
        const created = {
          ...JSON.parse(String(body)),
          isActive: true,
        } as MeetingType;
        meetingTypes.push(created);
        return response(created, 201);
      }

      const match = url.match(/^\/api\/v1\/owner\/meeting-types\/(.+)$/);
      if (match && method === "PATCH") {
        const current = meetingTypes.find((type) => type.id === match[1]);
        if (!current) return response({ code: "RESOURCE_NOT_FOUND", message: "Not found" }, 404);
        Object.assign(current, JSON.parse(String(body)));
        return response({ ...current });
      }

      return response({ code: "RESOURCE_NOT_FOUND", message: "Not found" }, 404);
    }),
  );
});

describe("owner meeting type management", () => {
  it("shows the empty state and lets the owner create, edit, disable, and re-enable a type", async () => {
    render(<App />);

    expect(screen.getByRole("status")).toHaveTextContent("Загружаем типы встреч");
    expect(await screen.findByText(/Пока нет типов встреч/)).toBeVisible();

    fireEvent.change(screen.getByLabelText(/^ID типа встречи/), {
      target: { value: "intro-call" },
    });
    fireEvent.change(screen.getByLabelText("Название"), {
      target: { value: "Вводный звонок" },
    });
    fireEvent.change(screen.getByLabelText(/^Описание/), {
      target: { value: "Знакомство" },
    });
    fireEvent.change(screen.getByLabelText("Длительность (минуты)"), {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Создать тип встречи" }));

    expect(await screen.findByRole("heading", { name: "Вводный звонок" })).toBeVisible();
    expect(screen.getByRole("listitem")).toHaveTextContent("30 минут");
    expect(screen.getByText("Активен")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Изменить Вводный звонок" }));
    fireEvent.change(screen.getByLabelText("Название"), {
      target: { value: "Первый звонок" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    expect(await screen.findByRole("heading", { name: "Первый звонок" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Отключить Первый звонок" }));
    expect(await screen.findByText("Неактивен")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Включить Первый звонок" }));
    expect(await screen.findByText("Активен")).toBeVisible();

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        expect.objectContaining({
          url: "/api/v1/owner/meeting-types/intro-call",
          method: "PATCH",
        }),
      );
    });
  });

  it("shows a helpful error when the owner list cannot be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => response({ code: "SERVER_ERROR", message: "Unavailable" }, 500)),
    );
    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось загрузить типы встреч");
  });
});
