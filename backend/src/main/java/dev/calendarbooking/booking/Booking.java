package dev.calendarbooking.booking;

import com.fasterxml.jackson.annotation.JsonInclude;

/** Immutable booking response and record for upcoming-booking queries. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record Booking(
        String bookingId,
        MeetingTypeSnapshot meetingTypeSnapshot,
        String guestProfileId,
        String startAt,
        String endAt) {

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record MeetingTypeSnapshot(String id, String title, String description, int duration) {}
}
