package dev.calendarbooking.guestbooking;

import dev.calendarbooking.booking.Booking;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/owner/bookings")
public class OwnerBookingController {

    private final GuestBookingService guestBookingService;

    public OwnerBookingController(GuestBookingService guestBookingService) {
        this.guestBookingService = guestBookingService;
    }

    @GetMapping
    public List<Booking> listUpcomingBookings() {
        return guestBookingService.findUpcomingBookings();
    }
}
