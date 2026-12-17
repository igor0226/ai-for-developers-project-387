package dev.calendarbooking.availability;

import dev.calendarbooking.meetingtype.MeetingTypeNotFoundException;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/guest/availability")
public class GuestAvailabilityController {

    private static final Pattern MEETING_TYPE_ID = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");

    private final GuestAvailabilityService guestAvailabilityService;

    public GuestAvailabilityController(GuestAvailabilityService guestAvailabilityService) {
        this.guestAvailabilityService = guestAvailabilityService;
    }

    @GetMapping
    public AvailabilityWindow getAvailability(@RequestParam String meetingTypeId) {
        if (!MEETING_TYPE_ID.matcher(meetingTypeId).matches()) {
            throw new InvalidGuestAvailabilityRequestException();
        }
        return guestAvailabilityService.getAvailability(meetingTypeId);
    }

    @ExceptionHandler({
        InvalidGuestAvailabilityRequestException.class,
        MissingServletRequestParameterException.class
    })
    public ResponseEntity<GuestAvailabilityApiError> invalidRequest() {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(
                        new GuestAvailabilityApiError(
                                "INVALID_REQUEST", "A valid meetingTypeId is required."));
    }

    @ExceptionHandler(MeetingTypeNotFoundException.class)
    public ResponseEntity<GuestAvailabilityApiError> meetingTypeNotFound() {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(
                        new GuestAvailabilityApiError(
                                "RESOURCE_NOT_FOUND", "The active meeting type was not found."));
    }

    public record GuestAvailabilityApiError(String code, String message) {}
}
