import type { PlaceSnapshot, PlaceType } from "@/generated/api";

export const PLACE_SOURCE = "mapbox" as const;

export const PLACE_TYPE_LABELS: Record<PlaceType, string> = {
  cafe: "Кафе",
  park: "Парк",
  restaurant: "Ресторан",
  beach: "Пляж",
};

export function PlaceSummary({ place }: { place: PlaceSnapshot }) {
  return (
    <div className="mt-3 rounded-2xl border border-slate-200/80 bg-white/80 p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Место встречи
      </p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{place.name}</span>
        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-primary">
          {PLACE_TYPE_LABELS[place.type]}
        </span>
      </div>
      {place.address ? <p className="mt-1 text-sm text-muted-foreground">{place.address}</p> : null}
    </div>
  );
}
