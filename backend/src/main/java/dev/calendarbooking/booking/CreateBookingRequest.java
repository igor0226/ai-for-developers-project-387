package dev.calendarbooking.booking;

import dev.calendarbooking.meetingplace.MeetingPlace;

public record CreateBookingRequest(
        String meetingTypeId, String startAt, MeetingPlace meetingPlace) {}
