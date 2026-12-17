package dev.calendarbooking.availability;

import dev.calendarbooking.availability.OwnerAvailabilityService.OwnerAvailability;
import dev.calendarbooking.availability.OwnerAvailabilityService.WeeklyAvailabilityInterval;
import dev.calendarbooking.booking.BookingIntervalProvider;
import dev.calendarbooking.booking.BookingIntervalProvider.BookingInterval;
import dev.calendarbooking.meetingtype.MeetingType;
import dev.calendarbooking.meetingtype.MeetingTypeId;
import dev.calendarbooking.meetingtype.MeetingTypeNotFoundException;
import dev.calendarbooking.meetingtype.MeetingTypeService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class GuestAvailabilityService {

    private static final DateTimeFormatter LOCAL_TIME_FORMAT =
            DateTimeFormatter.ofPattern("HH:mm:ss");

    private final OwnerAvailabilityService ownerAvailabilityService;
    private final MeetingTypeService meetingTypeService;
    private final BookingIntervalProvider bookingIntervalProvider;
    private final Clock clock;

    public GuestAvailabilityService(
            OwnerAvailabilityService ownerAvailabilityService,
            MeetingTypeService meetingTypeService,
            BookingIntervalProvider bookingIntervalProvider,
            Clock clock) {
        this.ownerAvailabilityService = ownerAvailabilityService;
        this.meetingTypeService = meetingTypeService;
        this.bookingIntervalProvider = bookingIntervalProvider;
        this.clock = clock;
    }

    public AvailabilityWindow getAvailability(String meetingTypeId) {
        if (!MeetingTypeId.isValid(meetingTypeId)) {
            throw new InvalidGuestAvailabilityRequestException();
        }

        MeetingType meetingType =
                meetingTypeService.listGuestMeetingTypes().stream()
                        .filter(type -> type.id().equals(meetingTypeId))
                        .findFirst()
                        .orElseThrow(() -> new MeetingTypeNotFoundException(meetingTypeId));
        OwnerAvailability ownerAvailability = ownerAvailabilityService.getAvailability();
        String offset = ownerAvailability.utcOffset();
        long offsetSeconds = FixedUtcOffset.parse(offset).totalSeconds();
        Instant now = clock.instant();
        LocalDate today = ownerLocalDateTime(now, offsetSeconds).toLocalDate();
        List<BookingInterval> bookings = bookingIntervalProvider.findAll();
        List<AvailabilityDay> days = new ArrayList<>(14);

        for (int dayOffset = 0; dayOffset < 14; dayOffset++) {
            LocalDate date = today.plusDays(dayOffset);
            days.add(
                    new AvailabilityDay(
                            date.toString(),
                            findSlots(
                                    date,
                                    today,
                                    meetingType.duration(),
                                    ownerAvailability.intervals(),
                                    bookings,
                                    offset,
                                    offsetSeconds,
                                    now)));
        }

        return new AvailabilityWindow(today.toString(), today.plusDays(13).toString(), days);
    }

    public boolean hasAvailableSlot(String meetingTypeId, String startAt) {
        return getAvailability(meetingTypeId).days().stream()
                .map(AvailabilityDay::slots)
                .flatMap(List::stream)
                .map(AvailableSlot::startAt)
                .anyMatch(startAt::equals);
    }

    private static List<AvailableSlot> findSlots(
            LocalDate date,
            LocalDate today,
            int durationMinutes,
            List<WeeklyAvailabilityInterval> intervals,
            List<BookingInterval> bookings,
            String offset,
            long offsetSeconds,
            Instant now) {
        List<AvailableSlot> slots = new ArrayList<>();
        int weekday = date.getDayOfWeek().getValue();

        for (WeeklyAvailabilityInterval interval : intervals) {
            if (interval.weekday() != weekday) {
                continue;
            }

            int intervalStart = minuteOfDay(LocalTime.parse(interval.start()));
            int intervalEnd = minuteOfDay(LocalTime.parse(interval.end()));
            int firstStart = intervalStart + ((5 - intervalStart % 5) % 5);
            for (int startMinute = firstStart;
                    startMinute + durationMinutes <= intervalEnd;
                    startMinute += 5) {
                LocalTime startTime = LocalTime.of(startMinute / 60, startMinute % 60);
                LocalTime endTime = startTime.plusMinutes(durationMinutes);
                Instant startAt = ownerTimestamp(date, startTime, offsetSeconds);
                Instant endAt = ownerTimestamp(date, endTime, offsetSeconds);

                if (date.equals(today) && startAt.isBefore(now)) {
                    continue;
                }
                if (overlapsBooking(startAt, endAt, bookings)) {
                    continue;
                }

                slots.add(
                        new AvailableSlot(
                                date + "T" + startTime.format(LOCAL_TIME_FORMAT) + offset));
            }
        }

        return List.copyOf(slots);
    }

    private static boolean overlapsBooking(
            Instant startAt, Instant endAt, List<BookingInterval> bookings) {
        return bookings.stream()
                .anyMatch(booking ->
                        startAt.isBefore(booking.endAt()) && booking.startAt().isBefore(endAt));
    }

    private static int minuteOfDay(LocalTime time) {
        return time.getHour() * 60 + time.getMinute();
    }

    private static Instant ownerTimestamp(LocalDate date, LocalTime time, long offsetSeconds) {
        LocalDateTime localDateTime = LocalDateTime.of(date, time);
        return Instant.ofEpochSecond(localDateTime.toEpochSecond(ZoneOffset.UTC) - offsetSeconds);
    }

    private static LocalDateTime ownerLocalDateTime(Instant instant, long offsetSeconds) {
        return LocalDateTime.ofEpochSecond(
                instant.getEpochSecond() + offsetSeconds, instant.getNano(), ZoneOffset.UTC);
    }
}
