import {
  createGuestBooking,
  getGuestAvailability,
  getGuestPlaces,
  listGuestMeetingTypes,
  type AvailabilityWindow,
  type Booking,
  type CreateBookingRequest,
  type GuestPlacesResponse,
  type MeetingType,
} from "@/generated/api";
import { apiClient } from "@/lib/apiClient";

export async function fetchGuestMeetingTypes(): Promise<MeetingType[]> {
  const result = await listGuestMeetingTypes({ client: apiClient, throwOnError: true });
  return result.data;
}

export async function fetchGuestAvailability(meetingTypeId: string): Promise<AvailabilityWindow> {
  const result = await getGuestAvailability({
    client: apiClient,
    query: { meetingTypeId },
    throwOnError: true,
  });
  return result.data;
}

export class SlotUnavailableError extends Error {
  constructor() {
    super("The selected booking slot is no longer available.");
    this.name = "SlotUnavailableError";
  }
}

export async function createGuestBookingRequest(request: CreateBookingRequest): Promise<Booking> {
  const result = await createGuestBooking({
    client: apiClient,
    body: request,
  });
  if (result.error) {
    if (result.response?.status === 409) {
      throw new SlotUnavailableError();
    }
    throw new Error("Unable to create the booking.");
  }
  if (!result.data) {
    throw new Error("The booking response was empty.");
  }
  return result.data;
}

export class PlacesUnavailableError extends Error {
  constructor() {
    super("Place search is not configured on the server.");
    this.name = "PlacesUnavailableError";
  }
}

export class PlacesUpstreamError extends Error {
  constructor() {
    super("Place search is temporarily unavailable.");
    this.name = "PlacesUpstreamError";
  }
}

export async function fetchGuestPlaces(
  longitude: number,
  latitude: number,
): Promise<GuestPlacesResponse> {
  const result = await getGuestPlaces({
    client: apiClient,
    query: { longitude, latitude },
  });
  if (result.error) {
    if (result.response?.status === 503) {
      throw new PlacesUnavailableError();
    }
    if (result.response?.status === 502) {
      throw new PlacesUpstreamError();
    }
    throw new Error("Unable to load nearby places.");
  }
  if (!result.data) {
    throw new Error("The places response was empty.");
  }
  return result.data;
}
