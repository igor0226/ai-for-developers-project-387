package dev.calendarbooking.meetingplace;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record MeetingPlacesResponse(String area, List<MeetingPlace> places) {}
