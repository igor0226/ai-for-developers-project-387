package dev.calendarbooking.guestbooking;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class BookingApiExceptionHandler {

    @ExceptionHandler(BookingValidationException.class)
    public ResponseEntity<BookingApiError> handleValidation(BookingValidationException exception) {
        return ResponseEntity.badRequest()
                .body(new BookingApiError("INVALID_REQUEST", exception.getMessage()));
    }

    @ExceptionHandler(BookingSlotUnavailableException.class)
    public ResponseEntity<BookingApiError> handleSlotUnavailable() {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(
                        new BookingApiError(
                                "SLOT_UNAVAILABLE", "The selected time is no longer available."));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<BookingApiError> handleUnreadableRequest() {
        return ResponseEntity.badRequest()
                .body(new BookingApiError("INVALID_REQUEST", "Request body is invalid."));
    }

    public record BookingApiError(String code, String message) {}
}
