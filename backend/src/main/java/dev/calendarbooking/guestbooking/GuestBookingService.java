package dev.calendarbooking.guestbooking;

import dev.calendarbooking.availability.FixedUtcOffset;
import dev.calendarbooking.availability.GuestAvailabilityService;
import dev.calendarbooking.availability.OwnerAvailabilityService;
import dev.calendarbooking.booking.Booking;
import dev.calendarbooking.booking.Booking.MeetingTypeSnapshot;
import dev.calendarbooking.booking.BookingIntervalProvider;
import dev.calendarbooking.booking.CreateBookingRequest;
import dev.calendarbooking.meetingplace.MeetingPlace;
import dev.calendarbooking.meetingtype.MeetingType;
import dev.calendarbooking.meetingtype.MeetingTypeId;
import dev.calendarbooking.meetingtype.MeetingTypeNotFoundException;
import dev.calendarbooking.meetingtype.MeetingTypeService;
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

@Service
public class GuestBookingService {

    private static final Pattern RFC3339_TIMESTAMP =
            Pattern.compile(
                    "^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?)"
                            + "(Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$");
    private static final DateTimeFormatter LOCAL_TIMESTAMP =
            DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss");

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
        MeetingPlace meetingPlace = validateMeetingPlace(request.meetingPlace());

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
                            meetingPlace);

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

    private static MeetingPlace validateMeetingPlace(MeetingPlace place) {
        if (place == null) {
            return null;
        }
        if (place.id() == null
                || place.id().isBlank()
                || place.id().codePointCount(0, place.id().length()) > 256) {
            throw new BookingValidationException("A valid meetingPlace.id is required.");
        }
        if (place.name() == null
                || place.name().isBlank()
                || place.name().codePointCount(0, place.name().length()) > 200) {
            throw new BookingValidationException("A valid meetingPlace.name is required.");
        }
        if (place.address() != null
                && place.address().codePointCount(0, place.address().length()) > 500) {
            throw new BookingValidationException(
                    "meetingPlace.address must contain at most 500 characters.");
        }
        if (place.latitude() == null
                || !Double.isFinite(place.latitude())
                || place.latitude() < -90.0
                || place.latitude() > 90.0) {
            throw new BookingValidationException("A valid meetingPlace.latitude is required.");
        }
        if (place.longitude() == null
                || !Double.isFinite(place.longitude())
                || place.longitude() < -180.0
                || place.longitude() > 180.0) {
            throw new BookingValidationException("A valid meetingPlace.longitude is required.");
        }
        if (place.type() == null) {
            throw new BookingValidationException("A valid meetingPlace.type is required.");
        }
        if (!MeetingPlace.SOURCE_MAPBOX.equals(place.source())) {
            throw new BookingValidationException("meetingPlace.source must be mapbox.");
        }
        return place;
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
