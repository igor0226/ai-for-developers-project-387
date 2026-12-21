package dev.calendarbooking.places;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record GuestPlacesResponse(String areaName, List<GuestPlace> places) {}
