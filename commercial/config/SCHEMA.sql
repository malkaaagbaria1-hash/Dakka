-- Dakka pilot database (SQLite via node:sqlite). File: $DAKKA_DATA_DIR/dakka.sqlite
-- Tables are created automatically at startup (CREATE ... IF NOT EXISTS). This file documents them; the code is the source of truth.

-- Generic JSON document store used by all business logic (functions/operations.js through local/store.cjs).
CREATE TABLE IF NOT EXISTS docs(c TEXT, k TEXT, v TEXT, PRIMARY KEY(c,k));   -- c = collection, k = key, v = JSON
-- Partial expression indexes, one per tenant/lookup field (local/store.cjs):
--   org, owner, recipient, courier, pool, shift, state, channel, order, fleet
-- e.g. CREATE INDEX IF NOT EXISTS docs_org ON docs(c,json_extract(v,'$.org')) WHERE json_extract(v,'$.org') IS NOT NULL;
--
-- Collections (c) in use:
--   fleetProfiles (users: role manager|business|courier|customer, org, shift, location, load, settings, payTemplate, stopOrder)
--   fleetOrgs (delivery company: rules, workload, payTemplates, timeRules, coverage, maxJobs, plan, market)
--   fleetInvites, dispatchZones (circle/polygon, color, base/rate/extra, businesses[], couriers[])
--   dispatchBranches, dispatchQuotes, dispatchOrders, dispatchShifts, dispatchPlans, dispatchTickets
--   dispatchLedger, dispatchSettlements, dispatchWagePayments, payAdjustments (bonus/deduction)
--   dispatchRemittances (append-only merchant cash handoff events indexed by order)
--   dispatchTracking (order key, tracking signature version, revoking actor and time)
--   dispatchOrders.remittance is the current state, in the same transaction as each history event.
--   Amounts are integer agorot. The cash tip is excluded. No provider transfer is issued.
--   dispatchProofs (photo / signature), dispatchMessages (chat), dispatchEvents, dispatchAudit
--   dispatchPayments, dispatchReceipts, dispatchCaptures, dispatchPosReceipts, dispatchDevices, dispatchConfig
--   pickupMenus, pickupLinks, pickupOrders, pickupStamps, menuImages, menuReports, blocked, pending

-- Accounts and sessions (local/server.cjs, local/sessions.cjs). Passwords: scrypt(32) hex with per-user salt.
CREATE TABLE IF NOT EXISTS accounts(email TEXT PRIMARY KEY, uid TEXT UNIQUE, salt TEXT, password TEXT, admin INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, uid TEXT NOT NULL, salt TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS locationSessions(uid TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL,
  parent TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, shift TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS consents(uid TEXT, at INTEGER, version TEXT, documents TEXT);
CREATE TABLE IF NOT EXISTS signups(uid TEXT PRIMARY KEY, at INTEGER, data TEXT);

-- Staff (dispatchers / cashiers acting for a principal)
CREATE TABLE IF NOT EXISTS staff(uid TEXT PRIMARY KEY, principal TEXT NOT NULL, role TEXT NOT NULL, name TEXT, at INTEGER);
CREATE INDEX IF NOT EXISTS staff_principal ON staff(principal);
CREATE TABLE IF NOT EXISTS staff_invites(code TEXT PRIMARY KEY, principal TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS staff_log(at INTEGER, staff TEXT, principal TEXT, action TEXT, target TEXT);

-- Leads and manager invitations (admin onboarding)
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY, at INTEGER, data TEXT);
CREATE TABLE IF NOT EXISTS lead_status(lead INTEGER PRIMARY KEY, state TEXT NOT NULL, revision INTEGER NOT NULL, actor TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lead_history(lead INTEGER, state TEXT, actor TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS manager_invites(digest TEXT PRIMARY KEY, lead INTEGER, email TEXT NOT NULL, company TEXT NOT NULL,
  issuer TEXT NOT NULL, expires INTEGER NOT NULL, used TEXT, revoked INTEGER);
CREATE INDEX IF NOT EXISTS manager_invite_lead ON manager_invites(lead);

-- POS / webhook connector (local/pos.cjs)
CREATE TABLE IF NOT EXISTS pos_connections(id TEXT PRIMARY KEY, owner TEXT NOT NULL, provider TEXT NOT NULL, name TEXT NOT NULL,
  branch TEXT, zone TEXT, callback TEXT, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created INTEGER, lastSeen INTEGER);
CREATE TABLE IF NOT EXISTS pos_events(id INTEGER PRIMARY KEY AUTOINCREMENT, connection TEXT, owner TEXT, at INTEGER, kind TEXT, ok INTEGER, externalId TEXT, message TEXT);
CREATE INDEX IF NOT EXISTS pos_events_owner ON pos_events(owner,at);
CREATE TABLE IF NOT EXISTS pos_orders(orderId TEXT PRIMARY KEY, connection TEXT NOT NULL, externalId TEXT NOT NULL, status TEXT, UNIQUE(connection,externalId));
CREATE TABLE IF NOT EXISTS pos_outbox(id INTEGER PRIMARY KEY AUTOINCREMENT, connection TEXT, orderId TEXT, body TEXT, attempts INTEGER DEFAULT 0, next INTEGER, done INTEGER DEFAULT 0);

-- Push notifications (local/notify.cjs)
CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, lang TEXT, created INTEGER);
CREATE INDEX IF NOT EXISTS push_subs_uid ON push_subs(uid);
CREATE TABLE IF NOT EXISTS push_log(id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, channel TEXT, kind TEXT, ok INTEGER, at INTEGER, message TEXT);

-- Card payments (local/grow.cjs)
CREATE TABLE IF NOT EXISTS grow_payments(key TEXT PRIMARY KEY, orderId TEXT, processId TEXT, processToken TEXT, amount INTEGER, state TEXT, at INTEGER, reference TEXT);
