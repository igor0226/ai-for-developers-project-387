import { useEffect, useRef } from "react";
import type { Map as MapboxMap } from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import type { MeetingPlace, MeetingPlaceType } from "@/generated/api";

type UserLocation = {
  latitude: number;
  longitude: number;
};

type MeetingPlacesMapProps = {
  places: MeetingPlace[];
  userLocation: UserLocation;
  selectedPlace: MeetingPlace | null;
  onSelect: (place: MeetingPlace) => void;
};

const markerColors: Record<MeetingPlaceType, string> = {
  cafe: "#2563eb",
  park: "#16a34a",
  restaurant: "#d97706",
  beach: "#0891b2",
};

export function MeetingPlacesMap({
  places,
  userLocation,
  selectedPlace,
  onSelect,
}: MeetingPlacesMapProps) {
  const containerRef = useRef<HTMLElement>(null);
  const markersRef = useRef<Array<{ element: HTMLElement; placeId: string }>>([]);
  const onSelectRef = useRef(onSelect);
  const mapToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !mapToken) {
      return;
    }

    let cancelled = false;
    let map: MapboxMap | null = null;
    const markers: Array<{ element: HTMLElement; placeId: string }> = [];

    void import("mapbox-gl")
      .then(({ default: mapboxgl }) => {
        if (cancelled) {
          return;
        }
        mapboxgl.accessToken = mapToken;
        map = new mapboxgl.Map({
          container,
          style: "mapbox://styles/mapbox/streets-v12",
          center: [userLocation.longitude, userLocation.latitude],
          zoom: 13,
        });

        const bounds = new mapboxgl.LngLatBounds();
        bounds.extend([userLocation.longitude, userLocation.latitude]);
        new mapboxgl.Marker({ color: "#111827" })
          .setLngLat([userLocation.longitude, userLocation.latitude])
          .setPopup(new mapboxgl.Popup({ offset: 25 }).setText("Вы здесь"))
          .addTo(map);

        for (const place of places) {
          const marker = new mapboxgl.Marker({ color: markerColors[place.type] })
            .setLngLat([place.longitude, place.latitude])
            .setPopup(
              new mapboxgl.Popup({ offset: 25 }).setText(
                `${place.name}${place.address ? ` — ${place.address}` : ""}`,
              ),
            )
            .addTo(map);
          const element = marker.getElement();
          element.addEventListener("click", () => onSelectRef.current(place));
          markers.push({ element, placeId: place.id });
          markersRef.current = markers;
          bounds.extend([place.longitude, place.latitude]);
        }

        if (places.length > 0) {
          map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
        }
      })
      .catch(() => {
        // The place list remains usable when the map cannot be loaded.
      });

    return () => {
      cancelled = true;
      markersRef.current = [];
      map?.remove();
    };
  }, [mapToken, places, userLocation.latitude, userLocation.longitude]);

  useEffect(() => {
    for (const marker of markersRef.current) {
      const isSelected = marker.placeId === selectedPlace?.id;
      marker.element.classList.toggle("ring-4", isSelected);
      marker.element.classList.toggle("ring-blue-500/50", isSelected);
      marker.element.classList.toggle("rounded-full", isSelected);
    }
  }, [selectedPlace?.id]);

  if (!mapToken) {
    return null;
  }

  return (
    <section
      aria-label="Карта мест для видеовстречи"
      className="mt-4 h-72 w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100"
      ref={containerRef}
    />
  );
}
