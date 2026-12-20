import { Clock3 } from "lucide-react";

export type CalendarEntry = {
  id: string;
  label: string;
  startTime: string;
  endTime?: string;
  placeName?: string;
  placeAddress?: string;
};

export type CalendarDate = {
  date: string;
  entries: CalendarEntry[];
};

type CalendarData = {
  dates: CalendarDate[];
};

type GuestCalendarProps = CalendarData & {
  mode: "guest";
  selectedDate: string | null;
  selectedEntryId: string | null;
  onDateSelect: (date: string) => void;
  onEntrySelect: (entry: CalendarEntry) => void;
};

type OwnerCalendarProps = CalendarData & {
  mode: "owner";
};

type SharedCalendarProps = GuestCalendarProps | OwnerCalendarProps;

type HourGroup = {
  hour: string;
  entries: CalendarEntry[];
};

function formatCalendarDate(
  date: string,
  {
    includeYear = false,
    includeWeekday = false,
  }: { includeYear?: boolean; includeWeekday?: boolean } = {},
): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("ru-RU", {
    ...(includeWeekday ? { weekday: "long" } : {}),
    day: "numeric",
    month: "long",
    ...(includeYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function groupGuestEntriesByHour(entries: CalendarEntry[]): HourGroup[] {
  const sortedEntries = [...entries].sort((left, right) =>
    left.startTime.localeCompare(right.startTime),
  );
  const groups: HourGroup[] = [];

  for (const entry of sortedEntries) {
    const hour = entry.startTime.slice(0, 2);
    const currentGroup = groups[groups.length - 1];
    if (currentGroup?.hour === hour) {
      currentGroup.entries.push(entry);
    } else {
      groups.push({ hour, entries: [entry] });
    }
  }

  return groups;
}

function formatSlotCount(count: number): string {
  const lastTwoDigits = count % 100;
  const lastDigit = count % 10;

  if (lastTwoDigits >= 11 && lastTwoDigits <= 14) {
    return `${count} слотов`;
  }
  if (lastDigit === 1) {
    return `${count} слот`;
  }
  if (lastDigit >= 2 && lastDigit <= 4) {
    return `${count} слота`;
  }
  return `${count} слотов`;
}

function formatEntryCount(count: number): string {
  if (count === 0) {
    return "Нет свободных слотов";
  }
  return `${count} ${count === 1 ? "свободный слот" : "свободных слотов"}`;
}

function GuestCalendar({
  dates,
  selectedDate,
  selectedEntryId,
  onDateSelect,
  onEntrySelect,
}: GuestCalendarProps) {
  const selectedDay = dates.find((day) => day.date === selectedDate);
  const hourGroups = selectedDay ? groupGuestEntriesByHour(selectedDay.entries) : [];

  return (
    <section aria-label="Даты и свободные слоты" className="mt-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {dates.map((day) => (
          <button
            aria-pressed={selectedDate === day.date}
            className={`rounded-xl border p-3 text-left transition ${
              selectedDate === day.date
                ? "border-primary bg-blue-50 text-primary ring-2 ring-primary/15"
                : "border-slate-200 bg-white hover:border-primary/50 hover:bg-slate-50"
            }`}
            key={day.date}
            onClick={() => onDateSelect(day.date)}
            type="button"
          >
            <span className="block text-sm font-medium capitalize">
              {formatCalendarDate(day.date, { includeWeekday: true })}
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {formatEntryCount(day.entries.length)}
            </span>
          </button>
        ))}
      </div>

      {selectedDay ? (
        <div className="mt-6 border-t border-slate-100 pt-5">
          <h3 className="font-semibold capitalize">
            {formatCalendarDate(selectedDay.date, { includeWeekday: true })}
          </h3>
          {selectedDay.entries.length > 0 ? (
            <>
              {hourGroups.length > 1 ? (
                <nav aria-label="Переход к часу" className="mt-4 flex gap-2 overflow-x-auto pb-2">
                  {hourGroups.map(({ hour }) => (
                    <a
                      className="shrink-0 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-semibold tabular-nums text-primary transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      href={`#slot-hour-${hour}`}
                      key={hour}
                    >
                      {hour}:00
                    </a>
                  ))}
                </nav>
              ) : null}
              <div aria-label="Свободные слоты" className="mt-4 space-y-4">
                {hourGroups.map(({ hour, entries }) => {
                  const hourId = `slot-hour-${hour}`;

                  return (
                    <section
                      aria-labelledby={`${hourId}-heading`}
                      className="scroll-mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4"
                      id={hourId}
                      key={hour}
                    >
                      <div className="mb-3 flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-primary">
                          <Clock3 aria-hidden="true" className="size-4" />
                        </span>
                        <h4
                          className="text-sm font-bold tabular-nums tracking-wide"
                          id={`${hourId}-heading`}
                        >
                          {hour}:00
                        </h4>
                        <span className="shrink-0 text-xs font-medium text-muted-foreground">
                          {formatSlotCount(entries.length)}
                        </span>
                        <span aria-hidden="true" className="h-px flex-1 bg-slate-200" />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {entries.map((entry) => (
                          <button
                            aria-pressed={selectedEntryId === entry.id}
                            className={`min-h-10 rounded-xl border px-4 text-sm font-semibold tabular-nums transition ${
                              selectedEntryId === entry.id
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-slate-300 bg-white hover:border-primary hover:text-primary"
                            }`}
                            key={entry.id}
                            onClick={() => onEntrySelect(entry)}
                            type="button"
                          >
                            {entry.label}
                          </button>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function OwnerCalendar({ dates }: Pick<SharedCalendarProps, "dates">) {
  return (
    <section aria-label="Предстоящие встречи" className="mt-10">
      <ol className="grid gap-4">
        {dates.map((day) => (
          <li
            className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6"
            key={day.date}
          >
            <h2 className="mb-3 text-sm font-medium capitalize text-muted-foreground">
              {formatCalendarDate(day.date, { includeYear: true })}
            </h2>
            <ol className="grid gap-3">
              {day.entries.map((entry) => (
                <li key={entry.id}>
                  <article className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="font-semibold tracking-tight">{entry.label}</h3>
                      {entry.placeName ? (
                        <p className="mt-1 text-sm text-muted-foreground">
                          Место встречи: {entry.placeName}
                          {entry.placeAddress ? `, ${entry.placeAddress}` : ""}
                        </p>
                      ) : null}
                    </div>
                    <p className="text-sm font-medium tabular-nums">
                      {entry.startTime}–{entry.endTime}
                    </p>
                  </article>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function SharedCalendar(props: SharedCalendarProps) {
  if (props.mode === "guest") {
    return <GuestCalendar {...props} />;
  }
  return <OwnerCalendar dates={props.dates} />;
}
