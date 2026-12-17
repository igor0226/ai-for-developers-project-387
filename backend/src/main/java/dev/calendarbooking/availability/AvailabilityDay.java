package dev.calendarbooking.availability;

import java.util.List;

public record AvailabilityDay(String date, List<AvailableSlot> slots) {}
