package com.larkspur.sentinel;

import com.larkspur.sentinel.Model.*;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import static com.larkspur.sentinel.Json.*;

/**
 * HTTP API for SENTINEL (JDK built-in server, no dependencies).
 *
 *   POST /v1/decisions                                   order intent (+ optional minutes_to_close) → decision receipt
 *   POST /v1/decisions/{intentId}/{version}/releases     {released_by, reason} → recheck → new receipt (403 if refused)
 *   GET  /v1/audit                                       append-only audit trail
 *   GET  /health
 *
 * Production notes: run behind the firm's gateway with mTLS; the caller's identity comes from the
 * token, not the request body; receipts and audit go to the event bus and an immutable store.
 */
public final class SentinelServer {
    private final Dataset data;
    private final HttpServer http;
    private final Map<String, Intent> intents = new ConcurrentHashMap<>();
    private final Map<String, Receipt> receipts = new ConcurrentHashMap<>();
    private final Map<String, Integer> closes = new ConcurrentHashMap<>();
    private final Map<String, List<ReleaseGrant>> grants = new ConcurrentHashMap<>();
    private final List<Map<String, Object>> audit = java.util.Collections.synchronizedList(new ArrayList<>());

    public SentinelServer(Dataset data, int port) throws IOException {
        this.data = data;
        this.http = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        http.createContext("/health", ex -> send(ex, 200, Map.of("status", "ok", "policy", SentinelEngine.POLICY_VERSION)));
        http.createContext("/v1/audit", ex -> send(ex, 200, Map.of("entries", List.copyOf(audit))));
        http.createContext("/v1/decisions", this::decisions);
    }

    public int port() { return http.getAddress().getPort(); }
    public void start() { http.start(); }
    public void stop() { http.stop(0); }

    private static String key(String id, int v) { return id + "#" + v; }

    private void decisions(HttpExchange ex) throws IOException {
        try {
            if (!ex.getRequestMethod().equals("POST")) { send(ex, 405, Map.of("error", "Use POST")); return; }
            String[] parts = ex.getRequestURI().getPath().split("/");
            Map<String, Object> body = obj(parse(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
            if (parts.length == 3) { decide(ex, body); return; }
            if (parts.length == 6 && parts[5].equals("releases")) { release(ex, parts[3], Integer.parseInt(parts[4]), body); return; }
            send(ex, 404, Map.of("error", "Not found"));
        } catch (IllegalArgumentException | ClassCastException | NullPointerException e) {
            send(ex, 400, Map.of("error", "Invalid request: " + e.getMessage()));
        }
    }

    private void decide(HttpExchange ex, Map<String, Object> b) throws IOException {
        Intent i = new Intent(str(b.get("intent_id")), (int) num(b.get("version")), str(b.get("account_id")), str(b.get("symbol")), str(b.get("side")),
            num(b.get("quantity")), num(b.get("limit_price")), str(b.get("submitted_by")));
        if (!i.side().equals("buy") && !i.side().equals("sell")) throw new IllegalArgumentException("side must be buy or sell");
        if (i.quantity() <= 0 || i.limitPrice() <= 0) throw new IllegalArgumentException("quantity and limit_price must be positive");
        int close = b.get("minutes_to_close") == null ? data.minutesToClose : (int) num(b.get("minutes_to_close"));
        Receipt r = SentinelEngine.evaluate(i, data.stateFor(i, close), Instant.now(), List.of());
        intents.put(key(i.intentId(), i.version()), i);
        closes.put(key(i.intentId(), i.version()), close);
        receipts.put(key(i.intentId(), i.version()), r);
        log(i.submittedBy(), "checked", i, r.outcome().name().toLowerCase() + " " + r.reasonCodes());
        send(ex, 200, receiptJson(r));
    }

    private void release(HttpExchange ex, String id, int version, Map<String, Object> b) throws IOException {
        String k = key(id, version);
        Intent i = intents.get(k);
        Receipt r = receipts.get(k);
        if (i == null) { send(ex, 404, Map.of("error", "Unknown intent version; evaluate it first")); return; }
        User u = data.user(str(b.get("released_by")));
        String reason = str(b.get("reason"));
        String refusal = SentinelEngine.validateRelease(r, i, u, reason);
        if (refusal != null) { log(u.id(), "release_refused", i, refusal); send(ex, 403, Map.of("error", refusal)); return; }
        grants.computeIfAbsent(k, x -> new ArrayList<>()).add(new ReleaseGrant(u.id(), u.name(), u.role(), reason.trim(), version));
        Receipt again = SentinelEngine.evaluate(i, data.stateFor(i, closes.get(k)), Instant.now(), grants.get(k)); // release = permission to recheck
        receipts.put(k, again);
        log(u.id(), "released_and_rechecked", i, again.outcome().name().toLowerCase() + " " + again.reasonCodes());
        send(ex, 200, receiptJson(again));
    }

    private void log(String who, String event, Intent i, String detail) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("at", Instant.now().toString()); e.put("user", who); e.put("event", event);
        e.put("intent", i.intentId() + " v" + i.version()); e.put("detail", detail);
        audit.add(e);
    }

    static Map<String, Object> receiptJson(Receipt r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("intent_id", r.intentId()); m.put("version", r.version()); m.put("outcome", r.outcome());
        m.put("reason_codes", r.reasonCodes());
        m.put("abuse_flags", r.abuseFlags()); m.put("stor_assessment", r.storAssessment());
        List<Object> checks = new ArrayList<>();
        for (Check c : r.checks()) {
            Map<String, Object> cm = new LinkedHashMap<>();
            cm.put("code", c.code()); cm.put("name", c.name()); cm.put("group", c.group().name().toLowerCase()); cm.put("result", c.result()); cm.put("detail", c.detail());
            cm.put("reg_ref", c.regRef());
            cm.put("hard", c.hard()); cm.put("releasable_by", c.releasableBy());
            checks.add(cm);
        }
        m.put("checks", checks);
        m.put("policy_version", r.policyVersion()); m.put("evaluated_at", r.evaluatedAt()); m.put("expires_at", r.expiresAt());
        m.put("risk_increasing", r.riskIncreasing()); m.put("explanation", r.explanation()); m.put("released_by", r.releasedBy());
        Map<String, Object> ex = new LinkedHashMap<>();
        ex.put("position_pct_before", r.exposure().positionPctBefore()); ex.put("position_pct_after", r.exposure().positionPctAfter());
        ex.put("sector_pct_after", r.exposure().sectorPctAfter()); ex.put("notional", r.exposure().notional());
        m.put("exposure", ex);
        return m;
    }

    private static void send(HttpExchange ex, int status, Object body) throws IOException {
        byte[] bytes = write(body).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
    }

    public static void main(String[] args) throws IOException {
        int port = args.length > 0 ? Integer.parseInt(args[0]) : 8080;
        Path dataDir = Path.of(System.getProperty("sentinel.data", "../../data"));
        SentinelServer s = new SentinelServer(new Dataset(dataDir), port);
        s.start();
        System.out.println("SENTINEL listening on http://127.0.0.1:" + s.port() + " (policy " + SentinelEngine.POLICY_VERSION + ")");
    }
}
