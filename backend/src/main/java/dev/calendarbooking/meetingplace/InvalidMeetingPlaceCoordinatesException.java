package dev.calendarbooking.meetingplace;

public class InvalidMeetingPlaceCoordinatesException extends RuntimeException {

    public InvalidMeetingPlaceCoordinatesException() {
        super("Valid latitude and longitude coordinates are required.");
    }
}
