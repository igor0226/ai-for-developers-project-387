package dev.calendarbooking.places;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Function;

final class FakeMapboxServer {

    record Reply(int status, String body, long delayMillis) {
        static Reply json(String body) {
            return new Reply(200, body, 0);
        }

        static Reply failure() {
            return new Reply(500, "{\"message\":\"upstream failure\"}", 0);
        }

        static Reply delayed(long delayMillis) {
            return new Reply(200, features(List.of()), delayMillis);
        }
    }

    record TestPlace(
            String id,
            String name,
            String fullAddress,
            String placeFormatted,
            double longitude,
            double latitude) {}

    private final HttpServer server;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final List<URI> requests = new CopyOnWriteArrayList<>();
    private volatile Function<String, Reply> categoryHandler =
            category -> Reply.json(features(List.of()));
    private volatile Reply reverseReply = Reply.json(reverse(null, null));

    FakeMapboxServer() {
        try {
            server =
                    HttpServer.create(
                            new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            server.setExecutor(executor);
            server.createContext("/search/searchbox/v1/category/", this::handleCategory);
            server.createContext("/search/searchbox/v1/reverse", this::handleReverse);
            server.start();
        } catch (IOException exception) {
            throw new IllegalStateException(exception);
        }
    }

    void reset() {
        requests.clear();
        categoryHandler = category -> Reply.json(features(List.of()));
        reverseReply = Reply.json(reverse(null, null));
    }

    void setCategoryReply(String category, Reply reply) {
        Function<String, Reply> previous = categoryHandler;
        Map<String, Reply> replies = new HashMap<>();
        replies.put(category, reply);
        categoryHandler =
                requestedCategory ->
                        replies.containsKey(requestedCategory)
                                ? replies.get(requestedCategory)
                                : previous.apply(requestedCategory);
    }

    void setAllCategoryReplies(Reply reply) {
        categoryHandler = category -> reply;
    }

    void setCategoryHandler(Function<String, Reply> handler) {
        categoryHandler = handler;
    }

    void setReverseReply(Reply reply) {
        reverseReply = reply;
    }

    List<URI> requests() {
        return List.copyOf(requests);
    }

    String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    void stop() {
        server.stop(0);
        executor.shutdownNow();
    }

    static String features(List<TestPlace> places) {
        StringBuilder builder = new StringBuilder("{\"type\":\"FeatureCollection\",\"features\":[");
        for (int index = 0; index < places.size(); index++) {
            TestPlace place = places.get(index);
            if (index > 0) {
                builder.append(',');
            }
            builder.append(
                            "{\"type\":\"Feature\",\"geometry\":{\"type\":\"Point\",\"coordinates\":[")
                    .append(place.longitude())
                    .append(',')
                    .append(place.latitude())
                    .append("]},\"properties\":{\"mapbox_id\":\"")
                    .append(escape(place.id()))
                    .append("\",\"name\":\"")
                    .append(escape(place.name()))
                    .append('"');
            if (place.fullAddress() != null) {
                builder.append(",\"full_address\":\"")
                        .append(escape(place.fullAddress()))
                        .append('"');
            }
            if (place.placeFormatted() != null) {
                builder.append(",\"place_formatted\":\"")
                        .append(escape(place.placeFormatted()))
                        .append('"');
            }
            builder.append("}}");
        }
        return builder.append("]}").toString();
    }

    static String reverse(String placeName, String regionName) {
        StringBuilder context = new StringBuilder();
        if (placeName != null) {
            context.append("\"place\":{\"name\":\"").append(escape(placeName)).append("\"}");
        }
        if (regionName != null) {
            if (!context.isEmpty()) {
                context.append(',');
            }
            context.append("\"region\":{\"name\":\"").append(escape(regionName)).append("\"}");
        }
        return "{\"type\":\"FeatureCollection\",\"features\":[{\"type\":\"Feature\","
                + "\"geometry\":{\"type\":\"Point\",\"coordinates\":[0,0]},"
                + "\"properties\":{\"context\":{"
                + context
                + "}}}]}";
    }

    private void handleCategory(HttpExchange exchange) throws IOException {
        requests.add(exchange.getRequestURI());
        String path = exchange.getRequestURI().getPath();
        String category = path.substring(path.lastIndexOf('/') + 1);
        send(exchange, categoryHandler.apply(category));
    }

    private void handleReverse(HttpExchange exchange) throws IOException {
        requests.add(exchange.getRequestURI());
        send(exchange, reverseReply);
    }

    private static void send(HttpExchange exchange, Reply reply) throws IOException {
        if (reply.delayMillis() > 0) {
            try {
                Thread.sleep(reply.delayMillis());
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
            }
        }
        byte[] body = reply.body().getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(reply.status(), body.length);
        try (OutputStream output = exchange.getResponseBody()) {
            output.write(body);
        } catch (IOException ignored) {
            // The client may have already timed out and closed the connection.
        }
    }

    private static String escape(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
