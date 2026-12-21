package dev.calendarbooking.guestbooking;

import dev.calendarbooking.availability.FixedUtcOffset;
import dev.calendarbooking.availability.GuestAvailabilityService;
import dev.calendarbooking.availability.OwnerAvailabilityService;
import dev.calendarbooking.booking.Booking;
import dev.calendarbooking.booking.Booking.MeetingTypeSnapshot;
import dev.calendarbooking.booking.Booking.PlaceSnapshot;
import dev.calendarbooking.booking.BookingIntervalProvider;
import dev.calendarbooking.booking.CreateBookingRequest;
import dev.calendarbooking.meetingtype.MeetingType;
import dev.calendarbooking.meetingtype.MeetingTypeId;
import dev.calendarbooking.meetingtype.MeetingTypeNotFoundException;
import dev.calendarbooking.meetingtype.MeetingTypeService;
import dev.calendarbooking.places.PlaceType;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

@Service
public class GuestBookingService {

    private static final Pattern RFC3339_TIMESTAMP =
            Pattern.compile(
                    "^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?)"
                            + "(Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$");
    private static final DateTimeFormatter LOCAL_TIMESTAMP =
            DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss");
    private static final int PLACE_ID_MAX_LENGTH = 256;
    private static final int PLACE_NAME_MAX_LENGTH = 200;
    private static final int PLACE_ADDRESS_MAX_LENGTH = 500;
    private static final String PLACE_SOURCE = "mapbox";

    private final GuestAvailabilityService guestAvailabilityService;
    private final OwnerAvailabilityService ownerAvailabilityService;
    private final MeetingTypeService meetingTypeService;
    private final BookingIntervalProvider bookingIntervalProvider;
    private final String guestProfileId;
    private final java.time.Clock clock;
    private final List<Booking> bookings = new ArrayList<>();

    public GuestBookingService(
            GuestAvailabilityService guestAvailabilityService,
            OwnerAvailabilityService ownerAvailabilityService,
            MeetingTypeService meetingTypeService,
            BookingIntervalProvider bookingIntervalProvider,
            @Value("${calendar.booking.guest-profile-id:guest-profile}") String guestProfileId,
            java.time.Clock clock) {
        this.guestAvailabilityService = guestAvailabilityService;
        this.ownerAvailabilityService = ownerAvailabilityService;
        this.meetingTypeService = meetingTypeService;
        this.bookingIntervalProvider = bookingIntervalProvider;
        this.guestProfileId = guestProfileId;
        this.clock = clock;
    }

    public Booking create(CreateBookingRequest request) {
        if (request == null
                || request.meetingTypeId() == null
                || !MeetingTypeId.isValid(request.meetingTypeId())) {
            throw new BookingValidationException("A valid meetingTypeId is required.");
        }

        PlaceSnapshot placeSnapshot = parsePlace(request.place());
        ParsedStart parsedStart = parseStartAt(request.startAt());
        String ownerOffset = ownerAvailabilityService.getAvailability().utcOffset();
        if (!parsedStart.offset().equals(ownerOffset)) {
            throw new BookingValidationException("startAt must use the owner's UTC offset.");
        }

        MeetingType meetingType =
                meetingTypeService.listGuestMeetingTypes().stream()
                        .filter(type -> type.id().equals(request.meetingTypeId()))
                        .findFirst()
                        .orElseThrow(
                                () -> new MeetingTypeNotFoundException(request.meetingTypeId()));

        synchronized (bookingIntervalProvider) {
            boolean available =
                    guestAvailabilityService.hasAvailableSlot(
                            request.meetingTypeId(), request.startAt());
            if (!available) {
                throw new BookingSlotUnavailableException();
            }

            Instant startInstant = toInstant(parsedStart.localDateTime(), ownerOffset);
            Instant endInstant = startInstant.plusSeconds(meetingType.duration() * 60L);
            LocalDateTime endLocalDateTime =
                    parsedStart.localDateTime().plusMinutes(meetingType.duration());
            String endAt = LOCAL_TIMESTAMP.format(endLocalDateTime) + ownerOffset;
            Booking booking =
                    new Booking(
                            UUID.randomUUID().toString(),
                            new MeetingTypeSnapshot(
                                    meetingType.id(),
                                    meetingType.title(),
                                    meetingType.description(),
                                    meetingType.duration()),
                            guestProfileId,
                            request.startAt(),
                            endAt,
                            placeSnapshot);

            bookingIntervalProvider.addInterval(startInstant, endInstant);
            bookings.add(booking);
            return booking;
        }
    }

    /**
     * Query for the owner booking view: future records with immutable meeting type snapshots,
     * ordered by their selected start time.
     */
    public List<Booking> findUpcomingBookings() {
        synchronized (bookingIntervalProvider) {
            return bookings.stream()
                    .filter(booking -> toInstant(booking.startAt()).isAfter(clock.instant()))
                    .sorted(Comparator.comparing(booking -> toInstant(booking.startAt())))
                    .toList();
        }
    }

    private static PlaceSnapshot parsePlace(JsonNode place) {
        if (place == null || place.isNull()) {
            return null;
        }
        if (!place.isObject()) {
            throw new BookingValidationException("Place must be an object.");
        }

        String id = requiredText(place, "id", PLACE_ID_MAX_LENGTH);
        String name = requiredText(place, "name", PLACE_NAME_MAX_LENGTH);
        String address = optionalAddress(place);
        double longitude = requiredCoordinate(place, "longitude", -180.0, 180.0);
        double latitude = requiredCoordinate(place, "latitude", -90.0, 90.0);
        JsonNode typeNode = place.get("type");
        PlaceType type =
                typeNode != null && typeNode.isString()
                        ? PlaceType.fromValue(typeNode.asString())
                        : null;
        if (type == null) {
            throw new BookingValidationException("Place type is invalid.");
        }
        JsonNode sourceNode = place.get("source");
        if (sourceNode == null
                || !sourceNode.isString()
                || !PLACE_SOURCE.equals(sourceNode.asString())) {
            throw new BookingValidationException("Place source must be mapbox.");
        }

        return new PlaceSnapshot(id, name, address, longitude, latitude, type, PLACE_SOURCE);
    }

    private static String requiredText(JsonNode place, String field, int maxLength) {
        JsonNode valueNode = place.get(field);
        if (valueNode == null || !valueNode.isString()) {
            throw new BookingValidationException("Place " + field + " must be a non-empty string.");
        }
        String value = valueNode.asString();
        validatePlaceText(value, field, maxLength);
        return value;
    }

    private static String optionalAddress(JsonNode place) {
        JsonNode valueNode = place.get("address");
        if (valueNode == null || valueNode.isNull()) {
            return null;
        }
        if (!valueNode.isString()) {
            throw new BookingValidationException("Place address must be a non-empty string.");
        }
        String value = valueNode.asString();
        validatePlaceText(value, "address", PLACE_ADDRESS_MAX_LENGTH);
        return value;
    }

    private static void validatePlaceText(String value, String field, int maxLength) {
        int characterCount = value.codePointCount(0, value.length());
        if (value.isBlank() || characterCount > maxLength) {
            throw new BookingValidationException(
                    "Place " + field + " must contain 1–" + maxLength + " non-blank characters.");
        }
    }

    private static double requiredCoordinate(
            JsonNode place, String field, double minimum, double maximum) {
        JsonNode valueNode = place.get(field);
        if (valueNode == null || !valueNode.isNumber()) {
            throw new BookingValidationException("Place " + field + " must be a valid coordinate.");
        }
        double value = valueNode.doubleValue();
        if (!Double.isFinite(value) || value < minimum || value > maximum) {
            throw new BookingValidationException(
                    "Place " + field + " is outside the valid coordinate range.");
        }
        return value;
    }

    private static ParsedStart parseStartAt(String startAt) {
        if (startAt == null) {
            throw new BookingValidationException("A valid RFC 3339 startAt is required.");
        }
        Matcher matcher = RFC3339_TIMESTAMP.matcher(startAt);
        if (!matcher.matches()) {
            throw new BookingValidationException("A valid RFC 3339 startAt is required.");
        }
        try {
            return new ParsedStart(
                    LocalDateTime.parse(matcher.group(1), DateTimeFormatter.ISO_LOCAL_DATE_TIME),
                    matcher.group(2));
        } catch (DateTimeParseException exception) {
            throw new BookingValidationException("A valid RFC 3339 startAt is required.");
        }
    }

    private static Instant toInstant(String startAt) {
        ParsedStart parsedStart = parseStartAt(startAt);
        return toInstant(parsedStart.localDateTime(), parsedStart.offset());
    }

    private static Instant toInstant(LocalDateTime localDateTime, String offset) {
        long offsetSeconds = FixedUtcOffset.parse(offset).totalSeconds();
        return localDateTime.toInstant(ZoneOffset.UTC).minusSeconds(offsetSeconds);
    }

    private record ParsedStart(LocalDateTime localDateTime, String offset) {}
}
