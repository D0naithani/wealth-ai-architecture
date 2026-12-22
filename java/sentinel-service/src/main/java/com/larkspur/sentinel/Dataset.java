package com.larkspur.sentinel;

import com.larkspur.sentinel.Model.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static com.larkspur.sentinel.Json.*;

/**
 * Loads the shared fictional dataset (/data). In production these come from the OMS (positions and
 * working orders), the market data feed (with timestamps), the control room (insider and watch lists),
 * the PAD system (pre-clearances), Snowflake (mandates, restricted list) and the risk service.
 */
public final class Dataset {
    public final List<Instrument> instruments;
    public final List<Account> accounts;
    public final List<Client> clients;
    public final Map<String, Mandate> mandates;
    public final List<User> users;
    public final List<WorkingOrder> workingOrders;
    public final Map<String, Map<String, TraderActivity>> traderActivity;
    public final List<PreClearance> preClearances;
    public final int minutesToClose;

    public Dataset(Path dataDir) throws IOException {
        Map<String, Object> wealth = obj(parse(Files.readString(dataDir.resolve("wealth.json"), StandardCharsets.UTF_8)));
        Map<String, Object> firm = obj(parse(Files.readString(dataDir.resolve("firm.json"), StandardCharsets.UTF_8)));
        instruments = arr(wealth.get("instruments")).stream().map(Json::obj).map(m -> new Instrument(str(m.get("symbol")), str(m.get("name")), str(m.get("sector")),
            num(m.get("price")), num(m.get("priceAgeSec")), str(m.get("complexity")), (Boolean) m.get("restricted"), num(m.get("adv")),
            Boolean.TRUE.equals(m.get("watchList")), strings(m.get("insiderUserIds")), str(m.get("watchReason")),
            m.get("eventInDays") == null ? null : (int) num(m.get("eventInDays")), str(m.get("eventName")))).toList();
        accounts = arr(wealth.get("accounts")).stream().map(Json::obj).map(m -> {
            Map<String, Double> pos = new LinkedHashMap<>();
            obj(m.get("positions")).forEach((k, v) -> pos.put(k, num(v)));
            Map<String, Integer> lastBuy = new LinkedHashMap<>();
            if (m.get("lastBuyDaysAgo") != null) obj(m.get("lastBuyDaysAgo")).forEach((k, v) -> lastBuy.put(k, (int) num(v)));
            return new Account(str(m.get("id")), str(m.get("clientId")), str(m.get("name")), num(m.get("cash")), pos,
                m.get("kind") == null ? "client" : str(m.get("kind")), str(m.get("ownerUserId")), lastBuy, num(m.get("typicalOrderNotional")));
        }).toList();
        clients = Stream.concat(arr(wealth.get("clients")).stream(), arr(wealth.getOrDefault("employees", List.of())).stream())
            .map(Json::obj).map(Dataset::client).toList();
        Map<String, Mandate> md = new LinkedHashMap<>();
        obj(wealth.get("mandates")).forEach((k, v) -> { Map<String, Object> m = obj(v);
            md.put(k, new Mandate(num(m.get("maxSinglePositionPct")), num(m.get("maxSectorPct")), (Boolean) m.get("complexAllowed"))); });
        mandates = md;
        users = arr(firm.get("users")).stream().map(Json::obj).map(m -> new User(str(m.get("id")), str(m.get("name")), str(m.get("role")), str(m.get("title")))).toList();
        workingOrders = arr(wealth.get("workingOrders")).stream().map(Json::obj).map(m -> new WorkingOrder(str(m.get("id")), str(m.get("accountId")),
            str(m.get("symbol")), str(m.get("side")), num(m.get("quantity")), num(m.get("limitPrice")), str(m.get("placedBy")), str(m.get("type")))).toList();
        Map<String, Map<String, TraderActivity>> ta = new LinkedHashMap<>();
        obj(wealth.get("traderActivity")).forEach((u, v) -> { Map<String, TraderActivity> per = new LinkedHashMap<>();
            obj(v).forEach((sym, a) -> per.put(sym, new TraderActivity((int) num(obj(a).get("ordersPlaced1h")), (int) num(obj(a).get("ordersCancelled1h")))));
            ta.put(u, per); });
        traderActivity = ta;
        preClearances = arr(wealth.get("padPreClearances")).stream().map(Json::obj)
            .map(m -> new PreClearance(str(m.get("userId")), str(m.get("symbol")), str(m.get("side")))).toList();
        minutesToClose = (int) num(obj(wealth.get("session")).get("minutesToClose"));
    }

    private static List<String> strings(Object o) { return o == null ? List.of() : arr(o).stream().map(x -> (String) x).toList(); }

    public static Client client(Map<String, Object> m) {
        return new Client(str(m.get("id")), str(m.get("name")), str(m.get("type")), str(m.get("country")), (Boolean) m.get("pep"),
            str(m.get("occupationRisk")), (Boolean) m.get("sourceOfWealthVerified"), str(m.get("productComplexity")),
            (int) num(m.get("alerts90d")), (Boolean) m.get("adverseMedia"), str(m.get("riskProfile")));
    }

    public Instrument instrument(String symbol) { return instruments.stream().filter(x -> x.symbol().equals(symbol)).findFirst().orElseThrow(() -> new IllegalArgumentException("Unknown instrument " + symbol)); }
    public Account account(String id) { return accounts.stream().filter(x -> x.id().equals(id)).findFirst().orElseThrow(() -> new IllegalArgumentException("Unknown account " + id)); }
    public Client clientOf(Account a) { return clients.stream().filter(x -> x.id().equals(a.clientId())).findFirst().orElseThrow(); }
    public User user(String id) { return users.stream().filter(x -> x.id().equals(id)).findFirst().orElseThrow(() -> new IllegalArgumentException("Unknown user " + id)); }

    public MarketState stateFor(Intent i) { return stateFor(i, minutesToClose); }

    public MarketState stateFor(Intent i, int minutesToClose) {
        Account acc = account(i.accountId());
        Client c = clientOf(acc);
        List<String> related = accounts.stream().filter(a -> a.clientId().equals(acc.clientId())).map(Account::id).toList();
        TraderActivity act = traderActivity.getOrDefault(i.submittedBy(), Map.of()).get(i.symbol());
        return new MarketState(acc, c, KycBand.of(c), instrument(i.symbol()), instruments, mandates.get(c.riskProfile()),
            related, workingOrders, act, preClearances, minutesToClose);
    }
}
