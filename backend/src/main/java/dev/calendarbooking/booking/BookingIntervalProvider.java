package dev.calendarbooking.booking;

import java.time.Instant;
import java.util.List;

/**
 * Single-process seam between availability and bookings.
 *
 * <p>When #18 successfully creates a booking, it must add the booking's full occupied interval with
 * {@link #addInterval(Instant, Instant)}. Availability reads this same provider and treats
 * intervals as half-open: start inclusive, end exclusive. This is intentionally in-memory for the
 * current single-process scaffold; it is not a booking creation API or a durable store.
 */
public interface BookingIntervalProvider {

    void addInterval(Instant startAt, Instant endAt);

    List<BookingInterval> findAll();

    record BookingInterval(Instant startAt, Instant endAt) {}
}
