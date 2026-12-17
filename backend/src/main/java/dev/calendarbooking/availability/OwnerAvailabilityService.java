package dev.calendarbooking.availability;

import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

@Service
public class OwnerAvailabilityService {

    private static final Pattern UTC_OFFSET =
            Pattern.compile("^[+-](?:[01][0-9]|2[0-3]):[0-5][0-9]$");

    private OwnerAvailability availability = new OwnerAvailability("+00:00", List.of());

    public synchronized OwnerAvailability getAvailability() {
        return availability;
    }

    public synchronized OwnerAvailability replaceAvailability(ReplaceAvailabilityRequest request) {
        validate(request);
        availability = new OwnerAvailability(request.utcOffset(), List.copyOf(request.intervals()));
        return availability;
    }

    private static void validate(ReplaceAvailabilityRequest request) {
        if (request == null
                || request.utcOffset() == null
                || !UTC_OFFSET.matcher(request.utcOffset()).matches()
                || request.intervals() == null) {
            throw new InvalidAvailabilityException();
        }

        for (WeeklyAvailabilityInterval interval : request.intervals()) {
            if (interval == null
                    || interval.weekday() < 1
                    || interval.weekday() > 7
                    || !isLocalTime(interval.start())
                    || !isLocalTime(interval.end())
                    || interval.start().compareTo(interval.end()) >= 0) {
                throw new InvalidAvailabilityException();
            }
        }

        List<WeeklyAvailabilityInterval> ordered = new ArrayList<>(request.intervals());
        ordered.sort(
                Comparator.comparingInt(WeeklyAvailabilityInterval::weekday)
                        .thenComparing(WeeklyAvailabilityInterval::start));

        for (int index = 1; index < ordered.size(); index++) {
            WeeklyAvailabilityInterval previous = ordered.get(index - 1);
            WeeklyAvailabilityInterval current = ordered.get(index);
            if (previous.weekday() == current.weekday()
                    && previous.end().compareTo(current.start()) > 0) {
                throw new InvalidAvailabilityException();
            }
        }
    }

    private static boolean isLocalTime(String value) {
        if (value == null || !value.matches("^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")) {
            return false;
        }
        try {
            LocalTime.parse(value);
            return true;
        } catch (DateTimeParseException exception) {
            return false;
        }
    }

    public record OwnerAvailability(String utcOffset, List<WeeklyAvailabilityInterval> intervals) {}

    public record ReplaceAvailabilityRequest(
            String utcOffset, List<WeeklyAvailabilityInterval> intervals) {}

    public record WeeklyAvailabilityInterval(int weekday, String start, String end) {}

    public record InvalidRequestError(String code, String message) {}

    public static class InvalidAvailabilityException extends RuntimeException {}
}
