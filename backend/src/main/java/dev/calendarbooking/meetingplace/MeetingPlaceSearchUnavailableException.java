package dev.calendarbooking.meetingplace;

public class MeetingPlaceSearchUnavailableException extends RuntimeException {

    public MeetingPlaceSearchUnavailableException(String message) {
        super(message);
    }

    public MeetingPlaceSearchUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
