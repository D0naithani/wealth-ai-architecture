/** Assembles SENTINEL's market context for an order from the shared dataset. */
import { ACCOUNTS, CLIENTS, EMPLOYEES, INSTRUMENTS, MANDATES, PAD_PRECLEARANCES, SESSION, TRADER_ACTIVITY, WORKING_ORDERS } from "./data";
import { rateClient } from "./engines/riskRating";
import type { Intent, MarketState } from "./engines/sentinel";

export function stateFor(intent: Pick<Intent, "accountId" | "symbol" | "submittedBy">, minutesToClose: number = SESSION.minutesToClose): MarketState {
  const account = ACCOUNTS.find((a) => a.id === intent.accountId)!;
  const client = [...CLIENTS, ...EMPLOYEES].find((c) => c.id === account.clientId)!;
  return {
    account,
    client,
    clientBand: rateClient(client).band,
    instrument: INSTRUMENTS.find((i) => i.symbol === intent.symbol)!,
    instruments: INSTRUMENTS,
    mandate: MANDATES[client.riskProfile],
    relatedAccountIds: ACCOUNTS.filter((a) => a.clientId === account.clientId).map((a) => a.id),
    workingOrders: WORKING_ORDERS,
    submitterActivity: TRADER_ACTIVITY[intent.submittedBy]?.[intent.symbol],
    preClearances: PAD_PRECLEARANCES,
    minutesToClose,
  };
}
