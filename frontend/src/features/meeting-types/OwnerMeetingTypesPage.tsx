import MeetingTypesPage from "./MeetingTypesPage";

export function OwnerMeetingTypesPage() {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8 sm:py-6">
        <a className="text-sm font-semibold tracking-tight sm:text-base" href="/owner">
          Настройки владельца
        </a>
        <nav aria-label="Разделы владельца" className="flex flex-wrap gap-4 text-sm">
          <a
            className="font-medium text-muted-foreground hover:text-primary"
            href="/owner/availability"
          >
            Недельная доступность
          </a>
          <a aria-current="page" className="font-semibold text-primary" href="/owner/meeting-types">
            Типы встреч
          </a>
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
        <MeetingTypesPage />
      </main>
    </div>
  );
}
