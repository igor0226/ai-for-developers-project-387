package dev.calendarbooking.places;

import com.fasterxml.jackson.annotation.JsonValue;

/** Fixed guest place categories supported by the place search. */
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

    public static PlaceType fromValue(String value) {
        for (PlaceType type : values()) {
            if (type.value.equals(value)) {
                return type;
            }
        }
        return null;
    }
}
