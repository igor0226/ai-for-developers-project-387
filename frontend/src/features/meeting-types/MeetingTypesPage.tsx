import { useEffect, useState } from "react";
import type { MeetingType } from "@/generated/api";
import {
  createOwnerMeetingType,
  fetchOwnerMeetingTypes,
  updateOwnerMeetingType,
} from "./meetingTypesApi";

type MeetingTypeForm = {
  id: string;
  title: string;
  description: string;
  duration: string;
};

const emptyForm: MeetingTypeForm = {
  id: "",
  title: "",
  description: "",
  duration: "30",
};

export default function MeetingTypesPage() {
  const [meetingTypes, setMeetingTypes] = useState<MeetingType[]>([]);
  const [form, setForm] = useState<MeetingTypeForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    fetchOwnerMeetingTypes()
      .then((types) => {
        if (isMounted) setMeetingTypes(types);
      })
      .catch((error: unknown) => {
        if (isMounted) {
          setLoadError(
            error instanceof Error ? error.message : "Не удалось загрузить типы встреч.",
          );
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  function updateForm(field: keyof MeetingTypeForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function editMeetingType(meetingType: MeetingType) {
    setEditingId(meetingType.id);
    setActionError(null);
    setForm({
      id: meetingType.id,
      title: meetingType.title,
      description: meetingType.description ?? "",
      duration: String(meetingType.duration),
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
    setActionError(null);
  }

  async function saveMeetingType(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setActionError(null);

    const requestBody = {
      title: form.title,
      duration: Number(form.duration),
      ...(editingId || form.description ? { description: form.description } : {}),
    };

    try {
      const savedMeetingType = editingId
        ? await updateOwnerMeetingType(editingId, requestBody)
        : await createOwnerMeetingType({ id: form.id, ...requestBody });
      setMeetingTypes((current) => {
        const exists = current.some((meetingType) => meetingType.id === savedMeetingType.id);
        return exists
          ? current.map((meetingType) =>
              meetingType.id === savedMeetingType.id ? savedMeetingType : meetingType,
            )
          : [...current, savedMeetingType];
      });
      setEditingId(null);
      setForm(emptyForm);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Не удалось сохранить тип встречи. Повторите попытку.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function setMeetingTypeActive(meetingType: MeetingType, isActive: boolean) {
    setPendingId(meetingType.id);
    setActionError(null);
    try {
      const updatedMeetingType = await updateOwnerMeetingType(meetingType.id, { isActive });
      setMeetingTypes((current) =>
        current.map((item) => (item.id === updatedMeetingType.id ? updatedMeetingType : item)),
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Не удалось изменить тип встречи.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section aria-labelledby="meeting-types-heading">
      <div className="mb-8 max-w-2xl">
        <p className="text-xs font-semibold tracking-[0.16em] text-primary">РЕЖИМ ВЛАДЕЛЬЦА</p>
        <h1
          className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl"
          id="meeting-types-heading"
        >
          Типы встреч
        </h1>
        <p className="mt-3 leading-7 text-muted-foreground">
          Настройте форматы звонков, которые гости смогут выбрать на странице записи.
        </p>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <section
          aria-labelledby="meeting-types-list-heading"
          className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-7"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight" id="meeting-types-list-heading">
                Список типов встреч
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Неактивные типы сохраняются и могут быть включены снова.
              </p>
            </div>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-primary">
              {meetingTypes.length}
            </span>
          </div>

          {isLoading ? (
            <output
              aria-live="polite"
              className="mt-6 rounded-xl bg-slate-50 p-4 text-sm text-slate-600"
            >
              Загружаем типы встреч…
            </output>
          ) : loadError ? (
            <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4">
              <p className="text-sm text-red-800" role="alert">
                Не удалось загрузить типы встреч: {loadError}
              </p>
              <button
                className="mt-3 rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-medium text-red-900"
                onClick={() => window.location.reload()}
                type="button"
              >
                Повторить загрузку
              </button>
            </div>
          ) : meetingTypes.length === 0 ? (
            <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-muted-foreground">
              Пока нет типов встреч. Создайте первый формат с помощью формы.
            </p>
          ) : (
            <ul className="mt-6 space-y-3">
              {meetingTypes.map((meetingType) => (
                <li className="rounded-2xl border border-slate-200 p-4 sm:p-5" key={meetingType.id}>
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold tracking-tight">
                          {meetingType.title}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                            meetingType.isActive
                              ? "bg-emerald-50 text-emerald-800"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {meetingType.isActive ? "Активен" : "Неактивен"}
                        </span>
                      </div>
                      {meetingType.description && (
                        <p className="mt-2 text-sm leading-6 text-muted-foreground">
                          {meetingType.description}
                        </p>
                      )}
                      <p className="mt-3 text-sm text-slate-600">
                        {meetingType.duration} минут · ID:{" "}
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                          {meetingType.id}
                        </code>
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium transition hover:bg-slate-50"
                        onClick={() => editMeetingType(meetingType)}
                        type="button"
                      >
                        Изменить {meetingType.title}
                      </button>
                      <button
                        className={`rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-50 ${
                          meetingType.isActive
                            ? "border border-amber-300 text-amber-900 hover:bg-amber-50"
                            : "bg-primary text-primary-foreground hover:bg-primary/90"
                        }`}
                        disabled={pendingId === meetingType.id}
                        onClick={() =>
                          void setMeetingTypeActive(meetingType, !meetingType.isActive)
                        }
                        type="button"
                      >
                        {pendingId === meetingType.id
                          ? "Сохраняем…"
                          : meetingType.isActive
                            ? `Отключить ${meetingType.title}`
                            : `Включить ${meetingType.title}`}
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="meeting-type-form-heading"
          className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-7"
        >
          <h2 className="text-xl font-semibold tracking-tight" id="meeting-type-form-heading">
            {editingId ? "Изменить тип встречи" : "Создать тип встречи"}
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Длительность задаётся целым числом от 5 до 480 минут.
          </p>
          <form className="mt-6 space-y-4" onSubmit={(event) => void saveMeetingType(event)}>
            <label className="block text-sm font-medium">
              ID типа встречи
              <input
                autoComplete="off"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:bg-slate-100"
                disabled={editingId !== null}
                maxLength={64}
                pattern="[A-Za-z0-9_-]+"
                required
                value={form.id}
                onChange={(event) => updateForm("id", event.target.value)}
              />
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                1–64 латинских букв, цифр, дефисов или подчёркиваний
              </span>
            </label>
            <label className="block text-sm font-medium">
              Название
              <input
                className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                maxLength={100}
                minLength={1}
                required
                value={form.title}
                onChange={(event) => updateForm("title", event.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              Описание
              <textarea
                className="mt-1.5 min-h-24 w-full resize-y rounded-xl border border-slate-300 bg-white p-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                maxLength={1000}
                value={form.description}
                onChange={(event) => updateForm("description", event.target.value)}
              />
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                Необязательно, до 1 000 символов
              </span>
            </label>
            <label className="block text-sm font-medium">
              Длительность (минуты)
              <input
                className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                max={480}
                min={5}
                required
                step={1}
                type="number"
                value={form.duration}
                onChange={(event) => updateForm("duration", event.target.value)}
              />
            </label>
            {actionError && (
              <p
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                role="alert"
              >
                {actionError}
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
                disabled={isSaving}
                type="submit"
              >
                {isSaving
                  ? "Сохраняем…"
                  : editingId
                    ? "Сохранить изменения"
                    : "Создать тип встречи"}
              </button>
              {editingId && (
                <button
                  className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-medium"
                  onClick={cancelEdit}
                  type="button"
                >
                  Отменить
                </button>
              )}
            </div>
          </form>
        </section>
      </div>
    </section>
  );
}
