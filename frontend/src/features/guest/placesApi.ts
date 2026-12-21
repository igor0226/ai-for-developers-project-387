import {
  searchGuestPlaces,
  type GuestPlacesResponse,
  type PlacesUnavailableError,
  type PlacesUpstreamError,
} from "@/generated/api";
import { apiClient } from "@/lib/apiClient";

export type PlaceSearchQuery = {
  longitude: number;
  latitude: number;
};

export class PlacesSearchError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;

  constructor(status?: number, code?: string) {
    super("Unable to search for places.");
    this.name = "PlacesSearchError";
    this.status = status;
    this.code = code;
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const code = (error as PlacesUnavailableError | PlacesUpstreamError).code;
  return typeof code === "string" ? code : undefined;
}

export async function fetchGuestPlaces({
  longitude,
  latitude,
}: PlaceSearchQuery): Promise<GuestPlacesResponse> {
  const result = await searchGuestPlaces({
    client: apiClient,
    query: { longitude, latitude },
  });
  if (result.error || !result.data) {
    throw new PlacesSearchError(result.response?.status, errorCode(result.error));
  }
  return result.data;
}
