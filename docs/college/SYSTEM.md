# Requirements and design

## Acceptance criteria

| ID | Requirement | Observable acceptance test |
| --- | --- | --- |
| R1 | A restaurant can dispatch through a contractor. | An invited restaurant gets a quote. Only the assigned courier can progress the job. |
| R2 | A customer can use the open market. | An eligible independent courier claims a published offer. A competing acceptance cannot also succeed. |
| R3 | A recipient can follow a delivery. | The tracking view omits the PIN, private phone and price. Revoking the link removes access. |
| R4 | Companies remain isolated. | A different contractor cannot access another company's delivery, settlement or tracking details. |
| R5 | Operators reconcile money. | A PIN and collection confirmation complete delivery. Merchant cash, tips and courier earnings remain separate. |
| R6 | A merchant can withdraw authorization. | Changing POS policy during routing prevents stale confirmation. A pending notification stays bound to its approved destination. |
| R7 | Students can present without connectivity. | Two sample deliveries finish locally in airplane mode with no external requests. |

## Runtime architecture

```mermaid
flowchart TD
  UI["Hebrew and English web interfaces"] --> API["Node.js API and session checks"]
  Mobile["Capacitor · Swift and Java"] --> UI
  API --> Rules["Role, tenant and order rules"]
  Rules --> Store[("SQLite transactions")]
  Store --> Updates["Board change notifications"]
  Updates --> UI
  API --> Maps["Route and address provider"]
  API --> POS["POS intake and retry queue"]
  API --> Push["Push delivery adapters"]
  API --> Pay["Payment adapter"]
```

The [server](../../commercial/local/server.cjs) authenticates requests before the [operations layer](../../commercial/functions/operations.js) applies role-specific decisions. The [store](../../commercial/local/store.cjs) serializes writes. Price calculation may require a road lookup outside a write transaction. The [POS connector](../../commercial/local/pos.cjs) rechecks merchant policy after that wait so a revoked connection cannot confirm a stale quote.

## Order lifecycle

```mermaid
sequenceDiagram
  participant S as Sender
  participant D as Dakka
  participant C as Courier
  S->>D: Request quote for destination
  D-->>S: Price and estimate
  S->>D: Confirm
  alt Managed fleet
    D-->>C: Assignment
  else Open marketplace
    D-->>C: Eligible offer
  end
  C->>D: Accept and collect
  D-->>S: Tracking updates
  C->>D: Delivery PIN and cash confirmation
  D-->>S: Delivered and settlement record
```

The original Firebase architecture and diagrams remain under [design](../04-design.md) and [diagrams](../diagrams). The full offline classroom path is local to one browser. Hosted synchronization, routing, payment callbacks and OS notifications require separate verification.
