import { ArrowRight, CalendarDays, Clock3, Link2, MoveUpRight, UsersRound } from "lucide-react";
import { OwnerAvailabilityPage } from "./features/availability/OwnerAvailabilityPage";
import { OwnerDashboard } from "./features/owner/OwnerDashboard";
import { OwnerMeetingTypesPage } from "./features/meeting-types/OwnerMeetingTypesPage";
import { GuestCalendarPage } from "./features/guest/GuestCalendarPage";
import { OwnerBookingsPage } from "./features/owner-bookings/OwnerBookingsPage";

const bookingPath = "/booking";
const ownerPath = "/owner";
const ownerAvailabilityPath = "/owner/availability";
const ownerMeetingTypesPath = "/owner/meeting-types";
const ownerBookingsPath = "/owner/bookings";

function Brand() {
  return (
    <a className="inline-flex items-center gap-3" href="/" aria-label="Календарь звонков — главная">
      <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <CalendarDays aria-hidden="true" className="size-5" />
      </span>
      <span className="text-sm font-semibold tracking-tight sm:text-base">Календарь звонков</span>
    </a>
  );
}

function BookingPreview() {
  return (
    <div className="relative mx-auto w-full max-w-[31rem]">
      <div
        aria-hidden="true"
        className="absolute -inset-8 rounded-[2.5rem] bg-[radial-gradient(ellipse_at_center,rgba(74,105,190,0.12),transparent_68%)]"
      />
      <div className="relative rotate-1 rounded-[1.75rem] border border-slate-200/80 bg-white p-5 shadow-[0_32px_90px_-40px_rgba(35,47,83,0.32)] sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-blue-50 text-primary">
              <CalendarDays aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="font-semibold tracking-tight">Моё расписание</p>
              <p className="mt-0.5 text-sm text-muted-foreground">Пример на неделю</p>
            </div>
          </div>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-[0.68rem] font-semibold tracking-wide text-amber-800">
            ПРИМЕР
          </span>
        </div>

        <div className="mt-8 flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Доступное время
            </p>
            <p className="mt-1 text-lg font-semibold tracking-tight">12–16 мая</p>
          </div>
          <span className="flex size-9 items-center justify-center rounded-full bg-slate-50 text-slate-500">
            <MoveUpRight aria-hidden="true" className="size-4" />
          </span>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-3">
          {[
            { day: "ПН", date: "12", times: ["10:30", "14:00"] },
            { day: "СР", date: "14", times: ["11:00", "15:30"] },
            { day: "ПТ", date: "16", times: ["09:30", "13:00"] },
          ].map(({ day, date, times }) => (
            <div className="rounded-2xl bg-slate-50/80 p-2.5 sm:p-3" key={day}>
              <div className="text-center">
                <p className="text-[0.65rem] font-semibold tracking-wider text-muted-foreground">
                  {day}
                </p>
                <p className="mt-1 text-sm font-semibold">{date}</p>
              </div>
              <div className="mt-3 space-y-2">
                {times.map((time, index) => (
                  <div
                    className={`rounded-lg px-1 py-2 text-center text-xs font-medium ${
                      index === 0
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "border border-slate-200 bg-white text-slate-600"
                    }`}
                    key={time}
                  >
                    {time}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Иллюстрация будущей страницы записи
        </p>
      </div>
      <div className="absolute -bottom-5 -left-5 hidden items-center gap-3 rounded-2xl border border-slate-100 bg-white px-4 py-3 shadow-lg shadow-slate-900/5 sm:flex">
        <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
          <Clock3 aria-hidden="true" className="size-4" />
        </span>
        <span>
          <span className="block text-xs font-medium text-muted-foreground">Меньше переписки</span>
          <span className="mt-0.5 block text-sm font-semibold">Больше времени на важное</span>
        </span>
      </div>
    </div>
  );
}

function HomePage() {
  return (
    <div className="min-h-svh overflow-hidden bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8 sm:py-6">
        <Brand />
        <nav aria-label="Основная навигация" className="flex items-center gap-4 sm:gap-8">
          <a
            className="hidden text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:inline"
            href={ownerPath}
          >
            Для владельца
          </a>
          <a
            className="hidden text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:inline"
            href="#how-it-works"
          >
            Как это работает
          </a>
          <a
            className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            href={bookingPath}
          >
            Страница записи
            <ArrowRight aria-hidden="true" className="size-4" />
          </a>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-14 px-5 pb-20 pt-12 sm:px-8 sm:pb-28 sm:pt-20 lg:grid-cols-[1.02fr_0.98fr] lg:gap-10 lg:pt-24">
          <div className="max-w-xl">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50/70 px-3.5 py-2 text-xs font-semibold tracking-wide text-blue-900">
              <span className="size-1.5 rounded-full bg-primary" />
              ДЛЯ РАБОТЫ И УЧЁБЫ
            </div>
            <h1 className="text-4xl font-semibold leading-[1.08] tracking-[-0.045em] sm:text-5xl lg:text-[3.65rem]">
              Меньше переписки.
              <span className="mt-1 block text-primary">Больше времени на разговор.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
              Задайте удобное время для звонков, поделитесь расписанием — коллегам и однокурсникам
              будет проще выбрать подходящий момент.
            </p>
            <div className="mt-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-5">
              <a
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-[0_8px_24px_-10px_rgba(48,76,151,0.75)] transition hover:-translate-y-0.5 hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                href={bookingPath}
              >
                Посмотреть страницу записи
                <ArrowRight aria-hidden="true" className="size-4" />
              </a>
              <span className="text-sm text-muted-foreground">Страница записи готовится</span>
            </div>
            <div className="mt-10 flex items-center gap-3 border-t border-slate-200/80 pt-6">
              <span className="flex size-9 items-center justify-center rounded-full bg-white text-primary shadow-sm ring-1 ring-slate-200/70">
                <UsersRound aria-hidden="true" className="size-4" />
              </span>
              <p className="text-sm leading-6 text-muted-foreground">
                Для командных звонков, учёбы и спокойного планирования
              </p>
            </div>
          </div>

          <BookingPreview />
        </section>

        <section className="border-y border-slate-200/70 bg-white/70" id="how-it-works">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <div className="max-w-xl">
              <p className="text-xs font-semibold tracking-[0.16em] text-primary">ВСЁ ПРОСТО</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                Удобное время — без долгих согласований
              </h2>
            </div>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              <StepCard
                description="Отметьте часы, когда вам удобно созваниваться."
                icon={<Clock3 aria-hidden="true" className="size-5" />}
                number="01"
                title="Задайте расписание"
              />
              <StepCard
                description="Поделитесь расписанием с коллегами или однокурсниками."
                icon={<Link2 aria-hidden="true" className="size-5" />}
                number="02"
                title="Отправьте ссылку"
              />
              <StepCard
                description="Гость сможет выбрать подходящее время для звонка."
                icon={<UsersRound aria-hidden="true" className="size-5" />}
                number="03"
                title="Договоритесь о звонке"
              />
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
          <div className="flex flex-col justify-between gap-6 rounded-[1.75rem] bg-slate-900 px-6 py-8 text-white sm:flex-row sm:items-center sm:px-10 sm:py-9">
            <div>
              <p className="text-sm font-medium text-blue-200">Меньше организационных сообщений</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                Освободите время для самого разговора
              </h2>
            </div>
            <a
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 self-start rounded-full bg-white px-5 text-sm font-semibold text-slate-900 transition hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:self-auto"
              href={bookingPath}
            >
              Открыть страницу записи
              <ArrowRight aria-hidden="true" className="size-4" />
            </a>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-col gap-2 border-t border-slate-200/70 px-5 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <Brand />
        <p>Планируйте звонки проще — в работе и учёбе.</p>
      </footer>
    </div>
  );
}

function StepCard({
  description,
  icon,
  number,
  title,
}: {
  description: string;
  icon: React.ReactNode;
  number: string;
  title: string;
}) {
  return (
    <article className="rounded-2xl border border-slate-200/80 bg-background p-6">
      <div className="flex items-center justify-between">
        <span className="flex size-11 items-center justify-center rounded-xl bg-blue-50 text-primary">
          {icon}
        </span>
        <span className="text-xs font-semibold tracking-widest text-slate-400">{number}</span>
      </div>
      <h3 className="mt-6 text-lg font-semibold tracking-tight">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
    </article>
  );
}

export default function App() {
  if (window.location.pathname === bookingPath) {
    return <GuestCalendarPage />;
  }
  if (window.location.pathname === ownerAvailabilityPath) {
    return <OwnerAvailabilityPage />;
  }
  if (window.location.pathname === ownerMeetingTypesPath) {
    return <OwnerMeetingTypesPage />;
  }
  if (window.location.pathname === ownerBookingsPath) {
    return <OwnerBookingsPage />;
  }
  if (window.location.pathname === ownerPath) {
    return <OwnerDashboard />;
  }
  return <HomePage />;
}
