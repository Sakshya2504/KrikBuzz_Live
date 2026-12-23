# Data model and cricket scoring

MongoDB is the durable source of truth. Redis is used for transient pub/sub and shared rate-limit state; it does not replace the collections described here.

## User

The user collection stores a normalized unique email, display name, bcrypt password hash and server-controlled role. Password hashes are excluded from normal query projections. The public signup schema is strict and creates a fan account only. Admin provisioning is performed by the server from the paired \`ADMIN_EMAIL\` and \`ADMIN_PASSWORD\` environment variables.

## Match

A match has a stable string identifier. The demo match uses `demo`; provider-backed records use an id prefixed by `cd_`. The document contains:

- Match title, format, status, teams, source (`demo` or `cricketdata`) and provider match identifier when applicable.
- Active innings and batting team index.
- Demo `cycle`, incremented when the repeated two-innings demo starts a new cycle.
- Current score: runs, wickets, legal balls, extras and run rate.
- `nextBallSeq` and `latestSeq`, which allocate and expose the match-wide delivery sequence.
- `providerSnapshotSeq` and `providerUpdatedAt`, which track provider score-snapshot revisions independently of delivery sequence numbers.
- `providerFantasyEnabled` and `hasBallByBall`, which record provider availability metadata and whether verified deliveries have been imported.
- `startedOverIndex`, used to determine whether a prediction over has begun.
- `predictionLockVersion`, used to serialize prediction lock decisions against delivery transactions.
- Start and update timestamps.

The match document is the per-match serialization point. A demo delivery transaction reads and updates this document and inserts the matching ball record in the same MongoDB transaction. Provider snapshots update the score view without allocating delivery sequence numbers.

## Ball

Ball documents are immutable delivery records. A unique compound index on \`matchId\` and \`seq\` protects the match-wide order. Each record also includes the demo cycle, innings, zero-based over index, legal ball number, batter, non-striker, bowler, batter runs, extras, total runs, delivery legality, wicket information and occurrence time. Imported provider deliveries additionally store a stable provider event key protected by a unique per-match index.

A ball event is validated against the shared Zod contract before the database transaction commits. The API exposes the same stable public shape without leaking Mongoose document metadata.

The \`since\` query parameter is an exclusive cursor. A request with \`since=12\` returns records with \`seq > 12\`, sorted from lowest to highest sequence. This is the durable ball replay primitive used by the WebSocket hub.

## Prediction

A prediction stores its match id, demo cycle, innings, zero-based internal over, user id, user display name, selected bucket, resolved actual bucket, awarded points and timestamps.

A compound unique index prevents multiple predictions for one fan in the same match cycle, innings and over. The API accepts one-based cricket over numbers, then converts the value to the internal representation.

The prediction window is for the next unstarted over. The match's over-start state is updated by delivery transactions, and prediction submission writes the same match document in a transaction. This prevents a prediction from racing past the first delivery of an over.

### Prediction scoring

The stored runs for an over are summed from committed ball records, including extras.

| Prediction result              | Points |
| ------------------------------ | -----: |
| Exact bucket                   |     10 |
| Adjacent bucket                |      3 |
| Two-bucket distance or greater |      0 |

The three buckets are \`0-5\`, \`6-10\` and \`11+\`. The leaderboard aggregates persisted point totals; it does not trust client-submitted scores.

## Chat message

A chat record stores match id, author user id, display name, bounded text, moderation provider and moderation timestamp. The route applies the per-user/per-match sliding-window allowance and asks Gemini for a structured moderation result. A message is stored and broadcast only after approval. The read endpoint returns the latest fifty messages.

## Match insight

A match insight stores AI commentary text, match id, kind, source kind (`delivery` or `snapshot`), source sequence, innings and generation timestamp. Delivery commentary is linked to a stored delivery sequence. Snapshot-based provider notes use a separate internal sequence namespace and are mapped back to the provider snapshot revision in the API response. A unique index on match id, insight kind, source kind and source sequence avoids duplicate commentary records for one trigger event. The commentary feed reads persisted entries, so it can be recovered after a browser reconnect.

## Simulator lease

The simulator lease collection coordinates which API instance may advance the automatic demo. The lease prevents each replica from independently generating its own delivery sequence for the same demo match. It is separate from the persisted match sequence and ball collection.

## Score calculation

- Team runs equal batter runs plus all recorded extras.
- Wides and no-balls do not consume a legal ball.
- Byes and leg-byes are legal deliveries.
- Over display is derived from completed legal balls, not delivery-record count.
- Run rate is total runs multiplied by six and divided by legal balls. It is zero before a legal ball has been bowled.
- Wickets are incremented only when the validated dismissal counts as a wicket.
- The shared delivery schema rejects combinations that violate the supported scoring rules.

## Transaction requirement

MongoDB multi-document transactions require a replica set or sharded cluster. The local Compose configuration starts a single-node replica set and initializes it through its health check. Production MongoDB must support transactions and should use authentication, TLS, private networking and managed backups.

## Redis data

Redis does not hold authoritative scores or ball history. It stores expiring counters and sorted-set entries for shared rate limiting, and carries transient realtime envelopes over the \`krikbuzz:realtime:v1\` pub/sub channel. Losing Redis may interrupt realtime notifications and protected writes, but committed scores and balls remain in MongoDB.
