package dev.calendarbooking.places;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/guest/places")
public class GuestPlacesController {

    private final GuestPlacesService guestPlacesService;

    public GuestPlacesController(GuestPlacesService guestPlacesService) {
        this.guestPlacesService = guestPlacesService;
    }

    @GetMapping
    public GuestPlacesResponse search(
            @RequestParam(required = false) String longitude,
            @RequestParam(required = false) String latitude) {
        return guestPlacesService.search(longitude, latitude);
    }
}
