import {
  createOwnerMeetingType as createOwnerMeetingTypeOperation,
  listOwnerMeetingTypes,
  updateOwnerMeetingType as updateOwnerMeetingTypeOperation,
  type CreateMeetingTypeRequest,
  type MeetingType,
  type UpdateMeetingTypeRequest,
} from "@/generated/api";
import { apiClient } from "@/lib/apiClient";

type OperationResult<T> = {
  data?: T;
  error?: unknown;
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return fallback;
}

function requireData<T>(result: OperationResult<T>, fallback: string): T {
  if (result.error) {
    throw new Error(getErrorMessage(result.error, fallback));
  }
  if (!result.data) {
    throw new Error(fallback);
  }
  return result.data;
}

export async function fetchOwnerMeetingTypes(): Promise<MeetingType[]> {
  const result = await listOwnerMeetingTypes({ client: apiClient });
  return requireData(result, "Не удалось загрузить типы встреч.");
}

export async function createOwnerMeetingType(
  request: CreateMeetingTypeRequest,
): Promise<MeetingType> {
  const result = await createOwnerMeetingTypeOperation({
    client: apiClient,
    body: request,
  });
  return requireData(result, "Не удалось сохранить тип встречи. Проверьте поля и повторите.");
}

export async function updateOwnerMeetingType(
  id: string,
  request: UpdateMeetingTypeRequest,
): Promise<MeetingType> {
  const result = await updateOwnerMeetingTypeOperation({
    client: apiClient,
    path: { id },
    body: request,
  });
  return requireData(result, "Не удалось изменить тип встречи.");
}
