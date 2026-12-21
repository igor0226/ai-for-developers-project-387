package dev.calendarbooking.places;

import com.fasterxml.jackson.annotation.JsonValue;

/** Fixed guest place categories supported by the place search. */
public enum PlaceType {
    CAFE("cafe", "cafe"),
    PARK("park", "park"),
    RESTAURANT("restaurant", "restaurant"),
    BEACH("beach", "beach");

    private final String value;
    private final String mapboxCategory;

    PlaceType(String value, String mapboxCategory) {
        this.value = value;
        this.mapboxCategory = mapboxCategory;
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

    String mapboxCategory() {
        return mapboxCategory;
    }
}
