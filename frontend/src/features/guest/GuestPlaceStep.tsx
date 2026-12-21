import { useEffect, useRef, useState } from "react";
import type { GuestPlace, PlaceSnapshot } from "@/generated/api";
import type { Coordinates } from "../places/coordinates";
import { PLACE_SOURCE, PLACE_TYPE_LABELS } from "../places/PlaceSummary";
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

type SearchState = "idle" | "searching" | "ready" | "error";

type SearchError = {
  message: string;
  retryable: boolean;
  retry: "geolocation" | "places";
};

function createSearchError(
  retry: SearchError["retry"],
  message: string,
  retryable = true,
): SearchError {
  return { message, retryable, retry };
}

const GEOLOCATION_ERROR_MESSAGES: Record<number, string> = {
  1: "Не удалось определить местоположение: разрешите доступ к геолокации в браузере.",
  2: "Не удалось определить местоположение: геолокация недоступна. Попробуйте ещё раз.",
  3: "Не удалось определить местоположение: истекло время ожидания. Попробуйте ещё раз.",
};

function requestError(error: unknown): SearchError {
  if (error instanceof PlacesUnavailableError) {
    return createSearchError("places", "Подбор мест недоступен: на сервере не настроен Mapbox.");
  }
  if (error instanceof PlacesUpstreamError) {
    return createSearchError(
      "places",
      "Сервис поиска мест временно недоступен. Попробуйте ещё раз.",
    );
  }
  return createSearchError("places", "Не удалось найти места рядом. Попробуйте ещё раз.");
}

function geolocationError(error: GeolocationPositionError): SearchError {
  return createSearchError(
    "geolocation",
    GEOLOCATION_ERROR_MESSAGES[error.code] ??
      "Не удалось определить местоположение. Попробуйте ещё раз.",
  );
}

function toPlaceSnapshot(place: GuestPlace): PlaceSnapshot {
  const snapshot: PlaceSnapshot = {
    id: place.id,
    name: place.name,
    longitude: place.longitude,
    latitude: place.latitude,
    type: place.type,
    source: PLACE_SOURCE,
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
  const [searchOrigin, setSearchOrigin] = useState<Coordinates | null>(null);
  const [searchError, setSearchError] = useState<SearchError | null>(null);
  const lastCoordinates = useRef<Coordinates | null>(null);
  const searchId = useRef(0);
  const mounted = useRef(true);
  const abortController = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      searchId.current += 1;
      abortController.current?.abort();
      abortController.current = null;
      lastCoordinates.current = null;
    };
  }, []);

  function isCurrentSearch(currentSearch: number) {
    return mounted.current && currentSearch === searchId.current;
  }

  function requestPlaces(longitude: number, latitude: number, currentSearch: number) {
    abortController.current?.abort();
    const controller = new AbortController();
    abortController.current = controller;
    void fetchGuestPlaces(longitude, latitude, controller.signal)
      .then((result) => {
        if (!isCurrentSearch(currentSearch) || controller.signal.aborted) {
          return;
        }
        if (abortController.current === controller) {
          abortController.current = null;
        }
        setAreaName(result.areaName ?? null);
        setPlaces(result.places);
        setSearchOrigin({ longitude, latitude });
        setSearchState("ready");
      })
      .catch((error: unknown) => {
        if (!isCurrentSearch(currentSearch) || controller.signal.aborted) {
          return;
        }
        if (abortController.current === controller) {
          abortController.current = null;
        }
        setSearchError(requestError(error));
        setSearchState("error");
      });
  }

  function resetDraftForAttempt(setSearching: boolean): number {
    onSelectedPlaceChange(null);
    abortController.current?.abort();
    abortController.current = null;
    setSearchError(null);
    if (setSearching) {
      setSearchState("searching");
    }
    return ++searchId.current;
  }

  function searchNearbyPlaces() {
    const currentSearch = resetDraftForAttempt(false);
    setPlaces([]);
    setAreaName(null);
    setAccuracyMeters(null);
    setSearchOrigin(null);
    lastCoordinates.current = null;

    if (window.isSecureContext === false) {
      setSearchError(
        createSearchError(
          "geolocation",
          "Геолокация недоступна: страница открыта по незащищённому соединению. Откройте её по HTTPS или продолжите без места.",
          false,
        ),
      );
      setSearchState("error");
      return;
    }

    if (!navigator.geolocation) {
      setSearchError(
        createSearchError("geolocation", "Геолокация недоступна в этом браузере.", false),
      );
      setSearchState("error");
      return;
    }

    setSearchState("searching");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!isCurrentSearch(currentSearch)) {
          return;
        }
        lastCoordinates.current = {
          longitude: position.coords.longitude,
          latitude: position.coords.latitude,
        };
        setAccuracyMeters(position.coords.accuracy);
        requestPlaces(position.coords.longitude, position.coords.latitude, currentSearch);
      },
      (error) => {
        if (!isCurrentSearch(currentSearch)) {
          return;
        }
        setSearchError(geolocationError(error));
        setSearchState("error");
      },
      { timeout: 10_000 },
    );
  }

  function retrySearch() {
    if (!searchError) {
      return;
    }
    if (searchError.retry === "places" && lastCoordinates.current) {
      const currentSearch = resetDraftForAttempt(true);
      requestPlaces(
        lastCoordinates.current.longitude,
        lastCoordinates.current.latitude,
        currentSearch,
      );
      return;
    }
    searchNearbyPlaces();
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

      {searchState === "error" && searchError ? (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-800" role="alert">
            {searchError.message}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {searchError.retryable ? (
              <button
                className="min-h-10 rounded-lg border border-red-300 bg-white px-4 text-sm font-semibold text-red-900 transition hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                onClick={retrySearch}
                type="button"
              >
                Повторить
              </button>
            ) : null}
            <button
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              onClick={onSkip}
              type="button"
            >
              Продолжить без места
            </button>
          </div>
        </div>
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
