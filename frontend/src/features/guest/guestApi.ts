import {
  createGuestBooking,
  getGuestAvailability,
  listGuestMeetingTypes,
  type AvailabilityWindow,
  type Booking,
  type CreateBookingRequest,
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
