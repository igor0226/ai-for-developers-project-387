import { listUpcomingOwnerBookings, type Booking } from "@/generated/api";
import { apiClient } from "@/lib/apiClient";

export async function fetchUpcomingOwnerBookings(): Promise<Booking[]> {
  const result = await listUpcomingOwnerBookings({
    client: apiClient,
    throwOnError: true,
  });
  return result.data;
}
