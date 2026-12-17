package dev.calendarbooking.guestbooking;

import dev.calendarbooking.booking.Booking;
import dev.calendarbooking.booking.CreateBookingRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/guest/bookings")
public class GuestBookingController {

    private final GuestBookingService guestBookingService;

    public GuestBookingController(GuestBookingService guestBookingService) {
        this.guestBookingService = guestBookingService;
    }

    @PostMapping
    public ResponseEntity<Booking> createBooking(@RequestBody CreateBookingRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(guestBookingService.create(request));
    }
}
