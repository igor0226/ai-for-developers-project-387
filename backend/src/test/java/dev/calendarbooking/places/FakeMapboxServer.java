package dev.calendarbooking.places;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** In-process Mapbox stub for HTTP-level tests; no network or real token is used. */
final class FakeMapboxServer implements AutoCloseable {

    static final String EMPTY_FEATURE_COLLECTION =
            "{\"type\":\"FeatureCollection\",\"features\":[]}";

    record Stub(int status, String body, long delayMillis) {
        static Stub json(String body) {
            return new Stub(200, body, 0);
        }

        static Stub status(int status, String body) {
            return new Stub(status, body, 0);
        }

        Stub delayed(long delayMillis) {
            return new Stub(status, body, delayMillis);
        }
    }

    record RequestRecord(String path, Map<String, String> query) {}

    private final HttpServer server;
    private final ExecutorService executor;
    private final Map<String, Stub> categoryStubs = new ConcurrentHashMap<>();
    private final List<RequestRecord> requests = new CopyOnWriteArrayList<>();
    private volatile Stub reverseStub = Stub.json(EMPTY_FEATURE_COLLECTION);
    private volatile CountDownLatch categoryGate;
    private volatile long categoryGateWaitMillis;

    private FakeMapboxServer(HttpServer server, ExecutorService executor) {
        this.server = server;
        this.executor = executor;
    }

    static FakeMapboxServer start() {
        try {
            HttpServer server =
                    HttpServer.create(
                            new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            ExecutorService executor =
                    Executors.newCachedThreadPool(runnable -> {
                        Thread thread = new Thread(runnable, "fake-mapbox");
                        thread.setDaemon(true);
                        return thread;
                    });
            server.setExecutor(executor);
            FakeMapboxServer fake = new FakeMapboxServer(server, executor);
            server.createContext("/", fake::handle);
            server.start();
            return fake;
        } catch (IOException exception) {
            throw new IllegalStateException("Unable to start fake Mapbox server", exception);
        }
    }

    String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    void reset() {
        categoryStubs.clear();
        reverseStub = Stub.json(EMPTY_FEATURE_COLLECTION);
        requests.clear();
        categoryGate = null;
        categoryGateWaitMillis = 0;
    }

    void stubCategory(String category, String body) {
        categoryStubs.put(category, Stub.json(body));
    }

    void stubCategory(String category, Stub stub) {
        categoryStubs.put(category, stub);
    }

    void stubAllCategories(String body) {
        stubAllCategories(Stub.json(body));
    }

    void stubAllCategories(Stub stub) {
        for (String category : List.of("cafe", "park", "restaurant", "beach")) {
            stubCategory(category, stub);
        }
    }

    void stubReverse(String body) {
        reverseStub = Stub.json(body);
    }

    void stubReverse(Stub stub) {
        reverseStub = stub;
    }

    /** Blocks category requests until all four categories are in flight or the wait expires. */
    void requireParallelCategories(long waitMillis) {
        categoryGate = new CountDownLatch(4);
        categoryGateWaitMillis = waitMillis;
    }

    List<RequestRecord> requests() {
        return new ArrayList<>(requests);
    }

    private void handle(HttpExchange exchange) throws IOException {
        try {
            String path = exchange.getRequestURI().getPath();
            Map<String, String> query = parseQuery(exchange.getRequestURI().getRawQuery());
            requests.add(new RequestRecord(path, query));

            if (path.startsWith("/search/searchbox/v1/category/")) {
                CountDownLatch gate = categoryGate;
                if (gate != null) {
                    gate.countDown();
                    try {
                        gate.await(categoryGateWaitMillis, TimeUnit.MILLISECONDS);
                    } catch (InterruptedException interrupted) {
                        Thread.currentThread().interrupt();
                    }
                }
                String category = path.substring(path.lastIndexOf('/') + 1);
                send(
                        exchange,
                        categoryStubs.getOrDefault(category, Stub.json(EMPTY_FEATURE_COLLECTION)));
                return;
            }
            if (path.equals("/search/searchbox/v1/reverse")) {
                send(exchange, reverseStub);
                return;
            }
            send(exchange, Stub.status(404, "{\"message\":\"not found\"}"));
        } catch (RuntimeException exception) {
            send(exchange, Stub.status(500, "{\"message\":\"fake failure\"}"));
        }
    }

    private void send(HttpExchange exchange, Stub stub) throws IOException {
        if (stub.delayMillis() > 0) {
            try {
                Thread.sleep(stub.delayMillis());
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        }
        byte[] body = stub.body().getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(stub.status(), body.length);
        try (OutputStream output = exchange.getResponseBody()) {
            output.write(body);
        }
    }

    private static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> query = new LinkedHashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) {
            return query;
        }
        int start = 0;
        while (start <= rawQuery.length()) {
            int ampersand = rawQuery.indexOf('&', start);
            String pair =
                    ampersand >= 0
                            ? rawQuery.substring(start, ampersand)
                            : rawQuery.substring(start);
            int separator = pair.indexOf('=');
            String name =
                    URLDecoder.decode(
                            separator >= 0 ? pair.substring(0, separator) : pair,
                            StandardCharsets.UTF_8);
            String value =
                    separator >= 0
                            ? URLDecoder.decode(
                                    pair.substring(separator + 1), StandardCharsets.UTF_8)
                            : "";
            query.put(name, value);
            if (ampersand < 0) {
                break;
            }
            start = ampersand + 1;
        }
        return query;
    }

    @Override
    public void close() {
        server.stop(0);
        executor.shutdownNow();
    }
}
