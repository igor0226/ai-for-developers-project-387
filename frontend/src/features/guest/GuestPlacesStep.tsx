import { useRef, useState } from "react";
import type { GuestPlace, PlaceType } from "@/generated/api/types.gen";
import { fetchGuestPlaces, PlacesSearchError } from "./placesApi";

type PlacesSearchState =
  | { phase: "idle" }
  | { phase: "locating" }
  | { phase: "searching" }
  | {
      phase: "results";
      places: GuestPlace[];
      areaName: string | undefined;
      accuracy: number;
    }
  | { phase: "empty" }
  | { phase: "error"; message: string; retryable: boolean };

const placeTypeLabels: Record<PlaceType, string> = {
  cafe: "Кафе",
  park: "Парк",
  restaurant: "Ресторан",
  beach: "Пляж",
};

function formatDistance(distanceMeters: number): string {
  if (distanceMeters < 1000) {
    return `${distanceMeters} м`;
  }
  const kilometers = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 1,
  }).format(distanceMeters / 1000);
  return `${kilometers} км`;
}

function formatApproximateKilometers(accuracyMeters: number): string {
  return new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 1,
  }).format(accuracyMeters / 1000);
}

function geolocationErrorMessage(error: GeolocationPositionError): string {
  if (error.code === 1) {
    return "Вы не разрешили доступ к геолокации. Разрешите доступ в браузере и попробуйте ещё раз.";
  }
  if (error.code === 3) {
    return "Не удалось определить местоположение вовремя. Попробуйте ещё раз.";
  }
  return "Не удалось определить местоположение. Попробуйте ещё раз.";
}

function placesErrorMessage(error: unknown): string {
  if (error instanceof PlacesSearchError && error.status === 503) {
    return "Подбор мест временно недоступен: на сервере не настроен доступ к Mapbox. Вы можете продолжить без места.";
  }
  return "Не удалось найти места рядом. Попробуйте ещё раз.";
}

export function GuestPlacesStep() {
  const [state, setState] = useState<PlacesSearchState>({ phase: "idle" });
  const requestId = useRef(0);

  function startSearch() {
    const request = ++requestId.current;
    if (typeof navigator.geolocation === "undefined") {
      setState({
        phase: "error",
        message:
          "Геолокация недоступна в этом браузере. Вы можете продолжить без места или попробовать ещё раз.",
        retryable: true,
      });
      return;
    }

    setState({ phase: "locating" });
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (request !== requestId.current) {
            return;
          }
          setState({ phase: "searching" });
          fetchGuestPlaces({
            longitude: position.coords.longitude,
            latitude: position.coords.latitude,
          })
            .then((response) => {
              if (request !== requestId.current) {
                return;
              }
              if (response.places.length === 0) {
                setState({ phase: "empty" });
                return;
              }
              setState({
                phase: "results",
                places: response.places,
                areaName: response.areaName,
                accuracy: position.coords.accuracy,
              });
            })
            .catch((error: unknown) => {
              if (request !== requestId.current) {
                return;
              }
              setState({
                phase: "error",
                message: placesErrorMessage(error),
                retryable: true,
              });
            });
        },
        (error) => {
          if (request !== requestId.current) {
            return;
          }
          setState({
            phase: "error",
            message: geolocationErrorMessage(error),
            retryable: true,
          });
        },
      );
    } catch {
      setState({
        phase: "error",
        message: "Не удалось определить местоположение. Попробуйте ещё раз.",
        retryable: true,
      });
    }
  }

  return (
    <section
      aria-labelledby="guest-places-heading"
      className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-7"
    >
      <h2 className="text-xl font-semibold tracking-tight" id="guest-places-heading">
        Место встречи
      </h2>

      {state.phase === "idle" && (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <button
            className="min-h-11 shrink-0 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={startSearch}
            type="button"
          >
            Найти места рядом
          </button>
          <p className="text-sm leading-6 text-muted-foreground">
            Координаты используются только для поиска мест рядом через Mapbox и не сохраняются в
            бронировании
          </p>
        </div>
      )}

      {state.phase === "locating" && (
        <output aria-live="polite" className="mt-4 block rounded-xl bg-slate-50 p-4 text-sm">
          Определяем местоположение…
        </output>
      )}

      {state.phase === "searching" && (
        <output aria-live="polite" className="mt-4 block rounded-xl bg-slate-50 p-4 text-sm">
          Ищем места рядом…
        </output>
      )}

      {state.phase === "results" && (
        <>
          {state.accuracy > 1000 && (
            <output className="mt-4 block rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              Местоположение определено приблизительно (≈{" "}
              {formatApproximateKilometers(state.accuracy)} км)
            </output>
          )}
          <h3 className="mt-4 text-lg font-semibold tracking-tight">
            {state.areaName
              ? `Вот какие места могут подойти для видеовстречи в ${state.areaName}`
              : "Вот какие места могут подойти для видеовстречи"}
          </h3>
          <ul aria-label="Найденные места" className="mt-4 space-y-3">
            {state.places.map((place) => (
              <li className="rounded-2xl border border-slate-200 p-4" key={place.id}>
                <p className="font-semibold">{place.name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  <span>{placeTypeLabels[place.type]}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDistance(place.distanceMeters)}</span>
                </p>
                {place.address && (
                  <p className="mt-1 text-sm text-muted-foreground">{place.address}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {state.phase === "empty" && (
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
          <p className="text-sm text-muted-foreground">
            Поблизости не нашлось мест. Попробуйте повторить поиск.
          </p>
          <button
            className="mt-3 min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold hover:bg-slate-50"
            onClick={startSearch}
            type="button"
          >
            Повторить
          </button>
        </div>
      )}

      {state.phase === "error" && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4" role="alert">
          <p className="text-sm text-red-800">{state.message}</p>
          {state.retryable && (
            <button
              className="mt-3 min-h-10 rounded-lg border border-red-300 bg-white px-4 text-sm font-semibold text-red-900 hover:bg-red-100"
              onClick={startSearch}
              type="button"
            >
              Повторить
            </button>
          )}
        </div>
      )}
    </section>
  );
}
