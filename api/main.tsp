import "@typespec/http";
import "@typespec/openapi3";

using TypeSpec.Http;

@service(#{ title: "Calendar Booking API" })
namespace CalendarBooking;

@route("/health")
@get
op getHealth(): HealthResponse;

@route("/api/v1/guest/meeting-types")
@get
/** Public guest URL; returns only active meeting types. No authentication is required. */
op listGuestMeetingTypes(): MeetingType[];

@route("/api/v1/guest/availability")
@get
/** Public guest URL; an unknown or inactive meeting type returns 404. */
op getGuestAvailability(
  @query meetingTypeId: MeetingTypeId,
): AvailabilityWindow | BadRequestResponse | NotFoundResponse;

@route("/api/v1/guest/places")
@get
/**
 * Public guest URL; coordinates are used only for this search and are not logged
 * or stored. Categories, radius, sort order and result limit are fixed by the backend.
 * Missing server Mapbox credentials return 503; upstream failure or timeout returns 502.
 */
op getGuestPlaces(
  @query longitude: float64,
  @query latitude: float64,
): GuestPlacesResponse
  | BadRequestResponse
  | PlacesUnavailableResponse
  | PlacesUpstreamErrorResponse;

@route("/api/v1/guest/bookings")
@post
/**
 * Public guest URL; no authentication or guest personal data is required.
 * Creation is serialized within the service process so conflicting requests
 * cannot both succeed. A stale or overlapping start returns 409.
 */
op createGuestBooking(
  @body request: CreateBookingRequest,
): CreatedBookingResponse
  | BadRequestResponse
  | NotFoundResponse
  | SlotUnavailableResponse;

@route("/api/v1/owner/meeting-types")
@get
/** Public owner URL; returns active and inactive types. No authentication is required. */
op listOwnerMeetingTypes(): MeetingType[];

@route("/api/v1/owner/meeting-types")
@post
/** Public owner URL; a newly created type is active. No authentication is required. */
op createOwnerMeetingType(
  @body request: CreateMeetingTypeRequest,
): CreatedMeetingTypeResponse | BadRequestResponse;

@route("/api/v1/owner/meeting-types/{id}")
@patch
/** Public owner URL; omitted properties are unchanged and inactive types remain in history. */
op updateOwnerMeetingType(
  @path id: MeetingTypeId,
  @body request: UpdateMeetingTypeRequest,
): MeetingType | BadRequestResponse | NotFoundResponse;

@route("/api/v1/owner/availability")
@get
/** Public owner URL; no authentication is required. */
op getOwnerAvailability(): OwnerAvailability;

@route("/api/v1/owner/availability")
@put
/** Public owner URL; replaces the entire weekly schedule and fixed UTC offset. */
op replaceOwnerAvailability(
  @body request: ReplaceOwnerAvailabilityRequest,
): OwnerAvailability | BadRequestResponse;

@route("/api/v1/owner/bookings")
@get
/** Public owner URL; returns only future bookings in ascending startAt order. */
op listUpcomingOwnerBookings(): Booking[];

model HealthResponse {
  status: "ok";
}

/**
 * Stable URL-safe identifier assigned by the caller when a meeting type is
 * created. Meeting types are not physically deleted.
 */
@minLength(1)
@maxLength(64)
@pattern("^[A-Za-z0-9_-]+$")
scalar MeetingTypeId extends string;

/** A calendar date in ISO 8601 YYYY-MM-DD form, interpreted in the owner's calendar. */
@format("date")
scalar CalendarDate extends string;

/** Local wall-clock time in 24-hour HH:mm form. */
@pattern("^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")
scalar LocalTime extends string;

/**
 * An RFC 3339 timestamp carrying the owner's configured fixed UTC offset.
 * The offset is not a time zone and never changes for daylight saving time.
 */
@format("date-time")
scalar OwnerTimestamp extends string;

/**
 * A fixed UTC offset in signed HH:mm form (RFC 3339 offset syntax). It remains
 * constant year-round; daylight-saving transitions are not applied.
 */
@pattern("^[+-](?:[01][0-9]|2[0-3]):[0-5][0-9]$")
scalar FixedUtcOffset extends string;

model MeetingType {
  id: MeetingTypeId;
  @minLength(1)
  @maxLength(100)
  title: string;
  @maxLength(1000)
  description?: string;
  @minValue(5)
  @maxValue(480)
  duration: int32;
  isActive: boolean;
}

/**
 * Creating a meeting type makes it active. Its caller-supplied ID is stable
 * and unique within this single calendar.
 */
model CreateMeetingTypeRequest {
  id: MeetingTypeId;
  @minLength(1)
  @maxLength(100)
  title: string;
  @maxLength(1000)
  description?: string;
  @minValue(5)
  @maxValue(480)
  duration: int32;
}

/** Omitted fields are left unchanged; setting isActive false keeps past bookings. */
model UpdateMeetingTypeRequest {
  @minLength(1)
  @maxLength(100)
  title?: string;
  @maxLength(1000)
  description?: string;
  @minValue(5)
  @maxValue(480)
  duration?: int32;
  isActive?: boolean;
}

model CreatedMeetingTypeResponse {
  @statusCode statusCode: 201;
  @body body: MeetingType;
}

/**
 * Each date is in the inclusive 14-calendar-date window from today through
 * today + 13, using the owner's calendar. Every date is returned, including
 * dates with no available starts. Starts are local 5-minute boundaries,
 * exclude past starts today, fit the selected duration wholly within one
 * availability interval, and do not overlap an existing booking.
 */
model AvailabilityWindow {
  startDate: CalendarDate;
  endDate: CalendarDate;
  @minItems(14)
  @maxItems(14)
  days: AvailabilityDay[];
}

model AvailabilityDay {
  date: CalendarDate;
  slots: AvailableSlot[];
}

/** RFC 3339 start timestamp with the owner's fixed UTC offset. */
model AvailableSlot {
  startAt: OwnerTimestamp;
}

model CreateBookingRequest {
  meetingTypeId: MeetingTypeId;
  /** Must be one of the currently available starts and use the owner's offset. */
  startAt: OwnerTimestamp;
  /** Optional meeting place selected by the guest. */
  place?: PlaceSnapshot;
}

/**
 * A booking preserves the meeting type's title, optional description, and
 * duration as they were when the booking was created. The guest profile is the
 * stable ID of the single preconfigured "Guest" profile; guest personal data
 * is not part of this API.
 */
model Booking {
  bookingId: string;
  meetingTypeSnapshot: MeetingTypeSnapshot;
  guestProfileId: string;
  startAt: OwnerTimestamp;
  /** Computed by the service from startAt and the snapshotted duration. */
  endAt: OwnerTimestamp;
  /** Immutable meeting place snapshot; omitted when the guest did not choose a place. */
  place?: PlaceSnapshot;
}

model MeetingTypeSnapshot {
  id: MeetingTypeId;
  title: string;
  description?: string;
  duration: int32;
}

model CreatedBookingResponse {
  @statusCode statusCode: 201;
  @body body: Booking;
}

/**
 * The owner's weekly recurring availability. Weekdays use ISO 8601 numbering
 * (Monday = 1 through Sunday = 7); intervals use local HH:mm and have an
 * exclusive end. Intervals for the same day must not overlap. No per-date
 * exceptions or daylight-saving transitions are supported.
 */
model OwnerAvailability {
  utcOffset: FixedUtcOffset;
  intervals: WeeklyAvailabilityInterval[];
}

model ReplaceOwnerAvailabilityRequest {
  utcOffset: FixedUtcOffset;
  intervals: WeeklyAvailabilityInterval[];
}

/** Each interval must have start < end; intervals for a weekday must not overlap. */
model WeeklyAvailabilityInterval {
  @minValue(1)
  @maxValue(7)
  weekday: int32;
  start: LocalTime;
  end: LocalTime;
}

model BadRequestResponse {
  @statusCode statusCode: 400;
  @body body: InvalidRequestError;
}

model NotFoundResponse {
  @statusCode statusCode: 404;
  @body body: ResourceNotFoundError;
}

model SlotUnavailableResponse {
  @statusCode statusCode: 409;
  @body body: SlotUnavailableError;
}

/** Stable error body for syntactically invalid input or failed validation. */
model InvalidRequestError {
  code: "INVALID_REQUEST";
  message: string;
}

/** Stable error body for an unknown or inactive resource where applicable. */
model ResourceNotFoundError {
  code: "RESOURCE_NOT_FOUND";
  message: string;
}

/** Returned when a selected start has become stale or overlaps a booking. */
model SlotUnavailableError {
  code: "SLOT_UNAVAILABLE";
  message: string;
}

union PlaceType {
  cafe: "cafe",
  park: "park",
  restaurant: "restaurant",
  beach: "beach",
}

/**
 * Immutable snapshot of the place selected for a booking. The guest's source
 * coordinates, areaName, distanceMeters and unselected search results are not
 * part of it; address is omitted when absent.
 */
model PlaceSnapshot {
  @minLength(1)
  @maxLength(256)
  id: string;
  @minLength(1)
  @maxLength(200)
  name: string;
  @minLength(1)
  @maxLength(500)
  address?: string;
  @minValue(-180)
  @maxValue(180)
  longitude: float64;
  @minValue(-90)
  @maxValue(90)
  latitude: float64;
  type: PlaceType;
  source: "mapbox";
}

/**
 * A nearby place found through Mapbox. The address is omitted when Mapbox has
 * no address for the place; distanceMeters is computed by the backend.
 */
model GuestPlace {
  id: string;
  name: string;
  address?: string;
  longitude: float64;
  latitude: float64;
  type: PlaceType;
  distanceMeters: int32;
}

/**
 * Fixed search results: up to 10 places within 2 km, sorted by distance.
 * areaName is the reverse-geocoded place or region, and is omitted when unknown.
 */
model GuestPlacesResponse {
  areaName?: string;
  places: GuestPlace[];
}

model PlacesUnavailableResponse {
  @statusCode statusCode: 503;
  @body body: PlacesUnavailableError;
}

model PlacesUpstreamErrorResponse {
  @statusCode statusCode: 502;
  @body body: PlacesUpstreamError;
}

model PlacesUnavailableError {
  code: "PLACES_UNAVAILABLE";
  message: string;
}

model PlacesUpstreamError {
  code: "PLACES_UPSTREAM_ERROR";
  message: string;
}
