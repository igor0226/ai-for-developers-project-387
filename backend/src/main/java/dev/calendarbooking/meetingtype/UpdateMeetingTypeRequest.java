package dev.calendarbooking.meetingtype;

import java.math.BigDecimal;

public record UpdateMeetingTypeRequest(
        String title, String description, BigDecimal duration, Boolean isActive) {}
