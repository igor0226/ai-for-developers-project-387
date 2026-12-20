import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import type { MeetingPlace } from "@/generated/api";
import { fetchGuestMeetingPlaces, formatMeetingPlaceType } from "./meetingPlacesApi";
import { MeetingPlacesMap } from "./MeetingPlacesMap";

type GeolocationState = "unsupported" | "locating" | "located" | "denied" | "error";
type PlacesState = "idle" | "loading" | "ready" | "error";
type UserLocation = { latitude: number; longitude: number };

type MeetingPlacesPickerProps = {
  selectedPlace: MeetingPlace | null;
  onSelect: (place: MeetingPlace | null) => void;
};

function geolocationSupported(): boolean {
  return typeof navigator !== "undefined" && "geolocation" in navigator;
}

export function MeetingPlacesPicker({ selectedPlace, onSelect }: MeetingPlacesPickerProps) {
  const [geolocationState, setGeolocationState] = useState<GeolocationState>(() =>
    geolocationSupported() ? "locating" : "unsupported",
  );
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [geolocationAttempt, setGeolocationAttempt] = useState(0);
  const [placesState, setPlacesState] = useState<PlacesState>("idle");
  const [placesAttempt, setPlacesAttempt] = useState(0);
  const [places, setPlaces] = useState<MeetingPlace[]>([]);
  const [area, setArea] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!geolocationSupported()) {
      return;
    }

    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (cancelled) {
          return;
        }
        setPlacesState("loading");
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setGeolocationState("located");
      },
      (error) => {
        if (!cancelled) {
          setGeolocationState(error.code === error.PERMISSION_DENIED ? "denied" : "error");
        }
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );

    return () => {
      cancelled = true;
    };
  }, [geolocationAttempt]);

  useEffect(() => {
    if (!location) {
      return;
    }

    let cancelled = false;
    fetchGuestMeetingPlaces(location.latitude, location.longitude)
      .then((response) => {
        if (cancelled) {
          return;
        }
        setArea(response.area);
        setPlaces(response.places.slice(0, 10));
        setPlacesState("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setPlacesState("error");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [location, placesAttempt]);

  function retryGeolocation() {
    setGeolocationState("locating");
    setGeolocationAttempt((attempt) => attempt + 1);
  }

  function retryPlaces() {
    setPlacesState("loading");
    setPlacesAttempt((attempt) => attempt + 1);
  }

  return (
    <section
      aria-labelledby="meeting-place-heading"
      className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4"
    >
      <div className="flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-blue-50 text-primary">
          <MapPin aria-hidden="true" className="size-4" />
        </span>
        <h3 className="text-base font-semibold tracking-tight" id="meeting-place-heading">
          Место встречи <span className="font-normal text-muted-foreground">(необязательно)</span>
        </h3>
      </div>

      {geolocationState === "locating" && (
        <output aria-live="polite" className="mt-3 block text-sm text-muted-foreground">
          Определяем ваше местоположение…
        </output>
      )}

      {geolocationState === "unsupported" && (
        <p className="mt-3 text-sm text-muted-foreground">
          Браузер не поддерживает геолокацию. Вы можете продолжить без выбора места.
        </p>
      )}

      {geolocationState === "denied" && (
        <div className="mt-3">
          <p className="text-sm text-muted-foreground">
            Доступ к геолокации запрещён. Разрешите его в браузере или продолжите без выбора места.
          </p>
          <button
            className="mt-2 text-sm font-semibold text-primary hover:underline"
            onClick={retryGeolocation}
            type="button"
          >
            Определить местоположение ещё раз
          </button>
        </div>
      )}

      {geolocationState === "error" && (
        <div className="mt-3">
          <p className="text-sm text-muted-foreground">
            Не удалось определить местоположение. Можно продолжить без выбора места.
          </p>
          <button
            className="mt-2 text-sm font-semibold text-primary hover:underline"
            onClick={retryGeolocation}
            type="button"
          >
            Определить местоположение ещё раз
          </button>
        </div>
      )}

      {geolocationState === "located" && placesState === "loading" && (
        <output aria-live="polite" className="mt-3 block text-sm text-muted-foreground">
          Подбираем места поблизости…
        </output>
      )}

      {geolocationState === "located" && placesState === "error" && (
        <div className="mt-3">
          <p className="text-sm text-muted-foreground">
            Не удалось подобрать места. Можно продолжить без выбора места.
          </p>
          <button
            className="mt-2 text-sm font-semibold text-primary hover:underline"
            onClick={retryPlaces}
            type="button"
          >
            Повторить поиск мест
          </button>
        </div>
      )}

      {geolocationState === "located" && placesState === "ready" && (
        <>
          <h4 className="mt-3 text-sm font-semibold leading-6">
            Вот какие места могут подойти для видеовстречи
            {area ? ` в ${area}` : ""}
          </h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Показаны места в радиусе 2 км от вас. Можно выбрать одно место или продолжить без него.
          </p>
          {places.length === 0 ? (
            <p className="mt-3 rounded-xl bg-white p-3 text-sm text-muted-foreground">
              В радиусе 2 км не нашлось подходящих мест. Можно продолжить без выбора места.
            </p>
          ) : (
            <ul aria-label="Найденные места" className="mt-3 grid gap-2 sm:grid-cols-2">
              {places.map((place) => {
                const isSelected = selectedPlace?.id === place.id;
                return (
                  <li key={place.id}>
                    <button
                      aria-pressed={isSelected}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? "border-primary bg-blue-50 ring-2 ring-primary/15"
                          : "border-slate-200 bg-white hover:border-primary/50 hover:bg-slate-50"
                      }`}
                      onClick={() => onSelect(isSelected ? null : place)}
                      type="button"
                    >
                      <span className="block text-xs font-semibold uppercase tracking-wide text-primary">
                        {formatMeetingPlaceType(place.type)}
                      </span>
                      <span className="mt-1 block text-sm font-semibold">{place.name}</span>
                      {place.address ? (
                        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                          {place.address}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {location ? (
            <MeetingPlacesMap
              onSelect={(place) => onSelect(place)}
              places={places}
              selectedPlace={selectedPlace}
              userLocation={location}
            />
          ) : null}
          {selectedPlace ? (
            <button
              className="mt-3 text-sm font-semibold text-primary hover:underline"
              onClick={() => onSelect(null)}
              type="button"
            >
              Не указывать место
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
