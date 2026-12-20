package dev.calendarbooking.meetingplace;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

@RestController
@RequestMapping("/api/v1/guest/meeting-places")
public class MeetingPlacesController {

    private final MeetingPlacesService meetingPlacesService;

    public MeetingPlacesController(MeetingPlacesService meetingPlacesService) {
        this.meetingPlacesService = meetingPlacesService;
    }

    @GetMapping
    public MeetingPlacesResponse search(
            @RequestParam double latitude, @RequestParam double longitude) {
        return meetingPlacesService.search(latitude, longitude);
    }

    @ExceptionHandler({
        InvalidMeetingPlaceCoordinatesException.class,
        MissingServletRequestParameterException.class,
        MethodArgumentTypeMismatchException.class
    })
    public ResponseEntity<MeetingPlacesApiError> invalidRequest() {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(
                        new MeetingPlacesApiError(
                                "INVALID_REQUEST", "Valid latitude and longitude are required."));
    }

    @ExceptionHandler(MeetingPlaceSearchUnavailableException.class)
    public ResponseEntity<MeetingPlacesApiError> placesUnavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(
                        new MeetingPlacesApiError(
                                "PLACES_UNAVAILABLE",
                                "Meeting place search is temporarily unavailable."));
    }

    public record MeetingPlacesApiError(String code, String message) {}
}
