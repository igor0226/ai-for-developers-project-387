package dev.calendarbooking.booking;

import com.fasterxml.jackson.annotation.JsonInclude;
import dev.calendarbooking.places.PlaceSnapshot;

/** Immutable booking response and record for upcoming-booking queries. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record Booking(
        String bookingId,
        MeetingTypeSnapshot meetingTypeSnapshot,
        String guestProfileId,
        String startAt,
        String endAt,
        PlaceSnapshot place) {

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record MeetingTypeSnapshot(String id, String title, String description, int duration) {}
}
