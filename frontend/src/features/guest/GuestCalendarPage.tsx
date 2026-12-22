import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import type { AvailabilityWindow, Booking, MeetingType, PlaceSnapshot } from "@/generated/api";
import {
  createGuestBookingRequest,
  fetchGuestAvailability,
  fetchGuestMeetingTypes,
  SlotUnavailableError,
} from "./guestApi";
import { SharedCalendar, type CalendarDate } from "../calendar/SharedCalendar";
import { GuestPlaceStep } from "./GuestPlaceStep";
import { PlaceSummary } from "../places/PlaceSummary";

type LoadState = "loading" | "ready" | "error";

function formatOwnerDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(utcDate);
}

function formatOwnerTime(startAt: string): string {
  return startAt.slice(11, 16);
}

export function GuestCalendarPage() {
  const [meetingTypes, setMeetingTypes] = useState<MeetingType[]>([]);
  const [typesState, setTypesState] = useState<LoadState>("loading");
  const [typesError, setTypesError] = useState(false);
  const [selectedType, setSelectedType] = useState<MeetingType | null>(null);
  const [availability, setAvailability] = useState<AvailabilityWindow | null>(null);
  const [availabilityState, setAvailabilityState] = useState<LoadState>("ready");
  const [availabilityError, setAvailabilityError] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedStart, setSelectedStart] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<PlaceSnapshot | null>(null);
  const [placeStepSkipped, setPlaceStepSkipped] = useState(false);
  const [placeDraftVersion, setPlaceDraftVersion] = useState(0);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [bookingState, setBookingState] = useState<"idle" | "submitting" | "conflict" | "error">(
    "idle",
  );
  const [refreshingAvailability, setRefreshingAvailability] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    let isCurrentRequest = true;
    fetchGuestMeetingTypes()
      .then((types) => {
        if (isCurrentRequest) {
          setMeetingTypes(types.filter((type) => type.isActive));
          setTypesState("ready");
        }
      })
      .catch(() => {
        if (isCurrentRequest) {
          setTypesError(true);
          setTypesState("error");
        }
      });

    return () => {
      isCurrentRequest = false;
      requestId.current += 1;
    };
  }, []);

  async function chooseMeetingType(meetingType: MeetingType) {
    const request = ++requestId.current;
    setSelectedType(meetingType);
    setSelectedDate(null);
    setSelectedStart(null);
    resetPlaceDraft();
    setBooking(null);
    setBookingState("idle");
    setAvailability(null);
    setAvailabilityError(false);
    setAvailabilityState("loading");

    try {
      const window = await fetchGuestAvailability(meetingType.id);
      if (request === requestId.current) {
        setAvailability(window);
        setAvailabilityState("ready");
      }
    } catch {
      if (request === requestId.current) {
        setAvailabilityError(true);
        setAvailabilityState("error");
      }
    }
  }

  function resetPlaceDraft() {
    setSelectedPlace(null);
    setPlaceDraftVersion((version) => version + 1);
  }

  function skipPlaceStep() {
    resetPlaceDraft();
    setPlaceStepSkipped(true);
  }

  async function submitBooking() {
    if (!selectedType || !selectedStart) {
      return;
    }

    setBookingState("submitting");
    try {
      const createdBooking = await createGuestBookingRequest({
        meetingTypeId: selectedType.id,
        startAt: selectedStart,
        ...(selectedPlace ? { place: selectedPlace } : {}),
      });
      setBooking(createdBooking);
      setBookingState("idle");
      resetPlaceDraft();
      setPlaceStepSkipped(false);
    } catch (error) {
      if (error instanceof SlotUnavailableError) {
        setSelectedStart(null);
        resetPlaceDraft();
        setBookingState("conflict");
      } else {
        setBookingState("error");
      }
    }
  }

  async function refreshAvailability() {
    if (!selectedType) {
      return;
    }
    setRefreshingAvailability(true);
    setBookingState("idle");
    setSelectedDate(null);
    setSelectedStart(null);
    resetPlaceDraft();
    try {
      const window = await fetchGuestAvailability(selectedType.id);
      setAvailability(window);
      setAvailabilityError(false);
      setAvailabilityState("ready");
    } catch {
      setAvailabilityError(true);
      setAvailabilityState("error");
    } finally {
      setRefreshingAvailability(false);
    }
  }

  const selectedDay = availability?.days.find((day) => day.date === selectedDate);
  const calendarDates: CalendarDate[] =
    availability?.days.map((day) => ({
      date: day.date,
      entries: day.slots.map((slot) => ({
        id: slot.startAt,
        label: formatOwnerTime(slot.startAt),
        startTime: formatOwnerTime(slot.startAt),
      })),
    })) ?? [];

  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5 sm:px-8 sm:py-6">
        <a className="inline-flex items-center gap-3" href="/">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <CalendarDays aria-hidden="true" className="size-5" />
          </span>
          <span className="text-sm font-semibold tracking-tight sm:text-base">
            Календарь звонков
          </span>
        </a>
        <a className="text-sm font-semibold text-primary hover:underline" href="/">
          На главную
        </a>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-16 pt-6 sm:px-8">
        <div className="mb-8 max-w-2xl">
          <p className="text-xs font-semibold tracking-[0.16em] text-primary">ГОСТЕВОЙ КАЛЕНДАРЬ</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Страница записи
          </h1>
          <p className="mt-3 leading-7 text-muted-foreground">
            Выберите тип встречи, дату и свободный слот в календаре владельца.
          </p>
        </div>

        <section
          aria-labelledby="guest-meeting-types-heading"
          className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-7"
        >
          <h2 className="text-xl font-semibold tracking-tight" id="guest-meeting-types-heading">
            Выберите тип встречи
          </h2>
          {typesState === "loading" ? (
            <output aria-live="polite" className="mt-5 block rounded-xl bg-slate-50 p-4 text-sm">
              Загружаем типы встреч…
            </output>
          ) : typesError ? (
            <p
              className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
              role="alert"
            >
              Не удалось загрузить типы встреч. Попробуйте обновить страницу.
            </p>
          ) : meetingTypes.length === 0 ? (
            <p className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-muted-foreground">
              Сейчас нет активных типов встреч.
            </p>
          ) : (
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {meetingTypes.map((meetingType) => (
                <li key={meetingType.id}>
                  <button
                    aria-pressed={selectedType?.id === meetingType.id}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      selectedType?.id === meetingType.id
                        ? "border-primary bg-blue-50 ring-2 ring-primary/15"
                        : "border-slate-200 hover:border-primary/50 hover:bg-slate-50"
                    }`}
                    onClick={() => void chooseMeetingType(meetingType)}
                    type="button"
                  >
                    <span className="block font-semibold">{meetingType.title}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      {meetingType.duration} минут
                    </span>
                    {meetingType.description && (
                      <span className="mt-2 block text-sm leading-6 text-muted-foreground">
                        {meetingType.description}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {selectedType && (
          <section
            aria-labelledby="guest-availability-heading"
            className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-7"
          >
            <h2 className="text-xl font-semibold tracking-tight" id="guest-availability-heading">
              Свободные слоты · {selectedType.title}
            </h2>
            {availabilityState === "loading" ? (
              <output aria-live="polite" className="mt-5 block rounded-xl bg-slate-50 p-4 text-sm">
                Загружаем свободные слоты…
              </output>
            ) : availabilityError ? (
              <p
                className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
                role="alert"
              >
                Не удалось загрузить свободные слоты. Попробуйте выбрать тип встречи ещё раз.
              </p>
            ) : availability ? (
              <>
                <h3 className="mt-5 text-base font-semibold" id="guest-dates-heading">
                  Выберите дату
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Даты и время указаны по часовому поясу владельца календаря.
                </p>
                <SharedCalendar
                  dates={calendarDates}
                  mode="guest"
                  onDateSelect={(date) => {
                    setSelectedDate(date);
                    setSelectedStart(null);
                    resetPlaceDraft();
                  }}
                  onEntrySelect={(entry) => {
                    if (entry.id === selectedStart) {
                      return;
                    }
                    setSelectedStart(entry.id);
                    resetPlaceDraft();
                  }}
                  selectedDate={selectedDate}
                  selectedEntryId={selectedStart}
                />

                {selectedDay && (
                  <div className="mt-4">
                    {selectedDay.slots.length === 0 ? (
                      <p className="rounded-xl bg-slate-50 p-4 text-sm text-muted-foreground">
                        На эту дату свободных слотов нет.
                      </p>
                    ) : null}
                    {selectedStart && (
                      <>
                        <p className="text-sm text-muted-foreground">
                          Вы выбрали {formatOwnerTime(selectedStart)}.
                        </p>
                        {!placeStepSkipped ? (
                          <GuestPlaceStep
                            key={`${selectedStart}:${placeDraftVersion}`}
                            onSelectedPlaceChange={setSelectedPlace}
                            onSkip={skipPlaceStep}
                            selectedPlace={selectedPlace}
                          />
                        ) : null}
                        <div className="mt-4 flex flex-wrap items-center gap-3">
                          <button
                            className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60"
                            disabled={bookingState === "submitting"}
                            onClick={() => void submitBooking()}
                            type="button"
                          >
                            {bookingState === "submitting"
                              ? "Создаём бронирование…"
                              : "Подтвердить бронирование"}
                          </button>
                        </div>
                      </>
                    )}
                    {bookingState === "conflict" && (
                      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                        <p className="text-sm text-amber-900" role="alert">
                          Это время уже занято. Обновите свободные слоты и выберите другое время.
                        </p>
                        <button
                          className="mt-3 min-h-10 rounded-lg border border-amber-400 bg-white px-4 text-sm font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                          disabled={refreshingAvailability}
                          onClick={() => void refreshAvailability()}
                          type="button"
                        >
                          {refreshingAvailability ? "Обновляем…" : "Обновить свободные слоты"}
                        </button>
                      </div>
                    )}
                    {bookingState === "error" && (
                      <p className="mt-4 text-sm text-red-800" role="alert">
                        Не удалось создать бронирование. Попробуйте ещё раз.
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </section>
        )}
        {booking && (
          <section
            aria-live="polite"
            aria-labelledby="booking-confirmation-heading"
            className="mt-6 rounded-3xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm sm:p-7"
          >
            <p className="text-xs font-semibold tracking-[0.16em] text-emerald-800">
              БРОНИРОВАНИЕ СОЗДАНО
            </p>
            <h2
              className="mt-2 text-xl font-semibold tracking-tight text-emerald-950"
              id="booking-confirmation-heading"
            >
              Встреча подтверждена
            </h2>
            <p className="mt-3 font-medium text-emerald-950">{booking.meetingTypeSnapshot.title}</p>
            <p className="mt-1 text-sm text-emerald-900">
              {formatOwnerDate(booking.startAt.slice(0, 10))}, {formatOwnerTime(booking.startAt)}–
              {formatOwnerTime(booking.endAt)}
            </p>
            {booking.place ? <PlaceSummary place={booking.place} /> : null}
            <p className="mt-3 text-xs text-emerald-800">Номер бронирования: {booking.bookingId}</p>
          </section>
        )}
      </main>
    </div>
  );
}
