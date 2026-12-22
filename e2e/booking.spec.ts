import { expect, test, type Page } from "@playwright/test";
import { installTestMapboxStub } from "./mapboxTestStub";
import { routeApiToBackend, startTestBackend, type TestBackend } from "./testBackend";

type AvailabilityWindow = {
  days: Array<{
    date: string;
    slots: Array<{ startAt: string }>;
  }>;
};

const ownerOffset = "+00:00";

function uniqueMeetingType() {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return {
    id: `e2e-${suffix}`,
    title: `E2E звонок ${suffix}`,
  };
}

async function createMeetingType(page: Page, meetingType: { id: string; title: string }) {
  await page.goto("/owner/meeting-types");
  await expect(page.getByRole("heading", { name: "Типы встреч", exact: true })).toBeVisible();
  await page.getByLabel("ID типа встречи").fill(meetingType.id);
  await page.getByLabel("Название", { exact: true }).fill(meetingType.title);
  await page.getByLabel(/^Описание/).fill("Сквозная проверка бронирования");
  await page.getByLabel("Длительность (минуты)").fill("30");
  await page.getByRole("button", { name: "Создать тип встречи", exact: true }).click();
  await expect(page.getByRole("heading", { name: meetingType.title, exact: true })).toBeVisible();
}

async function configureWeeklySchedule(page: Page) {
  await page.goto("/owner/availability");
  await expect(page.getByRole("heading", { name: "Недельная доступность" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить расписание" })).toBeVisible();

  const intervals = page.getByRole("group", { name: /Интервал \d+/ });
  while (await intervals.count()) {
    await intervals
      .first()
      .getByRole("button", { name: /Удалить интервал/ })
      .click();
  }

  await page.getByLabel("Фиксированное смещение UTC").fill(ownerOffset);
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    await page.getByRole("button", { name: "Добавить интервал" }).click();
    const interval = intervals.nth(weekday - 1);
    await interval.getByLabel("День недели").selectOption(String(weekday));
    await interval.getByLabel("Начало").fill("00:00");
    await interval.getByLabel("Окончание").fill("23:59");
  }

  await page.getByRole("button", { name: "Сохранить расписание" }).click();
  await expect(page.getByText("Расписание сохранено.")).toBeVisible();
}

async function selectFirstAvailableSlot(
  page: Page,
  meetingType: { id: string; title: string },
): Promise<{ date: string; startAt: string }> {
  await page.goto("/booking");
  await expect(page.getByRole("heading", { name: "Страница записи" })).toBeVisible();
  await expect(page.getByRole("button", { name: meetingType.title, exact: false })).toBeVisible();

  const availabilityResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/v1/guest/availability" &&
      url.searchParams.get("meetingTypeId") === meetingType.id &&
      response.ok()
    );
  });
  await page.getByRole("button", { name: meetingType.title, exact: false }).click();
  const availability = (await (await availabilityResponse).json()) as AvailabilityWindow;
  const dayIndex = availability.days.findIndex((day) => day.slots.length > 0);
  expect(dayIndex, "the owner schedule should provide a future free slot").toBeGreaterThanOrEqual(
    0,
  );

  const day = availability.days[dayIndex];
  const calendar = page.getByRole("region", { name: "Даты и свободные слоты" });
  const dateButton = calendar.getByRole("button").nth(dayIndex);
  await expect(dateButton).toContainText(/свободн/);
  await dateButton.click();
  await expect(dateButton).toHaveAttribute("aria-pressed", "true");

  const slot = day.slots[0];
  const timeLabel = slot.startAt.slice(11, 16);
  await page.getByRole("button", { name: timeLabel, exact: true }).click();
  await expect(page.getByText(`Вы выбрали ${timeLabel}.`)).toBeVisible();
  return { date: day.date, startAt: slot.startAt };
}

test.describe("booking through the real application and API", () => {
  test("owner configures the calendar, guest books, and owner sees the booking", async ({
    page,
  }) => {
    const meetingType = uniqueMeetingType();
    await createMeetingType(page, meetingType);
    await configureWeeklySchedule(page);

    const selectedSlot = await selectFirstAvailableSlot(page, meetingType);
    await expect(page.getByRole("region", { name: "Подбор места встречи" })).toBeVisible();
    await page.getByRole("button", { name: "Подтвердить бронирование" }).click();
    await expect(page.getByRole("heading", { name: "Встреча подтверждена" })).toBeVisible();
    await expect(page.getByText("БРОНИРОВАНИЕ СОЗДАНО")).toBeVisible();
    const confirmation = page.getByRole("region", { name: "Встреча подтверждена" });
    await expect(
      confirmation.getByText(selectedSlot.startAt.slice(11, 16), { exact: false }),
    ).toBeVisible();
    await expect(confirmation.getByText("Номер бронирования:")).toBeVisible();

    await page.goto("/owner/bookings");
    await expect(page.getByRole("heading", { name: "Предстоящие встречи" })).toBeVisible();
    const booking = page.getByRole("article").filter({
      has: page.getByRole("heading", { name: meetingType.title, exact: true }),
    });
    await expect(booking).toHaveCount(1);
    await expect(
      booking.getByRole("heading", { name: meetingType.title, exact: true }),
    ).toBeVisible();
    await expect(
      booking.getByText(selectedSlot.startAt.slice(11, 16), { exact: false }),
    ).toBeVisible();
    await expect(booking.getByText("Место встречи")).toHaveCount(0);
  });

  test("the guest can skip the optional place step and book without a place", async ({
    page,
  }) => {
    const meetingType = uniqueMeetingType();
    await createMeetingType(page, meetingType);
    await configureWeeklySchedule(page);

    const selectedSlot = await selectFirstAvailableSlot(page, meetingType);
    const placeStep = page.getByRole("region", { name: "Подбор места встречи" });
    await expect(placeStep).toBeVisible();
    await expect(
      placeStep.getByText(
        "Координаты используются только для поиска мест рядом через Mapbox и не сохраняются в бронировании",
      ),
    ).toBeVisible();
    await placeStep.getByRole("button", { name: "Пропустить — выбрать без места" }).click();
    await expect(placeStep).toHaveCount(0);

    await page.getByRole("button", { name: "Подтвердить бронирование" }).click();
    await expect(page.getByRole("heading", { name: "Встреча подтверждена" })).toBeVisible();
    const confirmation = page.getByRole("region", { name: "Встреча подтверждена" });
    await expect(
      confirmation.getByText(selectedSlot.startAt.slice(11, 16), { exact: false }),
    ).toBeVisible();
    await expect(confirmation.getByText("Место встречи")).toHaveCount(0);

    await page.goto("/owner/bookings");
    await expect(page.getByRole("heading", { name: "Предстоящие встречи" })).toBeVisible();
    const booking = page.getByRole("article").filter({
      has: page.getByRole("heading", { name: meetingType.title, exact: true }),
    });
    await expect(booking).toHaveCount(1);
    await expect(
      booking.getByText(selectedSlot.startAt.slice(11, 16), { exact: false }),
    ).toBeVisible();
    await expect(booking.getByText("Место встречи")).toHaveCount(0);
  });

  test.describe("guest place selection with the test Mapbox stub", () => {
    test.use({
      geolocation: { latitude: 55.75, longitude: 37.6 },
      permissions: ["geolocation"],
    });

    test("guest searches using geolocation, selects a place, and the owner sees it", async ({
      page,
    }) => {
      test.setTimeout(60_000);
      const placesStub = await installTestMapboxStub(page, {
        origin: { longitude: 37.6, latitude: 55.75 },
        areaName: "Москва",
        places: [
          {
            id: "stub-cafe",
            name: "Тестовая кофейня",
            address: "ул. Тестовая, 1",
            longitude: 37.601,
            latitude: 55.751,
            type: "cafe",
            distanceMeters: 150,
          },
          {
            id: "stub-park",
            name: "Тестовый парк",
            longitude: 37.61,
            latitude: 55.76,
            type: "park",
            distanceMeters: 1400,
          },
        ],
      });
      let backend: TestBackend | null = null;
      let removeApiProxy: (() => Promise<void>) | null = null;
      try {
        backend = await startTestBackend(placesStub.baseUrl);
        removeApiProxy = await routeApiToBackend(page, backend.baseUrl);

        const meetingType = uniqueMeetingType();
        await createMeetingType(page, meetingType);
        await configureWeeklySchedule(page);

        const selectedSlot = await selectFirstAvailableSlot(page, meetingType);
        const placeStep = page.getByRole("region", { name: "Подбор места встречи" });
        const placesResponse = page.waitForResponse((response) => {
          const url = new URL(response.url());
          return url.pathname === "/api/v1/guest/places" && response.status() === 200;
        });
        await placeStep.getByRole("button", { name: "Найти места рядом" }).click();
        expect((await placesResponse).ok()).toBeTruthy();
        await expect(
          placeStep.getByRole("heading", {
            name: "Вот какие места могут подойти для видеовстречи в Москва",
          }),
        ).toBeVisible();

        const list = placeStep.getByRole("list", { name: "Найденные места" });
        const cafe = list.getByRole("button", { name: /Тестовая кофейня/ });
        const park = list.getByRole("button", { name: /Тестовый парк/ });
        await expect(cafe).toBeVisible();
        await expect(park).toBeVisible();
        await cafe.click();
        await expect(cafe).toHaveAttribute("aria-pressed", "true");
        await expect(park).toHaveAttribute("aria-pressed", "false");
        const mapRegion = placeStep.getByRole("region", { name: "Карта мест рядом" });
        await expect(mapRegion).toBeVisible();
        await expect(
          mapRegion.getByText(
            "Карта недоступна: не задан публичный токен Mapbox. Поиск мест и список работают.",
          ),
        ).toBeVisible();
        expect(placesStub.requests).toEqual([{ longitude: 37.6, latitude: 55.75 }]);

        await page.getByRole("button", { name: "Подтвердить бронирование" }).click();
        await expect(page.getByRole("heading", { name: "Встреча подтверждена" })).toBeVisible();
        const confirmation = page.getByRole("region", { name: "Встреча подтверждена" });
        await expect(confirmation.getByText("Тестовая кофейня")).toBeVisible();
        await expect(confirmation.getByText("Кафе")).toBeVisible();
        await expect(confirmation.getByText("ул. Тестовая, 1")).toBeVisible();
        await expect(
          confirmation.getByText(selectedSlot.startAt.slice(11, 16), { exact: false }),
        ).toBeVisible();

        await page.goto("/owner/bookings");
        await expect(page.getByRole("heading", { name: "Предстоящие встречи" })).toBeVisible();
        const booking = page.getByRole("article").filter({
          has: page.getByRole("heading", { name: meetingType.title, exact: true }),
        });
        await expect(booking).toHaveCount(1);
        await expect(booking.getByText("Тестовая кофейня")).toBeVisible();
        await expect(booking.getByText("Кафе")).toBeVisible();
        await expect(booking.getByText("ул. Тестовая, 1")).toBeVisible();
        await expect(booking.getByRole("button")).toHaveCount(0);
        await expect(booking.getByRole("application")).toHaveCount(0);
      } finally {
        await removeApiProxy?.();
        await backend?.stop();
        await placesStub.uninstall();
      }
    });

    test("shows the server-unavailable place message and books without a place", async ({
      page,
    }) => {
      const meetingType = uniqueMeetingType();
      await createMeetingType(page, meetingType);
      await configureWeeklySchedule(page);

      const selectedSlot = await selectFirstAvailableSlot(page, meetingType);
      const placeStep = page.getByRole("region", { name: "Подбор места встречи" });
      const placesResponsePromise = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === "/api/v1/guest/places";
      });
      await placeStep.getByRole("button", { name: "Найти места рядом" }).click();
      const placesResponse = await placesResponsePromise;
      expect(placesResponse.status()).toBe(503);
      expect(((await placesResponse.json()) as { code?: string }).code).toBe("PLACES_UNAVAILABLE");
      await expect(placeStep.getByRole("alert")).toHaveText(
        "Подбор мест недоступен: на сервере не настроен Mapbox.",
      );
      await expect(placeStep.getByRole("button", { name: "Повторить" })).toBeVisible();
      const continueButton = placeStep.getByRole("button", { name: "Продолжить без места" });
      await expect(continueButton).toBeVisible();

      await continueButton.click();
      await expect(placeStep).toHaveCount(0);

      await page.getByRole("button", { name: "Подтвердить бронирование" }).click();
      await expect(page.getByRole("heading", { name: "Встреча подтверждена" })).toBeVisible();
      const confirmation = page.getByRole("region", { name: "Встреча подтверждена" });
      await expect(
        confirmation.getByText(selectedSlot.startAt.slice(11, 16), { exact: false }),
      ).toBeVisible();
      await expect(confirmation.getByText("Место встречи")).toHaveCount(0);

      await page.goto("/owner/bookings");
      await expect(page.getByRole("heading", { name: "Предстоящие встречи" })).toBeVisible();
      const booking = page.getByRole("article").filter({
        has: page.getByRole("heading", { name: meetingType.title, exact: true }),
      });
      await expect(booking).toHaveCount(1);
      await expect(booking.getByText("Место встречи")).toHaveCount(0);
    });
  });

  test("a stale guest selection shows a conflict and creates no duplicate booking", async ({
    page,
  }) => {
    const meetingType = uniqueMeetingType();
    await createMeetingType(page, meetingType);
    await configureWeeklySchedule(page);

    const selectedSlot = await selectFirstAvailableSlot(page, meetingType);
    const competingBooking = await page.request.post("/api/v1/guest/bookings", {
      data: { meetingTypeId: meetingType.id, startAt: selectedSlot.startAt },
    });
    expect(competingBooking.status()).toBe(201);

    await page.getByRole("button", { name: "Подтвердить бронирование" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Это время уже занято. Обновите свободные слоты и выберите другое время.",
    );

    const ownerBookingsResponse = await page.request.get("/api/v1/owner/bookings");
    expect(ownerBookingsResponse.ok()).toBeTruthy();
    const ownerBookings = (await ownerBookingsResponse.json()) as Array<{
      meetingTypeSnapshot: { id: string };
      startAt: string;
    }>;
    const bookingsForOccupiedSlot = ownerBookings.filter(
      (booking) =>
        booking.meetingTypeSnapshot.id === meetingType.id &&
        booking.startAt === selectedSlot.startAt,
    );
    expect(bookingsForOccupiedSlot).toHaveLength(1);
  });
});
