package dev.calendarbooking.meetingtype;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class MeetingTypeApiExceptionHandler {

    @ExceptionHandler(MeetingTypeValidationException.class)
    public ResponseEntity<MeetingTypeApiError> handleValidation(
            MeetingTypeValidationException exception) {
        return ResponseEntity.badRequest()
                .body(new MeetingTypeApiError("INVALID_REQUEST", exception.getMessage()));
    }

    @ExceptionHandler(MeetingTypeNotFoundException.class)
    public ResponseEntity<MeetingTypeApiError> handleNotFound(
            MeetingTypeNotFoundException exception) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(new MeetingTypeApiError("RESOURCE_NOT_FOUND", exception.getMessage()));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<MeetingTypeApiError> handleUnreadableRequest() {
        return ResponseEntity.badRequest()
                .body(new MeetingTypeApiError("INVALID_REQUEST", "Request body is invalid."));
    }
}
