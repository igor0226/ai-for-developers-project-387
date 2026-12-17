import {
  getOwnerAvailability,
  replaceOwnerAvailability,
  type OwnerAvailability,
  type ReplaceOwnerAvailabilityRequest,
} from "@/generated/api";
import { apiClient } from "@/lib/apiClient";

export async function fetchOwnerAvailability(): Promise<OwnerAvailability> {
  const result = await getOwnerAvailability({ client: apiClient });
  if (result.error || !result.data) {
    throw new Error("Could not load owner availability");
  }
  return result.data;
}

export async function saveOwnerAvailability(
  schedule: ReplaceOwnerAvailabilityRequest,
): Promise<OwnerAvailability> {
  const result = await replaceOwnerAvailability({
    client: apiClient,
    body: schedule,
  });
  if (result.error || !result.data) {
    throw new Error("Could not save owner availability");
  }
  return result.data;
}
