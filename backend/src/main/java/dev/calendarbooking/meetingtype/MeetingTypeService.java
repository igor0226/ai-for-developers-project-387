package dev.calendarbooking.meetingtype;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

@Service
public class MeetingTypeService {

    private final Map<String, MeetingType> meetingTypes = new LinkedHashMap<>();

    public synchronized List<MeetingType> listOwnerMeetingTypes() {
        return List.copyOf(meetingTypes.values());
    }

    public synchronized List<MeetingType> listGuestMeetingTypes() {
        List<MeetingType> activeTypes = new ArrayList<>();
        for (MeetingType meetingType : meetingTypes.values()) {
            if (meetingType.isActive()) {
                activeTypes.add(meetingType);
            }
        }
        return List.copyOf(activeTypes);
    }

    public synchronized MeetingType create(CreateMeetingTypeRequest request) {
        validateId(request.id());
        validateTitle(request.title());
        validateDescription(request.description());
        validateDuration(request.duration());
        if (meetingTypes.containsKey(request.id())) {
            throw new MeetingTypeValidationException("A meeting type with this ID already exists.");
        }

        MeetingType meetingType =
                new MeetingType(
                        request.id(),
                        request.title(),
                        request.description(),
                        request.duration().intValueExact(),
                        true);
        meetingTypes.put(meetingType.id(), meetingType);
        return meetingType;
    }

    public synchronized MeetingType update(String id, UpdateMeetingTypeRequest request) {
        MeetingType current = meetingTypes.get(id);
        if (current == null) {
            throw new MeetingTypeNotFoundException(id);
        }

        if (request.title() != null) {
            validateTitle(request.title());
        }
        if (request.description() != null) {
            validateDescription(request.description());
        }
        if (request.duration() != null) {
            validateDuration(request.duration());
        }

        MeetingType updated =
                new MeetingType(
                        current.id(),
                        request.title() == null ? current.title() : request.title(),
                        request.description() == null
                                ? current.description()
                                : request.description(),
                        request.duration() == null
                                ? current.duration()
                                : request.duration().intValueExact(),
                        request.isActive() == null ? current.isActive() : request.isActive());
        meetingTypes.put(id, updated);
        return updated;
    }

    private void validateId(String id) {
        if (!MeetingTypeId.isValid(id)) {
            throw new MeetingTypeValidationException(
                    "ID must be 1–64 URL-safe letters, numbers, underscores, or hyphens.");
        }
    }

    private void validateTitle(String title) {
        int characterCount = title == null ? 0 : title.codePointCount(0, title.length());
        if (characterCount < 1 || characterCount > 100) {
            throw new MeetingTypeValidationException("Title must contain 1–100 characters.");
        }
    }

    private void validateDescription(String description) {
        if (description != null && description.codePointCount(0, description.length()) > 1000) {
            throw new MeetingTypeValidationException(
                    "Description must contain at most 1,000 characters.");
        }
    }

    private void validateDuration(BigDecimal duration) {
        if (duration == null
                || duration.compareTo(BigDecimal.valueOf(5)) < 0
                || duration.compareTo(BigDecimal.valueOf(480)) > 0
                || duration.stripTrailingZeros().scale() > 0) {
            throw new MeetingTypeValidationException(
                    "Duration must be a whole number between 5 and 480 minutes.");
        }
    }
}
