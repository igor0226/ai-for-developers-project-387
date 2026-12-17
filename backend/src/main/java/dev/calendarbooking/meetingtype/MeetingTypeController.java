package dev.calendarbooking.meetingtype;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class MeetingTypeController {

    private final MeetingTypeService meetingTypeService;

    public MeetingTypeController(MeetingTypeService meetingTypeService) {
        this.meetingTypeService = meetingTypeService;
    }

    @GetMapping("/owner/meeting-types")
    public List<MeetingType> listOwnerMeetingTypes() {
        return meetingTypeService.listOwnerMeetingTypes();
    }

    @PostMapping("/owner/meeting-types")
    public ResponseEntity<MeetingType> createMeetingType(
            @RequestBody CreateMeetingTypeRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(meetingTypeService.create(request));
    }

    @PatchMapping("/owner/meeting-types/{id}")
    public MeetingType updateMeetingType(
            @PathVariable String id, @RequestBody UpdateMeetingTypeRequest request) {
        return meetingTypeService.update(id, request);
    }

    @GetMapping("/guest/meeting-types")
    public List<MeetingType> listGuestMeetingTypes() {
        return meetingTypeService.listGuestMeetingTypes();
    }
}
