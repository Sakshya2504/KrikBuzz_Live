# Data model and cricket scoring

## User

The user collection stores a normalized unique email, display name, bcrypt password hash and server-controlled role. Password hashes are excluded from normal query projections. Public signup ignores no unknown fields: the shared request schema is strict, so a caller cannot submit a role or extra account fields.

## Match

A match has a stable string identifier. The demo match uses the identifier `demo`. Match documents retain the active innings, batting team index, scoreboard, next sequence number and latest committed sequence.

The match document is the per-match serialization point. A delivery transaction reads and updates this document and inserts the corresponding ball record in the same MongoDB transaction.

## Ball

Ball documents are immutable delivery records. A unique compound index on `matchId` and `seq` protects the per-match order. The delivery event uses a shared Zod schema before the database transaction commits, giving the future WebSocket publisher a stable event shape.

The `since` query parameter is an exclusive cursor. A request with `since=12` returns records with `seq > 12`, sorted from lowest to highest sequence. This is the replay primitive used by Segment 3.

## Score calculation

- Batter runs and all extras are added to the team total.
- Wides and no-balls do not consume a legal ball.
- Byes and leg-byes are legal deliveries.
- Overs are derived from completed legal balls, not the number of delivery records.
- Run rate is total runs multiplied by six and divided by legal balls.
- Retired hurt does not increment the wicket total.
- Dismissal combinations invalid under basic cricket scoring rules are rejected at the shared input boundary.

## Transaction requirement

MongoDB multi-document transactions require a replica set or sharded cluster. The local Compose configuration therefore starts a single-node replica set and initializes it using a health check. Production MongoDB Atlas and other replica-set deployments support the same transaction model.

The local database is unauthenticated and bound to loopback for development only. Use credentials, TLS, network restrictions and managed backups in production.
