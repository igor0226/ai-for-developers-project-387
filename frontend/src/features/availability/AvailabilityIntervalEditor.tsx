import type { WeeklyAvailabilityInterval } from "@/generated/api/types.gen";

const weekdays = [
  { value: 1, label: "Понедельник" },
  { value: 2, label: "Вторник" },
  { value: 3, label: "Среда" },
  { value: 4, label: "Четверг" },
  { value: 5, label: "Пятница" },
  { value: 6, label: "Суббота" },
  { value: 7, label: "Воскресенье" },
];

export function AvailabilityIntervalEditor({
  intervals,
  onChange,
}: {
  intervals: WeeklyAvailabilityInterval[];
  onChange: (intervals: WeeklyAvailabilityInterval[]) => void;
}) {
  function updateInterval(index: number, changes: Partial<WeeklyAvailabilityInterval>) {
    onChange(
      intervals.map((interval, currentIndex) =>
        currentIndex === index ? { ...interval, ...changes } : interval,
      ),
    );
  }

  function addInterval() {
    onChange([...intervals, { weekday: 1, start: "09:00", end: "17:00" }]);
  }

  return (
    <section aria-labelledby="intervals-heading">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-lg font-semibold tracking-tight" id="intervals-heading">
            Часы по дням недели
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Укажите повторяющиеся интервалы. Время окончания не включается в доступность.
          </p>
        </div>
        <button
          className="inline-flex min-h-10 items-center justify-center rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          onClick={addInterval}
          type="button"
        >
          Добавить интервал
        </button>
      </div>

      {intervals.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-sm text-muted-foreground">
          Расписание пока пустое
        </p>
      ) : (
        <div className="mt-5 space-y-3">
          {intervals.map((interval, index) => (
            <fieldset
              aria-label={`Интервал ${index + 1}`}
              className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-[1.3fr_1fr_1fr_auto] sm:items-end"
              key={index}
            >
              <label className="grid gap-1.5 text-sm font-medium">
                День недели
                <select
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 font-normal"
                  onChange={(event) =>
                    updateInterval(index, { weekday: Number(event.target.value) })
                  }
                  value={interval.weekday}
                >
                  {weekdays.map((day) => (
                    <option key={day.value} value={day.value}>
                      {day.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                Начало
                <input
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 font-normal"
                  onChange={(event) => updateInterval(index, { start: event.target.value })}
                  required
                  type="time"
                  value={interval.start}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                Окончание
                <input
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 font-normal"
                  onChange={(event) => updateInterval(index, { end: event.target.value })}
                  required
                  type="time"
                  value={interval.end}
                />
              </label>
              <button
                aria-label={`Удалить интервал ${index + 1}`}
                className="h-10 rounded-lg px-3 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700"
                onClick={() =>
                  onChange(intervals.filter((_, currentIndex) => currentIndex !== index))
                }
                type="button"
              >
                Удалить
              </button>
            </fieldset>
          ))}
        </div>
      )}
    </section>
  );
}
