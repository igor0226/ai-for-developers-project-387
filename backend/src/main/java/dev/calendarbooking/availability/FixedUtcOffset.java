package dev.calendarbooking.availability;

/** A fixed UTC offset as stored in the owner's weekly availability. */
public record FixedUtcOffset(String value) {

    public static FixedUtcOffset parse(String value) {
        return new FixedUtcOffset(value);
    }

    public long totalSeconds() {
        int sign = value.charAt(0) == '-' ? -1 : 1;
        int hours = Integer.parseInt(value.substring(1, 3));
        int minutes = Integer.parseInt(value.substring(4, 6));
        return sign * (hours * 60L + minutes) * 60L;
    }
}
