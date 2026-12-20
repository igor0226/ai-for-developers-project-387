import { useEffect, useState } from "react";
import type { Booking } from "@/generated/api/types.gen";
import { fetchUpcomingOwnerBookings } from "./ownerBookingsApi";
import { SharedCalendar, type CalendarDate } from "../calendar/SharedCalendar";

type LoadState = "loading" | "ready" | "error";

function formatOwnerTime(timestamp: string): string {
  return timestamp.slice(11, 16);
}

export function OwnerBookingsPage() {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [reloadCount, setReloadCount] = useState(0);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const calendarDates: CalendarDate[] = [];

  for (const booking of bookings) {
    const date = booking.startAt.slice(0, 10);
    let calendarDate = calendarDates.find((item) => item.date === date);
    if (!calendarDate) {
      calendarDate = { date, entries: [] };
      calendarDates.push(calendarDate);
    }
    calendarDate.entries.push({
      id: booking.bookingId,
      label: booking.meetingTypeSnapshot.title,
      startTime: formatOwnerTime(booking.startAt),
      endTime: formatOwnerTime(booking.endAt),
      placeName: booking.meetingPlace?.name,
      placeAddress: booking.meetingPlace?.address,
    });
  }

  useEffect(() => {
    let isCurrentRequest = true;
    fetchUpcomingOwnerBookings()
      .then((upcomingBookings) => {
        if (!isCurrentRequest) {
          return;
        }
        setBookings(upcomingBookings);
        setLoadState("ready");
      })
      .catch(() => {
        if (isCurrentRequest) {
          setLoadState("error");
        }
      });

    return () => {
      isCurrentRequest = false;
    };
  }, [reloadCount]);

  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5 sm:px-8 sm:py-6">
        <a
          aria-label="Календарь звонков — главная"
          className="text-sm font-semibold tracking-tight sm:text-base"
          href="/"
        >
          Календарь звонков
        </a>
        <a className="text-sm font-semibold text-primary hover:underline" href="/owner">
          Настройки владельца
        </a>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-16 pt-6 sm:px-8 sm:pt-10">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-[0.16em] text-primary">ПАНЕЛЬ ВЛАДЕЛЬЦА</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Предстоящие встречи
          </h1>
          <p className="mt-4 leading-7 text-muted-foreground">
            Все предстоящие бронирования. Дата и время указаны по фиксированному смещению UTC
            владельца.
          </p>
        </div>

        {loadState === "loading" ? (
          <p aria-live="polite" className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
            Загружаем встречи…
          </p>
        ) : null}

        {loadState === "error" ? (
          <section
            aria-labelledby="bookings-load-error"
            className="mt-10 rounded-2xl border border-rose-200 bg-rose-50 p-6"
            role="alert"
          >
            <h2 className="font-semibold text-rose-900" id="bookings-load-error">
              Не удалось загрузить встречи. Попробуйте ещё раз.
            </h2>
            <button
              className="mt-4 rounded-full bg-rose-900 px-4 py-2 text-sm font-semibold text-white"
              onClick={() => {
                setLoadState("loading");
                setReloadCount((count) => count + 1);
              }}
              type="button"
            >
              Повторить загрузку
            </button>
          </section>
        ) : null}

        {loadState === "ready" && bookings.length === 0 ? (
          <p
            aria-live="polite"
            className="mt-10 rounded-2xl border border-slate-200 bg-white p-6 text-muted-foreground"
          >
            Предстоящих встреч нет.
          </p>
        ) : null}

        {loadState === "ready" && bookings.length > 0 ? (
          <SharedCalendar dates={calendarDates} mode="owner" />
        ) : null}
      </main>
    </div>
  );
}
