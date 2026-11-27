# Century League — December 2026 v2 full-season rehearsal

**Status: completed, provisional and isolated.** November 27, 2026. No official results, rosters, scheduled jobs or release settings were changed.

## Opening assumptions and source

- Read-only official snapshot: 36 accepted inaugural matches, journal revision 47; all 47 event hashes and links verified against the captured head. Three existing suspensions were outstanding. The tournament remained pinned to v1.0.
- Actual 18 coach profiles and all 900 active players, including 630 roster members, were copied. The November–December checkpoint advanced ratings once; zero acquisitions, releases, exchanges or retirements. Every club retained 35 players.
- The incomplete tournament supplied all settled divisions. Provisional unresolved places: Hampden Works champion, Erie City challenger (higher founding seed among the remaining possible challengers), Frederick Forge in Division I. No M37–M39 results or associated effects were invented.
- All 51 slots were frozen in advance using the approved three-week calendar, December 8–27, including the normal December 25 slot. The qualified v2 engine source was unchanged. Weather was sampled from jointly observed ERA5 historical vectors for the exact venue version, matching local seasonal date/time; it was not a forecast.
- Thirteen new discipline cases received recorded zero-match **rehearsal-only** decisions so the season could continue; this is not a league sanction policy. No coaches or live players were changed.

## Rehearsal results

| Measure | Result |
|---|---:|
| Scheduled slots | 51 |
| Accepted simulated matches | 50 |
| Conditional third match skipped | 1 |
| Home / away wins | 25 / 25 |
| Mean winning margin | 18.76 points |
| Matches decided by ≤5 points | 9 |
| Mean playing / elapsed minutes | 89.3 / 171.2 |
| New injuries | 1 |
| Suspension matches served | 3 |
| Unavailable player-matches | 3 |
| Minimum eligible players per club | 34 |
| Automatic halftime tactical changes | 20 / 100 decisions |
| Wet matches | 10 |
| Raw temperature range | −10.7 to 19.9 °C |
| Weather vectors approximated by tested limits | 2 |
| Unresolved movement ties | 0 |
| Development model advancement | 900 players |

The single new injury occurred in the December 13 championship match; recorded recovery December 16, before that club’s next scheduled match. Two cold-weather records were limited to −5 °C under the already approved engine bounds. Total elapsed match times ranged from 141 to 208 minutes. No club approached the emergency eligibility threshold.

## Simulated championship

| Date (Eastern) | Host | Score | Visitor |
|---|---|---:|---|
| 2026-12-13 | Hampden Works CC | 78–100 | Erie City Rovers |
| 2026-12-20 | Erie City Rovers | 100–78 | Hampden Works CC |

**Erie City Rovers won the isolated series 2–0.** The December 27 championship reservation was correctly skipped; it produced no simulated result.

## Divisional standings

### Division One

| Rank | Club | W | L | PF | PA | Diff | CR |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | Sporting Durham | 5 | 1 | 580 | 551 | +29 | 12 |
| 2 | Frederick Forge | 3 | 3 | 549 | 521 | +28 | 7 |
| 3 | Sporting Brandywine | 2 | 4 | 532 | 587 | -55 | 5 |
| 4 | Asheville Highland | 2 | 4 | 550 | 552 | -2 | 4 |

### Division Two

| Rank | Club | W | L | PF | PA | Diff | CR |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | Hagerstown Albion | 5 | 1 | 595 | 448 | +147 | 13 |
| 2 | Norfolk Maritime | 4 | 2 | 575 | 553 | +22 | 9 |
| 3 | Philadelphia Northwest | 2 | 4 | 495 | 578 | -83 | 4 |
| 4 | Anacostia United | 1 | 5 | 483 | 569 | -86 | 2 |

### Division Three

| Rank | Club | W | L | PF | PA | Diff | CR |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | Roanoke Athletic | 5 | 1 | 586 | 516 | +70 | 12 |
| 2 | Lynchburg Union | 4 | 2 | 556 | 517 | +39 | 11 |
| 3 | Silver Spring Athletic | 2 | 4 | 518 | 576 | -58 | 4 |
| 4 | Dover Town CC | 1 | 5 | 542 | 593 | -51 | 2 |

### Division Four

| Rank | Club | W | L | PF | PA | Diff | CR |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | Lancaster Red Rose CC | 5 | 1 | 595 | 516 | +79 | 12 |
| 2 | Greensboro Crescent CC | 3 | 3 | 545 | 483 | +62 | 8 |
| 3 | Wilmington Cape CC | 3 | 3 | 526 | 559 | -33 | 6 |
| 4 | Manchester Borough CC | 1 | 5 | 479 | 587 | -108 | 2 |

## Simulated January divisional movements

| Club | From | To |
|---|---|---|
| Sporting Durham | Division I | Championship |
| Hagerstown Albion | Division II | Division I |
| Roanoke Athletic | Division III | Division II |
| Lancaster Red Rose CC | Division IV | Division III |
| Hampden Works CC | Championship | Division I |
| Asheville Highland | Division I | Division II |
| Anacostia United | Division II | Division III |
| Dover Town CC | Division III | Division IV |

All eight movement decisions were resolved without a boundary draw. Division IV has no relegation. Player recruitment/quarterly January transition is the next separate rehearsal; it has not been committed or simulated here.

## Verification and limitations

- Full event/statistics/clock/physical/thermal/halftime audit and exact independent engine replay for each of 50 matches; duplicate acceptance rejected from creating additional records.
- Independently reconstructed 3,500 individual availability entries, 100 streak inputs, all 16 divisional credit rows, 3 home/3 away balance and both spacing restrictions.
- Second full retained-slot verification reproduced all 50 results and the entire closing journal exactly. All 51 immutable slot files retained with hashes.
- Read-only production check after the rehearsal: tournament still active, competition revision 37, journal revision 47, unchanged journal head and v1 source.
- This is one operational rehearsal, not a statistical estimate of home advantage, injury rates or modifier effects. The actual final inaugural history, final December membership and live forecast are not yet available. The local adapter mirrors the production policy/operations path; it does not establish hosted runtime or scheduler readiness.
- The full archived input and per-slot results are fictional league data and kept out of the public repository.

## Next gate

Integrate the regular-season scheduled runner, rehearse the December–January transition from this closed simulated state, then qualify the target hosted runtime and release process. Do not activate v2 until the actual tournament concludes and the commissioner authorizes release.

## Reproduction

Use the private rehearsal archive and the existing approved weather bundle, not public Registry data. Run the preserved script on the qualified Node no-Maglev runtime:

```sh
node --no-maglev --experimental-transform-types experiments/match-conditions/rehearse-december.mjs verify /private/rehearsal /private/weather-bundle
python experiments/match-conditions/verify-december-rehearsal.py /private/rehearsal
```

The exact frozen source fingerprint and archived read-only Registry snapshot are in the private rehearsal manifest. Public evidence is aggregate only. The supervisor distinguishes matched fixtures from conditional reserved slots; the 51st slot got a skip receipt rather than a simulated result.
