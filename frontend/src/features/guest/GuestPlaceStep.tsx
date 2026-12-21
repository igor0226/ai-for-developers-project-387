import { useRef, useState } from "react";
import type { GuestPlace, PlaceSnapshot } from "@/generated/api/types.gen";
import { PLACE_TYPE_LABELS } from "../places/PlaceSummary";
import { GuestPlacesMap } from "./GuestPlacesMap";
import { fetchGuestPlaces, PlacesUnavailableError, PlacesUpstreamError } from "./guestApi";

const PRIVACY_NOTICE =
  "Координаты используются только для поиска мест рядом через Mapbox и не сохраняются в бронировании";

function formatDistance(distanceMeters: number): string {
  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} м`;
  }
  return `${formatKilometers(distanceMeters)} км`;
}

function formatKilometers(distanceMeters: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(distanceMeters / 1000);
}

function areaHeading(areaName: string | null): string {
  const base = "Вот какие места могут подойти для видеовстречи";
  return areaName ? `${base} в ${areaName}` : base;
}

function requestErrorMessage(error: unknown): string {
  if (error instanceof PlacesUnavailableError) {
    return "Подбор мест недоступен: на сервере не настроен Mapbox.";
  }
  if (error instanceof PlacesUpstreamError) {
    return "Сервис поиска мест временно недоступен. Попробуйте ещё раз.";
  }
  return "Не удалось найти места рядом. Попробуйте ещё раз.";
}

function geolocationErrorMessage(error: GeolocationPositionError): string {
  if (error.code === 1) {
    return "Не удалось определить местоположение: разрешите доступ к геолокации в браузере.";
  }
  return "Не удалось определить местоположение. Попробуйте ещё раз.";
}

type SearchState = "idle" | "searching" | "ready" | "error";

function toPlaceSnapshot(place: GuestPlace): PlaceSnapshot {
  const snapshot: PlaceSnapshot = {
    id: place.id,
    name: place.name,
    longitude: place.longitude,
    latitude: place.latitude,
    type: place.type,
    source: "mapbox",
  };
  if (place.address) {
    snapshot.address = place.address;
  }
  return snapshot;
}

type GuestPlaceStepProps = {
  selectedPlace: PlaceSnapshot | null;
  onSelectedPlaceChange: (place: PlaceSnapshot | null) => void;
  onSkip: () => void;
};

export function GuestPlaceStep({
  selectedPlace,
  onSelectedPlaceChange,
  onSkip,
}: GuestPlaceStepProps) {
  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [areaName, setAreaName] = useState<string | null>(null);
  const [places, setPlaces] = useState<GuestPlace[]>([]);
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null);
  const [searchOrigin, setSearchOrigin] = useState<{
    longitude: number;
    latitude: number;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const searchId = useRef(0);

  function searchNearbyPlaces() {
    setErrorMessage(null);
    setSearchOrigin(null);
    setSearchState("searching");

    if (!navigator.geolocation) {
      setErrorMessage("Геолокация недоступна в этом браузере.");
      setSearchState("error");
      return;
    }

    const currentSearch = ++searchId.current;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const origin = {
          longitude: position.coords.longitude,
          latitude: position.coords.latitude,
        };
        setAccuracyMeters(position.coords.accuracy);
        void fetchGuestPlaces(origin.longitude, origin.latitude)
          .then((result) => {
            if (currentSearch !== searchId.current) {
              return;
            }
            setAreaName(result.areaName ?? null);
            setPlaces(result.places);
            setSearchOrigin(origin);
            setSearchState("ready");
          })
          .catch((error: unknown) => {
            if (currentSearch !== searchId.current) {
              return;
            }
            setErrorMessage(requestErrorMessage(error));
            setSearchState("error");
          });
      },
      (error) => {
        if (currentSearch !== searchId.current) {
          return;
        }
        setErrorMessage(geolocationErrorMessage(error));
        setSearchState("error");
      },
    );
  }

  const isSearching = searchState === "searching";

  return (
    <section
      aria-label="Подбор места встречи"
      className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-7"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-xl font-semibold tracking-tight" id="guest-place-step-heading">
          Место встречи
        </h2>
        <span className="text-sm text-muted-foreground">необязательно</span>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Можно выбрать место рядом с вами или подтвердить бронирование без места.
      </p>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <button
          className="min-h-11 shrink-0 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60"
          disabled={isSearching}
          onClick={searchNearbyPlaces}
          type="button"
        >
          {isSearching ? "Ищем места рядом…" : "Найти места рядом"}
        </button>
        <button
          className="min-h-11 shrink-0 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 transition hover:border-primary hover:text-primary"
          onClick={onSkip}
          type="button"
        >
          Пропустить — выбрать без места
        </button>
        <p className="text-sm leading-6 text-muted-foreground">{PRIVACY_NOTICE}</p>
      </div>

      {accuracyMeters !== null && accuracyMeters > 1000 ? (
        <output className="mt-3 block rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Местоположение определено приблизительно (≈ {formatKilometers(accuracyMeters)} км)
        </output>
      ) : null}

      {searchState === "searching" ? (
        <output aria-live="polite" className="mt-4 block text-sm text-muted-foreground">
          Ищем места рядом…
        </output>
      ) : null}

      {searchState === "error" && errorMessage ? (
        <p
          className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          role="alert"
        >
          {errorMessage}
        </p>
      ) : null}

      {searchState === "ready" ? (
        <div className="mt-5">
          <h3 className="text-lg font-semibold tracking-tight">{areaHeading(areaName)}</h3>
          {places.length === 0 ? (
            <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm text-muted-foreground">
              Рядом не найдено подходящих мест.
            </p>
          ) : (
            <section
              aria-label="Результаты поиска мест"
              className="mt-4 flex flex-col gap-4 lg:grid lg:grid-cols-2"
            >
              {searchOrigin ? (
                <GuestPlacesMap
                  onSelectPlace={(place) => onSelectedPlaceChange(toPlaceSnapshot(place))}
                  origin={searchOrigin}
                  places={places}
                  selectedPlaceId={selectedPlace?.id ?? null}
                />
              ) : null}
              <ul aria-label="Найденные места" className="grid gap-2">
                {places.map((place) => {
                  const isSelected = selectedPlace?.id === place.id;
                  return (
                    <li
                      className={`rounded-2xl border p-4 transition ${
                        isSelected
                          ? "border-primary bg-blue-50 ring-2 ring-primary/15"
                          : "border-slate-200 bg-slate-50/60"
                      }`}
                      key={place.id}
                    >
                      <button
                        aria-pressed={isSelected}
                        className="w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        onClick={() => onSelectedPlaceChange(toPlaceSnapshot(place))}
                        type="button"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">{place.name}</span>
                          <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-primary ring-1 ring-blue-100">
                            {PLACE_TYPE_LABELS[place.type]}
                          </span>
                        </div>
                        {place.address ? (
                          <p className="mt-1 text-sm text-muted-foreground">{place.address}</p>
                        ) : null}
                        <p className="mt-1 text-sm font-medium tabular-nums text-slate-700">
                          {formatDistance(place.distanceMeters)}
                        </p>
                        {isSelected ? (
                          <p className="mt-2 text-xs font-semibold text-primary">Выбрано</p>
                        ) : null}
                      </button>
                      {isSelected ? (
                        <button
                          className="mt-3 min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 transition hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                          onClick={() => onSelectedPlaceChange(null)}
                          type="button"
                        >
                          Снять выбор
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      ) : null}
    </section>
  );
}
