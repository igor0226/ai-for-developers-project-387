package dev.calendarbooking.places;

import com.fasterxml.jackson.annotation.JsonValue;

public enum PlaceType {
    CAFE("cafe"),
    PARK("park"),
    RESTAURANT("restaurant"),
    BEACH("beach");

    private final String value;

    PlaceType(String value) {
        this.value = value;
    }

    @JsonValue
    public String value() {
        return value;
    }

    public String mapboxCategory() {
        return value;
    }
}
