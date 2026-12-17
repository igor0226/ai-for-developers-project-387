import { expect, test, type Page } from "@playwright/test";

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
