import { useEffect, useState } from "react";
import type { OwnerAvailability, WeeklyAvailabilityInterval } from "@/generated/api/types.gen";
import { AvailabilityIntervalEditor } from "./AvailabilityIntervalEditor";
import { fetchOwnerAvailability, saveOwnerAvailability } from "./availabilityApi";

type LoadState = "loading" | "ready" | "error";

export function OwnerAvailabilityPage() {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [reloadCount, setReloadCount] = useState(0);
  const [utcOffset, setUtcOffset] = useState("+00:00");
  const [intervals, setIntervals] = useState<WeeklyAvailabilityInterval[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    let isCurrentRequest = true;
    fetchOwnerAvailability()
      .then((schedule) => {
        if (!isCurrentRequest) {
          return;
        }
        setUtcOffset(schedule.utcOffset);
        setIntervals(schedule.intervals);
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

  async function saveAvailability(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setSaveError(false);
    setIsSaved(false);
    try {
      const saved: OwnerAvailability = await saveOwnerAvailability({ utcOffset, intervals });
      setUtcOffset(saved.utcOffset);
      setIntervals(saved.intervals);
      setIsSaved(true);
    } catch {
      setSaveError(true);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5 sm:px-8 sm:py-6">
        <a className="inline-flex items-center gap-3" href="/">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <span aria-hidden="true" className="text-lg font-semibold">
              К
            </span>
          </span>
          <span className="text-sm font-semibold tracking-tight sm:text-base">
            Календарь звонков
          </span>
        </a>
        <a className="text-sm font-semibold text-primary hover:underline" href="/owner">
          Настройки владельца
        </a>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-16 pt-6 sm:px-8 sm:pt-10">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-[0.16em] text-primary">
            НАСТРОЙКИ ВЛАДЕЛЬЦА
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Недельная доступность
          </h1>
          <p className="mt-4 leading-7 text-muted-foreground">
            Настройте повторяющиеся часы, когда гости могут выбирать время для звонка. Часовой пояс
            задан фиксированным смещением UTC без переходов на летнее время.
          </p>
        </div>

        {loadState === "loading" ? (
          <p aria-live="polite" className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
            Загружаем расписание…
          </p>
        ) : null}

        {loadState === "error" ? (
          <section
            aria-labelledby="availability-load-error"
            className="mt-10 rounded-2xl border border-rose-200 bg-rose-50 p-6"
            role="alert"
          >
            <h2 className="font-semibold text-rose-900" id="availability-load-error">
              Не удалось загрузить расписание. Попробуйте обновить страницу.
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

        {loadState === "ready" ? (
          <form
            className="mt-10 space-y-8 rounded-[1.5rem] border border-slate-200/80 bg-white p-5 shadow-[0_24px_70px_-45px_rgba(35,47,83,0.28)] sm:p-8"
            onSubmit={saveAvailability}
          >
            <section aria-labelledby="timezone-heading">
              <h2 className="text-lg font-semibold tracking-tight" id="timezone-heading">
                Часовой пояс владельца
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Используйте смещение в формате ±HH:mm, например +03:00 или -04:30.
              </p>
              <label className="mt-4 grid max-w-xs gap-1.5 text-sm font-medium">
                Фиксированное смещение UTC
                <input
                  className="h-11 rounded-lg border border-slate-200 bg-white px-3 font-normal"
                  onChange={(event) => {
                    setUtcOffset(event.target.value);
                    setIsSaved(false);
                  }}
                  pattern="[+-](?:[01][0-9]|2[0-3]):[0-5][0-9]"
                  required
                  title="Формат смещения: +HH:mm или -HH:mm"
                  value={utcOffset}
                />
              </label>
            </section>

            <AvailabilityIntervalEditor
              intervals={intervals}
              onChange={(nextIntervals) => {
                setIntervals(nextIntervals);
                setIsSaved(false);
              }}
            />

            {saveError ? (
              <p
                aria-live="assertive"
                className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900"
                role="alert"
              >
                Не удалось сохранить расписание. Проверьте интервалы и попробуйте ещё раз.
              </p>
            ) : null}
            {isSaved ? (
              <p
                aria-live="polite"
                className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
              >
                Расписание сохранено.
              </p>
            ) : null}

            <div className="flex flex-col gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:items-center">
              <button
                className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60"
                disabled={isSaving}
                type="submit"
              >
                {isSaving ? "Сохраняем…" : "Сохранить расписание"}
              </button>
              <p className="text-xs leading-5 text-muted-foreground">
                Дни недели: понедельник — 1, воскресенье — 7. Конец интервала не включён.
              </p>
            </div>
          </form>
        ) : null}
      </main>
    </div>
  );
}
