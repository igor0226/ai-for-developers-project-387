package dev.calendarbooking.places;

import com.fasterxml.jackson.annotation.JsonInclude;

/** A nearby place returned to the guest; the address is omitted when Mapbox has none. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record GuestPlace(
        String id,
        String name,
        String address,
        double longitude,
        double latitude,
        PlaceType type,
        int distanceMeters) {}
