package dev.calendarbooking.meetingtype;

import java.math.BigDecimal;

public record CreateMeetingTypeRequest(
        String id, String title, String description, BigDecimal duration) {}
