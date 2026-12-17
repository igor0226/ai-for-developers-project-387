package dev.calendarbooking.availability;

import dev.calendarbooking.availability.OwnerAvailabilityService.InvalidAvailabilityException;
import dev.calendarbooking.availability.OwnerAvailabilityService.InvalidRequestError;
import dev.calendarbooking.availability.OwnerAvailabilityService.OwnerAvailability;
import dev.calendarbooking.availability.OwnerAvailabilityService.ReplaceAvailabilityRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/owner/availability")
public class OwnerAvailabilityController {

    private final OwnerAvailabilityService availabilityService;

    public OwnerAvailabilityController(OwnerAvailabilityService availabilityService) {
        this.availabilityService = availabilityService;
    }

    @GetMapping
    public OwnerAvailability getAvailability() {
        return availabilityService.getAvailability();
    }

    @PutMapping
    public OwnerAvailability replaceAvailability(@RequestBody ReplaceAvailabilityRequest request) {
        return availabilityService.replaceAvailability(request);
    }

    @ExceptionHandler({InvalidAvailabilityException.class, HttpMessageNotReadableException.class})
    public ResponseEntity<InvalidRequestError> invalidRequest() {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new InvalidRequestError("INVALID_REQUEST", "Availability data is invalid."));
    }
}
