package dev.calendarbooking.availability;

import java.util.List;

public record AvailabilityWindow(String startDate, String endDate, List<AvailabilityDay> days) {}
