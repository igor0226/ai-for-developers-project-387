package dev.calendarbooking.meetingplace;

import com.fasterxml.jackson.annotation.JsonInclude;

/** A physical place selected by the guest for a video meeting. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record MeetingPlace(
        String id,
        String name,
        String address,
        Double latitude,
        Double longitude,
        MeetingPlaceType type,
        String source) {

    public static final String SOURCE_MAPBOX = "mapbox";
}
