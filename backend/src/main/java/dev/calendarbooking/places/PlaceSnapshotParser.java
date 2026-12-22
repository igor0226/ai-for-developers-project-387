package dev.calendarbooking.places;

import tools.jackson.databind.JsonNode;

/** Parses and validates the place snapshot accepted when creating a guest booking. */
public final class PlaceSnapshotParser {

    private static final int PLACE_ID_MAX_LENGTH = 256;
    private static final int PLACE_NAME_MAX_LENGTH = 200;
    private static final int PLACE_ADDRESS_MAX_LENGTH = 500;

    private PlaceSnapshotParser() {}

    public static PlaceSnapshot parse(JsonNode place) {
        if (place == null || place.isNull()) {
            return null;
        }
        if (!place.isObject()) {
            throw new InvalidPlaceSnapshotException("Place must be an object.");
        }

        String id = requiredText(place, "id", PLACE_ID_MAX_LENGTH);
        String name = requiredText(place, "name", PLACE_NAME_MAX_LENGTH);
        String address = optionalAddress(place);
        double longitude = requiredCoordinate(place, "longitude", -180.0, 180.0);
        double latitude = requiredCoordinate(place, "latitude", -90.0, 90.0);
        JsonNode typeNode = place.get("type");
        PlaceType type =
                typeNode != null && typeNode.isString()
                        ? PlaceType.fromValue(typeNode.asString())
                        : null;
        if (type == null) {
            throw new InvalidPlaceSnapshotException("Place type is invalid.");
        }
        JsonNode sourceNode = place.get("source");
        if (sourceNode == null
                || !sourceNode.isString()
                || !PlaceSnapshot.SOURCE_MAPBOX.equals(sourceNode.asString())) {
            throw new InvalidPlaceSnapshotException(
                    "Place source must be " + PlaceSnapshot.SOURCE_MAPBOX + ".");
        }

        return new PlaceSnapshot(
                id, name, address, longitude, latitude, type, PlaceSnapshot.SOURCE_MAPBOX);
    }

    private static String requiredText(JsonNode place, String field, int maxLength) {
        JsonNode valueNode = place.get(field);
        if (valueNode == null || !valueNode.isString()) {
            throw new InvalidPlaceSnapshotException(
                    "Place " + field + " must be a non-empty string.");
        }
        String value = valueNode.asString();
        validatePlaceText(value, field, maxLength);
        return value;
    }

    private static String optionalAddress(JsonNode place) {
        JsonNode valueNode = place.get("address");
        if (valueNode == null || valueNode.isNull()) {
            return null;
        }
        if (!valueNode.isString()) {
            throw new InvalidPlaceSnapshotException("Place address must be a non-empty string.");
        }
        String value = valueNode.asString();
        validatePlaceText(value, "address", PLACE_ADDRESS_MAX_LENGTH);
        return value;
    }

    private static void validatePlaceText(String value, String field, int maxLength) {
        int characterCount = value.codePointCount(0, value.length());
        if (value.isBlank() || characterCount > maxLength) {
            throw new InvalidPlaceSnapshotException(
                    "Place " + field + " must contain 1–" + maxLength + " non-blank characters.");
        }
    }

    private static double requiredCoordinate(
            JsonNode place, String field, double minimum, double maximum) {
        JsonNode valueNode = place.get(field);
        if (valueNode == null || !valueNode.isNumber()) {
            throw new InvalidPlaceSnapshotException(
                    "Place " + field + " must be a valid coordinate.");
        }
        double value = valueNode.doubleValue();
        if (!Double.isFinite(value) || value < minimum || value > maximum) {
            throw new InvalidPlaceSnapshotException(
                    "Place " + field + " is outside the valid coordinate range.");
        }
        return value;
    }
}
