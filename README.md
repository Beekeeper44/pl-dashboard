# Precision Labeling — Dashboard

Card release ticker and recomp throughput, backed by Metabase.

## Deploy

1. Push this folder to a Git repo and import it in Vercel, **or** run `vercel`
   from this directory.
2. Framework preset: **Other**. No build step.
3. Set one environment variable — `METABASE_API_KEY`. Everything else has a
   working default (see below).
4. Deploy, then sign in and open **`/api/verify`**.

### `/api/verify`

Runs all three questions over the last 7 days and reports whether each returns
the columns its tab expects. Statuses:

| Status | Meaning |
|---|---|
| `OK` | Wired correctly. |
| `MISMATCH` | Question belongs to a different tab — it names the two env vars to swap. |
| `PARTIAL` | Right question, but a required column is missing or renamed. |
| `EMPTY` | Ran fine, no rows in the last 7 days. Shape unverifiable — widen the range. |
| `UNRECOGNIZED` | Columns match nothing expected. |
| `ERROR` | Metabase rejected it. The SQL error text is passed through in `detail`. |

The dashboard also self-checks on every load: if a tab receives the wrong
shape, it says so and names the env vars, rather than rendering blank.

## Sign-in and users

- `api/_auth.js` holds accounts and sessions; `api/auth.js` is the route. Every
  other route calls `requireUser()` first. **A new route must do the same**, or
  it is open to anyone with the URL.
- First deploy: set `SETUP_CODE`, open the site, choose **Admin setup** and set
  the owner password. Then delete `SETUP_CODE` and redeploy. Put it back only if
  the owner forgets the password.
- No open sign-up and no default passwords. Admins add people on the **Users**
  tab and send each one a one-time link (7 days).
- Sessions last 30 days and renew when the page opens. Turning a user off signs
  them out everywhere. 8 wrong passwords lock that person for 15 minutes.
- `/api/verify`, `/api/debug` and `/api/card` are for admins only.
- API replies are never put in a shared cache.

## Environment variables

| Variable | Required | Default |
|---|---|---|
| `METABASE_API_KEY` | **yes** | — |
| `METABASE_HOST` | no | `https://arena-club.metabaseapp.com` |
| `METABASE_CARD_ID` | no | `34321` — Cards tab |
| `METABASE_RECOMP_CARD_ID` | no | `34354` — Recomp → Total Recomps |
| `METABASE_EV_AGE_CARD_ID` | no | `34387` — Recomp → Avg EV Age |
| `METABASE_ORDERS_CARD_ID` | no | `35872` — Orders → Orders |
| `METABASE_CARD_QUEUE_CARD_ID` | no | `35905` — Orders → Card Queue |
| `DATABASE_URL` | **yes** | Set by connecting Neon under Storage. Sign-in needs it. |
| `SETUP_CODE` | first deploy | 16+ characters. Lets Alan set his password. |

Question IDs are assumed to map in the order they were provided. `/api/verify`
confirms or corrects this.

## Question requirements

Turn **off** question-level caching in Metabase, or auto-refresh will re-serve a
stale result and the numbers will appear frozen.

### Cards — 34321

Variables: `start_date`, `end_date` (Date, required), `grain` (Text, required),
`source`, `card_type` (Text, optional).

Columns: `period`, `shift_slot`, `shift_hour`, `hour_label`, `hour_block`,
`source`, `card_type`, `series`, `cards`, `shift_days`, `avg_per_shift`.

`shift_slot` (0–12) is the sort key, not `shift_hour` — it keeps 12 AM and 1 AM
at the end of the 2 PM–3 AM shift instead of the beginning.

### Total Recomps — 34354

Variables: `start_date`, `end_date`, `grain`. Grader filtering is client-side,
so the query should return every grader.

Columns: `period`, `grader`, `total comps`, `shift total (3pm-11pm)`,
`12-1pm` … `10-11pm`, `outside 12pm-11pm`.

The `★ TEAM TOTAL` row is detected and **excluded from every aggregation** —
KPIs, rail, chart, and the grader dropdown. It stays pinned atop the table as a
reference row. Without that exclusion every number would double.

This tab's shift window is **3 PM–11 PM**, distinct from the Cards tab's
2 PM–3 AM.

### Avg EV Age — 34387

Variables: `start_date`, `end_date`, `grain`, `sport`, `pack_category`.

Columns: `period`, `pack category`, `sport`, `cards sold`,
`avg ev age (days)`, `median ev age (days)`, `75th pct ev age (days)`,
`90th pct ev age (days)`, `oldest ev age (days)`, `percent over 7/30/90 days`.

Averages and percentages are re-aggregated **weighted by cards sold**, so a
one-card group can't swing the headline the way a 561-card group does.

## Reference data

Pack tiers (`PACKS` in `index.html`) — order drives axis, aging grid, stacking
and dropdown:

`Misc.` · `Silver` · `Gold` · `Ruby` · `Emerald` · `Diamond` · `Legendary` ·
`Crown Jewel` · `Special Series`

Sports (`SPORT_COLORS`) — keyed on raw snake_case values from
`admin.cards.sport`:

`baseball` · `basketball` · `combat` · `dc` · `disney` · `football` · `hockey` ·
`marvel` · `one_piece` · `pokemon` · `soccer` · `star_wars`

Unmapped values get a stable hash color. Display labels are title-cased
(`one_piece` → "One Piece") but the raw value is what reaches the query.

## Metabase API notes

**Every parameter needs an `id`.** Metabase rejects parameters without a
non-blank `id`. `api/ticker.js` reads each question's template-tag UUIDs once
via `GET /api/card/:id` and caches them per warm instance, falling back to the
tag name if that endpoint is restricted.

**Transport differs by instance.** Metabase versions disagree on whether the
export endpoints take a JSON body or a form field. The proxy tries four
transports in order and uses the first that genuinely works:

1. `POST /query/json` with a JSON body
2. `POST /query/json` form-encoded
3. `POST /query` with a JSON body (~2000 row cap)
4. `POST /query` form-encoded

A 200 is not treated as success on its own — `/api/card/:id/query` returns 200
with `status:"failed"` when parameters were dropped, so each strategy confirms
the query actually ran before its result is accepted. The winner is reported in
the `X-Metabase-Transport` response header.

**`/api/debug`** runs the chain and reports which transport won, or what each
one returned if all failed.

## Notes

- On Redshift-PROD, `admin.cards` runs roughly 3 hours behind. Repoint at db364
  for a genuinely live wall display.
- Adding a tab: one entry in `TABS` (`index.html`) and one in `CARDS`
  (`api/ticker.js`).

## Timezone toggle (Pacific / Manila)

The button to the right of the header switches all hour labels between Pacific
and Manila. It is **purely presentational** — no refetch, no change to which
rows are counted, and the Metabase questions are untouched. Only the hour and
block labels and the header's shift-window text move.

- **Pacific** (default) — neon green border, US flag, `PT` suffix
- **Manila** — blue border, Philippine flag, `PHT` suffix

**Why the offset is computed, not hardcoded.** Manila is UTC+8 year-round;
Pacific is UTC−7 (PDT) / UTC−8 (PST). The gap is +15h in summer and +16h in
winter. `computeTzOff()` derives it via `Intl.DateTimeFormat` from the first
row's own `period` date, so historical ranges spanning the DST boundary label
correctly. A fixed `+15` would be wrong half the year.

**What the windows become:**

| View | Pacific | Manila |
|---|---|---|
| Cards (`pending_release`) | 2 PM – 3 AM | 5 AM – 6 PM |
| Recomp shift | 3 PM – 11 PM | 6 AM – 2 PM |

Note the Cards window straddles midnight in Pacific and does not in Manila —
the `-3h` shift-date rollback in the SQL exists only because of that Pacific
midnight crossing.

**Where it hooks in:** `TZ` / `TZOFF` state near `slotOf()`; `h12()` and
`blockOf()` do the formatting; `slotLabel()` / `ghLabel()` / `ghBlock()` route
through them; `fillTz()` rewrites `{W<start>-<end>}` and `{TZ}` tokens in the
`TABS[].subtitle` strings. Subtitle template hours are always **Pacific**.

## End of shift / extra time

Two slot-indexed constants sit next to `SLOTS`:

```
var SHIFT_LAST  = 9;    // boundary bar -- END OF SHIFT label goes here
var EXTRA_START = 9;    // first extra-time bar (band starts at its left edge)
```

| | Pacific | Manila |
|---|---|---|
| Last scheduled bar | 10 PM | 1 PM |
| Extra time | 11 PM, 12 AM, 1 AM, 2 AM | 2 PM, 3 PM, 4 PM, 5 PM |

The shift ends at 11 PM PT / 2 PM Manila, so the 11 PM bar is the first hour
past the schedule. The END OF SHIFT label is centered over it and the amber band
starts at its left edge. Extra-time bars are dimmed to 62% with tinted axis
labels; the rail note reads "from 11 PM PT" rather than "after", since the
boundary bar is itself counted.

Both constants are slot indices, not clock times, so the boundary is
timezone-invariant -- slot 9 is 11 PM PT and 2 PM Manila, landing in the same
place in either view. There is no dashed rule; the shading carries the divide.

Keeping them as two constants means the label and the shading can move
independently if the schedule changes.

## Bar gradients & shift palette

Stacked segments use a vertical gradient: lightened at the top, base colour at
55%, slightly darkened at the bottom. Applied via `gradFor(color)` next to
`colorFor()`, and used by the shift rail, the cards chart, and both recomp
charts. Legend swatches and table pills stay flat.

Stops are derived with `color-mix()` from the existing CSS var, so each series
keeps one source of truth — change `--slab` and the gradient follows. The helper
emits `background:<flat>;background-image:<gradient>` so a browser without
`color-mix()` support falls back to the flat fill rather than rendering nothing.

⚠ **Known trade-off.** The palette encodes four categories in two hue families
(customer blue light/dark, slab pack purple light/dark), distinguished by
lightness — the same channel the gradient uses. Where a light segment's darkened
base meets a dark segment's lightened top, the boundary softens, and thin
segments can blur into their neighbours at distance. If that becomes a problem
on the wall display, the fix is either a 1px separator on `.seg` or switching to
the top-sheen variant (highlight on the top 22% only, flat below).

## Recomp shift rail

Identical to the cards rail: same 2 PM - 2 AM span, gradient bars, END OF SHIFT
at 11 PM, amber EXTRA TIME band on the right, same note styling.

`GHOURS` now runs 2 PM through 2 AM with `shift:true` through 10-11pm. The
boundary is derived from the first `shift:false` entry, so changing the
schedule means flipping flags and nothing else.

### Shift-date attribution

A shift starting 2 PM Aug 21 runs past midnight. Work at 12 AM, 1 AM, and 2 AM
on Aug 22 belongs to the **Aug 21** shift. Both queries handle this with
`DATEADD(hour, -3, completed_at)::date`:

| clock time | -3h | shift_date |
|---|---|---|
| Aug 21 2:00 PM | Aug 21 11:00 AM | Aug 21 |
| Aug 21 11:00 PM | Aug 21 8:00 PM | Aug 21 |
| Aug 22 1:00 AM | Aug 21 10:00 PM | **Aug 21** |
| Aug 22 2:59 AM | Aug 21 11:59 PM | **Aug 21** |
| Aug 22 3:00 AM | Aug 22 12:00 AM | Aug 22 |

The `+3h` on the upper date bound keeps the final shift's 12-3 AM tail from
being clipped.

### Column names must match

`normalizeGrader` looks up each `GHOURS[].k` in the API response and falls back
to **0 on a missing key rather than erroring**. A renamed SQL alias therefore
shows up as an empty rail and all-grey grader bars, not an error. The matching
query is `08_recomp_aligned_to_cards.sql`; its aliases are `2-3pm` ... `2-3am`
plus `shift_total` and `extra_time`.

## Card Type tab

Third tab alongside Cards and Recomp, with two pills — **Data** and
**Data Verify** — matching the Recomp sub-tab pattern.

It reuses the Recomp "Total" panel wholesale (KPIs, shift rail, grader chart,
grader table) because the column shape is the same. Only the data source, the
pills, and the unit noun differ. `unit()` reads `TABS[TAB].unit`, so the shared
panel says "recomps" on Recomp and "tasks" on Card Type.

### Question IDs

```
'cardtype:data':   { env: 'METABASE_CARDTYPE_DATA_CARD_ID',   fallback: '34552' },
'cardtype:verify': { env: 'METABASE_CARDTYPE_VERIFY_CARD_ID', fallback: '' },
```

Both are wired. Env vars override the fallbacks so IDs can change without a
redeploy.

The shift-window label ("59% in 2 PM-11 PM PT") is derived from the GHOURS
`shift` flags via `shiftWindowLabel()`, so it tracks both the schedule and the
Pacific/Manila toggle instead of being hardcoded.

### Column naming

The Card Type question names hour columns `2 pm`, `3 pm` … `2 am`, while the
recomp question uses `2-3pm` … `2-3am`. `normalizeGrader` now tries both forms,
so one normalizer serves both tabs. It also accepts `total tasks`,
`shift total (2pm-11pm)`, `extra time (11pm-3am)`, and `outside window`.

Lookups fall back to **0 on a missing key rather than erroring**, so a renamed
alias shows up as an empty rail, not an error message.


### Shift palette (Recomp + Card Type)

```
var GRADER_COLOR  = "#39FF14";   // in shift  -> neon green
var OUTSIDE_COLOR = "#5C6B7A";   // outside / extra time -> grey
```

Both tabs share this, so Data and Data Verify read the same as Recomp.

### Gradient coverage

Every bar in the app is now gradient-filled. Two helpers, same stops:

- `gradFor(c)` — vertical, for bars that grow bottom-up (shift rails, stacked
  charts, grader/task charts)
- `gradForX(c)` — horizontal, for bars that grow left-to-right (the raw /
  pre-graded split bars on the Cards tab, the EV-age table fill bars)

Rotating rather than reusing the vertical version matters: a horizontal bar
filled with a top-to-bottom gradient reads as a different material than the
vertical bars beside it.

Legend swatches, pills, and the source-type chips stay flat so they still
match a single named colour.

## Grader filter (typeahead)

The Grader control is a combobox (`<input list>` + `<datalist>`) rather than a
plain select, so the full PL roster is browsable *and* typing narrows it.
It appears on Recomp (Total) and on Card Type (both Data and Data Verify).

- Rosters are **per tab**, since Card Type is graded by the full PL floor
  (61 names, `CARDTYPE_ROSTER`) while Recomp is a smaller trained group
  (16 names, `RECOMP_ROSTER`). `rosterFor()` picks by active tab.
- Seeding means the list is populated before any query returns, and someone
  with zero rows in the window is still selectable — their entry is labelled
  "no rows in window", so a grader who logged nothing is visible rather than
  silently absent.
- `refreshGraderFilter()` merges the roster with whoever actually appears in the
  response, so a new hire shows up without editing the array.
- Switching tabs clears the selection and rebuilds the datalist, so a name from
  one team never lingers as a filter on the other.
- `gData()` matches fuzzily via `graderMatches()`, which tries progressively
  looser rules and stops at the first hit:
  1. exact (after normalising case, punctuation and whitespace)
  2. name contains the query — typing "rod" finds Rodel / Rodelyne / Rodjie
  3. **query contains the name** — this is the one that matters, because the
     roster label and the value the query returns don't always agree. The
     Metabase filter lists "Aaron Adrianne Joaquin" while
     `first_name || ' ' || last_name` returns "Aaron Adrianne". One-directional
     substring matching returns nothing here; bidirectional finds it.
  4. token prefixes — every typed token must prefix some token in the name, so
     "josh sac" finds Joshua Sacramento
- A match count sits under the field ("1 match", "2 matches"). An unmatched
  query reads "no match in this window" in amber, so an empty chart is
  explained rather than just blank.
- `oninput` re-renders as you type; **Escape** clears the filter.

Sorting is case-insensitive so lowercase entries like `dominic bediones` and
`nelzon litrero` file alphabetically rather than at the end.

## Total column fallback

`normalizeGrader` looks up the total under a list of aliases (`total_comps`,
`total tasks`, `total verifies`, `total`, `count`, …). If none match it
**derives** the total instead of leaving it at 0:

```
total = sum(hour buckets) + outside
```

This exists because a missed alias fails silently — `pick()` returns 0 rather
than erroring — which renders as a full set of empty grader bars with a healthy
shift rail above them. That was the symptom on Data Verify (34618): hour columns
and shift total resolved, but every grader bar read 0.

The derived figure is exact whenever the hour buckets plus `outside window`
account for all rows, which is how these questions are built. If a future
question drops `outside window`, the derived total will undercount by whatever
falls outside 2 PM - 3 AM, so prefer adding a real total alias to the SQL.

## Review tab

Fourth tab, with two pills — **Review (Pre-Graded)** and
**Review Premium (Raw)**.

```
'review:pregraded': { env: 'METABASE_REVIEW_PREGRADED_CARD_ID', fallback: '34684' },
'review:raw':       { env: 'METABASE_REVIEW_RAW_CARD_ID',       fallback: '34685' },
```

Like Card Type, it reuses the shared grader panel (KPIs, shift rail, grader
chart, grader table). `TABS.review.unit` is `"reviews"`, so the panel reads
"Total reviews by grader", "N reviews in extra time", and so on.

It uses `CARDTYPE_ROSTER` for the grader dropdown, since review is done by the
PL floor rather than the smaller recomp group. If review is actually a
restricted group, add a `REVIEW_ROSTER` array and extend `rosterFor()`.

### Colour by pill

Review is split by card condition, so each pill gets its own in-shift colour
and the two read as different series at a glance:

| pill | in-shift bars |
|---|---|
| Review (Pre-Graded) | `#8B5CF6` purple |
| Review Premium (Raw) | `#38BDF8` blue |

Recomp and Card Type stay neon green; extra time is grey everywhere.
`shiftColor()` is the single source — it feeds the shift rail, the grader chart
segments, and the legend swatch, so switching pills recolours the whole tab
consistently rather than leaving a stale swatch behind.

### Note on routing

Server-side, tabs whose question depends on the pill are listed in one
`VIEWED` set rather than chained `||` checks. Client-side, `usesGraderPanel(t)`
is the single predicate for "renders through the grader panel" — it's used by
`setTab`, the timezone toggle, and the load handler. Adding a fifth tab of this
shape means touching those two lists plus the markup, not hunting every
`TAB === "recomp"` comparison.

## Shape guard (false positive fix)

The load handler checks the returned columns against the shape the active view
expects, so a question wired to the wrong tab surfaces as a banner instead of a
silently empty dashboard.

Two bugs as more tabs were added:

1. **`SUB` persists across tabs.** It only means anything on Recomp, but the
   guard consulted it everywhere — so leaving Recomp on "Avg EV Age" and
   switching to Review made the guard expect the EV-age shape and flag
   perfectly good data. `SUB` is now only read when `TAB === "recomp"`.

2. **Three tabs share the grader shape.** Recomp, Card Type and Review all
   legitimately return `grader` columns, so the old `recomp-total` label was
   misleading. The shape is now called `grader`, and it's only wrong on Cards
   or on Recomp's age view.

The env var named in the warning is resolved per tab *and* pill, so it points at
the actual variable to check (e.g. `METABASE_REVIEW_PREGRADED_CARD_ID`) rather
than always naming the recomp one.

## Hot/Cold Zone (Recomp pill)

Third pill on Recomp, backed by question 34849:

```
'recomp:zone': { env: 'METABASE_HOT_COLD_ZONE_CARD_ID', fallback: '34849' },
```

Layout: a single **Total cards** KPI, then a per-sport grid of top-3 players.
Selecting a sport scopes the KPI to that sport and reveals a top-5 leaderboard
below, headed by that sport's logo.

Rows are rank / thumbnail / name / count with **no progress bars** — the counts
carry the comparison and the row reads cleaner without them. The colour cue
comes from the initials circle, tinted in the sport's accent.

### Aggregation is client-side

`normalizeZone()` flattens the response and `zTop(sport, n)` ranks in the
browser, so the sport filter re-ranks in place with no refetch. That is why the
sport `<select>` short-circuits to `renderZone()` instead of calling `load()`.

### Sports

`ZSPORTS` holds 15 sports. The five carrying `main:true` (basketball, baseball,
football, pokemon, one_piece) are the grid on "All". The other ten — soccer,
hockey, yugioh, dragon_ball, combat, marvel, dc, disney, golf, tennis — are
selectable from the dropdown and render as a single card plus the top-5
leaderboard. Showing all fifteen at once buried the ones carrying the volume.

The five main sports have logo files; the rest render an accent tile with a
short mark (`SOC`, `YGO`, `CMB`…). Drop a PNG in `public/logos/` and add `logo:`
to that entry to switch any of them over.

`SPORT_ALIAS` + `canonSport()` normalise source values on ingest — `futbol` and
`Soccer` → `soccer`, `Yu-Gi-Oh` → `yugioh`, `dragonball` → `dragon_ball`,
`UFC` / `boxing` / `MMA` / `wrestling` → `combat`. Unknown values fall through
with spaces and hyphens converted to underscores. Add a line to the map if a
sport shows no data despite rows existing.

### Column tolerance

The player field is read from any of `player_name`, `player`, `character`,
`name`; the count from `cards`, `total_cards`, `card_count`, `count`. The sport
value is lowercased and `onepiece` / `one piece` normalise to `one_piece`.
If 34849 uses none of these, the rail renders empty rather than erroring — add
the alias to `normalizeZone`.

### Logos

`public/logos/*.png` — supplied by the user, black plate knocked out to
transparent, trimmed and normalised to 72px tall so they sit on the panel
without a box.

Pokemon and One Piece are **wordmarks** (the logo already contains the name), so
they carry `wordmark:true` and the text label is suppressed to avoid printing
the name twice. NBA/MLB/NFL are pictorial marks and keep their text label.

⚠ These are third-party trademarks. Fine for an internal ops screen; do not
reuse this build for anything customer-facing or public without checking.

### Player thumbnails

`zThumb()` renders `<img class="zthumb">` when a row carries an image URL
(`image_url`, `image`, `card_image_url`, `front_image_url`) and **initials**
otherwise, tinted in the sport's accent colour.

`initials()` drops middle initials and name suffixes, so Monkey D. Luffy is
`ML` not `MD`, Ronald Acuna Jr. is `RA` not `RJ`, and single-name characters
like Charizard become `CH`.

The `<img>` carries an `onerror` that swaps back to the initials markup, so a
dead URL degrades quietly instead of showing a broken-image glyph on a wall
display nobody is watching.

**Nothing populates the image field yet.** The intended source is Arena Club's
own card scans — no hotlink blocking, no licensed press or marketplace imagery
on a company screen, and the actual slab is more informative than a headshot.
Adding one image column to 34849 turns the circles on with no further code. If
`admin.cards` stores a path or S3 key rather than a full URL, prefix logic goes
in `normalizeZone`.

## Player images via /api/playerimage

Rows without an image URL are resolved server-side (no CORS, shared cache).

### Source routing

One source doesn't cover everything — **"Nami" on Wikipedia is a river in
Korea**, not the navigator, and Wikipedia headshots of athletes are usually
crowd photos rather than portraits.

| sport | sources, in order |
|---|---|
| basketball / baseball / football | **ESPN**, then Wikipedia |
| one_piece | onepiece.fandom.com |
| pokemon | bulbapedia, then pokemon.fandom.com |

**ESPN** gives real transparent-PNG headshots of the right athlete:

```
https://a.espncdn.com/i/headshots/{league}/players/full/{id}.png
```

League slugs `nba` / `mlb` / `nfl`. Athlete ids come from the keyless search
endpoint `site.web.api.espn.com/apis/search/v2?query=...&sport=...`, and the
CDN URL is HEAD-checked before being returned, because missing ids 404 and a
broken `<img>` should never reach a tile.

To pin an athlete, read the id off their ESPN profile URL
(`espn.com/nba/player/_/id/110/kobe-bryant` -> `110`) and add it to
**`ESPN_IDS`**. Do *not* add athletes to `OVERRIDES` — that map is consulted
before the ESPN branch and would block the real headshot.

Retired players often have no headshot on file (Michael Jordan, Mickey Mantle),
which is exactly why Wikipedia stays in the chain behind ESPN.

⚠ ESPN retired its public API in 2014; these endpoints are undocumented and can
change without notice. Every failure falls through to Wikipedia and then to
initials, so breakage degrades rather than breaks.

### Resolution order

1. **`OVERRIDES`** — hand-pinned exact page titles for names known to
   misresolve. Add an entry whenever a tile shows the wrong picture; it is the
   cheapest fix and short-circuits everything below. `null` skips the lookup
   entirely (e.g. `'ian f'`, which isn't a real person).
2. **Exact title** — `titles=<name>`. Reliable when the name is the page title,
   which it usually is.
3. **Search** — `generator=search` plus a sport hint. Fuzzy last resort.

Each step tries `pageimages` first, then falls back to `prop=images` +
`imageinfo`, since PageImages isn't guaranteed on every wiki. The image picker
skips logos, icons, placeholders and nav graphics.

### Image proxy (mode=img)

Tiles point at `api/playerimage?mode=img&name=...&sport=...`, which resolves the
name then **streams the picture through this origin**. This is the piece that
makes it work in production: ESPN and the wikis can refuse hotlinks by
`Referer`, and a browser loading `a.espncdn.com` directly from your page may get
nothing. A server-side fetch has no such problem, and the browser then loads
from the dashboard's own domain.

It also removes the JSON round-trip — the `<img>` src *is* the endpoint, so
there's no fetch/parse/re-render cycle and no CORS surface at all.

A resolution failure returns **404** so the `<img>`'s `onerror` fires and the
tile falls back to initials. Responses carry
`Cache-Control: public, max-age=86400, s-maxage=604800`, so Vercel's edge cache
absorbs the repeat traffic from a 60s auto-refresh.

`?mode=img` omitted returns JSON metadata instead (`image`, `title`,
`attribution`) — useful with `&debug=1` for checking what a name resolves to.

### Caching

Server: module-scope `Map`, 24h TTL, bounded at 500; misses cached too so a
name with no article isn't retried every refresh. Client: `imgCache` per
session — switching sports or a 60s auto-refresh never re-requests a resolved
name.

`?debug=1` bypasses the server cache when testing an override.

### Failure

A miss, an error, or a dead URL all fall through to the initials circle. The
route never returns non-200 for a lookup failure. Kill switch:
`ZONE_LOOKUP_IMAGES = false` in `index.html`.

### Not used, deliberately

**Yahoo Sports** — Getty/AP licensed press photos, no public API,
hotlink-blocked; breaks in production. **TCGplayer** — has an API but image
rights are affiliate-only; if Arena Club holds a partner key, prefer it for
pokemon and one_piece.

⚠ Wiki images carry per-file licences (mostly CC-BY-SA, some fair-use). Fine
internally. The route returns an `attribution` field — surface it if this ever
faces customers.

**Still the best source:** Arena Club's own card scans. No licensing question,
no disambiguation guesswork, and the real slab beats a headshot on a grading
dashboard.

## Bundled Pokemon portraits

`public/portraits/*.png` — official artwork from the PokeAPI sprite set,
trimmed, squared (so the circular crop doesn't lop off a wing or tail) and
resized to 160px.

`LOCAL_PORTRAIT` in `index.html` maps a name to a bundled file and **wins over
the proxy lookup**. Pokemon tiles therefore render with zero third-party
dependency — no ESPN, no wiki, no network beyond your own origin.

Adding more is a two-step: drop the PNG in `public/portraits/` and add the
lowercased name to `LOCAL_PORTRAIT`. This is also the pattern to use once Arena
Club's own card scans are available — point the map at scan URLs and the
external lookups become a fallback rather than the primary path.

Source (Pokemon national dex id, e.g. Charizard = 6):
`raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/{id}.png`

## Hot/Cold Zone — 34849 shape notes

Two things about the live question that the view now handles:

**1. The TOTAL row.** 34849 emits `* TOTAL - 12217 players` alongside the
individual players. Counting it as a player double-counts every card — that's
why the KPI read 199,772 instead of 99,886. `isZoneTotalRow()` detects it (leading
`*`, or `TOTAL - <n>`), holds it aside, and uses its figure for the KPI, which is
authoritative. The player rows are ranked without it.

**2. There is no `sport` column.** With nothing to group by, the five sport cards
were all empty. When `zoneHasSport` is false the view falls back to a single
combined top-12 leaderboard and says so in the hint. Add a sport column and the
per-sport cards light up automatically — no code change.

To enable the sport breakout, add to 34849:

```sql
ac.sport                                   -- basketball | baseball | football | pokemon | one_piece
```

grouped alongside `player`. Values are lowercased and `one piece` / `onepiece`
normalise to `one_piece`.

**Extra columns are surfaced.** `available`, `in packs` and `recomped cards`
render as the row subtitle. They are summed through `zTop()` alongside the card
count, so they stay correct when rows aggregate.

## Rail reconciliation warning

The shift rail compares `SUM(hour columns)` against `SUM(total)` and, when they
disagree, prints an amber warning next to the extra-time note:

> ⚠ 589 of 3,502 recomps fall outside the 2 PM–3 AM PT window — counted in the
> total, not in any hour column

This exists because the failure it catches is otherwise invisible. On 2026-08-24
the dashboard showed TOTAL 3,502 / SHIFT 2,677 / OUTSIDE 236 — the hour columns
summed to 2,677 exactly and 236 sat in the 11 PM bucket, leaving **589 rows in
the total that no hour column accounted for**. The rail looked plausible while
under-representing the day by 17%.

Two things cause it:

1. **The question's total isn't windowed the same way the hour columns are** —
   `COUNT(*)` over the whole date range while the `SUM(CASE WHEN shift_hour…)`
   columns only cover 2 PM–3 AM. Rows at, say, 9 AM land in the total and
   nowhere else.
2. **The upper bound clips at midnight**, so post-midnight work is missing from
   both. The symptom is a hard cliff: a busy 11 PM followed by exact zeros at
   12/1/2 AM.

`08_recomp_aligned_to_cards.sql` handles both — it filters to the window in
`filtered` *before* computing `total_comps`, so the total and the buckets always
describe the same set:

```sql
AND ol.finished_at::timestamp < DATEADD(hour, 3, DATEADD(day, 1, {{end_date}}::timestamp))
DATEADD(hour, -3, ol.finished_at::timestamp)::date AS shift_date
```

If the warning appears, the query feeding the tab is not that one.

## Done / snooze on Hot-Cold Zone

Clicking a player row selects it — accent-tinted background plus a coloured left
bar — and reveals a **DONE** pill. Clicking DONE hides that player for
**5 days**, and the list re-ranks so the next highest moves up. Clicking the row
again, or anywhere off it, collapses the selection without action.

Hidden players appear as chips under the grid (`Kobe Bryant 5d`); clicking a
chip restores them immediately, which matters when someone taps DONE by mistake
on a wall display.

Selection and re-rank work in both the top-3 cards and the top-5 leaderboard,
since both render through `zRow()`.

`SNOOZE_DAYS` at the top of the block changes the window. Expired entries are
dropped on read, so the store self-cleans rather than growing forever.

### ⚠ Storage is per-browser

State lives in `localStorage` under `pl_zone_snooze_v1`. That means:

- Marking DONE on your laptop does **not** clear it on the wall display
- Clearing site data loses the list
- There is no audit trail of who marked what, or when

For a shared operational signal — which is what this is — it belongs
server-side. The app already proxies through `/api/*`, so a small
`/api/snooze` route (GET list, POST name) backed by any store would make it
shared, durable, and attributable. `markDone()` / `unsnooze()` / `loadSnooze()`
are the only three functions that would need to change.

## Filter scoping

Each view shows only its own filters:

| view | filters |
|---|---|
| Cards | date range, grain, source/type |
| Recomp / Total | Grader |
| Recomp / Avg EV Age | Sport (`#sport`), Pack category |
| Recomp / Hot-Cold Zone | Sport (`#zsport`) |
| Card Type, Review | Grader |

**Zone has its own `#zsport` select, deliberately.** It originally shared
`#sport` with Avg EV Age, but `refreshZoneSportFilter()` rewrites that element's
options with the 15 configured zone sports — so after visiting Zone, the Avg EV
Age tab's sport filter listed sports its query knows nothing about. Two views,
two option sets, two elements.

`#zsport` re-ranks in place via `renderZone()` rather than calling `load()`,
since Zone aggregates client-side.

## Assign modal + Assignments pill

Clicking any Hot/Cold Zone row opens a modal: player header with thumbnail,
sport and card count; the 17-name `RECOMP_ROSTER` as toggles; an optional note;
then **Assign N**, **Mark done**, **Cancel**. Escape or a scrim click dismisses.

Assigned rows stay highlighted and carry a badge — the assignee count in the
compact cards, first names on the wide leaderboard where there's room.

Each job row carries the **player's thumbnail**, captured onto the assignment
record at assign time, so a card is scannable by face rather than by reading
every name. Falls back to initials tinted in the assignee's colour.

**Daily lines are folded in.** `dailyJobsByWho()` walks every stored day and
every column, pulling out lines that carry assignees, and merges them with the
zone assignments. One panel therefore answers "what is this person working on"
instead of two half-answers — a recomp assigned from Hot/Cold Zone and a line
assigned on Daily both count toward the same "N active".

Daily rows carry their **column's** colour (Today's Tags green, Next Up orange…)
rather than the person's, so which board a line came from stays readable, and
the subtitle shows the column and day (`Today's Tags · today`).

Opening the Assignments pill loads the Daily store if it hasn't been touched
this session — otherwise lines assigned on a previous visit would be invisible
until someone opened Daily.

The **Assignments** pill inverts player→assignees into assignee→players and
lists **every** roster member, including idle ones. Idle capacity is as useful
to see as busy capacity when deciding who to hand the next recomp to. Cards sort
busiest-first, then alphabetically.

`Mark done` reuses the existing 5-day snooze **and clears the assignment**.
Without that, marking a player done left everyone who was assigned to them still
reading "1 active" for finished work — five people showing a stale assignment
for a recomp nobody was doing any more. The work ending ends the assignment.

### ⚠ Storage — read before relying on this

`ASSIGN_REMOTE = false` means assignments live in `localStorage`. For snooze
that was a tolerable limitation; **for assignments it is actively misleading** —
assigning Aaron on your laptop shows him working on your screen and idle on the
wall display and on his own. Two people can assign the same player and neither
will know.

The code is already structured for the fix: `loadAssign()` / `saveAssign()`
switch to `GET`/`POST api/assignments` the moment `ASSIGN_REMOTE = true`. What's
missing is the route and somewhere to put the rows. Worth adding before this
goes in front of the team.

## Assignment colours + removal

**Per-person colour.** `personColor(name)` assigns by **roster index**, not by
hashing the name. Hashing over a fixed palette collided constantly — Alan Bailey
and Anjello Bumanglag both landed on the same green. Index-based spacing gives
every one of the 17 a distinct hue:

```
hue   = (index * 360/rosterLength + 14) % 360
light = index % 2 ? 72% : 58%
```

Hues land 21° apart and alternating lightness pushes neighbours further apart
than hue alone would. Verified 17 unique colours across 17 people, and it scales
automatically if the roster grows. Names not on the roster fall back to a hash so
they still get a stable colour.

The colour is used for the modal avatar and row tint, the assignment card border
and avatar, and the strip on each job row — the same person reads identically
everywhere, with nothing stored.

**Removing an assignment** works two ways:
- **✕ on any job row** in Assignments removes just that person from that player.
  The record is deleted entirely when the last assignee is removed, so no empty
  shells linger.
- **Unassign all** in the modal, which only appears when a record already
  exists. Clears every assignee for that player at once.

Unticking everyone and pressing Assign does the same thing, but the explicit
buttons make removal discoverable rather than a side effect.

### Fixed: literal `\u2026` in the note placeholder

The placeholder was double-escaped during a patch and rendered
`Prioritise the Prizm parallels\u2026` on screen. HTML attributes don't process
JS escapes — the character has to be literal or a proper HTML entity.

## Daily — cert workflow columns

**Each day has its own board.** A Mon–Sun strip sits above the columns,
defaulting to today. Each day button shows a line count so you can see at a
glance which days are already planned. `‹` / `›` step weeks, the date input
jumps anywhere, and **Today** returns.

Storage is keyed by date (`pl_daily_v2`):
`dailyStore["2026-08-26"] = { today_tags:[…], next_tags:[…], … }`. Empty days
are dropped on save so clicking through a week doesn't accumulate blank boards.

Dates use local `getFullYear/Month/Date`, **not** `toISOString()` — the latter
converts to UTC and would roll the day backwards for anyone west of GMT, which
is everyone on this team.

Five columns left to right, each seeded with three empty lines:

`Today's Tags` · `Next Day Tags` · `Today's Workflow` · `Next Up` · `Additional`

Each has its own accent on the top border and count. Below 1200px they reflow
to two columns rather than crushing to unreadable widths.

- **Click any line to edit** in a centred modal — header shows which column and
  the line's position, a textarea for the text, then Save / Clear / Cancel.
  Enter saves, Shift+Enter keeps the newline, Escape cancels.
- **+ Add line** appends and opens the editor on the new line immediately.
- **✕** removes a line.
- **Drag** by the row (or its ≡ grip) to reorder within a column or move to
  another. Drop above whichever line you're hovering, or into empty space to
  append. The target column outlines in its own accent.
- The header count shows only lines with text, so blanks don't inflate it.

Edits commit **on blur rather than per keystroke** — re-rendering mid-word would
otherwise yank the caret to the start.

### ⚠ Storage

`localStorage` under `pl_daily_v1`, same limitation as snooze and assignments:
per browser, not shared. For workflow notes the whole team reads, this needs the
same server-side treatment.

### Fixed: `var` hoisting killed init

`loadDaily()` was called at boot but `DAILY_COLS` is declared further down the
file. `var` hoists the *name*, not the value, so it read `undefined` and threw
`Cannot read properties of undefined (reading 'forEach')` — which aborted the
rest of the init block and left the Daily pill at zero width. Now loaded lazily
on first open, guarded by `loadDaily.done`.

## Modal placement

The assign modal is **anchored beside the content** rather than centred over it.
The single-sport view only occupies ~760px, so on a wide screen a centred card
covers the list while acres of empty space sit to the right.

`anchorModal(modal, xEl, yEl)`:
- **Horizontal** — 24px to the right of the panel the row belongs to
  (`.zcard` or `#zexpanded`).
- **Vertical** — top edge flush with the panel, so the card reads as a second
  column beside the list rather than floating at an arbitrary height. Every row
  in a card opens the modal at the same place.
- Falls back to centring on the clicked row only when the panel has scrolled
  above the viewport, which would otherwise pin the card to the top edge.

⚠ Anchor on the **`.zcard`**, not the `#zsports` container — the container spans
the full section width, so there is never room beside it and the modal silently
falls back to centred.
- **Clamped** to a 20px viewport margin so it never runs off an edge.
- **Falls back to centred** when the gap is too narrow for the card — a squeezed
  card beside the content is worse than a centred one. Verified at 1180px wide.

Re-anchors on window resize. The scrim lightened from 72% to 55% since the list
stays visible beside the card and shouldn't be buried.

## Assignments grid sizing

Assignments uses its own `.agrid` rather than sharing `.zgrid` with the sport
cards. They solve different problems — a sport card holds three short rows, an
assignment card holds a full name, a status and a job list — and sharing one
breakpoint meant widening either broke the other.

`minmax(360px, 1fr)` with an 18px gap gives four across at 1600px instead of
five at 272px. Long names like "Aaron Adrianne Joaquin" and "Ian Benedict Banua"
now fit on one line rather than wrapping to two.

## Daily — line assignment + Clear all

**Assigning a line.** The line editor now carries the same 17-name
`RECOMP_ROSTER` as the Hot/Cold Zone assign modal, as toggleable chips. Assigned
lines take that person's colour on their left edge and show initials pips —
`personColor()` is shared, so Aaron is the same red on a Daily line, in the
assign modal, and on his Assignments card.

Assignees are stored on the line (`{id, text, who:[]}`) and travel with it when
dragged between columns.

**Clear all** wipes every line for the day currently selected, confirming first
with the count. Other days are untouched.

## ⚠ The demo must never reach the deploy

`vercel.json` sets `outputDirectory: "public"`, so **everything in `public/` is
served** — `demo.html` included. Deployed, it would be live at `/demo.html`:
a page that looks exactly like the dashboard and is entirely fabricated. On a
wall display that's worse than an outage, because nobody can tell.

Two locks:

1. **`.vercelignore`** lists `public/demo.html`, so it isn't uploaded at all.
2. **A host guard at the top of the mock.** Even if the file is copied
   somewhere it shouldn't be, the mock installs nothing unless the hostname is
   local — `file://` / `srcdoc` / `blob:` (empty hostname), `localhost`,
   loopback, `*.local`, or a private LAN range. On anything else it returns
   before overriding `fetch`, logs a console warning, and repaints the amber
   banner red reading *"Demo mock DISABLED on this host — showing live data."*
   `?demo=1` overrides deliberately.

`index.html` itself contains **zero** demo code — verified by grep on every
build, not assumed.

## Demo build (`public/demo.html`)

`demo.html` is `index.html` plus a mock layer that intercepts `/api/*`, so the
whole dashboard runs with no Metabase, no Neon and no deploy. Everything on it
is fabricated. Deleting that one `<script>` block gives the production file
back.

Seeded so the assignment paths are actually exercisable rather than merely
populated:

| seed | why |
|---|---|
| 50 of 58 people have skills | the other 8 stay idle, so idle capacity is visible |
| baseball / basketball / football / pokemon / one_piece have deep primary coverage | that's where the volume is |
| **star_wars has no primary holder, only 2nd-option holders** | fires auto-assign's "went to a second skill" fallback |
| **combat has nobody at all** | fires the "skipped — nobody has that category" path |
| Adrian Carlo is stored as a **legacy flat array** | proves the migration against real data, not just a unit test |
| 26 cards pre-assigned, unevenly | least-loaded auto-assign has an existing load to correct against |
| **queue cards are built FROM the order rows** | an order number read off the Orders tab actually exists on Card Queue |
| 2 Daily lines + 1 zone assignment | Recomp Assignments isn't empty on open |

Card-queue rows are **memoized**, because the seeded assignments are keyed on
`order|ac|card_status` — regenerating rows per request would orphan every one
of them. Orders are memoized for the same reason *and* because the queue is
generated from them: each card inherits its order's number, status, due date
and category. Before that, both tabs invented independent random order numbers,
so no order number existed on both and the find-an-order workflow couldn't be
tested at all.

### ⚠ Interception must not depend on `new URL()`

The first demo build loaded, printed its console banner, and then let every
request through to the real network — the app showed *"The API route isn't live
yet"* while the mock sat there apparently working.

`new URL(relative, base)` **throws** when `location.href` is opaque: `srcdoc`
iframes, `blob:` and `about:` documents. The fallback kept the raw string as the
path, query string still attached, so `/\/api\/ticker$/` never matched
`/api/ticker?tab=cards` and the request escaped.

`parseReq()` now splits path and query by hand and only *upgrades* to `new URL`
inside a try. `isRoute()` matches `(^|/)api/<name>/?$`, tolerating a leading
slash, a relative path, a trailing slash, an absolute URL and a fragment.

The lesson generalises: a mock that fails open is worse than one that fails
loudly, because the symptom points at the server rather than at the mock.

A seeded PRNG means a reload gives identical numbers, so a bug you spot is
still there when you look again. `LAT` adds 260ms of fake latency so spinners
are visible.

Two things the demo cannot show: shared state is per-tab memory, so cross-screen
sync needs a real deploy, and `/api/playerimage` returns 404 so athlete tiles
fall back to initials (bundled Pokemon portraits still resolve).

## Global Refresh button

Sits in the top control bar next to **Auto 60s**, so it's on every tab.

Two independent things go stale on any tab: the **Metabase query** behind it,
and the **shared board** (assignments, skills, daily lines). Refreshing only one
leaves half the screen out of date, so the button does both — fired in parallel,
since they hit different endpoints and neither depends on the other.

It reports the **worse** of the two outcomes, and names which half failed:

| result | label |
|---|---|
| both succeeded | `Updated` |
| query failed | `Data failed` |
| shared board failed | `Board failed` |
| both failed | `Offline` |

"The numbers are stale" and "someone else's edits are missing" need different
responses from whoever is watching the wall, so a single green `Updated` while
the query silently failed would be a lie.

`load()` now **returns its promise** and resolves with `ok` / `error` (it used
to return nothing, so a caller couldn't tell when the data had landed). It
resolves rather than rejects on failure — the error branch already reports to
the user, and rejecting would be a second channel for the same news.

### What `force` does and does not waive### What `force` does and does not waive

`pullState(initial, force)`:

```js
var fresh = (d.rev > stateRev) || (force && d.rev === stateRev);
if(!initial && (pendingWrites > 0 || !fresh)) return "skipped";
```

- **Waived: equality.** The poll ignores an equal revision because nothing
  changed. On an explicit click, re-adopting the same revision is a no-op and
  lets the button give a real answer rather than silently doing nothing.
- **Not waived: a lower revision.** A reset store or stale replica returning
  rev 3 against our rev 70 would wipe saved work — that is the failure that cost
  70 auto-assigned cards and the rule stays absolute.
- **Not waived: an in-flight write.** That guard protects unsaved edits, and a
  click shouldn't override it. Clicking mid-write returns `skipped`; the flush
  step means this is rare in practice.

`pullState` now **resolves with a status** (`ok` / `skipped` / `error`) rather
than rejecting. The boot call is `pullState(true).then(startStatePolling)` — a
rejection there would leave the dashboard running with no polling at all.

Refresh also fixed a routing bug: **Assignments and Team render from `qRows`**
(the card queue) plus shared state, not from the order-level question. Pressing
Refresh on those subtabs used to fetch Orders and leave the cards stale, and
going Orders -> Assignments without ever opening Card Queue showed an empty
panel, because nothing had fetched the queue. `ordersWantsQueue()` now decides:
queue for every Orders subtab except Orders itself.

## Daily / Assignments do not call Metabase

Both views are entirely local — there is no saved question behind either.
`setSub()` short-circuits before `load()` for them, so selecting Daily no longer
produces:

> Could not load data. Unknown tab/view: recomp:daily

The error was harmless but looked like a broken deployment. The footer now reads
"Local — not backed by Metabase" on these two views rather than showing a stale
Metabase source line.

Note the banner is cleared with `banner("")`, not `[hidden]` — it toggles via a
`.hide` class, so setting the attribute does nothing.

## Daily sizing

Sized for a wall display:

| | before | after |
|---|---|---|
| Day button | 74×~60px | 100×99px |
| Day number | 16px | 24px |
| Column min-height | 150px | 340px |
| Column title | 14px | 17px |
| Column count | 13px | 17px |

Columns are `flex-column` with `+ Add line` pushed to the bottom, so all five
stay the same height regardless of how many lines each holds.

## Daily line text sizing

Line text is **15.5px**, up from 14px. 17px was tried first and broke
`sd_ereader_pack` mid-word — mono at that size doesn't fit a fifth-width column.

Assignee pips moved **below** the text rather than sitting inline: an inline pip
plus the ✕ cost ~60px of a ~250px line, which is what forced tag names to wrap
in the first place. Text now gets the full width, and `overflow-wrap:anywhere`
(instead of `word-break:break-word`) means it only breaks a token when there is
genuinely no alternative.

Result: `sd_auto_pack`, `sd_ereader_pack` and `sd_wemby_grail` all sit on one
line with room to spare.

## Daily and the timezone toggle

Boards are keyed by the **Pacific shift date** — that is the canonical identity
of a shift. Flipping the toggle changes the **label only**; nothing moves, so
notes never appear to jump days.

The shift starts 14:00 PT. In Manila that's 14 + 15 = 29h, i.e. 5 AM the *next*
calendar day, so the Manila label reads one day later:

| Pacific | Manila |
|---|---|
| Wednesday, Aug 26 PT | Thursday, Aug 27 PHT |

`dailyDayShift()` computes the offset from `TZOFF` rather than hardcoding +1,
since the gap is +16h under PST — the arithmetic still lands on +1 day, but it
would not if the shift start moved earlier.

`displayISO()` / `keyISO()` convert between the two. The week strip's
`data-day` stays canonical while its label, the date input, and the header all
render through `displayISO()`, and the date input converts back on change. The
"today" highlight compares canonical dates, so it stays on the real current
shift in either timezone.

## Daily — marking a line done

Every line carries a check toggle on its left. Ticking it:

- strikes the text through and drops the row to 50% opacity — the line stays
  visible for the rest of the shift rather than disappearing
- removes it from the **column count**, the **day badge** in the week strip, and
  the **header line count**
- removes it from **Assignments**, since finished work isn't active work

The modal has a matching **Mark done / Reopen** button, which also saves any
text and assignee edits in the same click.

Stored as `line.done`, so it survives reloads and travels with the line when
dragged between columns.

### Two handler traps this hit

The check sits inside `.dline[data-open]`, which opens the editor. Both are
delegated listeners on the **same element**, so `stopPropagation()` in the check
handler does not stop the sibling — the open handler has to exclude `.dcheck`
explicitly, the same way it already excludes `.dkill` and `.dadd`.

Three separate places count lines — `boardCount()` for the week badge, `filled`
for the header, and the per-column `n`. Only two were updated at first, so the
column header read 2 while the day badge read 1.

## High End pill

Sixth Recomp pill, backed by the Value Tracker question:

```
'recomp:highend': { env: 'METABASE_VALUE_TRACKER_CARD_ID', fallback: '3213' },
```

**Two tiers**, filtered client-side on `estimated_value_usd`:
`$2,500 – $4,999` (default) and `$5,000 +`.

**One day at a time**, defaulting to **yesterday**. Yesterday / Today buttons
plus a single date input; day matching is on `finished_at`.

Rows sort by estimated value descending and show: player portrait (via
`/api/playerimage`, same proxy as Hot/Cold Zone), grader pip in their
Assignments colour, set · parallel · company + grade, current EV with the prior
comp beneath it, a percent-change chip (green up, amber down), days since the
last comp, and the Click Me link from the `url` column. The left border is the
sport.

KPIs: comp count, total EV, average change across rows that have a prior comp,
and the biggest mover.

### Timestamp parsing

3213 renders `finished_at` as **"Aug 25, 2026, 6:33 PM"**, not ISO. `heDayOf()`
takes a leading `yyyy-mm-dd` when present, otherwise falls back to `Date` parse,
and returns `""` rather than `"NaN-NaN-NaN"` on failure — a bad row then simply
matches no day instead of poisoning the filter.

## Panel isolation

`showRecompPanel(id, opts)` hides **all** recomp panels and shows one, plus the
KPI strip and the three toggles.

Before this, every branch hid its own siblings by hand — so each new pill had to
remember every older one. High End didn't, and returned before the line that
hides Daily, leaving both stacked on screen. That class of bug recurs every time
a pill is added; a single hide-all-show-one call removes it.

Datasets are wiped on every switch too (`grows`, `rrows`, `zrows`, `heRows`,
`zoneTotal`, `zoneHasSport`) in `setSub`, `setTab`, `setCtSub` and `setRvSub`.
Hiding a panel isn't enough on its own — the arrays persist, so a stale recomp
table could still paint under a new view before its own fetch resolved.

Verified across nine transitions (Total → Daily → High End → Daily → Zone →
High End → Assignments → Avg EV Age → Total): exactly one panel visible at
every step.

## Shared state — /api/state

Daily boards, assignments and snoozes are stored server-side so every screen
agrees. Previously each browser kept its own copy in `localStorage`, which meant
nothing typed on one machine was visible anywhere else.

### Setup (one step)

Provision **Vercel KV** on the project. It injects `KV_REST_API_URL` and
`KV_REST_API_TOKEN`, and the route picks them up automatically — no package to
install, since it talks to KV over its REST API with plain `fetch`. Any Upstash
Redis works too.

Without those vars the dashboard still runs, but each browser keeps its own copy
and an amber **"Local only — changes are not shared"** banner appears at the top.
The banner is driven by the `shared` flag the API returns, so it can't
silently lie about whether syncing is on.

### How it behaves

- **Writes are debounced 400ms**, so typing a line is one request, not one per
  keystroke.
- **Reads poll every 10s.** Another person's edit appears within that window.
- **Daily is keyed per shift date** (`pl:v1:daily:2026-08-26`), so two people
  working on different days can't overwrite each other. Within one section it is
  still last-write-wins.
- **A poll never clobbers an in-flight edit** — `pendingWrites` blocks adoption
  while a save is outstanding, and a poll is skipped entirely when the server
  revision hasn't changed.
- **localStorage is kept as an offline mirror** so the UI paints immediately on
  load, before the first server round-trip returns.
- **Failures are silent and non-destructive.** The API returns 200 with an
  `error` field rather than a status code, and the client keeps its local copy
  and retries on the next poll.

### Verified

Two independent browser contexts against one store: a line typed on A (with an
assignee) appeared on B after one poll, complete with the assignee pip; an
assignment made on A showed on B's Assignments panel; and an edit made on B
appeared back on A. Both directions, no errors.

### Known limits

Last-write-wins within a section. Two people editing the *same* Daily column at
the same time can overwrite each other — the per-day keying narrows this but
doesn't eliminate it. If that becomes a real problem, the fix is per-line
records rather than a per-day blob.

## Neon backend

`/api/state` picks its backend from env, preferring Neon:

| present | backend | shared |
|---|---|---|
| `DATABASE_URL` | Neon Postgres | yes |
| `KV_REST_API_URL` + `KV_REST_API_TOKEN` | Vercel KV | yes |
| neither | module memory | **no** — amber banner |

`GET /api/state` reports which one is live in its `backend` field.

### Setup

Vercel → Storage → Create Database → **Neon** → connect to this project. That
injects `DATABASE_URL`. Nothing else to do — the table is created on first use:

```sql
create table if not exists pl_state (
  key        text primary key,
  value      jsonb        not null,
  updated_at timestamptz  not null default now()
);
```

This adds the one dependency the project has, `@neondatabase/serverless`, which
Vercel installs on deploy.

### ⚠ jsonb cannot be cast straight to int

The revision counter lives in the same table as a bare jsonb number, and
`value::int` is a **syntax error** in Postgres. The increment uses
`(value #>> '{}')::int`, which extracts the scalar as text first. Worth knowing
before anyone "simplifies" that expression.

### Testing status

The backend selection, response shape and emitted SQL were verified against a
stubbed driver, and the KV and memory fallbacks were confirmed. **The Neon path
has not been run against a live Postgres** — there was none available in the
build environment. First deploy is the real test: open `/api/state` and confirm
`"backend":"neon"` and `"shared":true`, then type a Daily line and reload to
confirm it persists.

## High End — parameters and the LOADING hang

`buildParameters()` unconditionally sent `start_date`, `end_date` and `grain` on
every card. Question **3213 declares none of those**, so Metabase rejected the
run, the promise never resolved, and the tab sat on LOADING with an empty panel.

3213 declares `Single Date`, `Min Estimated Value Usd`, `Max Estimated Value
Usd`, `User Name`, `Vendor Name` and `Sport`. The route now sends:

| tier | params sent |
|---|---|
| $2,500 – $4,999 | `single_date`, `min=2500`, `max=4999` |
| $5,000 + | `single_date`, `min=5000` (max omitted, so the clause drops) |

**One calendar day, any time on it.** There is no shift window on this view —
unlike the throughput tabs, a comp at 2 AM and one at 11 PM both belong to the
same day. Filtering happens server-side, so the browser never sees rows it
would then discard.

The client no longer re-filters by date locally either. A second date check
would throw rows away whenever our timestamp parse disagreed with Metabase's
format — the tier check is cheap and safe, a date check on top of a
server-scoped query is not. Changing tier or date refetches.

The view also no longer waits on the network to draw itself:

- The shell (tier pills, date, KPIs) paints the moment the pill is clicked,
  showing **"Loading comps…"**.
- A failed load prints the reason **inside the panel** — a banner above the fold
  is easy to miss when the view itself just looks empty.
- The empty state distinguishes "nothing matched" from "nothing came back":
  *No comps in this tier for today. The query returned 13 rows for other days or
  tiers.* That difference is the first thing you need when a filter looks broken.

## High End — column layout

Twelve fixed columns so every row lines up:

`image · URL · sport · company · grade · set · player · parallel · est. value ·
last comp · change · user`

- **Est. value** green at 21px, **last comp** grey at 14px — the live number is what people scan for, so it outsizes everything else in the row.
- **Change** green when positive, **red** when negative. Red rather than amber:
  a price drop is different news from a warning.
- Sport carries a coloured dot plus the left border; user carries their
  Assignments colour.
- Set / player / parallel flex, everything else is fixed width. Below 1500px the
  columns tighten rather than wrap.

### ⚠ percent_change_from_last is a RATIO

Metabase *displays* that column as a percent, but the API returns **0.1 for
10%**. Rendering it directly gave `+0%` for a card that had moved +10% — visible
on screen and completely wrong.

It is now derived from the two values we already have:

```js
pct = (ev - last) / last * 100
```

Checked against Metabase's own rendering: 3050←3100 → −2%, 2850←2600 → +10%,
9775←865 → +1030%, 4980←5500 → −9%. All match. The raw column is only used when
there is no prior comp to derive from, and is scaled by 100 when it looks like a
ratio.

## High End — reviewed check

A check circle leads every row. Ticking it strikes the row through and drops it
to 45% opacity — the comp stays on screen but stops competing for attention,
same behaviour as a done line on Daily. The header shows `2 of 8 reviewed`.

**Shared across screens** via `/api/state` section `hedone`, so one person
working the list is visible to everyone else within a poll. Verified with two
browser contexts: ticking rows 1 and 3 on one machine produced `10100000` on
both, and unticking propagated back.

### Row identity

A comp has no id of its own, so the key is composite:

```
url | finished_at | player | set | parallel | ev | last_comp
```

The URL alone is **not** safe. If the query ever returns a shared or templated
link, every row ticks together — which is exactly what happened in testing when
all mock rows carried the same URL. The extra fields also separate genuine
near-duplicates: the live data has two Rome Odunze rows at the same $3,960 that
differ only in their previous comp value.

## Date defaults

| view | opens on |
|---|---|
| Cards, Recomp, Card Type, Review | **today** (`start_date = end_date = today`) |
| High End | **yesterday**, by design |

The global range used to default to the last 14 days, so every tab loaded two
weeks of history nobody asked for — the ops question is almost always "today".
Widen the range by hand for a trend.

High End is the deliberate exception: a day's comps aren't complete until the
day is over, so it opens on yesterday. The Yesterday / Today buttons switch it.

## Orders tab

Fifth top-level tab, after Review. Backed by:

```
'orders:all': { env: 'METABASE_ORDERS_CARD_ID', fallback: '35872' },
```

Question **35872**. The env var overrides it if the question is ever replaced.

Columns: `URL · number · status · customer · kind · due · category · in process ·
raw · pre-graded`, sorted by days in process, longest first. Status is a
coloured chip and sets the row's left border. Days is the large number, since
"how long has this been sitting" is the question the tab answers.

Sends no parameters — the card's filters are all optional, so the set is pulled
once and filtered in the browser.

### Categories

Canonical set (`ORDER_CATEGORIES`):

```
baseball · basketball · football · pokemon · one_piece · combat
dc · disney · hockey · marvel · soccer · star_wars
```

`cleanCategory()` strips a trailing tier token (`pN`) plus the separator it
leaves behind, then runs the rest through `canonSport()`:

| source | key | shown |
|---|---|---|
| `baseball - p3` | `baseball` | Baseball |
| `one piece` | `one_piece` | One Piece |
| `star wars - p3` | `star_wars` | Star Wars |
| `ufc - p2` | `combat` | Combat |
| `special - goat p1` | `special_goat` | Special Goat |

Only a **trailing** `pN` is stripped, so `special - goat p1` keeps "goat".
Anything outside the canonical list still renders (title-cased) and is appended
to the dropdown, so a new category shows up rather than vanishing. The raw value
stays in the cell's `title` for hover.

Labels and the colour dot come from the existing `sportLabel()` / `sportColor()`
helpers — already verified against a 290-row sample. A second lookup for the
same twelve values would only drift.

The dropdown lists them in canonical order, not alphabetically.

### ⚠ fillSelect was already taken

The file already had a `fillSelect()` for the sport/pack filters, further down.
Function declarations hoist, so the later one won and every Orders dropdown
rendered raw values (`one_piece` instead of "One Piece") while still filtering
correctly — a silent, display-only failure. The Orders version is now
`fillOrderSelect()`.

### Filters

Status is **multi-select**; Category and Kind are single. All three use the dashboard's own
`.filters` / `.fld` markup and run through `enhanceSelect()`, so they get the
same custom menu as the top bar rather than raw native selects.

Options come from the data that actually returned, so no selection ever yields
nothing. They compose, a choice survives a refresh when the value still exists,
and **Clear filters** resets all three.

**⚠ `syncLabel` only fired on click or on an options change.** Setting `.value`
in code — which is what Clear filters does — left the button showing the old
choice while the table underneath had already reset. `enhanceSelect` now also
listens for `change`, so a programmatic update resyncs the label. This affects
every enhanced select, not just Orders.

### The days column is in-process days

Header reads **In process** and each value carries a small `d` suffix; the KPI
is **Avg in process**. It was labelled "Days", which read like a date.

### ⚠ Panel placement

`#opanel` must be a **sibling** of `#panel-recomp`, not a child. It was nested
inside initially, and since the Orders tab hides `#panel-recomp`, the panel
rendered its 40 rows into a zero-height box — data present in the DOM, nothing
on screen. `panel-recomp` is a `<div>`, not a `<section>`.

## Order status colours

Specified by Alan, shared by Orders and — when it lands — Cards, so a status
reads the same wherever it appears. Defined once in `OSTATUS_COLOR`; the value
drives the chip text, the chip's tinted background and the row's left border.

| status | colour | hex |
|---|---|---|
| pending_grading | purple | `#A855F7` |
| pending_review | blue | `#38BDF8` |
| pending_release | orange | `#F5A524` |
| pending_rescan | dark red | `#CF5A5A` |
| pending_data_issue | red | `#FF4D4D` |
| pending_authentication | light pink | `#F9A8D4` |
| pending_rejection | medium pink | `#EC4899` |
| pending_scan | light green | `#86EFAC` |
| pending_customer_support | dark purple | `#8A6BE0` |

### The two "dark" shades are lighter than their names

A true dark red or dark purple is unreadable as 12px chip text on a `#0E141B`
panel. `#C64F4F` and `#7C5CD6` were tried first and measured 4.08 and 3.84
against the panel — below the 4.5 minimum for small text. They were lifted to
`#CF5A5A` and `#8A6BE0`, both 4.64, which is the darkest that stays legible.

All nine now clear 4.5. They remain clearly darker than their bright
counterparts — dark red vs red `#FF4D4D`, dark purple vs purple `#A855F7` —
which is the distinction that carries the meaning.

## Orders → Card Queue, Assignments, Team

The Orders tab now carries four pills: **Orders · Card Queue · Assignments · Team**.

```
'orders:queue': { env: 'METABASE_CARD_QUEUE_CARD_ID', fallback: '35905' },
```

Question **35905**. It declares an optional `order_number` filter, which the
proxy leaves blank — `orders:queue` sits in `NO_PARAMS`, so the whole queue is
pulled once and filtered in the browser, same as Orders.

### Card Queue

Card-level rows: card link, task link, task status, order number, order status,
due date, AC number, card status, pre-graded, category, and an **Assignee**
column immediately after pre-graded.

- **Per-row dropdown** assigns anyone. People who don't hold that category are
  still listed but marked `· no skill`, so a manual override is possible but
  never accidental.
- **Checkboxes + Bulk assign** for a selection. The prompt only offers people
  skilled in *every* category in that selection.
- **Auto-assign by skill** places every unassigned card in the current filter.
- Filters: category, card status, assignee (including **Unassigned**).

## Two rosters: Data and Review

`ORDERS_ROSTER` (58) does card work. `REVIEWERS` (11) reviews orders. Different
people, different jobs, so separate lists and separate skills.

Read off the Review-tab charts:

> Abe Dato · dominic bediones · Ehm Crucillo · Erys De · Jan Raymond ·
> Jasmin Banaban · Mark Salvador · Patrick Emerson · rence tang · Rose Ann ·
> Xerxia Buena

**Jan Raymond is on both rosters** — one person, both jobs. Stored once in each
list, and because `teamSkills` is keyed by name his skills follow him rather
than existing twice under the same name. A test asserts he appears exactly once
per list.

Names are recorded exactly as the charts print them, lowercase included
(`dominic bediones`, `rence tang`). Some look truncated (`Erys De`, `Rose Ann`)
— worth confirming against the source.

The roster is threaded through rather than hardcoded:

| consumer | roster |
|---|---|
| `rankAssignees(cats, loadFn, roster)` | passed in |
| card combobox / order combobox | `ORDERS_ROSTER` / `REVIEWERS` |
| Assignments grouping | `rosterOf(OAKIND)` |
| Team grid | `teamRoster()` |

### Reviewers have two skills, not twelve

Reviewers don't work by sport. Their whole skill set is:

- **Review (Pre-Graded)** — purple `#A855F7`
- **Review Premium (Raw)** — blue `#1E88E5`

Same pair as every raw / pre-graded column elsewhere, so the colour means the
same thing wherever it appears.

The Team grid shows `skillsForKind(TEAMKIND)` — twelve sports for Data, these
two for Review.

#### An order's required skills are derived, not stored

`reviewSkillsFor(order)` reads the order's own card counts:

| order | needs |
|---|---|
| `pre > 0` | Review (Pre-Graded) |
| `raw > 0` | Review Premium (Raw) |
| both | both |
| **neither counted** | **both** |

That last row matters: an order with no counts would otherwise require *nothing*
and match nobody at all. Offering the whole roster is the safer failure.

This feeds the per-order picker, the bulk Assign to list and the
"outside their skills" warning — which for an order now means the reviewer holds
*neither* skill the order needs, rather than lacking its sport.

### Team — Data / Review pills

Two pills over the same skill grid: **Review** first, **Data** second. Review is
also the default, because a first-position pill that isn't the one selected on
open reads as a bug.

The hint counts the active roster, Clear all skills targets only the active
roster, and switching clears the search — a query typed against one roster is
meaningless on the other.

The per-person count follows the unit of work: reviewers show **orders**, data
staff show **cards**. Showing a card count on the review roster would read as
authoritative and be wrong.

### Team — the skills model

Each roster member holds categories at **two tiers**: **primary** (their main
work) and **2nd skill** (they can cover it, but shouldn't be first pick).
Adrian, for example: primary One Piece / Pokemon / Disney / Marvel, second
Basketball.

#### The mode pills

Two pills sit directly under the name: **PRIMARY** and **2ND OPTION**, each
carrying its own count. They're sized larger than the category chips below,
because the chips are modal and the mode has to be readable in the same glance
as the thing it governs. The active pill is neon for primary, blue for 2nd; the
chip row picks up a matching top border, so the mode is legible from the row
itself and not only from the pill.

**The chip row is scoped to the active tier.** In 2nd Option mode the lit chips
are that person's 2nd options — their primaries are still saved, they're just
not what this row is showing. Switch back and they're all there. Showing both
tiers lit at once made the row look like it hadn't registered the mode change.

A category held in the *other* tier renders dim with a small `1st` / `2nd` tag
rather than as untouched. It has to: a category lives in exactly one tier, so
clicking it **moves** it, and an unmarked chip would make that look like a free
add.

Click a pill to arm a tier, then click categories to file them there:

- category not held -> added to the active tier
- category held in the *other* tier -> moved to the active tier, no need to
  clear it first
- category held in the *active* tier -> removed. The same click always undoes
  itself.

Mode is **per person** and lives in `teamMode`, which is local only. It's a
cursor position, not data — pushing it to `/api/state` would make one person's
mode jump on someone else's screen.

Tiers are told apart by fill, not hue, so the chip still reads as its category:
primary is filled with a solid border, 2nd is a dashed outline with almost no
fill plus a small `2` tag. The tag matters — border style alone is a weak cue
at wall-display distance.

The counts live on the pills, so there's no separate summary row.

#### Search

An input above the grid filters the roster. It reuses `graderMatches()` from
the Recomp grader filter, so "rod" finds Rodel and "jay sal" finds Jay-R
Salili. Escape or **Clear** resets. The count reads "N matches", or "no match
on the roster" in amber so an empty grid is explained rather than blank.

Note the matcher works on whole tokens: `Jay-R` normalises to two tokens, so
"jayr" finds nothing while "jay-r" and "jay" both work. Pre-existing behaviour,
shared with the grader filter.

#### Clearing skills

**Per person** — a `Clear` button appears in a card's header only when that
person actually has skills set; an always-present button on 58 idle cards is
noise. Armed like every other destructive control: first click reads
`Clear 3?`, second click empties both tiers. Each card keeps its own timer, so
arming one doesn't disturb another.

**Whole roster** — `Clear all skills` sits at the right of the search bar,
apart from the search controls and coloured warm rather than neutral. It's the
most destructive control on the page: with no skills set, auto-assign has
nothing to match on and stops placing cards entirely. So it names what it's
about to destroy (`Wipe 12 people? Click again`), and its banner says the
consequence out loud rather than reporting a bland success.

The button is disabled when nothing is set, rather than arming and then
reporting "no skills are set".

#### Storage shape and migration

`teamSkills[person]` is `{primary:[], secondary:[]}`. It used to be a flat
array. Other surfaces and older browsers can still write that shape at any
point in the session, so **every read goes through `normSkills()`** rather than
migrating once at boot — a poll can hand back a legacy record long after load.
A flat array becomes all-primary. A category appearing in both tiers resolves
to primary, keeping the two lists disjoint.

##### ⚠ Normalise once, in place

`skillRec()` repairs a record only when it isn't already canonical, and
canonical includes *disjointness*, not just field types.

Normalising unconditionally returned a **new object on every call**, which broke
every edit: the click handler does `var rec = skillRec(p)` and then calls
`tierOf(p, c)` on the next line — which calls `skillRec` again, replaces the
stored object, and leaves `rec` pointing at a detached copy. The pushes and
splices all landed on the orphan. Nothing threw; the chips simply never changed.
Caught by a unit test on the handler, not by reading it.

### Auto-assign

For each unassigned card in the current filter, it takes everyone whose skills
include that card's category and gives it to whoever has the **shortest queue**.
Least-loaded rather than round-robin, so it self-corrects when someone is
already carrying work from an earlier run.

**Tier gates the pool before load does.** Primary holders are considered first;
secondary holders only when *nobody* holds that category as primary. A primary
holder with six cards still beats an idle secondary — otherwise the tier would
be advisory only, and one busy day would quietly route everything to whoever
happened to be free. Verified: with a primary holder and an idle secondary, all
six pokemon cards went to the primary.

The banner reports the fallback separately from the skips: *"2 auto-assigned. 1
went to a second skill — nobody holds that category as primary."*

Bulk assign shows the two shortlists as separate blocks (`PRIMARY` /
`2ND SKILL`) rather than merging them, and the per-row dropdown marks people
`· 2nd` or `· no skill`.

Cards whose category nobody holds are **skipped and reported**, not silently
dropped: *"12 skipped — nobody has that category as a skill."* Running it with
no skills set says so plainly rather than appearing to do nothing.

### Assignments

Groups assigned cards by **person** or by **category** — a Group by dropdown
switches. Person view shows each queue with the order number and category;
category view shows who holds each card. Idle team members stay visible.

### ⚠ Only adopt a strictly newer revision

`pullState` used to adopt whenever `d.rev !== stateRev`. A server returning a
*lower* rev — a reset store, a stale replica — would then overwrite work this
browser had already saved. Caught in testing: 70 auto-assigned cards vanished on
the next 10-second poll. It now adopts only when `d.rev > stateRev`.

## ⚠ Fixed: three localStorage mirrors never worked

`heDone`, `teamSkills` and `cardAssign` were loaded from localStorage around
line 1875, but declared with `var` some 1,600 lines further down. `var` hoists
the *name*, not the assignment — so the load ran, and then
`var teamSkills = {}` executed later and reset it to empty.

The offline mirror for those three was dead. Only the server pull restored
them, so the UI painted blank until the first round-trip and stayed blank
whenever `/api/state` was unreachable — which reads as "my skills didn't save"
rather than as a sync failure.

They now load at their declarations via `loadLocal(key)`. `zAssign` and
`zSnooze` were never affected; both are declared before they load.

This is the same class of bug as the `DAILY_COLS` hoisting failure noted above.
Worth checking the pattern before adding a fourth store.

## ⚠ Orders could never load on a deployment

`Could not load data. Unknown tab/view: orders`

`api/ticker.js` builds its lookup key as `tab:view` only for tabs listed in
`VIEWED`, and that set was hand-written as
`['recomp', 'cardtype', 'review']` — **`orders` was missing**. So the Orders tab
asked for the key `orders`, while the map holds `orders:all` and
`orders:queue`. The card IDs (35872, 35905) were correct and completely
unreachable.

This never showed in the demo because the mock intercepts `/api/ticker` and
routes on `tab`/`view` itself, so it never touched this code path. It only
appears against a real backend.

`VIEWED` is now **derived from the `CARDS` map** rather than restated:

```js
const VIEWED = new Set(
  Object.keys(CARDS).filter(k => k.includes(':')).map(k => k.split(':')[0])
);
```

A hand-maintained list next to the thing it must mirror is a standing invitation
to this exact bug. A test now walks every `CARDS` entry, rebuilds its key, and
fails on any that can't be reached.

## Avg EV Age: Cards Kept / In Warehouse

Two pills under the Avg EV Age subtab:

| pill | question | population |
|---|---|---|
| Cards Kept | 34387 (`METABASE_EV_AGE_CARD_ID`) | cards that sold |
| In Warehouse | 37588 (`METABASE_EV_AGE_WAREHOUSE_CARD_ID`) | what's currently in the warehouse |

**One renderer, two row sets.** The pill only changes which card ID the proxy
hits (`view=age` vs `view=agewh`); the KPI strip, the bar chart, the
by-pack/by-sport toggle, the average/median/90th toggle and the aging table are
the same code path. The two views cannot drift apart in how they present, which
is the whole point of doing it this way rather than building a second panel.

The chart title names the population — `Average EV age by pack category — in
warehouse`. Two identical-looking charts with different numbers is an easy way
to misread a dashboard.

### In Warehouse is by sport only

37588 has **no pack category** — it reports by sport. So on that pill the
pack/sport toggle is hidden and the grouping is forced to sport; offering the
choice would let you select a grouping that returns nothing. Switching back to
Cards Kept leaves you on sport rather than flipping the chart under you.

The chart title follows: *"Average EV age by sport — in warehouse"*.

#### ⚠ The shape guard keyed on the wrong column

It identified this question by the presence of `pack category`, so a sport-only
EV-age question was classified `unknown` and rejected. The real signature is an
**EV-age column**, which both have:

```js
var hasEvAge = cols.some(c => c.indexOf("ev age") >= 0);
```

A test asserts the new guard accepts both and that the old one would have
rejected 37588's shape.

#### ⚠ 37588's volume column is named differently

Every figure on this view is **weighted by volume**. 34387 calls that column
`Cards Sold`; 37588 calls it **`Cards In Warehouse`**. Unmapped, it read `0`, so
every weighted figure collapsed to a dash while unweighted ones (Oldest) still
rendered — which is exactly what the empty chart with a lone `936` was.

`normalizeAge` now accepts `cards_in_warehouse` / `cards in warehouse` too.
Everything else in 37588 matches on case-insensitive lookup:
`Avg EV Age (Days)`, `Median`, `75th Pct`, `90th Pct`, `Oldest`,
`Percent Over 7/30/90 Days`. Its extra columns (`Cards Without EV`,
`Cards $10+`, `Cards Under $9`, the `Oldest EV Age $10+/Under $9` pair) are
simply unused.

#### Labels follow the population

Every label on this view said "cards sold", which is wrong the moment the
population is warehouse stock. `ageNoun()` returns `cards sold` or
`cards in warehouse` per the active pill, and drives the KPI captions, the bar
tooltips, the chart footnote and the Aging heading.

#### The demo mirrors 37588 exactly

The mock emits the real column names, the real 28-sport list including the long
tail (`garbage_pail_kids`, `volleyball`, `star_trek`, `multi_sport`), and no
pack column. A demo that invents friendlier names hides precisely the mismatches
that break the page — this one is fed through the app's own normalizer in the
test to prove the weighted average comes out as a number rather than a dash.

## Orders: % complete and expandable cards

Backed by **question 37687 "Orders Queue"**
(`METABASE_ORDERS_QUEUE_CARD_ID`) — card-level rows carrying per-task grading
state (`CROP`, `CARD_TYPE`, `CORNER`, `EDGE`, `SURFACE`, `CENTERING`, `REVIEW`)
plus `DONE` / `TASKS` / `REMAINING` / `PCT_COMPLETE`.

### ⚠ 37687 is a parameterised question

It has an **Order Number** filter widget, so run without parameters it can come
back empty or error — which is what "Orders queue not loaded yet" was.

`ensureQueueCards` walks a **three-question chain**, each step stated in a note
above the table so a wall of dashes never reads as broken:

| | question | gives |
|---|---|---|
| 1 | **37687** | per-step grading state, `DONE`/`TASKS` — but parameterised |
| 2 | **37819** (`METABASE_ORDER_CARDS_CARD_ID`) | the cards, with identity and card-type status |
| 3 | **35905** | the cards, and little else |

#### Matching on ORDER_NUMBER and AC_NUMBER

Both identity columns arrive as text that may be padded, prefixed or formatted —
37819 returns `4061789` where 35905 returns `AC4061789`, and an order number can
come back with separators. Every comparison goes through three helpers so the
same card can never be matched one way in the table and another in the
assignment store:

```js
sameOrder(a, b)   // digits, and an empty key never matches
acKeyOf(v)        // digits
acNumeric(v)      // digits, as a number, for sorting
cardsOfOrder(pool, num)   // that order's cards, deduped on AC, AC-ascending
```

Three things this fixes:

- **`cardRevKey` used the raw AC string.** Keyed that way, `AC4061789` and
  `4061789` are two different cards, so an assignment made while one question
  was the source would vanish when the other took over.
- **An empty order key no longer matches an empty one**, which would have put
  every card with a missing order number into every order.
- **Cards are deduped on AC.** A question that joins can return a slab once per
  matched row; assigned twice, the work would be counted twice.

#### 37819: per order, with an unfiltered safety net

The question runs **both ways** — filtered to one order, or bare returning every
order's cards. So the client tries the small request first and falls back to the
big one:

1. Expand a row -> fetch 37819 with `order_number`.
2. If that returns **zero rows or throws**, fetch 37819 **unfiltered** once,
   bucket the result by order number, and resolve every expanded row from it.

The fallback matters because a parameterised question that matches nothing
returns `200` with an empty array and no error — indistinguishable from "this
order has no cards". Rather than trusting the template tag to be named and typed
as expected, the unfiltered set is filtered client-side on the order number,
which cannot miss.

The bulk pull happens **once per session** and is shared by every order that
needs it.

#### The parameter is optional

The proxy sends `order_number` when the client provides one and omits it
otherwise, so both modes work through the same key. The tag is found **by
shape** — exact name, then anything order-ish, then the only tag if there is
one — and the value is coerced to the tag's declared type. A number tag rejects
a string and vice versa, and either way the clause matches nothing *without
erroring*.

That means opening the same order twice costs one request, and opening twenty
orders never pulls every card in the warehouse. A failed fetch clears its state
after 5s so expanding again retries rather than sticking on an error. The empty
state names the case: loading, could-not-load, or no cards returned.

**37819 is the useful fallback.** It carries player, year, brand, set name, set
number and sport, so a row is recognisable without opening the link — those show
under the AC number. It also carries `CARD_TYPE_STATUS`, which *is* one of the
seven steps, so that column is filled live and only the other six are blank.
Progress comes back `null`, never guessed: a dash means **"this question doesn't
say"**, not "not started".

Cards flagged `needs card type` have no identity yet — the real question returns
those columns empty, and the demo reproduces that rather than inventing names
for them.

**The demo was hiding this.** Its 35905 rows carried fabricated `crop`,
`card_type`, `done`, `tasks` columns that the real question does not have, so
the expanded view looked fine locally while depending entirely on 37687. Those
columns are gone. `window.DEMO_NO_37687 = true` reproduces the failure so the
fallback can be exercised.

**Its own key and its own store.** 37687 has no category and no card-type task
URL; 35905 has both but no task state. They're normalised separately
(`normalizeOrderCards` vs `normalizeQueue`) into `oCards` and `qRows`, because a
shared normalizer would have to pretend the missing fields exist. The Orders tab
fetches 37687 once, cached 5 minutes.

### % done column

Between Status and Customer. **Sums `done` / `tasks` across the order's cards**
rather than averaging the per-card percentages: a 1-task card and a 20-task card
are not equal fractions of an order, and averaging lets a nearly-finished small
card mask a barely-started large one. Tooltip gives the raw counts. A dash means
the queue hasn't loaded — not 0%.

### Split evenly on Orders and Card Queue

Both tables gained **Split evenly** beside their bulk button, using the same
allocator. `Bulk assign` was renamed **Assign all**, since there are now two
ways to hand out a selection.

The Card Queue's Assign-to list is multi-select too, but only so a batch can be
*divided*: a card still ends up with exactly one owner. Pressing **Assign all**
there with several names ticked would have to pick a winner, so it refuses and
points at Split evenly rather than resolving the ambiguity silently.

### The Assign to list is multi-select on Orders

Each name carries a **checkbox**. Tick several and Bulk assign puts all of them
on every selected order — an order can be reviewed by more than one person, so
naming one at a time was the wrong shape for the control.

- The menu **stays open** while you tick; choosing several is the point.
- The input shows the name when one is ticked and `N selected` beyond that, and
  that label is excluded from the filter — typing "2 selected" back into a name
  search would match nobody.
- Mismatched skills are counted **per order-person pair**: two reviewers both
  lacking the skill on one order is two mismatches, and reporting one would
  understate it.

The **Card Queue combo stays single-select**. A card is worked by one person;
giving it a multi control would imply otherwise.

### Splitting a selection between reviewers

The reviewer list lives **in the order's toolbar**, not behind a dialog —
picking who and picking how many are one decision, so they belong together.
Each name carries a checkbox, and there are two commits:

- **Split evenly** — contiguous blocks, ascending. 10 cards across 2 gives
  `1-5` and `6-10`, not alternating. An uneven split gives the earlier people
  one extra each (10 across 3 is 4/3/3) so the blocks stay as close to equal as
  they can while staying contiguous.
- **Assign all** — puts every ticked name on every selected card.

Contiguous matters because the numbers get worked in order: a person holding
`1-5` has a range to check off, where alternating leaves everyone with a
scattered set.

`splitBlocks()` is defined once and used by all three surfaces — cards inside an
order, the Orders table, and the Card Queue. Each sorts **ascending by its own
identifier** first (order number, or AC), whatever the table happens to be
sorted by, so "1-5 and 6-10" means the same thing every time. The banner reports
the actual ranges (`abe 3942662-3967148 · dom 3974918-3996958`) rather than just
counts, so a split can be checked without counting rows.

The ticks compose an action rather than showing current state, so nothing is
written until you press one of the two buttons. After committing, both the card
selection and the tick list clear — leaving them set invites a second assign
onto cards that just got one. The banner reports the per-person tally.

**One combo instance per expanded order**, keyed by order number, so two open
orders can't collide on element ids. Each is re-bound after every paint:
`innerHTML` replaces the input, which leaves the factory's already-bound flag
sitting on a discarded node.

### Clear assign

Takes reviewers **off** cards. It acts on the selection when there is one and on
every assigned card in the order when there isn't — clearing after a bad split
shouldn't require re-selecting the same cards first.

Enabled by whether anything in the order **is assigned**, not by whether
anything is selected, for the same reason.

Armed like every other destructive control: the first click states the count
("Clear 6 cards? Click again"), the second does it. It only touches cards that
actually carry a reviewer, and only `cardRev` — an order-level reviewer is
cleared from the order row, not from here.

### Selecting cards inside an order

Each expanded order has its own toolbar: **Select 5 · 10 · All · None**, a
select-all checkbox in the header, per-card checkboxes, and
**Assign N cards…**.

**Select 5 picks 5 cards in that order**, not five across every order you have
open — `cPickedIn(order)` scopes the selection to the order whose button you
clicked. Picks go in AC order, add rather than reshuffle, and **skip cards that
already have a reviewer**, the same rule as the order and queue pickers: picking
those would mean the next assign silently adds to someone else's work. The
banner names what it skipped.

**Assign N cards…** opens the same multi-select picker across the whole
selection. Two details that matter there:

- "Currently assigned" means on **every** selected card. Ticking someone who is
  on only some of them would claim more than is true.
- Clicking a name **adds** across the selection, unless they're already on all
  of them, in which case it removes. Toggling per card would scatter people on
  and off depending on where each card happened to start.

The skills it ranks by come from the selection itself — pre-graded, raw, or both
if it's mixed.

### Assigning a card inside an order

Every expanded card row carries its own **Reviewer** control, so work can be
handed out at either grain: a whole order to one or several reviewers, or
individual cards within it to different people. Both use the same multi-select
picker.

`cardRev` is keyed on the **AC number alone**, not `order|ac|status`. The AC
identifies the slab; its status is merely where the slab has got to. Keying on
the composite would orphan an assignment the moment the card advanced a
step — the same trap that already bit `cardKey` on the queue.

A single card needs exactly one skill — `review_pregraded` or `review_raw`,
from its own `IS_PRE_GRADED` — where a whole order needs whichever skills its
cards collectively imply. The picker's load figure counts cards for a card and
orders for an order; ranking a reviewer by the wrong queue would be a
plausible-looking lie.

Three units of work now share one picker (queue card, order, card-in-order),
routed by a `kind` argument. The 22:00 Manila rollover clears all three.

### Expand an order

The order number is the toggle. Cards sort by AC number **numerically**, on the
digits: they're numbers stored as text, so a string sort puts `AC4060309` after
`AC406031`.

### Completion bands

Keyed to how many of the seven grading steps are **verified**:

| complete | colour |
|---|---|
| 0 of 7 | red `#DC2626` |
| 1-2 | light red `#FCA5A5` |
| 3-4 | orange `#F59E0B` |
| 5 | light green `#86EFAC` |
| 6 | green `#22C55E` |
| 7 of 7 | dark green `#14532D` |

`Tasks complete` and `Pct complete` share the band — they're two readings of one
number, so a white count beside a coloured percentage read as two signals.

Expressed as **sevenths**, not raw counts, so the same function bands a card
with a different step count and bands the order-level aggregate, which only ever
has a percentage. Cut points are the midpoints between adjacent sevenths.

**0 and 100 are exact.** "Nothing started" and "fully complete" are states, not
ranges: 0.1% is light red, not red, and 99.9% is green, not dark green. Rounding
into either would be a lie.

Banded on the counts when they're known, so 4 of 7 is exactly orange with no
boundary rounding; on the percentage otherwise.

#### ⚠ reviewer_override moved off amber

Its amber `#F5A524` was a near-match for the new 3-4 band orange `#F59E0B`,
two columns away in the same row — close enough to look like a mistake rather
than a relationship. It's violet `#A78BFA` now.

The **greens overlapping is fine and deliberate**: `done` sits on the same light
green as the 5-of-7 band, and both palettes use green to mean progress. A test
allows exact reuse but fails on near-matches, which is the case that reads as a
bug.

### The question dropped its DONE column
### The question dropped its DONE column

37687 now returns `TASKS` / `REMAINING` plus `APPROVED` and
`AWAITING_APPROVAL`, with no `DONE`. Tasks-complete is derived as
`tasks - remaining`, preferring an explicit `DONE` if it ever returns. The
percentage prefers the question's own `PCT_COMPLETE` and falls back to the
counts, so the number always agrees with the pair beside it.

Step order is crop, card type, corner, edge, surface, centering, review — card
type sits after crop rather than up against the percentage column.

### "Done" is not complete until it is verified

A step counts toward **Tasks complete** only once it has been *verified*.
`done` means the work is finished but still awaiting approval, so it does not
count.

This is what the question itself does, and the arithmetic in the screenshot
proves it: a card showing `crop=done`, `card_type=approved`, `corner=done`
reports `TASKS 7 / REMAINING 6 / 14.3%` — **1 of 7, not 3**. Only the approved
step counted.

`approved`, `done_skip_verify` and `reviewer_override` all count: each is a
terminal decision. The client prefers the question's own `TASKS`/`REMAINING`
and only falls back to counting steps itself, using the same rule, so a fallback
cannot disagree with the question about what "complete" means.

The demo had been counting every non-queued step, which made every card look
further along than it was — 282 of its 616 cards carry at least one unverified
`done`, so the difference is not marginal.

### Task-state colours

| state | colour |
|---|---|
| `queued` | grey `#6B7280` |
| `done` | light green `#86EFAC` |
| `done_skip_verify` | dark green `#14532D` |
| `approved` | **the same** dark green |
| `reviewer_override` | amber `#F5A524` |

`approved` and `done_skip_verify` share a colour deliberately — both mean
"finished, no further check needed".

**Queued is grey**, not pink: it's the absence of progress rather than a state
worth drawing the eye. It also frees pink to mean exactly one thing — the 50-69%
completion band. A test asserts no task state reuses a band colour.

**Tasks complete takes the same band colour as Pct complete.** They're two
readings of one number, so they shouldn't disagree; a white count beside a red
percentage read as two separate signals.

**`reviewer_override` wasn't in the original four** but 37687 returns it on a
large share of rows, so it needed one. Amber: finished, but by a human
overriding the grade, which is worth picking out from the greens. Unspecified —
easy to change.

Any state the palette doesn't know renders neutral grey rather than silently
borrowing another state's colour.

## Dates don't apply to Orders

Grain, Start date and End date measure work **completed** in a window. Orders
and its subtabs answer a different question — what is open *right now* — which
has no window.

`params()` already stripped `start_date`, `end_date` and `grain` for that tab,
so the rows were always returned regardless. The problem was that the controls
stayed on screen, implying a filter that was never applied.

Three changes:

- The three fields are tagged `data-not-orders` and hidden on that tab. The
  hide handler already existed and was querying that attribute — **nothing in
  the document carried it**, so the selector matched nothing and the code was
  dead.
- `load()`'s date validation is wrapped in `tabUsesDates()`. Without this, a
  blank or reversed date would refuse to run a query that never used the dates.
  Tested: Orders loads with blank *and* reversed dates; Cards is still blocked
  by both.
- The footer said "Window: shift total measures 2 PM–11 PM PT" on Orders, which
  made the same false claim. It now reads *"Showing every open order — no date
  window applies here."*

## Order # filter (Orders and Card Queue)

First control in both filter rows. **Substring, not prefix or exact**: order
numbers get read off a screen or a packing slip, and the digits people actually
remember are usually the tail — so "2522" finds 17622522. Non-digits are
stripped from the query, so a pasted `#17622522` or `order 17622522` still
matches, and a query of only punctuation behaves as empty rather than matching
nothing.

Filters as you type (the selects beside it only fire on change). Escape clears
it, as does **Clear filters**. The border turns neon while it holds a value —
a filter that silently hides 219 of 220 rows has to be visible from across the
room.

Note substring means `2522` also matches `17252200`. That's intended; use more
digits to narrow.

### Empty results say WHICH filter emptied them

"No orders match these filters" is the least useful half of the message. When a
filtered view comes back empty, `emptyReason()` re-runs the set with each filter
dropped in turn and reports what it finds:

- **A filter that matches nothing at all** → *"order # 16568979 matches nothing
  in this data."* Checked **first**: a dead filter also brings rows back when
  removed, so it would otherwise be reported as an ordinary culprit — true, but
  the wrong news.
- **One filter is uniquely to blame** → *"Nothing matches once category is
  applied — clear it and 1 row comes back."*
- **Several filters each hide what the others keep** → named, with no false
  claim that clearing one fixes it.

Applies to both Orders and Card Queue.

## Select 5 / 10 -> choose a person -> Bulk assign

The Card Queue filter row now carries **Select 5 · 10 · None**, an **Assign to**
dropdown, and the existing **Bulk assign** button, in that order.

`pickN()` takes the first N **unassigned** cards in the current filter, in
display order. Unassigned rather than "first N rows": picking cards that already
carry a name means the next assign quietly overwrites someone else's work.

It **adds** to the selection rather than replacing it, so 5 then 5 gives 10. If
fewer than N remain it takes what it can and says so, rather than silently
under-picking; if none remain it explains whether that's because everything is
assigned or because the filter is empty.

### Why the ticks aren't always the first five rows

Because it skips assigned cards, the picks are frequently **non-contiguous** —
rows 1, 5, 6, 7, 8 rather than 1-5 — and some can sit below the fold. With only
a 16px checkbox marking them, that reads as "the button half-worked". Three
things address it:

- Selected rows carry a **full-row highlight** (`.qrow.sel`), visible without
  hunting for checkboxes.
- The first pick is **scrolled into view**, so an entirely off-screen selection
  can't look like nothing happened.
- The banner **names the skips**: *"Picked 5 — skipped 3 already-assigned cards
  along the way."*

A running `N selected` count sits beside the Select buttons. That total used to
live in the panel heading, which was removed; the Bulk assign label alone is
easy to miss at the far end of the row.

The pick buttons carry `user-select:none` — they get clicked repeatedly, and
without it a fast second click selects the label text instead of firing.

### The Assign to combobox

**Typeable.** A real `<input>`, not a `<select>` — so text editing, mobile
keyboards and selection all behave normally, and `enhanceSelect` (which only
grabs `.filters select`) leaves it alone. Type to filter with the same matcher
as everywhere else, arrow keys to move, Enter takes the top match, Escape closes
then clears, blur snaps back to the confirmed pick so half-typed text can't
strand the box.

The menu is bound on **mousedown, not click** — blur fires first on click and
would close the menu before the button ever saw the event.

#### ⚠ Coverage, not all-or-nothing

The old rule required a person to hold **every** category in the selection or
they were labelled "no skill". Select 5 cards spanning marvel, hockey and soccer
and that tagged the *entire roster* unskilled — both useless and false, since
most of them can take most of the cards.

Coverage is a count instead, so it degrades sensibly:

| selection | label |
|---|---|
| one category | `primary` / `2nd option` / `no skill` |
| all covered, all primary | `primary · all 3` |
| all covered, mixed tiers | `covers all 3` |
| some covered | `covers 2/3` |
| none | `no skill` |

Sorted by coverage desc, then primaries ahead of second options at equal
coverage, then least-loaded, then alphabetical. Coverage never yields to load: a
fully-skilled person with nine cards still outranks an idle one who can't do the
work.

A zero-length category list is guarded explicitly — without it `pri === total`
is `0 === 0` and the whole roster gets tagged `primary · all 0`, which is
confidently wrong rather than merely unhelpful.

Picking someone not skilled for the selection is **allowed but flagged** — the
banner reads *"Assigned 5 cards to Dee. 4 outside their skills."* in the error
colour. The queue still has to clear on a short-staffed day, and a silent
mismatch is worse than an explicit one.

Leaving the dropdown on the placeholder and clicking Bulk assign falls back to
the old typed prompt, so that path still works.

#### Three things the enhanced-select wrapper forced

`enhanceSelect()` replaces every `.filters select` with a custom button and
menu, which constrains anything built dynamically:

1. **No `<optgroup>`.** The menu builder walks `sel.options`, which flattens
   groups and drops their labels — the grouping would vanish from the only
   dropdown users actually see. The tier goes in each option's text instead.
2. **Style the button, not the select.** `.csel select` is `opacity:0` and
   zero-sized, so the armed state is `.csel.armed .cselbtn`.
3. **Don't set `disabled` on the select.** The visible control is the button,
   which stays clickable regardless. The wrapper gets an `armed` class and the
   placeholder option carries the message.

A `MutationObserver` on `childList` already rebuilds the menu when options are
repopulated, so rewriting `innerHTML` is safe.

## Due dates render like Metabase

`2026-07-06` shows as **Jul 6, 2026**, matching the question's own rendering.

`fmtDue()` parses the string **by hand** rather than via `new Date(str)`. A bare
`YYYY-MM-DD` is parsed as UTC midnight and then printed in local time, so
anywhere west of Greenwich every date lands a day early — on a Pacific wall
display "due Jul 6" silently becomes "Jul 5" for the entire table. There's a
test asserting the naive approach really does shift it and that `fmtDue`
doesn't.

Anything that isn't a plain ISO date passes through untouched (including month
`00` or `13`), because a mangled date is worse than an unstyled one. The stored
value stays ISO — only the display changes — which is what lets date sorting
stay a plain string compare.

## Sortable columns (Orders and Card Queue)

Click any header to sort; click it again to flip. Arrow keys work too
(`role="button"`, Enter/Space).

### Right-aligned headers put the arrow first

`justify-content:flex-end` pushed a trailing arrow flush against the cell edge,
where it was clipped — so `% done`, `In process`, `Raw` and `Pre-graded` looked
unsortable when they always were. Those four render the arrow *before* the
label. `.sortcol` gets `min-width:0` and `.sortar` gets `flex:0 0 auto`, so a
long label shrinks and the arrow never does.

**One metadata list drives both the header and the comparator** (`OCOLS`,
`QCOLS`), so a header can't end up sorting by a different field than it names.
Each column declares a `type`:

- `num` — real numbers
- `numstr` — numeric strings like order numbers, because a text sort puts `9`
  after `17622522`
- `date` — ISO strings, which compare correctly as text
- `text` — everything else, compared with `numeric:true` collation

Three behaviours worth keeping:

- **Missing values sink in both directions.** Flipping to find the oldest due
  date shouldn't surface a wall of blanks first. Zero is a value, not a blank.
- **A new column starts in the direction that's useful first** — biggest for
  numbers, earliest for dates, A-Z for text. Re-clicking the active column
  flips it.
- **`sortRows` copies before sorting.** For the queue, the array it's handed is
  the live `qRows`; sorting in place would reorder the underlying data.

**Both tables now open sorted by due date, oldest first** — the queue is worked
in due order, so the row to pick up next is at the top. Orders previously opened
on days-in-process descending, which answers a different question ("what is most
stuck") and is still one header click away. The arrow is always present so columns don't
shift width when the active one changes — it just dims when inactive.

The queue's select-all checkbox now lives in `QCOLS` as a `raw` cell rather than
being spliced into the generated header with a string replace, which would have
broken the moment a column's styling changed.

## ⚠ The Orders grid had one track too many

`--ocols` declared **eleven** tracks for **ten** columns. Every cell from "in
process" rightward sat in the wrong track, and Pre-graded landed in the 74px
meant for Raw — which is why its header wrapped onto two lines. Both the wide
and narrow declarations were wrong.

There's now a test that parses `OCOLS`/`QCOLS`, counts the cells the row
actually emits, counts the tracks in *every* `--ocols`/`--qcols` declaration
including the media-query overrides, and fails if the three disagree. This class
of bug is invisible in a syntax check and easy to miss by eye — the table still
renders, just misaligned.

## In-process days on the Card Queue

The queue question doesn't carry `in_process_days`; it's on the order question.
The Card Queue now uses the same cached `order -> days` lookup the Assignments
panel does (`ensureOrderDays`, 5-minute cache), and the column is sortable via a
`__ipd` synthetic key.

A dash means the join hasn't landed or failed, **not** zero days — same rule and
same severity colours as the Orders table.

### The join is on digits only

`orderKeyOf()` strips everything but digits from both sides. The two questions
are free to format an order number differently — `"17787772"`, `17787772`,
`" 17787772"`, `"#17787772"`, `"17,787,772"` — and a strict string compare
matches only the first, yielding a silent column of dashes.

### An empty column now says why

Three different causes produced identical dashes. The panel now names which:

- *"the orders question returned no rows"*
- *"the orders question has no in_process_days column"*
- *"no queue order number matched the orders question"*

Shown in the filter row, not just the console, with the counts and sample keys
logged alongside for diagnosis.

### Blank category labels

`cleanCategory()` can return `""` for a value it doesn't recognise (or one that
is nothing but a trailing `P3`), which rendered a coloured dot with **no label**
— indistinguishable from a rendering fault. `categoryLabel(key, raw)` now falls
back to the raw text, and to an em dash if even that is empty.

Both questions also log their actual column names once per load
(`card queue columns: [...]`), because when a column renders blank the
question's real shape is the only thing worth knowing.

## "Grey" row text was never grey

Both tables already set `color:#FFFFFF` with no dimming rule anywhere — sampling
the screenshots confirms peak text pixels at **250 and 255**. What reads as grey
is **stroke antialiasing**: at `font-weight:400` most pixels of a thin glyph are
partial coverage (~rgb(170)) and only the stroke centre reaches white, so a row
looks grey next to a bold order number.

Changing the colour would have been a literal no-op. The fix is weight:
`.orow`, `.qrow` and `.acell` now carry `font-weight:500` with an explicit
`color:var(--tx)`, and row links went to 500 too so they aren't the thin ones
instead. Row font sizes went up half a step (14.5 / 14px).

The `.z` zero state keeps its dimming on purpose — a zero is an absence, not a
value competing for attention.

### Same fix on the Team page

Skill chips had `opacity:.78` on top of 12.5px/400 text, which lands around
rgb(150). They're now `opacity:1`, 13px, weight 500.

**Set vs unset survives without dimming**: a selected chip carries a coloured
border *and* a fill, and an other-tier chip carries a coloured border plus its
`1st`/`2nd` tag. That was always a stronger signal than faded text — the fade
was doing nothing except making the label hard to read. Hover now shifts the
border instead of the opacity.

Also lifted: the mode pills (`.6` -> `.85`, weight 500), the per-person Clear
button (`.4` -> `.7`), and the tier tag (9.5px -> 10.5px at weight 600).

**Three inline `opacity:.5` dims** were hiding from the stylesheet — the "idle"
count on Team cards, the "no cards" count on Assignments cards, and the same on
the zone panel. All three now stay secondary by *colour and size* rather than by
fading the glyphs. A test asserts none are left.

## Table headers

`.ohead`, `.qhead` and `.hhead` all moved from 10.5px to 12.5px with tighter
letter-spacing, and stay at one shared level across the three tabs.

## Orders table — days-in-process severity

`In process` carries a colour band instead of being one more grey number, so
the eye lands on the worst rows without reading any of them:

| days | class | colour |
|---|---|---|
| < 7 | `d-ok` | normal text |
| 7-13 | `d-warn` | amber |
| 14-29 | `d-bad` | red |
| 30+ | `d-crit` | red, semibold |

**7 is the same line the `7+ DAYS` KPI draws**, so the number above the table
and the colours inside it can't disagree — there's a test asserting the KPI
count equals the coloured-row count. 14 and 30 split what's left: with a 28-day
average almost every row clears 7, and a single red would colour the whole
screen and say nothing.

`null` days render blank and uncoloured; `0` is a real value, not a missing one.

## Orders / Card Queue — headings removed

The `<h2>Orders — 140 of 140 orders` and `<h2>Card queue — 220 of 220 cards`
lines are gone. Both counts duplicated the KPI card directly beneath them
(`ORDERS 140 all`, `CARDS 220 all`), and the subtab pill above already names
the panel. The Card Queue hint also carried "N selected", which still shows on
the Bulk assign button ("Bulk assign 5"), so nothing was lost.

Two things this needed beyond deleting the markup:

- **Guard the writers.** `$()` is `getElementById`, which returns `null`, so
  `$("ohint").textContent = …` would throw and abort the whole render. Both
  writes are now `if($("ohint"))`, left in place rather than deleted so the
  heading can be restored by putting the markup back with no JS change.
- **Replace the spacing.** There is no `.panel` CSS rule at all — `class="panel"`
  is unstyled — and `.subtabs` has `padding-bottom:0` while `.ofilters` zeroes
  its own padding. The `<h2>` was the only thing holding the filter row off the
  pills. `.ofilters` now carries `margin:18px 0 16px`.

Assignments and Team still have their headings, so the four Orders subtabs are
no longer consistent with each other.

## Category colours

One map (`SPORT_COLORS` -> `sportColor()`) drives category colour on **every**
surface — Assignments rows, the Card Queue table, the Team skill chips, the
per-card picker and both modals all call it, so a change lands everywhere at
once.

| category | colour | |
|---|---|---|
| baseball | blue | `#1E88E5` |
| basketball | orange | `#F5822A` |
| football | brown | `#8B5A2B` |
| pokemon | yellow | `#FFD84D` |
| one piece | grey | `#9CA3AF` |
| soccer | sky blue | `#8ED8FF` |
| disney | purple | `#A855F7` |
| marvel | red | `#E23636` |

### The unspecified ones

Chosen for semantic fit, then measured:

| category | colour | why |
|---|---|---|
| hockey | ice cyan `#22D3EE` | reads as ice |
| dc | indigo `#4338CA` | DC is blue, but blue sits between baseball and soccer |
| star wars | green `#4ADE80` | lightsaber; grey went to one piece |
| combat / ufc | deep crimson `#9F1239` | fight-sport red, kept much darker than marvel |
| wrestling | teal green `#14B8A6` | |
| yu-gi-oh | magenta `#E879F9` | |
| multi sports | dark slate `#64748B` | not one piece grey |
| grail | gold `#FACC15` | |

Blue and sky blue are the same hue by definition, so **baseball and soccer are
separated by lightness** (`l=0.51` vs `l=0.78`) rather than hue.

### Every pair is distance-checked

A test measures hue, lightness *and* saturation distance between every distinct
colour in the map — not hue alone, since two blues differing only in lightness
are still tellable apart. It caught four collisions that would otherwise have
shipped:

- baseball vs soccer, 1 degree apart
- marvel red vs the first combat pink, 19 apart
- basketball orange vs the first wrestling amber, 8 apart
- disney purple vs the first yu-gi-oh violet, 18 apart

Closest surviving pair is baseball vs hockey at 20. `combat` and `ufc` share a
colour deliberately — they're the same thing.

Unselected Team chips moved from `opacity:.55` to `.78`: the lower value dimmed
the category dot along with the chip and made the colours hard to read.

## Raw = blue, pre-graded = purple

One colour pair for this distinction everywhere it appears:

| | colour | var |
|---|---|---|
| Raw | `#38BDF8` blue | `--raw` |
| Pre-graded | `#8B5CF6` purple | `--pre` |

**These are not new colours.** The Review tab already drew exactly this
distinction in exactly these two values (`REVIEW_RAW_COLOR` /
`REVIEW_PREGRADED_COLOR`); they're now promoted to CSS vars so Orders, Card
Queue and Cards reuse the same convention instead of inventing a second one.

Applied to:

- **Orders** — the Raw and Pre-graded columns and their headers, plus both
  halves of the `RAW / PRE-GRADED` KPI (`kpiHTML` injects `v` as HTML, so the
  two numbers carry their own colours around a dimmed slash).
- **Card Queue** — the Pre-graded column reads yes/no, so it carries *both*
  colours: purple for yes, blue for no. It previously used neon green for yes,
  which collided with the "selected" meaning green carries elsewhere.
- **Cards** — the `Raw / shift` and `Pre-graded / shift` KPIs.

A zero gets `.z` (plain text at 35%) rather than the full colour: a zero is an
absence, not a quantity, and colouring it as loudly as a real count makes empty
columns compete with full ones. Nulls render blank and also carry `.z`.

### What was deliberately left alone

The Cards tab's **group cards** (`renderGroups`) already use a per-source pair —
each source's own colour for raw and a darker variant for pre-graded
(`cust`/`cust2`, `slab`/`slab2`). Recolouring those to blue/purple would make
every source look identical and erase the distinction those cards exist to
draw. The aggregate KPIs above them are safe to recolour because they're summed
across sources.

## Contrast pass

- Table headers (`.ohead`, `.qhead`, `.hhead`) moved from `opacity:.55` to
  `.8` and now share one level across all three tabs.
- `.o-num`, `.o-raw`, `.o-pre` lost their `opacity:.8` — they're data, and there
  was no hierarchy reason for them to be dimmer than the row they sit in.
- The Order # placeholder is styled explicitly (`var(--tx)` at `.5`) rather
  than left to the browser's mid-grey, which was the lowest-contrast text on
  the page.
- Inactive tab labels keep their `.55` — that dimming is what marks the
  selected tab, so lifting it would cost more than it gained.

## Filter row spacing

Labels sat 5px above their controls with 14px between columns, so the headers
read as one run of text rather than as captions. Now 9px below the label and
20px between columns — more gap below a label than between the words in it, and
more between columns than within one.

## Assignments — find a team member

A **Find** box sits first in the Assignments filter row, before Group by. Same
matcher as the Team and grader filters (`graderMatches`), so "rod" finds Rodel
and "jay sal" finds Jay-R Salili. Filters as you type; Escape clears it.

**The search is always about a person, whichever grouping is showing.** Grouped
by person it matches the card's own name. Grouped by category it keeps the
categories that person actually has cards in — "what is Bea working on?" is the
question worth asking there, and matching a category name nobody typed would be
a different feature. Typing "marvel" therefore matches nothing; that's
deliberate.

The hint reports `2 of 4 categories match "abagael"` or `nobody matches "zzz"`,
and a no-match search renders an explicit empty state rather than an empty grid,
which would read as a broken panel.

## Per-card Assign button

The Assignee column is a **button**, not a `<select>`. With 58 people a native
dropdown is a scroll-hunt: no search, no skill tier, no way to see who is
already buried. The button shows the current assignee (or `Assign…`, or
`Assign · no skill match` when nobody holds the category) and opens the same
ranked, typeable picker the bulk control uses, scoped to that one card.

The picker shows the card's AC number, category, status and player at the top,
then every roster member ordered **primary -> 2nd option -> no skill**, and
least-loaded first inside each tier, with each person's current queue size.
Type to filter, arrows to move, Enter takes the top match, Escape or the
backdrop closes.

When the card is already assigned, an **Unassign — currently X** row sits at the
top of the list, and the current person is highlighted.

A category nobody holds still lists everyone, all tagged `no skill` — assigning
is allowed but flagged, because the queue still has to clear on a short-staffed
day. Opening the picker with a stale card key closes cleanly instead of showing
a blank dialog.

## Names are data, not controls

The base `button` rule sets `text-transform:uppercase`, which is right for
controls and wrong for names. The Assign to options, the per-card assign button
and the picker rows are all `<button>`s, so every roster name rendered as
`ABRAHAM SALISI`.

Those three now opt out (`text-transform:none`, no letter-spacing, normal
weight) and sit at 15px rather than 13.5px. A name renders as it was typed.

## Name typeahead on all three search boxes

`attachNameSuggest(inputId, render)` wraps an existing text input and adds a
suggestion menu: type to filter, arrows to move, Enter to take the highlighted
name, Escape to close, click to pick. Each entry shows the person's avatar and
current queue size.

Attached to **Assignments → Find** and **Team → Search**, so all three name
fields behave the same way instead of only the Assign to combobox.

Details worth keeping:

- It's **additive**. The input still works as free-text filtering if the menu
  never opens; nothing about the existing behaviour changed.
- The list is **capped at 12** — 58 names would run off the screen.
- Bound on **mousedown**, not click: blur fires first and would close the menu
  before the option saw the event.
- An `_suggest` flag makes a second attach a no-op, and both call sites sit
  inside `bindQueue()` which is already `.done`-guarded.
- Team search's own Escape handler now checks `defaultPrevented`, so Escape
  closes the menu first and only clears the box on a second press.

## Assignments: Cards / Orders

Two pills at the top of the Assignments panel: **Orders** first, **Cards**
second. Orders assigns a reviewer to a whole order; Cards is the card-queue
assignments as before.

**Orders is also the default**, because a first-position pill that isn't the one
selected on open reads as a bug. Opening the panel loads the question the active
unit renders from — checking `oRows` when the unit is orders rather than always
checking `qRows`, which would skip the fetch it actually needs whenever the card
queue happened to be warm.

**One implementation, two units of work.** Everything below the pills —
grouping, the person/category toggle, search, focus mode, the person modal,
per-row unassign, per-group clear, clear-all, click-to-complete with undo —
reads through four accessors:

```js
oaRows()    // qRows or oRows
oaStore()   // cardAssign or orderAssign
oaKeyOf(r)  // cardKey(r) or r.number
oaSave()    // saveCardAssign or saveOrderAssign
```

so the two views cannot drift apart in behaviour. A test asserts each accessor
switches cleanly and that **the stores never bleed**: a person holding orders
shows zero cards and vice versa.

### Separate stores, deliberately

`orderAssign` is its own shared-state section keyed on order number, not merged
into `cardAssign`. One order holds many cards, so a single map keyed on "id"
would collide the moment an order number matched a card key.

The 22:00 Manila rollover clears **both**.

### An order takes several reviewers

`orderAssign[number]` is an **array**, not a name — an order can be split across
people, unlike a card which one person works. Reads go through
`orderReviewers()`, which tolerates the old single-string shape, because another
surface or an older browser can push that at any point in the session.

An empty list deletes the key rather than leaving `[]` behind, so "has
reviewers" stays a simple truthiness check.

What this changes:

- **The picker is multi-select** for orders and **stays open** — picking several
  people is the point, and reopening for each would make the common case the
  slow one. A tick marks who is already on. `Clear all` sits at the top.
- **Bulk assign ADDS.** It never toggles and never replaces, so assigning
  someone already on an order doesn't remove them and doesn't drop a colleague.
- **The order appears under every reviewer** on the Assignments panel. The
  total still counts orders, not assignments: one order with three reviewers is
  one order assigned.
- **The row `×` and Click Me remove only that reviewer**, not the whole order —
  the row is shown under one person, so that is the one it acts on. The card
  carries `data-group` so the handler knows which. Undo restores membership
  rather than the whole assignment.
- The Reviewer column shows an avatar per person and reads `Abe Dato +2` rather
  than truncating a list.

### Assigning an order

The Orders tab gained a **Reviewer** column using the same picker as the Card
Queue — same ranking, search and keyboard behaviour, because it's the same
function with a `kind` argument. The picker's load figure follows the unit:
ranking a reviewer by their *card* queue while assigning them *orders* would be
a plausible-looking lie, so it counts orders there.

### Select 5 / 10 -> Assign to -> Bulk assign, on Orders

The Orders tab now carries the same batch controls as the Card Queue: a
checkbox column, **Select 5 · 10 · None**, a typeable **Assign to** picker and
**Bulk assign**, with identical semantics — picks skip orders that already have
a reviewer, add rather than replace, scroll the first pick into view, name what
they skipped, and flag (without blocking) an assignment outside someone's
skills.

**The combobox is now a factory.** It was written inline against fixed `q-*`
ids; rather than copy ~120 lines for orders, `makeAssignCombo(cfg)` takes a
prefix and four accessors and is instantiated twice. The ranking, search,
keyboard handling and "keep the pick across rebuilds" behaviour therefore cannot
drift between the two.

The load figure follows the unit — `loadOf: queueSizeOf` for cards,
`orderSizeOf` for orders. Ranking a reviewer by their card queue while assigning
them orders would be a plausible-looking lie.

`oSelected` is session-only, like `qSelected`: a selection is something you are
doing right now, not shared state. `orderAssign` is shared.

Still card-queue only: **Auto-assign by skill**. Orders have no per-card skill
signal beyond category, so the same algorithm would work — say the word.

## ⚠ The Avg EV Age pills leaked onto other tabs

`age-src` visibility was set only inside `setSub()`, which never runs when you
leave the Recomp tab — so switching to Cards or Orders while on Avg EV Age left
the Cards Kept / In Warehouse pills stranded on a page they have nothing to do
with. `syncAgeSrc()` now gates on `TAB === "recomp" && SUB === "age"` and is
called from the tab switch as well as the subtab switch.

## Focus mode — clicking a name

Clicking a group name on Assignments **filters to that person in place**: it
fills the Find box and re-renders. When the filter leaves exactly one group, the
card goes full width and lists **every** card rather than the first 8, with the
full row detail and a per-row `×` to unassign.

That replaces the modal as the primary path — one view instead of two showing
the same thing differently. The modal is still reachable from the **avatar**,
for when you want it floating over the grid.

The per-row `×` only appears in focus mode: in the grid the cards are too narrow
to carry another control without squeezing the order number out.

`.agrid.focus` switches to a single column. Without it the grid's
`auto-fit, minmax(360px, 1fr)` would keep the focused card at 360px and defeat
the point.

## Idle people are hidden by default

54 empty "no cards" tiles push the handful that matter off the screen. Idle
people are now hidden unless you toggle **Show idle**, and the hint says
`· idle hidden` so the roster doesn't look like it shrank.

The filter is skipped while searching: if you typed a name you want that card
whether or not they're currently holding anything.

## Assignment card rows

Each row is **one line, five columns**, with a header above the list:

```
URL        ORDER       CATEGORY                 DUE     IN PROC
Click Me   17938811    ● Pokemon        Aug 6, 2024         41d
```

The row and the header share **one grid template**, so labels stay over their
columns at every card width instead of drifting as the card resizes. A unit test
counts the grid children on both and fails if they diverge — a mismatch there
silently shifts every column right of it.

`78px 108px minmax(120px,190px) 1fr 58px`. The first three tracks are fixed and
narrow so URL, Order and Category pack against the left edge and read as one
group. The `1fr` sits on **Due**, which pushes Due and In proc to the right
where a date and an age belong. An earlier version put the `1fr` first, which
stretched the order cell and shoved everything else into the middle of the card.

Order number sits at 17px in full white with tabular figures — it's what gets
cross-referenced against Metabase, and a column of them lines up.

**No dimmed data.** Order, URL, category, due and days are all things people
read off the screen, so none of them carry reduced opacity; the header sits at
85% rather than 60%. The only faded things left in these rows are *absences* —
`no task`, `no cards`, `+ N more` — which aren't data.

**No player name.** It isn't guaranteed to come back from the queue question, so
it's gone from the row rather than rendering an empty cell.

The person modal used `r.player || "—"`, which would have put a bare dash where
a name used to be on every row. It now leads with `Order <number>` when the
player is absent, and drops the now-redundant `order N ·` prefix from the meta
line beneath it. With a player name present, nothing changed.

**Click Me** is a plain blue link, no button chrome. It repeats on every row and
a border on each turns the card into a wall of boxes.

Rows that aren't data — `no cards`, `+ N more` — span the row instead of using
the grid.

#### ⚠ These columns are `ac-` prefixed, not `c-`

High End already owns `.c-player`, `.c-set`, `.c-ev` and friends as **global**
classes, including a `.hrow2.done .c-player{text-decoration:line-through}` rule.
A bare `.c-player` here would have inherited the strikethrough whenever a High
End row was marked done — a bug that only shows up on a different tab, after an
unrelated action.

### Ordered by due date

Cards in an assignment card, and in the person modal, are sorted **oldest due
date first** — a queue is worked in due order, so the row to pick up next is at
the top. This also means the `+ N more` cut keeps the 8 most urgent rather than
whatever the question happened to return first.

Undated rows **sink to the bottom**. Sorting `""` as an ordinary string would
put them first, ahead of everything genuinely overdue, which is exactly backwards.

ISO strings compare correctly as text, so there's no parsing and no timezone to
get wrong — the same reason the table's `date` sort type needs no `Date` object.

`cardsFor()` sorts its own result and `groups[n]` is sliced before sorting, so
`qRows` is never reordered underneath the rest of the app.

### Days-in-process needs a join

`in_process_days` is on the **order** question (35872), not the card queue
(35905). The Assignments panel fetches the order list once and caches
`order number -> days` for 5 minutes — well inside how fast a day-counter
moves, and it stops a wall display refetching on every poll.

A row shows `—` when the join hasn't landed or failed, **not** `0d`: "not
loaded" and "zero days" are different facts and shouldn't look the same. The
dash carries no severity colour for the same reason. A failed join leaves the
rows rendering normally with dashes in that column rather than blanking the
panel.

The severity bands are the same `daysClass()` the Orders table uses, so a card
that's red there is red here.

## Breakdown pill

A fifth Orders subtab. Two views of one number:

- **Category totals** across the top, as bars — pokemon 500, basketball 456,
  baseball 345. Bars scale to the *biggest category*, not to the grand total:
  with a dozen categories, scaling to the total makes every bar a sliver.
- **A team table** below, sorted most-to-least, each row showing rank, name,
  a chip per category they worked with its own count, and their total.

Both come from one `completedTotals()` call, so the two halves can never
disagree about what the numbers are. There's a test asserting the category
totals and the person totals both sum to the same grand total.

### What counts as "done"

**Opening a card's Click Me card-type link.** That's the signal already used to
take a card off someone's queue, so counting it costs no extra interaction.

The manual `×` unassign does **not** count — it's a reassignment, not work
completed, and counting it would let anyone inflate a tally by shuffling cards.
**Undo decrements**, so a misclick doesn't permanently credit someone for work
they didn't do.

Counts never go below zero, and a person whose count reaches zero drops off the
table rather than sitting there as a `0` row.

### Storage

`completed = {by: {person: {category: n}}, since: "YYYY-MM-DD"}` in a new shared
`completed` state section. Nested rather than flat because both breakdowns fall
out of one structure — sum a row for a person's total, sum a column for a
category's.

It is **cumulative** and does *not* clear at the 22:00 Manila rollover; that
resets assignments, which is a different thing from a tally of work done. The
header shows what it's counting since, and **Reset counts** (armed, like every
destructive control) restamps it to today.

### ⚠ Also fixed: a dead button

The focus-mode per-row `×` on assignment cards rendered but had **no handler at
all** — clicking it did nothing. Found while tracing which paths needed to feed
the tally. It now unassigns with an undo, and correctly does not count as a
completion.

## Person modal — the AC numbers in a queue

Clicking a name (or a category) on the Assignments pill opens a modal listing
that queue's cards. **AC number leads each row** — it's the number read off the
slab, and the reason for opening the thing — followed by player, then a meta
line of order, category, card status, card-type status and due date, then two
links and a `×` to unassign that one card.

**Card** goes to the card; **Card type** goes to the card-type task. Two
different destinations, so they carry different colours rather than sitting
there as two identical blue links. Either is omitted when the row has no URL
for it. The card-type task's own status shows in the meta line as
`type: pending`, so you don't have to open the link to find out. The full task
URL is the link's `title`, so it's visible on hover and copyable by right-click
without a 60-character link wrapping the row.

### Opening the card-type task removes the card

Clicking **Card type** opens the task *and* takes the card off that person's
queue — opening it means they're working it. The click is not
`preventDefault`ed, so the link still opens in its new tab; the removal happens
alongside.

That's a destructive side effect on a link, so it comes with a **one-step
undo**: an amber strip appears at the top of the list naming the AC number, with
an Undo button. Without it a misclick silently costs someone their card and
there is no way back — the assignment is gone from shared state the moment it
saves. The `×` button uses the same path and gets the same undo, minus the
"card-type task opened" wording.

The undo offer belongs to the queue it was made in. Opening a different person's
list clears it, so you can't undo into a card you never touched.

Text throughout the modal is sized up: AC number 20px, player 17px, meta 14.5px,
links 14.5px.

### ⚠ The link never rendered at all

The modal checked `r.url`. That's the **Orders** row shape; queue rows carry
`cardUrl` and `taskUrl`, so the condition was always false and no link was ever
drawn. Nothing errored — the element just silently wasn't there.

The modal was also printing raw ISO due dates (`due 2024-08-05`) while both
tables showed `Aug 5, 2024`. It runs through `fmtDue` now.

Keyboard-reachable (`role="button"`, Enter/Space), closes on `×`, backdrop
click or Escape. Unassigning repaints the modal in place so the list doesn't
vanish under the cursor.

It lists only cards still present in `qRows`: an assignment whose card has left
the queue is finished work, not a row.

## Auto-clearing finished cards

After a successful Card Queue load, `pruneFinished()` drops any assignment whose
card no longer comes back from the queue question — the card is done, so the
person's count falls on its own.

This deletes shared state that other screens can see, so it has two hard guards:

- **Only after a load that succeeded.** An errored or aborted load leaves
  `qRows` empty or stale, and pruning against that wipes the board.
- **Only when the queue returned rows.** A question that legitimately returns
  zero is indistinguishable here from one that broke, and the cost of guessing
  wrong is every queue at once.

This also fixes a quieter bug: `queueSizeOf()` counts `cardAssign` without
checking the queue, so finished cards were inflating everyone's counts. The
Assignments cards hid this (they filter by `qRows`), but the Team pill and
auto-assign's least-loaded ordering both used the inflated number.

### ⚠ Prune matches identity, not `cardKey`

`cardKey` is `order|ac|cardStatus`. A card moving `pending_data` ->
`pending_verify` therefore gets a **new key**, and pruning on the full key would
read that as finished and delete the assignment of a card still sitting in the
queue. `cardIdent()` (`order|ac`) is used instead — identity is the card, not
the stage it's at.

The related issue is NOT fixed: assignments are still *stored* under the
status-bearing key, so when a card advances a stage it appears unassigned in the
queue while the old assignment lingers under the old key. Prune no longer
deletes it, but it doesn't follow the card either. Fixing that means changing
`cardKey` to `order|ac` and migrating existing shared state.

## Daily reset — 22:00 Manila

Card assignments belong to one work day and clear when the next one starts.

**The boundary is 22:00 in Asia/Manila, not local midnight.** The PL floor is in
the Philippines; a reset keyed to the viewer's clock would fire at a different
moment on every screen, and the Portland wall display would clear the Manila
team's board mid-shift.

`CLEAR_TZ` and `CLEAR_HOUR_MNL` are the whole behaviour — moving the rollover
means changing those two and nothing else.

`assignDayKey()` returns the work day a moment belongs to. Subtracting the
boundary hour means 21:59 Manila is still the previous day and 22:00 starts the
next, so comparisons are a plain string compare. Date and hour come from a
single `formatToParts` call on the same instant, so the two can't disagree
across a boundary.

The stamp lives in shared state as a new `assignday` section, so all screens
agree on which day is current and only the first one to notice does the
clearing.

### Guards

Same class of hazard as `pruneFinished` — it deletes shared state nobody clicked
a button for:

- **A stamp we've never seen is recorded, not acted on.** A fresh browser must
  not wipe a board just because it has nothing to compare against.
- **It only moves forward.** A stale replica returning an older day must not
  read as a rollover; a *newer* one must not either.
- Clearing an already-empty board is silent — no banner, no write.
- Repeated calls are idempotent, which matters because it runs both after every
  queue load and on a 60s timer (a wall display can sit untouched across the
  boundary, so a load-only check would miss it).

When it does fire: *"New work day in Manila — cleared 12 card assignments from
the previous day."*

### Manual clear is independent

**Clear all assignments** (and the per-group `×`, and the per-card unassign)
stay available at any time and do **not** touch the day stamp. The 22:00
boundary owns the day, not the button:

- Clearing manually at 3pm doesn't "use up" the day. Cards assigned afterwards
  are still cleared at 22:00.
- Auto-clear on an already-empty board is silent — no second banner — but the
  stamp still advances so it doesn't retry every minute for the rest of the day.

Both paths write to shared state, so either one propagates to every screen.

Verified across the 21:59/22:00 boundary, month end, year end, a leap day, and
from a non-Manila viewer timezone.

## Clearing assignments

**Clear all assignments** sits next to Group by on the Assignments pill, and
each group card carries a `×` to unassign just that person or category. Auto-
assign fills the board in one click, so starting over had to be one click too —
otherwise it's 191 dropdown changes on the Card Queue.

### ⚠ window.confirm() is why this looked broken

`Clear all assignments` did nothing when clicked. The handler was bound and
firing — but **`window.confirm()` returns `false`, silently, inside a sandboxed
iframe without `allow-modals`**, which is how the demo build and any embedded
view run. The guard bailed on every click and nothing changed on screen. Same
family as the `new URL()` failure in the mock: the API doesn't throw, it just
quietly reports "no".

All four blocking dialogs are gone. Destructive buttons now **arm**: first click
swaps the label to `Clear 191? Click again` and turns the button amber, second
click within 4s runs it, no second click and it disarms itself. No modal, so it
works everywhere — and it's faster than a dialog for something done often.

`armAction(btn, label, fn)` / `disarmAction(btn)` handle this. Each button keeps
its own timer, so arming one group's `×` doesn't disturb another's. Clearing an
already-empty Daily board skips the arming step — there's nothing to lose.

The Bulk assign `prompt()` fallback is gone for the same reason. If no one is
picked in **Assign to**, the button now says so and focuses that dropdown
instead of opening a dialog that may never appear.

Both clear paths clear **only assignments whose card is still
in the loaded queue**. Wiping `cardAssign` wholesale would also discard
assignments for cards outside the current filter window — someone else's work,
invisible from this screen. The confirm counts live keys for the same reason.

## Multi-select status filters

Status is the one filter people genuinely want to combine — "everything except
released", "grading plus rescan" — so Orders **Status** and Card Queue **Card
status** use a checkbox dropdown instead of a single-choice select.

`msel(id, {label, color, onchange})` builds one; `mselValues()` repopulates it
from the data; `mselSelected()` returns the chosen values. An **empty selection
means All**, which reads better than forcing every option on by default.

- The button shows the single choice by name, or `N selected` with a count chip.
- Each option carries its status colour in the tick box.
- **The menu stays open while you pick** — closing after each click would make
  choosing three statuses a three-trip job. Click elsewhere or press Escape to
  close.
- Selections that no longer exist in refreshed data are dropped silently.

The app's own `enhanceSelect` is single-choice only, so this is a separate
component rather than an extension of it. Category, Kind and Assignee still use
`enhanceSelect`, since picking one value is the right interaction there.

## Two rosters

| roster | size | used by |
|---|---|---|
| `RECOMP_ROSTER` | 17 | Recomp grader filter, Hot/Cold Zone assign modal, Daily line assignees, Recomp Assignments |
| `ORDERS_ROSTER` | 58 | Orders → Card Queue assignee, Team skills, Card Assignments, bulk/auto assign |

They overlap on three names only: Anjello Bumanglag, Charles Pellas, Raquel
Valdecantos. (Benedict Bueno is *not* an overlap — the recomp roster has Ian
Benedict Banua, a different person.)

`PERSON_INDEX` is built from **both** rosters concatenated, deduped, so all 58
Orders names get their own spaced hue rather than falling back to the hash and
colliding. Verified: 58 unique avatar colours across 58 people. `PERSON_SLOTS`
replaces the old `RECOMP_ROSTER.length` so the hue spacing matches the real
total.

### ⚠ Four names to confirm

Read off a bar chart where the labels were cramped: **Ian F**, **Kean Sta.**,
**One David**, **Ludpitka Huerta**. The first three look truncated in the
source. Correct them in `ORDERS_ROSTER` when you have the real spellings —
skills and assignments key on the exact string, so a rename after people have
been assigned will orphan their queues.

## ⚠ The expanded order could never show cards — /api/ticker returns a bare array

`api/ticker.js` ends with `return res.status(200).json(rows)`. It sends the row
array **itself**, not `{rows:[...]}`.

`load()` has always allowed for that:

```js
var arr = Array.isArray(data) ? data
        : (data && Array.isArray(data.rows)) ? data.rows
        : (data && Array.isArray(data.data)) ? data.data : [];
```

which is why every tab works. The six order-card helpers added later read
`d.rows` and nothing else. On an array that is `undefined`, so **every one of
them concluded "no rows" regardless of what Metabase returned** — the per-order
run of 37819, the unfiltered fallback, all three steps of `ensureQueueCards`,
and `ensureOrderDays`.

Nothing was wrong with the question, the parameter, the template tag or the
transport. The diagnostics confirmed it before the fix landed: `order_number=
18554823:number/=` went out, the tag id resolved from `parameters[]`, and the
call returned 200 via `query/json`. The 25 rows arrived and were discarded on
the doorstep.

`rowsOf(d)` is now the single reader, with `load()`'s tolerance, used by all
seven call sites. A unit test covers bare array, `{rows}`, `{data}`, an error
object, `null` and `undefined`, and asserts that the old `d.rows` really is
`undefined` on the shape the API sends.

This also explains the dashes in the Card Queue's **In process** column:
`ensureOrderDays` bailed on `if(!d || !d.rows) return;` before building the
lookup, so the join never had anything to match against.

### Two things worth taking from it

**The proxy was never the suspect it looked like.** The first read of the
evidence was that `/query/json` drops parameters and Metabase was substituting a
tag default. That would have meant reordering the transports so parameterized
runs prefer `/api/card/:id/query` — which has a ~2000-row cap and would have
silently clipped the Cards and Recomp tabs, breaking three working tabs to fix
one. The change was written and then reverted once the response shape explained
everything. A fix that requires a theory about someone else's server deserves
one more look at your own client first.

**A shared helper is worth it at two call sites, not six.** `load()` had the
correct reader from the start. The cost of not reaching for it was six copies of
the wrong one.

## An empty expanded order now says why

`orderCardsHTML` printed one sentence — *"the console logs the tag and value
that were sent"* — which is useless on a wall display and awkward even at a
desk, since it means reproducing the expand with devtools already open.

`readDiagHeaders()` captures the five headers `api/ticker.js` already sets
(`X-Metabase-Card-Id`, `-Transport`, `-Params`, `-Tags`, `-Rows`) on **both**
requests, and `ocDiagHTML()` prints them under the empty state — the filtered
attempt and the unfiltered one, each with the parameter payload that went out,
where the template-tag ids were read from, and any error.

The headers were always there; only the client was throwing them away. Nothing
new is fetched for this.

### It reports both row counts, and that is the point

```
filtered: rows parsed=0 · proxy reported=25 · card 37819 · via query/json
```

`rows parsed` is what the client made of the response; `proxy reported` is
`X-Metabase-Rows`, counted server-side before it was serialised. **When those
two disagree the problem is the response shape, not the question** — which is
exactly the bug above, and the first version of this block printed only the
client's count, so it read as "Metabase returned nothing" when Metabase had
returned 25. A diagnostic that reports one side of a mismatch can send you
looking in the wrong system.

`.ocdiag` is `user-select:text` with `overflow-wrap:anywhere`, because the whole
point of the block is that someone copies the line into a message rather than
retyping it off a screen.

## `/api/debug?order_number=NNN`

Runs **37819 both ways in one request** — filtered on that order, then bare —
and reports each with its transport, row count, columns, `parametersSent` and
`templateTags`, plus a `verdict`.

Unlike the in-page block this reads the rows server-side, so it is unaffected by
whatever the client makes of the response — which makes it the right place to
confirm a question works before touching any rendering code.

The two runs are **sequential, not parallel**. They hit the same question and
`getTagIds` caches per card id, so running them in order means the second reuses
the first's lookup instead of both racing for the same fetch.

`?id=NNN` is unchanged — it still runs any question bare to identify it.

## 37819's `order_number` is a Number tag against an ILIKE

Not a live bug, but worth knowing before someone changes it:

```sql
[[ AND o.number::text ILIKE '%' || {{order_number}} || '%' ]]
```

The variable is declared **Number** (`parameters[]` reports
`order_number(number/=)`), so Metabase substitutes it unquoted and the
concatenation relies on an implicit numeric-to-text cast. It works, and the
proxy already sends `Number(digits)` because it follows the declared type. But
the clause is a substring match, which is a text operation — declaring the
variable as **Text** would match the intent, remove the implicit cast, and let a
query like `4061` behave the way the Order # filter in the UI already does.
Changing the type requires nothing on this side; `buildParameters` reads the
declared type and sends a string or a number to match.

## ⚠ The expanded rows preferred the question with less in it

With the response-shape bug fixed, the per-order 37819 fetch started returning
rows — and every expanded card lost `CROP`, `CORNER`, `EDGE`, `SURFACE`,
`CENTERING`, `REVIEW`, `TASKS COMPLETE` and `PCT COMPLETE`. All dashes, on an
order whose own header was reporting **24.6%** from 37687 two lines above.

The cause was the preference:

```js
var pool = perOrder && perOrder.length ? perOrder : oCards;
```

37819 wins, and `orderCardListRows` sets `done/tasks/remaining/pct` to `null`
and fills only `card_type` in `steps` — correctly, because that question does
not have the other six. This was harmless for as long as `perOrder` was always
empty. The moment it worked, it started shadowing the better source.

### They are complements, not alternatives

| question | has |
|---|---|
| 37687 (`oCards`) | per-step grading state, `TASKS` / `REMAINING` / `PCT_COMPLETE` |
| 37819 (per order) | identity — player, year, brand, set, sport |

`cardsOfOrderMerged()` merges them on **AC number**, with 37687 as the base
because step state has no other source, and 37819 filling the fields it left
empty.

Three things it gets right that a shallow object spread would not:

- **Steps merge per step, not wholesale.** 37819's array has six empty entries;
  taking it entire would blank the six 37687 had. Each step keeps its own value
  and only an empty one is filled.
- **A populated base is never overwritten by a blank.** The fill is
  `if(!out[k] && extra[k])`, not `extra[k] || out[k]`.
- **A card only 37819 returned is kept, not dropped.** A card missing from the
  table cannot be assigned at all, which is worse than one missing its steps.

AC numbers arrive in both formats (`AC4061789` from one, `4061789` from the
other), so the merge keys on `acKeyOf` — digits — the same helper `cardRevKey`
uses. Keying on the raw string would merge nothing and silently produce two rows
per card.

### A dash now says which kind of dash it is

When every card in an order comes back with `tasks == null`, the step columns
are empty because of the *source*, not because no work has been done.
`stepSourceNote()` says so above the table. A grid of dashes with no explanation
reads as "nothing started", which is the opposite of what it meant here — those
cards had `crop = done` and `card_type = approved`.

## ⚠ Why it worked for some orders and not others: the status filter

Order 18504539 shows 25 raw cards on the Orders tab and returns nothing from
37819. The diagnostic settled it in one read:

```
filtered:   rows parsed=0    · proxy reported=0    · card 37819 · via query/json
unfiltered: rows parsed=1437 · proxy reported=1437 · card 37819 · via query/json
```

The unfiltered pull worked and this order was in none of its 1,437 rows. It is
**`pending_release`**, and `relevant_orders` admits six statuses:

```sql
AND ao.status IN (
      'pending_rescan','pending_grading','pending_customer_support',
      'pending_review','pending_rejection','pending_data_issue'
)
```

`pending_release`, `pending_authentication` and `pending_scan` are not there.
18554823 was `pending_grading`, which is why it worked. The question is behaving
correctly; its population is simply narrower than the Orders tab's, which shows
all nine.

`09_order_cards_status_widen.sql` has the change. It needs **two** edits, not
one: adding the statuses is not enough on its own, because

```sql
AND ( (o.kind = 'submit'            AND ao.ready_to_reveal_email_sent_at IS NULL)
   OR (o.kind = 'submit_and_return' AND ao.shipped_at IS NULL) )
```

excludes an order once its reveal email has gone out — which is exactly the
state a released order is in. Widening the status list without exempting those
three would re-exclude every order it had just admitted.

### The client no longer blames the filter

`CARD_Q_STATUSES` mirrors the SQL's IN list, and the empty state now separates
three cases that used to print one message:

| case | what it says |
|---|---|
| status outside the list | names the status, says the question doesn't cover it, and that the SQL needs widening — not a bug on this side |
| status covered, unfiltered pull had rows | says how many rows came back with none for this order, and points at `kind` and the reveal/shipped conditions |
| nothing came back at all | the payload dump, as before |

The first case is the one that mattered. "The order-number filter didn't match"
was a confident, plausible, wrong answer, and it is what sent the first pass of
this investigation at the proxy instead of at the question.

`CARD_Q_STATUSES` is a copy of something that lives in SQL, which is a
maintenance cost taken deliberately: the alternative is a dashboard that cannot
tell "no cards" from "this question doesn't cover this order". The SQL file
carries a matching comment.

## The expanded table now merges three sources

| question | contributes | can be missing an order because |
|---|---|---|
| 37687 `oCards` | per-step state, `TASKS` / `REMAINING` / `PCT` | same status filter |
| 37819 per-order | identity — player, year, brand, set, sport | same status filter |
| 35905 `qRows` | neither, but a **different population** | different filter entirely |

The queue is merged in last and **only if it is already loaded** — expanding a
row never triggers a fetch of it, since a wall display shouldn't pull the whole
warehouse to open one order. When it happens to be there, an order the other two
exclude still lists its cards.

Merging is by AC digits, first non-empty source as the base, each later source
filling only blanks. A card no earlier source had is appended rather than
dropped: a card missing from the table cannot be assigned at all.

## Sticky header on the expanded card table

`.ocrow.ochead` is `position:sticky; top:0`. An order can hold 200+ cards, and
by the time you are picking a reviewer for row 140 the labels are long gone —
CROP, CORNER, EDGE, SURFACE and CENTERING are five identical-looking columns of
pills without them.

Two things this needed beyond the one property:

- **The background has to be opaque.** The rule carried `opacity:.8`, which
  applies to the background as well as the text, so the stuck header would have
  had card rows visibly sliding underneath it — worse than no sticky header.
  It is now `opacity:1` with the transparency moved onto `color` via
  `color-mix`, and an explicit `background:var(--panel2)` matching `.orow`.
- **`z-index:4`**, below the dropdown layers (40 / 60) and the modal scrim (80),
  so an open reviewer picker still paints over it.

`top:0` is correct only because nothing above it on the page is sticky — the app
header and the tab bar both scroll away. If either becomes sticky, this has to
become their combined height or the labels will hide behind them.

Each expanded order gets its own sticky header, scoped to its own `.octable`, so
with several orders open each set of labels holds until its own block scrolls
past and then hands over to the next. That falls out of sticky's containing
block; no scroll listener.

An earlier version also masked the 14px gap beside the header with an absolutely
positioned `::before`. That was solving nothing — the gap is `.octable`'s own
padding and no card row ever paints into it — and it cut a notch out of the left
rule. Removed.

## Grading tab

A fifth tab beside Orders: how much subgrade work is open right now, split by
the two states the floor acts on.

**No new Metabase question.** 37687 already returns one row per card with a
status column per step and takes no parameters, so the tab groups columns it
was already fetching rather than asking for a second cut of the same data.

| pill | step status | |
|---|---|---|
| Queued | `queued` | not started |
| Verify needed | `done` | finished, not yet approved |

`done` is the right bucket for the second pill and not an invention: `VERIFIED`
excludes it deliberately, which is why a card reading crop=done,
card_type=approved, corner=done reports **1 of 7** and not 3. `approved`,
`done_skip_verify` and `reviewer_override` are terminal and appear in neither
pill — the test asserts that, since counting `reviewer_override` as needing
verification would be the easy mistake.

Four tiles, in Metabase column order: **Corner, Edge, Surface, Centering**.
Crop, card type and review are steps but not subgrades, so they are not here;
adding one is a line in `GSTEPS` plus a colour and a symbol.

### What each tile says

Big number is tasks in that state. Beside it, the number of distinct **orders**
they sit on — because "1,388 tasks" and "spread across 12 orders" are different
staffing problems, and one row per card per step means a task count and a card
count would have been the same number printed twice.

Percentages derive from the counts at render time, so nothing needs keeping in
sync, and a pill with nothing in any subgrade prints `0%` rather than `NaN%`.

### Colour and symbol

| subgrade | colour | |
|---|---|---|
| Corner | `#F8D3D6` | light pink |
| Edge | `#F2C68E` | orange |
| Surface | `#838CC8` | lavender |
| Centering | `#E8858E` | mid red |

Corner and Centering are the closest pair, separated by saturation and
lightness (~1.9:1 in luminance) rather than hue. Every symbol sits on the same
black plate, so **colour is the only other thing telling those two tiles
apart** — keep that gap if either moves.

Symbols are inline stroke SVG in neon on black, each drawing the defect its
grader is hunting: one bare corner mark, a single edge, two stacked cards, and
the court centring diagram. Three details that would otherwise get "tidied":
butt caps and a mitred join on Corner and Edge, because a rounded cap draws the
worn corner rather than the crisp one; Surface's front card is *filled* with
`--plate` so it occludes the card behind, since hollow collapses the depth; and
Centering's inner frame is offset up-and-left, because that offset is the
measurement — a concentric frame would draw a perfectly centred card and say
nothing.

### Wiring

Orders used to be the only tab that replaced the whole body, so every check for
it was written `name === "orders"`. Grading is the second, hence `ownsBody()`.

`load()` builds its query from `TAB`; on Grading that would send `tab=grading`
and come back "Unknown tab/view". **Enter, Refresh and Auto now go through
`loadCurrent()`**, which dispatches. Missing any one of those three would have
left a button that silently errors only on this tab.

Switching to the tab reuses rows already loaded; Refresh and Auto pass `force`
and refetch. `loadGrading` returns a promise resolving `"ok"` or `"error"` so
the global Refresh reports on this tab like any other — otherwise it would show
a green "Updated" while the query had failed.

## Grading tab — the queued pill is task-level

The Queued pill is driven by four **task-level** questions, one per subgrade:

| subgrade | question | env |
|---|---|---|
| Corner | 39535 | `METABASE_GRADING_CORNER_CARD_ID` |
| Edge | 39536 | `METABASE_GRADING_EDGE_CARD_ID` |
| Surface | 39469 | `METABASE_GRADING_SURFACE_CARD_ID` |
| Centering | 39436 | `METABASE_GRADING_CENTERING_CARD_ID` |

**These are task rows, not card rows.** A card contributes four corner tasks and
two centering tasks, one per `TASK_SIDE`. A tile total is therefore larger than
any card count and must not be compared with one — the note under the tiles says
so, because "1,455 corners queued" next to "1,306 cards" invites exactly that
mistake.

Verify needed has no equivalent question, so it still derives from 37687's
per-step columns (`done` = finished, not yet approved). The task table is hidden
under that pill rather than showing stale queued rows.

### Filters are client-side, and that is the point

All four questions' own filters — Order Number, Side, Is Pre Graded, Ac Number —
are optional, so one bare run returns the whole queue. Filtering in the browser
then:

- **drives all four tiles at once.** A server-side filter would have to be sent
  to four questions separately and could still disagree between them.
- **cannot fail on a parameter that did not bind** — the failure mode that cost
  a session on 37819.
- is instant, with no round trip per keystroke.

The bar filters every column: order #, AC #, side, pre-graded, order status,
card status, kind, task status, days-in-queue minimum, and due-on-or-before.
Order and AC strip to digits before matching, so `AC4061789` finds the card
rather than nothing.

Two judgement calls in there:

- **A null `DAYS_IN_QUEUE` fails a minimum-age filter, including `>= 0`.** No
  figure means unknown, not "zero days old"; counting it as new would hide it
  from the exact query meant to surface stale work.
- **Select options are gathered across all four subgrades**, so a value that
  only occurs under Edges is still selectable while Corners is showing, and a
  selected value that has vanished stays in the list rather than silently
  clearing itself.

### The table

Columns as the questions return them, plus the per-kind count column, which is
found by matching the `*_QUEUED` **suffix** rather than listing `EDGES_QUEUED`
and `CORNERS_QUEUED` by name — centering and surface have none, and a fifth
spelling would otherwise be missed silently.

Clicking a tile picks which subgrade the table lists; the tiles are real
`<button>`s with `aria-pressed`.

**Painting is capped at 500 rows.** Four rows per card means an unfiltered
corner queue is tens of thousands of rows, which is enough DOM to stall the tab.
The count above the table always reports the true total, and a final row says
how many are not shown.

`DAYS_IN_QUEUE` is coloured at 2 and 5 days. It is the column someone scans for
trouble, and a wall of identical numerals does not reward scanning.

## ⚠ One undefined name killed Enter, Refresh, Auto and the dropdowns

`loadCurrent()` was defined inside the Grading block. Rewriting that block to
use the four task questions replaced it wholesale — and did not put it back.

`$("run").onclick = loadCurrent;` then threw a **ReferenceError**, and because
those bindings run as one straight-line sequence, everything after that line
never bound:

| bound before the throw | never bound |
|---|---|
| `tab-cards`, `tab-recomp`, `tab-orders`, `tab-grading` | `run` (Enter), `grefresh`, `auto`, every styled dropdown |

Which is why the page looked completely healthy — tabs switched, the Grading
tiles rendered, data loaded — and only the buttons were dead. A dead button
reads as "that feature isn't wired up yet", not as "the script crashed", so it
points away from the real cause.

`loadCurrent()` now lives **outside** the grading section, with the tab-agnostic
helpers, because it is the shared entry point for every tab and had no business
being inside one tab's block.

`node --check` does not catch this: the file is syntactically perfect. The guard
is a scan for handlers bound by bare name — `.onclick = someName;` and
`setInterval(someName, …)` — asserting each one is actually declared. It would
have caught this before it shipped, and now runs with the other checks.

## Verify needed is now its own four questions

| subgrade | queued | verify needed |
|---|---|---|
| Corner | 39535 | 39635 |
| Edge | 39536 | 39636 |
| Surface | 39469 | 39637 |
| Centering | 39436 | 39634 |

Env overrides follow the pattern `METABASE_GRADING_<SUBGRADE>_VERIFY_CARD_ID`.

**This removed a real defect, not just added a feature.** Verify used to be
derived from 37687's per-step columns, which counts **cards**, while queued
counted **tasks** from the subgrade questions. The two pills were quietly
measuring different things — flipping between them compared four-per-card
against one-per-card and the numbers were not on the same scale. Both pills are
now the same row shape from the same kind of question, so there is one code
path and nothing derived. `gVerifyCounts`, `loadGradingCards` and the `gCards`
store are gone.

The task table, the filter bar and the column set now serve both pills; only the
dataset changes.

### Keyed by pill, not just by step

`gTasks`, `gTaskState` and `gTaskErr` are `pill -> step -> …`. That matters for
three things the tests cover:

- **Switching pills is instant** the second time, because the other pill's rows
  are kept rather than discarded.
- **One pill's loading state is never read as the other's.** A flat store would
  have shown Verify as "loaded" the moment Queued finished.
- **A response that lands after the user switched pills stores under the pill
  it was requested for**, not the pill now showing. `loadGrading` captures
  `gPill` once at the top and every callback uses that capture.

### Two things that would have shipped broken

`#g-tasksec` carried `hidden` in the markup, revealed by the line that used to
hide it under Verify. Removing that line left a section hidden at parse time
with nothing left to reveal it — invisible forever. The attribute is gone.

The per-card count column is matched by suffix, now widened to
`_(queued|verify|needed|remaining)` since the verify questions name theirs
differently. The test checks `DAYS_IN_QUEUE` does **not** match — it ends in
QUEUE, not QUEUED, and a looser pattern would have put days-in-queue in the
"On card" column. That column's header is no longer "Queued on card", since it
holds two different quantities depending on the pill.

## `done` reads as "Verify needed" in the grading table

The four verify questions return `TASK_STATUS = done` on every row. Rendered
literally, the Task status column on the **Verify needed** pill said "done" all
the way down — which reads as finished, the opposite of why those rows are
there. `done` means graded but not yet approved.

`gTaskLabel()` changes that one word. Three things it deliberately does not do:

- **It does not touch the colour.** `taskColor` still supplies the chip, so the
  same state looks identical here and in the card table.
- **It does not relabel `done_skip_verify`.** That one really is finished; only
  bare `done` is awaiting anything.
- **It does not change the stored value.** Filter `<option>` values stay raw, so
  a row with `done` still matches a filter set to `done`. Relabelling the value
  instead of the text would have quietly broken the filter — which the test
  checks.

One thing left alone: Task status is constant within a pill — every Queued row
says `queued`, every Verify row `done` — so the column and its filter carry no
information in this table. Both are kept, because the column set was asked for
in full and a column that is constant today can stop being constant when a
question changes. Worth removing if the tab ever feels crowded.

## Grading → Activity

A third pill, leftmost and the default: **per-grader throughput over a date
window**, as opposed to Queued and Verify needed, which are snapshots of open
work. Two sub-pills, `Graded` and `Grading verify`.

| subgrade | graded | grading verify |
|---|---|---|
| Centering | 39638 | — |
| Corner | 39639 | — |
| Edge | 39640 | — |
| Surface | 39641 | — |

The verify half is **registered but has no ids yet** (`METABASE_GRADING_ACTV_*`).
A registered view with no card id now returns **501 with the env var's name**
rather than sending `/api/card//query` to Metabase and surfacing an opaque 404.

### It reuses the grader panel rather than rebuilding it

The rail, the by-grader/by-period chart and the Graders table are the same
`#rpanel-total` that Card Type and Review render into — the Activity questions
return the same row shape, so `normalizeGrader` and `renderRecomp` do the work
unchanged. The only genuinely new logic is fetching four questions and summing
them.

**`mergeGraderRows` sums by grader; it does not concatenate.** A grader works
several subgrades, so the same name comes back in all four sets. Concatenating
would have *looked* right, because `renderGraderChart` groups by grader and sums
— but the Graders table lists rows as returned, so it would have shown each
person four times and the row count would have read 88 instead of 22. The merge
keys on `normName`, so spacing and case variants land on one person, and it
copies rather than mutating: the first subgrade's row objects still belong to
that fetch's array.

A grader present in only one subgrade still appears, and a subgrade nobody
worked contributes nothing rather than erroring.

### Two conditionals had to become pill-aware

`ownsBody()` decided whether a tab hides the grain/date/grader controls. Grading
was flatly in that set; now Queued and Verify own the body while Activity wants
those controls back, so it asks the pill. `graderPanelNow()` is the same change
for `#panel-recomp`, which `setTab` had been deciding with `usesGraderPanel`.

`applyGradingLayout()` is the single place that decides what the tab shows.
Three pills across two layouts, spread over `setTab` and two render paths, is
how a panel ends up visible on a view that never fills it.

### Activity tiles filter the panel

The four subgrade tiles show on Activity too, carrying that subgrade's
throughput for the window. Clicking one narrows the rail, the chart and the
Graders table to it; clicking the selected tile again returns to all four
combined. The chart heading names the selection.

This is why `loadGradingActivity` keeps `gActLists` — each subgrade's grader
rows — as well as the merge. Selecting is a local swap with no network call, so
it is instant and cannot fail halfway.

Two things worth keeping:

- **Tile totals are read off the same rows the panel draws**, not counted
  separately, so a tile can never disagree with its own bars. The test asserts
  the four tiles sum to the merged total.
- **Activity defaults to nothing selected**, unlike Queued and Verify where
  exactly one tile is always chosen. Those pills feed a table that has to list
  *something*; Activity's combined view is a legitimate and better default, so
  the tiles there are a toggle rather than a radio.

Switching between Graded and Grading verify clears `gActLists` before loading.
They are different questions, and without the clear a slow or failed load would
leave the other half's numbers sitting under the newly-selected label.

### By subgrade

A third chart grouping beside **By grader** and **By period**, shown only on
Grading → Activity. The other tabs using this panel have a single task kind, so
there is nothing there to group by, and the button stays hidden. If "by
subgrade" is selected and the tab changes, it falls back to By grader —
otherwise the chart would draw empty with no obvious way back.

It is built from `gActLists`, not from `grows`: the merge sums the four together
and loses which subgrade each number came from, so the per-subgrade lists are
the only place that split still exists.

Two deliberate choices:

- **It ignores the tile selection.** Picking Corners and then asking for the
  subgrade split would otherwise draw a single bar, which is not a split.
- **Fixed order — Corner, Edge, Surface, Centering — not sorted by size**, so
  the bars line up with the tiles above and do not rearrange between loads. By
  grader still sorts by volume, where ranking is the point.

Each bar takes its own tile colour, read off the CSS custom property via
`getComputedStyle` rather than keeping a second copy of the palette in JS. One
list to change, and it cannot drift from the tiles.

The grader search narrows this chart like the other two: `gFilterList` is the
old `gData` body, now callable against any list.

## The Grading section moved above the grader panel

`#gpanel` was inserted next to `#opanel`, below `#panel-recomp`. On Activity
that put the pills and the subgrade tiles *underneath* the shift rail they
select — a header rendering after its own content. It now sits immediately
before `#panel-recomp`, with the bottom margin a sibling section would have.

Only the document order changed; every id, handler and visibility rule is the
same. Both builds are asserted to have `#gpanel` ahead of `#panel-recomp`.

## ⚠ Stale numbers under a freshly-clicked pill

Clicking Activity set `gActState = "loading"` and started four fetches, but
repainted nothing until they resolved. The tiles kept the **previous pill's**
numbers — queued task counts, captioned "% of queue", with the section total
reading "tasks queued" — sitting under the Activity label for however long four
questions take. Not a blank waiting state: confident, specific, wrong numbers,
which is the worst kind to put on a wall display.

`loadGradingActivity` now repaints as soon as it sets the loading state, and
`setGradingPill` repaints on the way in.

`setGradingAct` had the same fix applied in the wrong order — it rendered before
clearing `gActLists`, which would have painted the outgoing half's numbers under
the incoming label, exactly the bug it was meant to prevent. The clear happens
first; the repaint comes from the loader.

The test models what the tiles are told to show between the click and the
response, and asserts the queued counts never appear under the Activity label.

Switching Graded / Grading verify also clears `gActSel` now. A tile selection
carried across would have re-applied to a dataset that had not loaded yet.

## ⚠ Activity drew no bars after the first visit

Three faults stacked into one symptom: tiles showing real numbers with an empty
rail, chart and Graders table beneath them.

**1. `setTab` wipes `grows` on every tab entry.** It has to — the roster differs
per tab. But `loadGradingActivity` then saw `gActState === "done"`, skipped the
fetch as an optimisation and repainted. The rows were still in `gActLists`;
`grows` was not rebuilt from them, so the panel drew nothing. The cached path
now calls `applyGraderRows()` first. The tiles kept working throughout because
they read `gActLists` directly, which is exactly why the two disagreed.

**2. `rpanel-total` can be hidden from a previous visit** to Recomp's Daily,
Assign or Zone sub-panels. `renderRecomp` would have fixed it, but that only
runs once the loader resolves — leaving `#panel-recomp` visible and empty until
then. `applyGradingLayout` now calls `showRecompPanel` itself.

**3. Nothing painted the tiles on tab entry**, so the previous tab's render sat
there until four questions answered.

The general shape: **a cache check that skips work must skip only the fetch, not
the render.** Two of the three were the same mistake — an early return that
assumed the DOM and the derived state were still where the last run left them,
when something in between had reset them.

The test re-runs the entry sequence with and without the rebuild and asserts the
bar count goes from 0 to 2.

## Activity: subgrade pills, not tiles

Activity now looks like the other grader-panel tabs — KPI strip, shift rail,
chart, Graders table — with a row of pills above it: **All · Corners · Edges ·
Surface · Centering**, each carrying its own count for the window.

The big tiles are for the snapshot pills only. On Activity the KPI strip below
already carries the headline numbers, so a row of 46px numerals one line above
was saying the same thing twice. The pills keep the subgrade colours on their
borders and counts, so the row still maps onto the palette used everywhere else.

Selection is a plain radio now — an explicit **All** pill means clicking the
selected one no longer has to double as the way back to the combined view, which
is what the tiles needed.

Order is Corner, Edge, Surface, Centering, matching the tiles, the chart and the
Metabase columns.

## ⚠ Three functions were called but never written

`applyGraderRows`, `gActTotals` and `setGradingSubgrade` were referenced from
four places and declared nowhere: an edit script aborted partway and its earlier
changes were written while the block defining them was not. The Activity load
threw a `ReferenceError` inside the promise chain, which the `.catch` swallowed
into "load failed" — so the rail, chart and KPI strip were empty while the tiles
kept showing the previous pill's numbers.

`node --check` cannot catch this. Calling a function that does not exist is
**valid syntax**; it only fails at runtime.

`tools-check-undeclared.py` is the guard. It collects every `function name(`,
`var name =`, `name: function` and parameter name, then flags any camelCase call
that matches none of them. It treats a page's `<script>` tags as one shared
scope, because they are — the demo mock legitimately calls helpers declared in
the app block.

It found a second, older bug immediately: **`removeCardRev` had never been
written.** `oaRemove` has always called it for card rows, so removing one
reviewer from a card in the Orders assignment panel threw and the handler died
mid-way — the row just did not change, with nothing in the UI to say why. Now
written, mirroring `removeOrderReviewer`.

## ⚠ "Total reviews" on the Grading tab

The KPI strip, shift rail, chart and Graders table are the **same DOM nodes**
for Card Type, Review and now Grading → Activity. Arriving from Review left
Review's render in place — `Total reviews 4,705`, `268 reviews`, `409 reviews in
extra time` — until four questions answered. Real numbers, wrong tab, wrong
noun, and nothing on screen saying so.

`setTab` clears `grows` but returns early for Grading, and `renderRecomp` only
ran once the loader resolved. `applyGradingLayout` now repaints immediately when
the data is not already loaded, so the worst case is a strip of zeros rather
than another team's totals.

The nouns themselves were already right: `unit()` reads `TABS[TAB].unit`, which
is `tasks` for Grading. Nothing had asked it.

`TABS.grading.railHint` is a real string now instead of `""`, so `setTab`'s
generic rail-hint line produces something sensible before `applyGradingLayout`
refines it. On Activity the hint names the selected subgrade — "corner tasks per
hour across the 2 PM–11 PM PT window" — and says "subgrade tasks" when all four
are combined.

The test switches from Review to Grading and asserts the word "review" cannot
appear anywhere in the strip or rail note on entry.

## ⚠ Edits that silently did not land

Twice now a Python edit script has hit a failed assertion partway through,
after earlier replacements had already been made to the in-memory string — but
the file write is at the END, so a mid-script failure leaves the file at its
previous state and the *successful* replacements are lost with it. Both times
the result was a build that parsed cleanly and behaved as if half a feature had
never been written:

- `applyGraderRows`, `gActTotals` and `setGradingSubgrade` — called, never
  declared. Caught by `tools-check-undeclared.py`.
- The visibility switch (`g-tiles` hidden on Activity, `g-subpills` shown) and
  the Activity-aware total label. **Not** caught by anything — the code was
  valid, it just still said `hidden = false`. The tiles kept showing on Activity
  and the pill row never rendered at all.

The second class needs a different check: after every edit, grep back for the
marker the edit was supposed to introduce, rather than trusting that the script
finished. The audit is now a table of expected strings run against the file.

`[hidden]{display:none !important}` at the top of the stylesheet is what makes
`el.hidden = true` work on `.gtiles` and `.gpills` at all — both set `display`,
which beats the UA's plain `[hidden]` rule. That was already there, and is worth
not deleting.

## Activity shows the pill row only

The four tiles are for Queued and Verify needed. On Activity the KPI strip
carries the headline numbers and the pill row carries the per-subgrade counts,
so the tiles were a third copy of the same figures. Tiles and pill row are
mutually exclusive, asserted per pill in the tests: never both, never neither.

The pill row also paints during loading. It is the only way to change subgrade,
and an empty strip where the controls live reads as broken rather than busy.

## Graded / Grading verify sit below the pill row

They were inline in `.gtop`, immediately after Activity / Queued / Verify
needed. Five pills on one line read as five peers of equal standing, when the
last two only exist while Activity is chosen and switch something different.

They are their own row under the pill row now, with a short stub rule on the
left pointing up at the pill they belong to rather than a full border boxing
them in. Order inside `.gsect` is: pill row → Graded/Grading verify → subgrade
pills → tiles.

Markup move only. Every id, handler and the `g-actpills` visibility rule are
unchanged, and the audit checks all three are still wired after the move.

## ⚠ The questions return their own TEAM TOTAL row

`normalizeGrader` flags the `★ TEAM TOTAL` row the grader questions include, and
`gData()` filters it before the chart, KPI strip and table. `mergeGraderRows`
did not — so every grader's work was counted once as themselves and again inside
the total row, and the merged figure came out at roughly **double**. The pill
counts had the same fault.

Both now drop `isTotal` at the source. The test asserts the unfiltered path
would have given exactly 2×, which is the tell to look for if these numbers ever
seem too large.

The selected-subgrade path deliberately keeps the row: with one question behind
the panel, the Graders table showing that question's own totals row is correct,
and `gData()` still filters it everywhere it would distort a calculation.

Replaying the four Graded questions end-to-end through the demo mock:

```
pill counts   : corner 1347 · edge 1372 · surface 995 · centering 1113
All pill      : 4827
merged total  : 4827   (22 graders)
pills === bars: true
```

That equality is the invariant worth keeping: the pills sum to what the bars
below them add up to.

## The total sits above the shift rail

`#g-totrow` moved out of the header's top-right corner onto its own line at the
foot of the Grading section — which is directly above the rail. On Activity it
is the figure the rail breaks down, so it belongs beside it rather than diagonally
across the panel from it. Larger and left-aligned now that it is not competing
with the pills for the header row.

## ⚠ Queued and Verify needed rendered nothing

`gActSel` and `gActLists` were **assigned but never declared** — the third edit
script to abort before writing the block that declared them.

In sloppy mode an assignment creates a global, so the code parsed and Activity
half-worked. But `applyGradingLayout` *reads* `gActSel` before anything assigns
it, which throws a `ReferenceError` on the first call. That killed the function
partway, so on Queued and Verify needed nothing rendered and nothing loaded —
the tiles and task table stayed empty with the filter bar sitting there looking
fine. Neither pill's code was touched; they were collateral.

Both are declared now. `node --check` cannot see this class of fault either:
reading an undeclared variable is valid syntax.

### The guard, and why it took three attempts

`tools-check-undeclared.py` now runs two checks: **undeclared calls** and
**implicit globals** — anything assigned with a bare `name = ...` that is never
declared anywhere.

Getting it to report the truth needed a character scanner, not regexes:

- **Apostrophes in comments.** `// the subgrade's own rows` opens a fake string
  that swallows code to the next quote. The first version lost **75% of the
  file** and reported every real declaration as missing.
- **Comma-separated declarations.** `var oLoading = false, oError = "";`
  declares two names; capturing only the first flagged six ordinary variables.
- **Regex literals.** `/[?&]demo=1(&|$)/` looks like an assignment to `demo`.
  Told apart from division by the last significant character before the slash.

It is verified by reintroducing the bug: delete the `gActSel` declaration and
the guard reports it and exits 1; restore it and it exits 0. A guard that has
never been shown to fail is not a guard.

### The pattern behind all three

Three separate features shipped broken for the same mechanical reason: a Python
edit script hit a failed assertion partway through, and because the file write
is at the end, the successful replacements before it were discarded too — while
the run still looked like it had done something. Syntax checks passed every
time, because the code that remained was always valid.

The habit that catches it: after every edit, grep for the marker the edit was
supposed to introduce. Not "did the script run" — "is the change in the file".

## Visibility no longer depends on one function finishing

The six `hidden` assignments that decide what the Grading section shows are in
`setGradingVisibility()`, called **first** by both `applyGradingLayout()` and
`renderGrading()`.

They used to live in the middle of `applyGradingLayout`, after code that could
throw — and did. When it threw on the undeclared `gActSel`, the function stopped
before reaching them, so the tiles stayed on screen under Activity and the pill
row never appeared. One fault, and the section showed the wrong pill's entire UI
with no error visible.

Splitting them out means the ordering fault cannot recur: whatever happens later
in the layout, the right things are already hidden. `renderGrading` calls it too
and runs on every state change, so that path self-corrects.

Setting `.hidden` to the value it already holds costs nothing, so two call sites
need no coordination.

The test asserts the useful half directly: with the layout function throwing
part-way, the tiles are **still** hidden on Activity.

## The subgrade pill row

Directly beneath Graded / Grading verify, in `.gsect` order:

```
Activity · Queued · Verify needed
  Graded · Grading verify
    All 4,827 · Corners 1,347 · Edges 1,372 · Surface 995 · Centering 1,113
  <total>
  <shift rail, chart, graders table>
```

`renderSubPills` no longer skips when the row is hidden. Bailing on
`host.hidden` made the content depend on visibility being applied *before* the
render — true today, but a silently empty strip the moment that order changes,
and this section has already lost its contents twice to ordering. Writing
`innerHTML` into a hidden node costs nothing.

Verified by running the real function against a stub DOM: five buttons, correct
counts, and still five when the row is hidden.

## Surface / Graded uses captured real rows in the demo

`surfaceActRows()` in `public/demo.html` is question 39641's actual output from
16 Sep, kept verbatim so the demo exercises what the live question really
returns rather than a generated approximation. **Demo only** — the mock never
runs in a deployment, and the live build reads Metabase as normal.

What that captured shape has that the generated rows did not:

- a **3 PM** shift start, not 2 PM (`Shift Total (3pm-11pm)`)
- **both** an `Extra Time (11pm-3am)` and an `Outside Window` column
- a period *timestamp* ("Sep 16, 2026, 12:00 AM"), not a date
- a `★ TEAM TOTAL` row alongside 15 graders

The figures are internally consistent: the 15 graders sum to 642, matching the
total row, and each hour column sums to its own total.

## ⚠ "Outside window" and "extra time" are different quantities

Running those captured rows through `normalizeGrader` exposed a live bug. The
alias list read `extra_time` first, so a question carrying **both** columns
returned `outside = 0`:

```
TEAM TOTAL -> total 642  shift 638  outside 0     642 === 638 + 0 ?  false
```

Nothing ran after 11 PM (extra time 0), but four tasks fell outside the window
entirely (outside window 4). The rail then reported a phantom four-task gap
against a question whose own numbers added up perfectly.

Outside-window is the column that reconciles with the total, so it now wins when
present; extra time stays the fallback for questions that only name their
overflow that way.

```
TEAM TOTAL -> total 642  shift 638  outside 4     642 === 638 + 4 ?  true
```

The test covers the shapes that must not regress: extra-time-only (Review and
Card Type), Recomp's `outside 12pm-11pm`, neither column, and both non-zero.

## Spacing and the all-zero window

More room between the three rows of the Grading header: `14px` above
Graded/Grading verify, `18px` above the subgrade pills, `18px` above the total.
Each is a separate decision, and they were reading as one block.

**A row of zeros now explains itself.** Opening the tab in the morning shows
`ALL 0 · CORNERS 0 · EDGES 0 · SURFACE 0 · CENTERING 0` and `0 TASKS IN WINDOW`,
which looks broken but is correct: the date range defaults to today and the
grading shift runs into the small hours, so today is empty until the afternoon.
The note says so and suggests an earlier range, instead of leaving five zeros to
be interpreted.

Confirmed the demo is not affected by replaying the four Activity requests
through the mock's own `fetch`:

```
corner    ok rows 23  total 1347
edge      ok rows 23  total 1372
surface   ok rows 16  total  642   (the captured real rows)
centering ok rows 20  total 1167
```

**The failure path also repainted nothing.** `loadGradingActivity`'s `catch`
called `applyGradingLayout` and `renderRecomp` but not `renderGrading`, so a
failed request left the pill row showing the zeros from its loading state with
no message anywhere. Same class as the stale-numbers bugs: the state changed and
the thing displaying it was never told.

## Surface / Graded renders — verified numerically

Computed straight from the captured rows through the app's own
`normalizeGrader`, so this is what the demo draws rather than what it ought to:

```
TOTAL TASKS BY GRADER      15 bars
  144  Cyrist Leviste      in-shift 140, outside 4
   82  Alex Arcangel
   57  Jairho Joshua Orillaza
   ...
    9  rence tang

SHIFT RAIL
   3 PM 181 · 4 PM 141 · 5 PM 136 · 6 PM 105 · 8 PM 75
   2 PM, 7 PM and 9 PM-2 AM all empty
   hours 638 | total 642 | outside 4 | extra time 0
```

**It will look sparser than the Review screenshots**, and that is the data, not
a fault: grading happened in five hour-buckets that day, against Review's
twenty-two graders across every hour. The 4-task "outside window" figure now
reconciles instead of showing as a phantom gap.

### One cosmetic mismatch left

These questions start at **3 PM** — columns run 3 PM to 2 AM, shift total
labelled `3pm-11pm` — while `GHOURS` and the rail start at 2 PM. So the rail's
leading 2 PM column is permanently empty on this tab.

The rail hint now states the real span ("shift runs 3 PM–11 PM PT, rail shows
through 3 AM") instead of calling `shiftWindowLabel()`, which returns the shift
span and read as though the rail only covered 2 PM–11 PM. Trimming the 2 PM
column would mean a per-tab rail window; `GHOURS` is global and feeds the rail,
the chart and the KPI strip, so it is a real refactor rather than a tweak and is
left alone deliberately.

## ⚠ Activity returned zero rows: the dates were sent twice

Metabase returned rows for 16 Sep with grain=day; the dashboard showed `0` on
every pill, `0` in the KPI strip and "No rows." in the chart.

`buildParameters` pushes `start_date` and `end_date` **unconditionally** for
every key that gets past the early returns. The `TEXT_VARS` entries for the
eight Activity views also listed them, so each date went out as **two
parameters aimed at one template tag** and the query came back empty.

Every other entry in that map lists `grain` alone — `'cardtype:data': ['grain']`
— and for exactly this reason. The map's contract is invisible from looking at
it, so it is now **asserted at module load**:

```
TEXT_VARS["grading:act_corner"] lists start_date, which buildParameters
already sends. Remove it, or the parameter goes out twice and the query
returns nothing.
```

Verified both ways: reintroducing `start_date` makes `api/ticker.js` throw on
import, and the real file imports clean.

This is the fourth bug in this tab whose symptom was *plausible emptiness* —
zeros and "no rows" look like a quiet shift, not a fault. The others were the
bare-array response shape, the missing declarations, and the unrepainted
failure path. Anything on this tab that reads as "nothing happened" is worth
checking against Metabase directly before believing it.

## Enter shows its busy state on Grading too

`load()` set `#run` to a disabled "Loading" inline. The two Grading loaders --
which Enter, Refresh and Auto all reach through `loadCurrent()` -- never touched
it, so pressing Enter on any Grading pill fired four requests with the button
still reading "Enter" and nothing anywhere indicating work in progress. On a tab
whose failure mode is *looking plausibly empty*, no feedback is the worst of the
options.

`setRunBusy(on)` is now the only thing that writes that button, called by all
three loaders. Each clears it on both the success and the failure path -- a
stuck disabled Enter cannot be recovered without reloading the page, so the
count is asserted: three `true`, four `false` (Activity clears in its `then`
*and* its `catch`).

## `/api/debug?view=…` — proving which ticker is deployed

```
/api/debug?view=act_centering&start_date=2026-09-16&end_date=2026-09-16
```

Runs a Grading view exactly as the tab does and echoes the **parameter payload**
next to the row count, plus `parameterTagCounts` and `duplicatedTags`.

That payload is the point. A duplicated `start_date` — two parameters aimed at
one template tag — returns zero rows and is indistinguishable from a quiet day
in the browser. The verdict names it outright:

```
DUPLICATE PARAMETERS (start_date x2, end_date x2) — api/ticker.js is the
pre-fix version. Redeploy the api/ routes, not just index.html.
```

Otherwise it says whether the parameters bound and the question returned rows,
or bound correctly and returned nothing for that window.

**This exists because `api/` changes need the api routes redeployed**, and a
frontend-only deploy leaves the old proxy running with a new client in front of
it — which looks exactly like the bug it was meant to fix. Worth reaching for
whenever a fix "didn't take".

Views: `act_corner`, `act_edge`, `act_surface`, `act_centering`, the `actv_*`
verify halves, and the task-level `corner` / `edge` / `surface` / `centering`
and their `_verify` counterparts.

## An empty Activity view prints what it sent

The Graded mapping is correct and asserted:

```
grading:act_corner    -> 39639
grading:act_edge      -> 39640
grading:act_surface   -> 39641
grading:act_centering -> 39638
```

So when all four come back empty the fault is between the request and the
response, and **four different faults on this tab have produced an identical row
of zeros**. `gActDiag` captures the `X-Metabase-*` headers per subgrade and the
note prints them, which tells them apart at a glance:

| what the line shows | what it means |
|---|---|
| `params: start_date=…,start_date=…` | duplicated tag — the pre-fix `api/ticker.js` is still deployed |
| `rows parsed=0 · proxy reported=0`, params clean | the window really is empty |
| `rows parsed=0 · proxy reported=18` | the proxy got rows and the client dropped them — a response-shape bug |
| `error: No Metabase card id for …` | the view has no question configured |

The headers were always on the responses; the client was binning them. Same fix
as the expanded-order diagnostics, for the same reason: on this tab "nothing
happened" is never self-explanatory.

`.gnote` is `pre-wrap` and selectable, because the point of those lines is being
pasted into a message rather than retyped off a screen.

## ⚠ The note was hidden on Activity — so nothing was ever explained

`setGradingVisibility` hid `#g-note` on Activity. It started life as the tiles'
caption, and the tiles are hidden there, so hiding it looked consistent.

But that element now carries **every** Activity explanation: which subgrade is
selected, why a window is empty, and the per-subgrade payload dump. All of it
was being written into a node nobody could see. An empty Activity view showed
bare zeros and nothing else, and each round of diagnostics I added went into the
same invisible element.

The note is visible on all three pills now, and the tests assert that directly
rather than checking the text in isolation. **Text written to a hidden element
is not a message** — worth remembering before adding more of it.

Two related gaps closed at the same time:

- The `gBusy()` branch **blanked** the note and returned, wiping the diagnostic
  as soon as a reload began. It now names what is in flight.
- The payload dump showed only when *all four* subgrades were empty. It also
  shows when one has failed while others returned rows — which is the case where
  a single broken question hides behind three working ones.

## ⚠ The real cause: a TypeError in the render, after the data arrived

```
Some subgrades failed to load — Cannot read properties of undefined (reading 'corner')
```

`gTasks`, `gTaskState` and `gTaskErr` are keyed `queued | verify` — Activity has
no task-level rows at all, it has grader rows in `gActLists`. But on Activity
`gPill` is `"activity"`, so `gRows()` evaluated `gTasks["activity"]["corner"]`
and threw.

`renderGrading` called `syncGradeFilterOptions()` unconditionally — added when
the task table started serving both snapshot pills — and that walks every step
through `gRows`. So:

1. All four Graded questions answered correctly.
2. `renderGrading` ran from the `.then` and threw on the first step.
3. The promise rejected, the `catch` set `gActState = "error"`, and the note
   reported **"some subgrades failed to load"**.

The questions were never the problem. Neither was the mapping, and the duplicate
`start_date` was a real but separate bug that this masked: even with parameters
correct the render still died.

Two fixes, either of which is sufficient, both kept:

- `gRows` guards the missing bucket instead of assuming every pill has one.
- `renderGrading` skips `syncGradeFilterOptions` and `renderGradeTable` on
  Activity. They belong to a table that does not exist there — running them was
  not just wasted work, it was the path into the crash.

### Why this took so long to find

The `catch` turned an exception in the *rendering* into a message about
*loading*. Five rounds were spent on the request — parameters, question ids,
deploys — because the error text pointed there, and the actual stack was in the
console where nobody was looking on a wall display.

Worth remembering: a `catch` around both a fetch and its render will blame the
fetch for the render's faults. The lesson is in the same family as the bare-array
response shape and the hidden note -- the message on screen described a
different thing from what had gone wrong.

## Every pill gets a bucket, and the build is stamped

`gTasks`, `gTaskState` and `gTaskErr` now carry an `activity` key alongside
`queued` and `verify`. Activity has no task-level rows — its data is in
`gActLists` — but omitting the key meant any lookup reached while that pill was
selected evaluated `undefined[step]` and threw. An empty object costs nothing
and makes every call site safe whether or not it remembers to check the pill
first, which is better than relying on four `gIsActivity()` guards staying in
place. The test probes deliberately *unguarded* lookups for all three pills.

**`BUILD` is a dated stamp**, logged once on load and appended to the footer's
source line:

```
Source: Metabase question · build grading-fix-20260917-1656
```

Several rounds on this tab were spent unsure whether a fix was actually live —
a symptom reappearing looks identical to a fix that did not work. The footer
answers that without opening the console.

It is declared at the **top** of the IIFE, above every reader: `var` hoists the
declaration but not the assignment, so a stamp defined near the bottom reads as
`undefined` for anything running during initialisation. Asserted by position.

## tools-harness.cjs — run it headlessly

```
node tools-harness.cjs
```

Boots the real `index.html` script against a stub DOM, serves it the demo mock's
data, then clicks through the whole Grading tab. Current output:

```
app booted OK
gPill: activity | gAct: graded | gActState: done
subgrade row counts: { corner: 23, edge: 23, surface: 16, centering: 20 }
grows (merged): 33
g-tot: 4,556 tasks in window

--- subgrade pills ---
corner     grows=23     edge      grows=23
surface    grows=16     centering grows=20     all grows=33

--- Grading verify sub-pill ---
graded -> verify   tot=1,879   back to graded   tot=4,480

--- snapshot pills ---
queued   4,888 tasks queued
verify   1,009 tasks awaiting verify
activity 4,480 tasks in window

cards ok · review ok · cardtype ok · recomp ok
```

Four requests go out on entry, one per subgrade, with the right view names:

```
tab=grading&view=act_corner&grain=day&start_date=2026-09-16&end_date=2026-09-16
tab=grading&view=act_edge&...  act_surface&...  act_centering&...
```

**This should have existed nine faults ago.** Several of them — a TypeError in
the render reported as a load failure, a note written into a hidden element,
four correct responses thrown away by a bad lookup, three functions called but
never declared — would have surfaced here in seconds. Diagnosing them from
screenshots produced a series of plausible wrong answers instead.

The stub DOM is thin on purpose. The Orders tab throws on `insertBefore` in the
harness because the stub's `querySelector` returns null for a panel anchor —
that is the harness, not the app. Grading, Cards, Review, Card Type and Recomp
all run clean.

Run it before packaging, alongside `tools-check-undeclared.py`.

## Export data

The **Export data** pill sits beside Refresh on every tab and downloads what the
open view is showing, as a CSV. The Graders table has a second one.

- `exportOf()` has one entry per view. Each reads the same filtered list its
  renderer reads, so the file follows the pill, filters, sort and the
  Pacific/Manila toggle. A new view needs an entry here.
- Lists are exported in full, including past the on-screen row cap on Grading.
- On grader tables, `Row Type` marks team totals. Filter them out before
  summing, or every number doubles.
- The grader filter on the table uses `gFilterList`, like the KPIs.

## Large replies

Vercel refuses a function reply over 4.5 MB. `api/ticker.js` gzips anything over
1 MB; the edge queue is about 25 MB raw and 1.6 MB compressed.

## Late replies

`load()` drops a reply if the view has changed since it asked. Without that, a
slow queue answer landed in whichever list was open.
