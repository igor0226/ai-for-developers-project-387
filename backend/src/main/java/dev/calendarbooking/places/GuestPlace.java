package dev.calendarbooking.places;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record GuestPlace(
        String id,
        String name,
        String address,
        double longitude,
        double latitude,
        PlaceType type,
        int distanceMeters) {}
