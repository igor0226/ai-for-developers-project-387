package dev.calendarbooking.meetingtype;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record MeetingType(
        String id, String title, String description, int duration, boolean isActive) {}
