import { useEffect, useRef, useState } from "react";
import type { Map as MapboxMap, Marker as MapboxMarker } from "mapbox-gl";
import type { GuestPlace } from "@/generated/api/types.gen";

const SEARCH_RADIUS_METERS = 2000;
const SEARCH_AREA_SOURCE_ID = "guest-search-area";
const SEARCH_AREA_FILL_LAYER_ID = "guest-search-area-fill";
const SEARCH_AREA_OUTLINE_LAYER_ID = "guest-search-area-outline";
const MAP_STYLE = "mapbox://styles/mapbox/streets-v12";
const MISSING_TOKEN_MESSAGE =
  "Карта недоступна: не задан публичный токен Mapbox. Поиск мест и список работают.";
const MAP_FAILED_MESSAGE = "Не удалось показать карту. Список мест остаётся доступным.";

type Coordinates = {
  longitude: number;
  latitude: number;
};

type GuestPlacesMapProps = {
  places: GuestPlace[];
  origin: Coordinates;
  selectedPlaceId: string | null;
  onSelectPlace: (place: GuestPlace) => void;
};

type MarkerEntry = {
  element: HTMLButtonElement;
  marker: MapboxMarker;
};

type MapWithMarkerTracking = MapboxMap & {
  markers?: MapboxMarker[];
};

function markerLabel(place: GuestPlace): string {
  return `Выбрать место: ${place.name}`;
}

function applyMarkerState(element: HTMLButtonElement, selected: boolean) {
  element.setAttribute("aria-pressed", String(selected));
  element.dataset.selected = String(selected);
  element.style.borderColor = selected ? "#1d4ed8" : "#ffffff";
  element.style.backgroundColor = selected ? "#1d4ed8" : "#2563eb";
  element.style.transform = selected ? "scale(1.25)" : "scale(1)";
}

function createMarkerElement(place: GuestPlace): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "map-place-marker";
  element.setAttribute("aria-label", markerLabel(place));
  element.title = place.name;
  element.style.width = "28px";
  element.style.height = "28px";
  element.style.padding = "0";
  element.style.borderRadius = "9999px";
  element.style.border = "3px solid #ffffff";
  element.style.backgroundColor = "#2563eb";
  element.style.boxShadow = "0 2px 8px rgba(15, 23, 42, 0.35)";
  element.style.cursor = "pointer";
  element.style.transition = "transform 120ms ease, background-color 120ms ease";
  applyMarkerState(element, false);
  return element;
}

function createSearchAreaFeature(longitude: number, latitude: number) {
  const earthRadiusMeters = 6371000;
  const angularDistance = SEARCH_RADIUS_METERS / earthRadiusMeters;
  const latitudeRadians = (latitude * Math.PI) / 180;
  const longitudeRadians = (longitude * Math.PI) / 180;
  const points: [number, number][] = [];

  for (let step = 0; step < 64; step += 1) {
    const bearing = (step / 64) * Math.PI * 2;
    const destinationLatitude = Math.asin(
      Math.sin(latitudeRadians) * Math.cos(angularDistance) +
        Math.cos(latitudeRadians) * Math.sin(angularDistance) * Math.cos(bearing),
    );
    const destinationLongitude =
      longitudeRadians +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latitudeRadians),
        Math.cos(angularDistance) - Math.sin(latitudeRadians) * Math.sin(destinationLatitude),
      );
    points.push([(destinationLongitude * 180) / Math.PI, (destinationLatitude * 180) / Math.PI]);
  }
  points.push(points[0]);

  return {
    type: "Feature" as const,
    properties: {},
    geometry: {
      type: "Polygon" as const,
      coordinates: [points],
    },
  };
}

export function GuestPlacesMap({
  places,
  origin,
  selectedPlaceId,
  onSelectPlace,
}: GuestPlacesMapProps) {
  const accessToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN?.trim() ?? "";
  const hasToken = accessToken.length > 0;
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapboxMap | null>(null);
  const markersRef = useRef(new Map<string, MarkerEntry>());
  const onSelectPlaceRef = useRef(onSelectPlace);
  const selectedPlaceIdRef = useRef(selectedPlaceId);

  useEffect(() => {
    onSelectPlaceRef.current = onSelectPlace;
  }, [onSelectPlace]);

  useEffect(() => {
    selectedPlaceIdRef.current = selectedPlaceId;
  }, [selectedPlaceId]);

  useEffect(() => {
    if (!hasToken) {
      return;
    }
    const container = containerRef.current;
    if (!container) {
      return;
    }

    let active = true;
    let map: MapWithMarkerTracking | null = null;
    const markerEntries: MarkerEntry[] = [];

    const destroyMap = () => {
      for (const { marker, element } of markerEntries) {
        marker.remove();
        element.remove();
      }
      markerEntries.length = 0;
      markersRef.current.clear();
      if (map) {
        const currentMap = map;
        map = null;
        if (mapRef.current === currentMap) {
          mapRef.current = null;
        }
        currentMap.remove();
      }
    };

    const fail = () => {
      if (!active) {
        return;
      }
      active = false;
      destroyMap();
      setFailed(true);
    };

    const initializeMap = async () => {
      try {
        const [mapboxModule] = await Promise.all([
          import("mapbox-gl"),
          import("mapbox-gl/dist/mapbox-gl.css"),
        ]);
        if (!active) {
          return;
        }
        const mapboxglRuntime = mapboxModule.default;
        if (!mapboxglRuntime.supported()) {
          fail();
          return;
        }

        const createdMap = new mapboxglRuntime.Map({
          container,
          accessToken,
          style: MAP_STYLE,
          center: [origin.longitude, origin.latitude],
          zoom: 12,
        }) as MapWithMarkerTracking;
        map = createdMap;
        mapRef.current = createdMap;

        createdMap.on("error", fail);
        createdMap.on("load", () => {
          if (!active || !map) {
            return;
          }
          map.addSource(SEARCH_AREA_SOURCE_ID, {
            type: "geojson",
            data: createSearchAreaFeature(origin.longitude, origin.latitude),
          });
          map.addLayer({
            id: SEARCH_AREA_FILL_LAYER_ID,
            type: "fill",
            source: SEARCH_AREA_SOURCE_ID,
            paint: {
              "fill-color": "#2563eb",
              "fill-opacity": 0.08,
            },
          });
          map.addLayer({
            id: SEARCH_AREA_OUTLINE_LAYER_ID,
            type: "line",
            source: SEARCH_AREA_SOURCE_ID,
            paint: {
              "line-color": "#2563eb",
              "line-width": 2,
            },
          });
        });

        const currentSelectedPlaceId = selectedPlaceIdRef.current;
        for (const place of places) {
          const element = createMarkerElement(place);
          applyMarkerState(element, place.id === currentSelectedPlaceId);
          element.addEventListener("click", () => {
            onSelectPlaceRef.current(place);
          });
          const marker = new mapboxglRuntime.Marker({ element })
            .setLngLat([place.longitude, place.latitude])
            .addTo(createdMap);
          markerEntries.push({ element, marker });
          markersRef.current.set(place.id, { element, marker });
        }
        if (currentSelectedPlaceId) {
          const selectedPlace = places.find((place) => place.id === currentSelectedPlaceId);
          if (selectedPlace) {
            createdMap.setCenter([selectedPlace.longitude, selectedPlace.latitude]);
          }
        }
      } catch {
        fail();
      }
    };

    void initializeMap();

    return () => {
      active = false;
      destroyMap();
    };
  }, [accessToken, hasToken, origin.latitude, origin.longitude, places]);

  // Mapbox is an external system: its marker highlight and viewport must follow the controlled selection.
  /* oxlint-disable react-you-might-not-need-an-effect/no-event-handler */
  useEffect(() => {
    for (const [placeId, { element }] of markersRef.current) {
      applyMarkerState(element, placeId === selectedPlaceId);
    }
    if (!selectedPlaceId) {
      return;
    }
    const selectedPlace = places.find((place) => place.id === selectedPlaceId);
    const map = mapRef.current;
    if (selectedPlace && map) {
      map.setCenter([selectedPlace.longitude, selectedPlace.latitude]);
    }
  }, [places, selectedPlaceId]);
  /* oxlint-enable react-you-might-not-need-an-effect/no-event-handler */

  if (!hasToken) {
    return (
      <section
        aria-label="Карта мест рядом"
        className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700"
      >
        <p>{MISSING_TOKEN_MESSAGE}</p>
      </section>
    );
  }

  if (failed) {
    return (
      <section
        aria-label="Карта мест рядом"
        className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700"
      >
        <p>{MAP_FAILED_MESSAGE}</p>
      </section>
    );
  }

  return (
    <section
      aria-label="Карта мест рядом"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100"
    >
      <div className="h-72 w-full lg:h-[28rem]" ref={containerRef} />
      <p className="border-t border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600">
        Область поиска: 2 км вокруг вас
      </p>
    </section>
  );
}
