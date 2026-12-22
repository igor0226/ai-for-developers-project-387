package dev.calendarbooking.booking;

import tools.jackson.databind.JsonNode;

public record CreateBookingRequest(String meetingTypeId, String startAt, JsonNode place) {}
