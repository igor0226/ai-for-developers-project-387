import {
  searchGuestMeetingPlaces,
  type MeetingPlace,
  type MeetingPlaceType,
} from "@/generated/api";
import { apiClient } from "@/lib/apiClient";

export async function fetchGuestMeetingPlaces(
  latitude: number,
  longitude: number,
): Promise<{ area?: string; places: MeetingPlace[] }> {
  const result = await searchGuestMeetingPlaces({
    client: apiClient,
    query: { latitude, longitude },
    throwOnError: true,
  });
  return result.data;
}

export const meetingPlaceTypeLabels: Record<MeetingPlaceType, string> = {
  cafe: "Кафе",
  park: "Парк",
  restaurant: "Ресторан",
  beach: "Пляж",
};

export function formatMeetingPlaceType(type: MeetingPlaceType): string {
  return meetingPlaceTypeLabels[type];
}
