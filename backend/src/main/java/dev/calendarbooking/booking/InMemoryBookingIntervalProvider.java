package dev.calendarbooking.booking;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

/** In-memory booking interval source shared by availability and booking creation. */
@Service
public class InMemoryBookingIntervalProvider implements BookingIntervalProvider {

    private final List<BookingInterval> intervals = new ArrayList<>();

    @Override
    public synchronized void addInterval(Instant startAt, Instant endAt) {
        if (startAt == null || endAt == null || !startAt.isBefore(endAt)) {
            throw new IllegalArgumentException("A booking interval must have start before end.");
        }
        intervals.add(new BookingInterval(startAt, endAt));
    }

    @Override
    public synchronized List<BookingInterval> findAll() {
        return List.copyOf(intervals);
    }
}
