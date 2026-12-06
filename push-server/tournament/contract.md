# Tournament engine contract (phase 1)

Pure functions (CommonJS, `module.exports`), **without** access to the database, network, `Date.now()`, or randomness. All times as text
`'YYYY-MM-DDTHH:MM'` (local time, no time zone) computed by `Date.UTC` (independent of the system time zone).
Validation errors are returned as an object `{ ok:false, errors:[...] }` with **Polish messages** (do not throw exceptions for bad user data; an `Error` exception only for programmer errors, e.g. a wrong argument type).

## Types

```text
Config   { pointsWin:3, pointsDraw:1, pointsLoss:0, teamsCount, groupsCount, advancePerGroup, koSize,
           thirdPlaceMatch:boolean, startTime:'HH:MM', matchMinutes, koMatchMinutes, finalMinutes, breakMinutes }
Played   { team1, team2, goals1, goals2 }                 // approved group match (team1/team2 = team ids)
Row      { teamId, played, wins, draws, losses, gf, ga, gd, points, position, tied }
Place    'A1' | 'B4' …                                    // place within a group: /^([A-Z]+)(\d+)$/, group = letters, place = number
Match    { id, stage:'GROUP'|'R16'|'QF'|'SF'|'THIRD'|'FINAL', groupId?, pitchId, round, slot,
           team1Id, team2Id, start:'YYYY-MM-DDTHH:MM', durationMin }
```

## config.js  (agent A)

- `splitTeams(teamsCount, groupsCount)` → `number[]` of group sizes: `base = floor(N/G)`, the first `N % G` groups have `base+1`.
  E.g. `(12,2)→[6,6]`, `(13,2)→[7,6]`, `(12,4)→[3,3,3,3]`. Throws `Error` when `G<1` or `G>N`.
- `validateConfig(cfg)` → `{ ok, errors:[], warnings:[], groupSizes, koSize }`. Errors when: `teamsCount<2`; `groupsCount<1`; smallest group `<2`;
  `advancePerGroup<1`; `advancePerGroup > smallest group`; `koSize ∉ {2,4,8,16}`; `groupsCount*advancePerGroup !== koSize`
  (the message includes the given number of advancing teams and `koSize`). `warnings`: when `koSize > teamsCount`? (not applicable — it is an error, because there cannot be more advancing teams than teams).
- `validCombinations(teamsCount)` → array of `{ groupsCount, groupSizes, advancePerGroup, koSize }` for `G=1..8`, `K=1..smallest group`,
  where `G*K ∈ {2,4,8,16}` and the smallest group is `≥2`; sorted ascending by `groupsCount`, then by `advancePerGroup`.

Tests: `(12,2)→[6,6]`; `(13,2)→[7,6]`; `validateConfig` ok for 12/2/4/8; ok for 12/2/2/4; error for 12/3/2/(koSize 4 or 8); ok for 16/4/2/8;
`validCombinations(12)` contains `{2,[6,6],4,8}` and `{2,[6,6],2,4}` and `{4,[3,3,3,3],2,8}` and **does not** contain G=3; wrong number of groups → `Error`.

## roundrobin.js  (agent B)

- `roundRobin(teamIds)` → `rounds`: array of rounds; a round = array of pairs `[a,b]` (team ids). Circle method; an odd number of teams = one bye in each round (no `null` entry).
  `n` even → `n-1` rounds of `n/2` matches; `n` odd → `n` rounds of `(n-1)/2` matches. Each pair exactly once. Deterministic (no randomness).
- `flatten(rounds)` → flat list of pairs `[a,b]` in playing order: round after round; **within a round, reorder the matches** so that the first match of round `r+1` does not
  contain any team from the last match of round `r` (if possible). Does not change the set of pairs.

Tests: 6 teams → 5 rounds of 3 matches, 15 pairs, each exactly once; in `flatten` no two consecutive matches share a team (check for `[1..6]`);
5 teams → 5 rounds of 2 matches, 10 pairs, in each round exactly one team has a bye (each team has one bye in total); 4 teams → 3 rounds of 2; 2 teams → 1 match; 1 team → `[]`.

## result.js  (agent B)

- `validateResult(input)` where
  `input = { goals1, goals2, players1:[{playerId,goals}], players2:[{playerId,goals}], own1, own2, knockout:boolean, pen1?, pen2? }`
  (`own1` = own goals of team 1's players → in favor of team 2; `own2` likewise).
  Rules: all numbers are non-negative integers (`pen*` may be `null/undefined` except in the case below);
  `goals1 === sum(players1.goals) + own2` and `goals2 === sum(players2.goals) + own1`.
  `knockout` and `goals1===goals2` → `pen1`, `pen2` required (integers ≥0) and `pen1 !== pen2`. `knockout` and `goals1!==goals2` → `pen1/pen2` must be empty.
  Group stage: `pen*` ignored/empty.
- Returns `{ ok, errors:[], winner:1|2|null, diff1, diff2 }`, where `diff1 = goals1 - (sum1 + own2)`, `diff2 = goals2 - (sum2 + own1)`;
  `winner` = `1`/`2` from the score or penalties, `null` for a group-stage draw.
  Error messages are in Polish, with the difference stated (e.g. „Drużyna 1: brakuje 1 bramki do wyniku 3” = "Team 1: 1 goal missing for score 3").

Tests: example `4:2` — team 1: players 3 + `own2=1` = 4 ✓; team 2: players 2 + `own1=0` = 2 ✓ → `ok`, `winner 1`;
mismatch (score 3:1, players 2) → `ok:false`, `diff1=1`; group draw 1:1 ok, `winner null`; KO 1:1 without penalties → error; KO 1:1 with penalties 4:3 → `winner 1`;
KO 2:1 with penalties → error; negative/fractional numbers → error.

## standings.js  (agent C)

- `standings(teamIds, played, config, overrides)` → `{ rows:Row[], needsDecision:number[][] }`.
  `played` is **only approved** group matches (team1/team2 ∈ `teamIds`). Points from `config.pointsWin/Draw/Loss`. `gd = gf-ga`.
  `overrides` (optional) = array of orderings `[[idA,idB,...], ...]` — a manual order for a set of unresolved teams
  (used when the set of teams in the ordering is **exactly** the set of an unresolved tie).
- Order (UEFA), for teams with equal points (set `T`, `|T|>1`):
  1. mini-table of only the matches **between teams in `T`**: points, then goal difference, then goals scored;
  2. if the mini-table split `T` into subsets **smaller than `T`**, for each subset with `|·|>1` **repeat step 1** (only for it);
  3. if the mini-table split nothing (one group equal to `T`) → goal difference in the **whole** table, then goals scored in the whole table
     (without recounting head-to-head matches);
  4. still tied → the teams go into `needsDecision` as one set (order inside: ascending by `teamId`), with `tied:true`; `overrides` can set the order (then `tied:false`).
- `position` = 1..n by order; teams in an unresolved tie get consecutive positions in `teamId` order, `tied:true`.

Tests: no matches → all 0, all teams tied (`needsDecision` = one set of all); regular 4-team table; 2-team tie resolved by a head-to-head match; 3-team tie resolved by the mini-table;
3-team tie where the mini-table separates one team and the other two are counted again (step 2);
mini-table separates nothing → overall goal difference; full tie → `needsDecision`; `overrides` sets the order and clears `tied`.

## bracket.js  (agent D)

Stage names for the number of pairs `p` in the first round: `p=8→['R16','QF','SF','FINAL']`, `p=4→['QF','SF','FINAL']`, `p=2→['SF','FINAL']`, `p=1→['FINAL']`.

- `qualifiedPlaces(groupNames, advancePerGroup)` → `['A1','A2',...,'B1',...]` (group by group, place ascending).
- `validateFirstRound(pairs, qualified)` → `{ ok, errors:[], warnings:[] }`; `pairs` = `[[placeA,placeB],...]`, `qualified` = list of place codes.
  Errors: number of pairs `!== qualified.length/2`; place outside `qualified`; place used more than once; missing place; pair with the same place twice.
  Warning (not an error): a pair from the same group (`warnings` contains the pair's code, e.g. „Para 2: A1 i A2 są z tej samej grupy” (Pair 2: A1 and A2 are from the same group)).
- `buildBracket(pairs, { thirdPlace })` → array of matches `{ id, stage, pairNo, src1, src2 }` (pairNo = number within the round, from 1), all rounds from the first to the final:
  id: `R16-1`…`R16-8`, `QF1`…`QF4`, `SF1`, `SF2`, **`FINAL`**, **`THIRD`** (`R16` with a hyphen; for the others `stage+pairNo` without a hyphen). First round: `src1/src2` = place codes from the pair.
  Subsequent rounds: `src` = `'W:QF1'` (winner of the match with id `QF1`). Matches `2k-1` and `2k` of a round lead to match `k` of the next round (`src1` = winner of `2k-1`, `src2` = winner of `2k`).
  `THIRD` (when `thirdPlace` and `p≥2`): `src1='L:SF1'`, `src2='L:SF2'`. With `p=1` only `FINAL` (no `THIRD`).
- `resolve(bracket, placeToTeam, results)` → matches with `team1Id/team2Id` (or `null` when unknown). `placeToTeam` = object `{ 'A1': teamId, ... }` (only resolved places);
  `results` = object `{ QF1: { winnerId, loserId }, ... }` (approved KO matches). `W:`/`L:` are taken from `results`.
- `earliestSameGroupMeeting(pairs)` → `{ meetings:[{a,b,stage}], earliest: stage|null }` for pairs of places from the **same group**, where `stage` = the stage at which the teams **can** meet
  (first-round matches indexed from 0; two matches `i`,`j` join after `k` levels when `floor(i/2^k)==floor(j/2^k)` — the smallest such `k`; `k=0` = the same match = first-round stage).
  `earliest` = the earliest stage from the list, or `null`.

Tests: `qualifiedPlaces(['A','B'],4)` = 8 codes; `validateFirstRound` ok for `[[A1,B4],[A2,B3],[A3,B2],[A4,B1]]` (no warnings); warning for `[[A1,A2],...]`; error for a duplicate and for a wrong number of pairs;
`buildBracket` for 4 pairs: `QF1..QF4`, `SF1`(W:QF1,W:QF2), `SF2`(W:QF3,W:QF4), `FINAL`(W:SF1,W:SF2), `THIRD`(L:SF1,L:SF2) when `thirdPlace`, 8 matches in total (7 without the third-place match);
for 2 pairs: `SF1,SF2,FINAL,THIRD`; for 1 pair only `FINAL`; for 8 pairs: R16×8, QF×4, SF×2, FINAL(+THIRD) = 15(+1);
`resolve` substitutes the winners; `earliestSameGroupMeeting` for the layout of example B (`A1–B2, C1–D2, B1–A2, D1–C2`): A1 and A2 → `FINAL`; for `[[A1,A2],...]` → first round (`QF`).

## schedule.js  (agent E)

Time: `'YYYY-MM-DDTHH:MM'`; helpers (exported): `addMinutes(ts, n)`, `diffMinutes(a, b)` (b−a), `endOf(match)`.

- `generateGroupSchedule({ date, startTime, matchMinutes, breakMinutes, groups, orderMatches })` where `groups = [{ id, pitchId, teamIds }]`
  and `orderMatches(teamIds)` returns a list of pairs `[a,b]` in playing order (by default import `roundRobin`+`flatten` from `./roundrobin`).
  Returns `Match[]` (`stage:'GROUP'`, `groupId`, `pitchId`, `round`, `slot`, `team1Id`, `team2Id`, `start`, `durationMin`).
  On each pitch the matches go one after another; start of `slot k` = `date T startTime` + `k*(matchMinutes+breakMinutes)`. When several groups share a pitch, their matches **interleave**
  (group 1 match 1, group 2 match 1, group 1 match 2, …) in the order of the `groups` array. `round` = round number (from 1) within the group; `slot` = number on the pitch (from 0).
- `defaultKoStart(matches, breakMinutes)` → timestamp: end of the last match + `breakMinutes`.
- `generateKnockoutSchedule({ bracket, pitchIds, startAt, koMatchMinutes, finalMinutes, breakMinutes })` → `Match[]` (id from the bracket; `stage`, `pitchId`, `round`, `slot`, `start`, `durationMin`; `team1Id/team2Id` = `null`).
  Stages in order: `R16, QF, SF, THIRD, FINAL`; each stage starts after the end of the last match of the previous stage + `breakMinutes`; within a stage the matches are spread across pitches in turn (`i % pitchIds.length`), and on a pitch one after another
  (`koMatchMinutes`; `FINAL` and `THIRD` use `finalMinutes` for the final and `koMatchMinutes` for the 3rd-place match).
- `findConflicts(matches)` → `[{ type:'PITCH'|'TEAM', matchIds:[a,b] }]` — overlapping intervals `[start, start+durationMin)` on the same pitch or for the same team (`team1Id/team2Id` non-empty).
- `shift(matches, { groupId, fromMatchId, minutes, includePitchMates })` → `{ matches, changed:[{id,from,to}], warnings:[] }` (without mutating the input).
  Shifts the given match **and all matches of the same group starting no earlier than it**. With `includePitchMates:true` it also shifts matches of **other groups on the same pitch** starting no earlier than the given match.
  Without this flag, when after the shift an overlap appears on a pitch with a match of another group → `warnings` (text with match ids). `minutes` may be negative. Error (`ok:false`) for an unknown `fromMatchId`.

Tests: 2 groups of 6 (15 matches each), pitches 1 and 2, `09:00`, 8 min + 3 min break: first match of each group `09:00`, second `09:11`, fifteenth `11:34`, no conflicts;
two groups on one pitch → interleaving `A1,B1,A2,B2…`, no overlap; `shift` from match no. 4 of group A by +10: matches 4–15 of group A +10, group B unchanged, `changed.length===12`;
`shift` of group A on a shared pitch without the flag → warning; with the flag → group B matches from that point are also moved; negative shift; `findConflicts` detects team and pitch overlaps;
`generateKnockoutSchedule` for 4 pairs + third place on 2 pitches: QF×4 (2 per pitch), then SF×2, THIRD, FINAL, each stage after the previous one + break.

## index.js  (lead)
Exports everything from the modules (`module.exports = { ...config, ...roundrobin, ... }`).
