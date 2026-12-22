package com.larkspur.sentinel;

import com.larkspur.sentinel.Model.*;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import static com.larkspur.sentinel.Json.*;

/** Dependency-free test suite. Run with ./test.sh; exits non-zero on failure. */
public final class SentinelTest {
    static final Path ROOT = Path.of(System.getProperty("repo.root", "../.."));
    static Dataset data;
    static int passed = 0;
    static final List<String> failures = new ArrayList<>();

    static void test(String name, ThrowingRunnable r) {
        try { r.run(); passed++; System.out.println("  ✓ " + name); }
        catch (Throwable e) { failures.add(name); System.out.println("  ✗ " + name + " — " + e.getMessage()); }
    }
    interface ThrowingRunnable { void run() throws Exception; }
    static void eq(Object want, Object got, String what) { if (!Objects.equals(want, got)) throw new AssertionError(what + ": expected <" + want + "> got <" + got + ">"); }
    static void truthy(boolean b, String msg) { if (!b) throw new AssertionError(msg); }

    static Intent intent(String acc, String sym, String side, double qty, double px) { return new Intent("I-1", 1, acc, sym, side, qty, px, "u_elena"); }
    static Receipt run(Intent i, ReleaseGrant... g) { return SentinelEngine.evaluate(i, data.stateFor(i), Instant.parse("2027-01-15T15:00:00Z"), List.of(g)); }

    public static void main(String[] args) throws Exception {
        data = new Dataset(ROOT.resolve("data"));
        User hannah = data.user("u_hannah"), daniel = data.user("u_daniel"), elena = data.user("u_elena");

        System.out.println("SENTINEL engine");
        test("allows a clean order", () -> eq(Outcome.ALLOW, run(intent("acc-1001", "ORVN", "buy", 100, 64.1)).outcome(), "outcome"));
        test("blocks restricted instruments and refuses release", () -> {
            Intent i = intent("acc-1002", "HLXR", "buy", 10, 12.75);
            Receipt r = run(i);
            eq(Outcome.BLOCK, r.outcome(), "outcome");
            eq("Hard limits cannot be released. Edit or cancel the order.", SentinelEngine.validateRelease(r, i, hannah, "Compliance approved exception"), "release");
        });
        test("pauses risk-increasing orders on stale prices", () -> eq(Outcome.PAUSE, run(intent("acc-1002", "MRDN", "buy", 200, 27.3)).outcome(), "outcome"));
        test("complex product needs compliance; self-release and wrong role refused", () -> {
            Intent i = intent("acc-1001", "TQLV", "buy", 50, 38.2);
            Receipt r = run(i);
            eq(Outcome.REVIEW, r.outcome(), "outcome");
            eq("You cannot release your own order.", SentinelEngine.validateRelease(r, i, elena, "I am sure this is fine"), "self");
            truthy(SentinelEngine.validateRelease(r, i, daniel, "PM view: fine for this client") != null, "PM should not release suitability");
            eq(null, SentinelEngine.validateRelease(r, i, hannah, "Client signed complex-product acknowledgement"), "compliance");
            Receipt after = run(i, new ReleaseGrant("u_hannah", "Hannah Brooks", "compliance", "Client signed complex-product acknowledgement", 1));
            eq(Outcome.ALLOW, after.outcome(), "after release");
        });
        test("release for an old version does not carry over", () -> {
            Intent v2 = new Intent("I-1", 2, "acc-1001", "TQLV", "buy", 50, 38.2, "u_elena");
            eq(Outcome.REVIEW, run(v2, new ReleaseGrant("u_hannah", "Hannah Brooks", "compliance", "Client signed complex-product acknowledgement", 1)).outcome(), "outcome");
        });
        test("warn needs acknowledgement; decisions expire", () -> {
            Intent i = intent("acc-1001", "ORVN", "buy", 100, 70);
            Receipt r = run(i);
            eq(Outcome.WARN, r.outcome(), "outcome");
            truthy(SentinelEngine.canSubmit(r, i, false, Instant.parse("2027-01-15T15:00:10Z")) != null, "needs ack");
            eq(null, SentinelEngine.canSubmit(r, i, true, Instant.parse("2027-01-15T15:00:10Z")), "acked");
            truthy(SentinelEngine.canSubmit(r, i, true, Instant.parse("2027-01-15T15:03:00Z")).contains("expired"), "expired");
        });

        System.out.println("Parity with the TypeScript reference engine");
        test("matches all fixture cases (outcome, reason codes, exposure, releases)", () -> {
            Map<String, Object> fx = obj(parse(Files.readString(ROOT.resolve("fixtures/sentinel_cases.json"), StandardCharsets.UTF_8)));
            int n = 0;
            for (Object o : arr(fx.get("cases"))) {
                Map<String, Object> c = obj(o), in = obj(c.get("intent"));
                Intent i = new Intent(str(in.get("intentId")), (int) num(in.get("version")), str(in.get("accountId")), str(in.get("symbol")), str(in.get("side")),
                    num(in.get("quantity")), num(in.get("limitPrice")), str(in.get("submittedBy")));
                String rel = str(c.get("release"));
                List<ReleaseGrant> g = rel.equals("none") ? List.of() : List.of(rel.equals("pm")
                    ? new ReleaseGrant("u_daniel", "Daniel Okoye", "portfolio_manager", "Parity fixture release reason", 1)
                    : new ReleaseGrant("u_hannah", "Hannah Brooks", "compliance", "Parity fixture release reason", 1));
                Receipt r = SentinelEngine.evaluate(i, data.stateFor(i), Instant.parse(str(fx.get("now"))), g);
                String id = i.intentId() + " " + i.side() + " " + (long) i.quantity() + " " + i.symbol() + " " + i.accountId() + " rel=" + rel;
                eq(str(c.get("outcome")), r.outcome().name().toLowerCase(), id + " outcome");
                eq(arr(c.get("reasonCodes")), new ArrayList<Object>(r.reasonCodes()), id + " reasons");
                eq(c.get("riskIncreasing"), r.riskIncreasing(), id + " riskIncreasing");
                eq(arr(c.get("released")), new ArrayList<Object>(r.releasedBy()), id + " released");
                for (String[] f : new String[][]{{"positionPctAfter", "a"}, {"sectorPctAfter", "s"}, {"notional", "n"}}) {
                    double want = num(c.get(f[0]));
                    double got = f[1].equals("a") ? r.exposure().positionPctAfter() : f[1].equals("s") ? r.exposure().sectorPctAfter() : r.exposure().notional();
                    truthy(Math.abs(want - got) < 1e-5, id + " " + f[0] + " " + want + " vs " + got);
                }
                n++;
            }
            truthy(n > 1000, "expected 1000+ cases, got " + n);
            System.out.println("    (" + n + " cases)");
        });

        System.out.println("HTTP service");
        test("POST decision, refused self-release, compliance release rechecks to allow", () -> {
            SentinelServer s = new SentinelServer(data, 0);
            s.start();
            try {
                HttpClient c = HttpClient.newHttpClient();
                String base = "http://127.0.0.1:" + s.port();
                var r1 = c.send(HttpRequest.newBuilder(URI.create(base + "/v1/decisions")).POST(HttpRequest.BodyPublishers.ofString(
                    "{\"intent_id\":\"INT-9\",\"version\":1,\"account_id\":\"acc-1001\",\"symbol\":\"TQLV\",\"side\":\"buy\",\"quantity\":50,\"limit_price\":38.2,\"submitted_by\":\"u_elena\"}")).build(), HttpResponse.BodyHandlers.ofString());
                eq(200, r1.statusCode(), "status");
                eq("review", obj(parse(r1.body())).get("outcome"), "outcome");
                var r2 = c.send(HttpRequest.newBuilder(URI.create(base + "/v1/decisions/INT-9/1/releases")).POST(HttpRequest.BodyPublishers.ofString(
                    "{\"released_by\":\"u_elena\",\"reason\":\"I am sure this is fine\"}")).build(), HttpResponse.BodyHandlers.ofString());
                eq(403, r2.statusCode(), "self-release status");
                var r3 = c.send(HttpRequest.newBuilder(URI.create(base + "/v1/decisions/INT-9/1/releases")).POST(HttpRequest.BodyPublishers.ofString(
                    "{\"released_by\":\"u_hannah\",\"reason\":\"Client signed complex-product acknowledgement\"}")).build(), HttpResponse.BodyHandlers.ofString());
                eq(200, r3.statusCode(), "release status");
                eq("allow", obj(parse(r3.body())).get("outcome"), "after release");
                var r4 = c.send(HttpRequest.newBuilder(URI.create(base + "/v1/audit")).GET().build(), HttpResponse.BodyHandlers.ofString());
                eq(3, arr(obj(parse(r4.body())).get("entries")).size(), "audit entries");
                var r5 = c.send(HttpRequest.newBuilder(URI.create(base + "/v1/decisions")).POST(HttpRequest.BodyPublishers.ofString("{\"intent_id\":\"x\"}")).build(), HttpResponse.BodyHandlers.ofString());
                eq(400, r5.statusCode(), "bad request");
            } finally { s.stop(); }
        });

        System.out.println("\n" + passed + " passed, " + failures.size() + " failed");
        if (!failures.isEmpty()) System.exit(1);
    }
}
