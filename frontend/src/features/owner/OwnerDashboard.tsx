import { CalendarClock, CalendarDays } from "lucide-react";

const ownerPages = [
  {
    title: "Недельная доступность",
    description: "Настройте повторяющиеся дни и интервалы, когда готовы проводить встречи.",
    href: "/owner/availability",
    icon: CalendarDays,
  },
  {
    title: "Типы встреч",
    description: "Создавайте форматы звонков, задавайте их длительность и активность.",
    href: "/owner/meeting-types",
    icon: CalendarClock,
  },
  {
    title: "Предстоящие встречи",
    description: "Просматривайте все будущие бронирования в одном списке.",
    href: "/owner/bookings",
    icon: CalendarClock,
  },
];

export function OwnerDashboard() {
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
        <span className="text-xs font-medium text-muted-foreground">Публичный режим владельца</span>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-16 pt-6 sm:px-8 sm:pt-10">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-[0.16em] text-primary">ПАНЕЛЬ ВЛАДЕЛЬЦА</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Настройки владельца
          </h1>
          <p className="mt-4 leading-7 text-muted-foreground">
            Управляйте расписанием доступности и форматами встреч. Эти страницы открыты без входа в
            аккаунт.
          </p>
        </div>
        <nav aria-label="Настройки календаря" className="mt-8 grid gap-4 md:grid-cols-3">
          {ownerPages.map(({ title, description, href, icon: Icon }) => (
            <a
              className="group rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              href={href}
              key={href}
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-blue-50 text-primary">
                <Icon aria-hidden="true" className="size-5" />
              </span>
              <h2 className="mt-5 text-lg font-semibold tracking-tight group-hover:text-primary">
                {title}
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
              <span className="mt-5 inline-block text-sm font-semibold text-primary">
                Открыть настройки <span aria-hidden="true">→</span>
              </span>
            </a>
          ))}
        </nav>
      </main>
    </div>
  );
}
