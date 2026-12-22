package dev.calendarbooking.places;

import com.fasterxml.jackson.annotation.JsonInclude;

/** Immutable snapshot of the selected meeting place stored in a booking. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record PlaceSnapshot(
        String id,
        String name,
        String address,
        double longitude,
        double latitude,
        PlaceType type,
        String source) {

    public static final String SOURCE_MAPBOX = "mapbox";
}
