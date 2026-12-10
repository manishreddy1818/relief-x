# RELIEF-X architecture

## System and data flow

The React client presents the same operations workflow in two modes. The browser runs the shared TypeScript engine and saves the exercise locally in Simulation mode. Shared mode sends typed commands to Supabase. The Edge Function verifies the session and role, computes the next state with the same engine, and uses a single database transaction to commit it.

```mermaid
flowchart LR
    UI["React and Leaflet command centre"]
    LOCAL["Browser simulation and local storage"]
    EDGE["Supabase Edge operations API"]
    AUTH["Supabase Auth and membership check"]
    DB["PostgreSQL snapshots and audit"]
    UI -->|"Simulation commands"| LOCAL
    UI -->|"Shared commands"| EDGE
    EDGE --> AUTH
    EDGE -->|"Atomic commit"| DB
    DB -->|"Realtime revision refresh"| UI
    LOCAL --> S
    EDGE --> S
    subgraph PLANNER["Shared TypeScript orchestrator"]
        S["Situation Intelligence"] -->|"Zone requirements"| P["Supply Intelligence"]
        P -->|"Depot offers"| R["Route Intelligence"]
        R -->|"Eligible corridors and risk"| M["Mission Coordinator"]
        S -->|"Unmet demand and priority"| M
        P -->|"Available stock"| M
    end
    M --> REVIEW["Proposed missions awaiting a controller"]
```

The central engine applies a road, inventory, zone or fleet command to a working copy, reconciles commitments, then invokes the four stages in order. A run records a shared ID, per-stage attempts, inputs, outputs, and warnings. The snapshot retains up to 200 executions in complete recent runs. Shared mode keeps the full execution and event audit in PostgreSQL.

| Stage | Authoritative input | Output consumed downstream |
| --- | --- | --- |
| Situation Intelligence | Affected zones, field assessments and already committed deliveries | Unmet water, meals and medical demand by zone, priority and affected population |
| Supply Intelligence | Zone requirements, depot stock and approved reservations | Available amounts, depot-to-zone offers and shortages |
| Route Intelligence | Offers, route geometry, reported access, evidence and hazards | Risk assessments and eligible route choices with distance and duration |
| Mission Coordinator | Zone demand, stock, eligible routes, held drafts and available fleet | Proposed missions, unfilled demand, allocation reasons and feasible alternatives |

Optional Open-Meteo and OSRM responses supply weather and travel-estimate context. A server-side LLM can summarise validated stage output through a constrained JSON field. A failed advisory can be retried and the deterministic result supplies the outcome if both attempts fail. Inventory, risk, eligibility and transitions come from the deterministic engine. Seeded scenario summaries and new execution records carry distinct labels in the timeline.

## Allocation and route decisions

The greedy allocator visits critical zones first, then higher affected populations and stable IDs within a severity. It accounts for approved stock reservations and held drafts. For each remaining zone it compares eligible routes and unused, ready vehicles. Within that zone it favours lower assessed risk, then more cargo, shorter distance and duration, smaller sufficient capacity, and stable IDs. Cargo is fitted in medical, water, meals order and checked against remaining demand, depot stock and capacity before updating all three ledgers. The mission stage records the ranking order, stock and demand at selection, vehicle capacity, and feasible route alternatives. Greedy ranking provides a reproducible constrained plan, with no claim of global optimality.

Route assessment checks the latest relevant corridor reports. A closure blocks the route. Uncertain access, stale or missing route-wide evidence, and invalid route geometry make it unverified. Exercise evidence can age up to 24 hours and operator or external evidence up to six hours. The latest route-wide inspection must follow a restriction that has been lifted. Corridor reports supply access evidence, while an external routing estimate supplies travel context. Only low or elevated assessed risk makes a route eligible for new proposals and mission progression through departure.

## Recorded Chennai exercise traces

These excerpts come from independent seeded Chennai runs with a synthetic clock. Each starts with controller approval of MS-012 at revision 1. The next input creates revision 2. In both runs the recorded order is Situation, Supply, Route, Mission, with four completed deterministic stages.

### Road closure

Input command `road_update` reports Inner Ring Road closed. Situation records Velachery as critical and shows unmet demand of 530 water, 450 meals and 60 medical units. Supply accounts for the released reservation. Route marks `r-velachery` blocked and offers the elevated Taramani route at 12.4 km and 35 minutes. The coordinator records this proposal excerpt.

```json
{
  "id": "MS-016",
  "supplierId": "taramani",
  "routeId": "r-velachery-alt",
  "vehicleId": "RX-02",
  "cargo": { "water": 380, "meals": 0, "medical": 60 },
  "status": "pending_approval",
  "selection": { "routeRisk": "elevated", "vehicleCapacity": 440, "allocatedUnits": 440 }
}
```

The audit records the closure, MS-012 requiring replanning, and the updated relief plan. Guindy water on hand remains 785 because this command does not dispatch inventory.

### Inventory shortage

Input command `inventory_update` sets Guindy water to zero. The snapshot stores the change from 785 to 0 and marks MS-012 for replanning. Route keeps the Guindy approach low risk and the Taramani approach eligible at elevated risk. The first Velachery proposal, MS-015, carries 295 meals and 42 medical units from Guindy, with zero water. Its recorded alternative lists Taramani with capacity to carry up to 580 eligible units at that step. The lower-risk choice explains the ordering. The audit records the inventory update, MS-012 requiring replanning, and the new plan. Each new proposal awaits approval.

## Persistence and lifecycle

The workspace row holds a versioned JSONB snapshot for one exercise. Commands carry an expected revision and request ID. The database verifies membership and transition permissions, locks the row, and commits the new revision together with the command, events and execution attempts. A matched retry returns the current state. A changed request ID payload or stale write is rejected.

Approval reserves cargo and a vehicle. Dispatch is a separate controller action that validates the current assignment and debits inventory. Departure checks current evidence and vehicle readiness again. Arrival and failure record what happened to dispatched or moving missions. Cancellation before dispatch releases reservations. Cargo already sent stays committed until an explicit inventory update records any recovery.

[Security and hosted setup](SECURITY.md) · [Verification](TESTING.md)
