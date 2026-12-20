package dev.calendarbooking.meetingplace;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Arrays;

/** Predefined backend list of place types suitable for a video meeting. */
public enum MeetingPlaceType {
    CAFE("cafe"),
    PARK("park"),
    RESTAURANT("restaurant"),
    BEACH("beach");

    private final String value;

    MeetingPlaceType(String value) {
        this.value = value;
    }

    @JsonValue
    public String value() {
        return value;
    }

    @JsonCreator
    public static MeetingPlaceType fromValue(String value) {
        return Arrays.stream(values())
                .filter(type -> type.value.equals(value))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Unsupported meeting place type."));
    }
}
