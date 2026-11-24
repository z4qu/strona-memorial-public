# Kontrakt silnika turnieju (faza 1)

Czyste funkcje (CommonJS, `module.exports`), **bez** dostępu do bazy, sieci, `Date.now()`, losowości. Wszystkie czasy jako tekst
`'YYYY-MM-DDTHH:MM'` (czas lokalny, bez strefy) liczony przez `Date.UTC` (bez zależności od strefy systemu).
Błędy walidacji zwracaj jako obiekt `{ ok:false, errors:[...] }` z **polskimi komunikatami** (nie rzucaj wyjątków dla złych danych użytkownika;
wyjątek `Error` tylko dla błędów programisty, np. zły typ argumentu).

## Typy

```text
Config   { pointsWin:3, pointsDraw:1, pointsLoss:0, teamsCount, groupsCount, advancePerGroup, koSize,
           thirdPlaceMatch:boolean, startTime:'HH:MM', matchMinutes, koMatchMinutes, finalMinutes, breakMinutes }
Played   { team1, team2, goals1, goals2 }                 // zatwierdzony mecz grupowy (team1/team2 = id drużyn)
Row      { teamId, played, wins, draws, losses, gf, ga, gd, points, position, tied }
Place    'A1' | 'B4' …                                    // miejsce w grupie: /^([A-Z]+)(\d+)$/, grupa = litery, miejsce = liczba
Match    { id, stage:'GROUP'|'R16'|'QF'|'SF'|'THIRD'|'FINAL', groupId?, pitchId, round, slot,
           team1Id, team2Id, start:'YYYY-MM-DDTHH:MM', durationMin }
```

## config.js  (agent A)

- `splitTeams(teamsCount, groupsCount)` → `number[]` rozmiarów grup: `base = floor(N/G)`, pierwsze `N % G` grup ma `base+1`.
  Np. `(12,2)→[6,6]`, `(13,2)→[7,6]`, `(12,4)→[3,3,3,3]`. Rzuca `Error` gdy `G<1` lub `G>N`.
- `validateConfig(cfg)` → `{ ok, errors:[], warnings:[], groupSizes, koSize }`. Błędy gdy: `teamsCount<2`; `groupsCount<1`; najmniejsza grupa `<2`;
  `advancePerGroup<1`; `advancePerGroup > najmniejsza grupa`; `koSize ∉ {2,4,8,16}`; `groupsCount*advancePerGroup !== koSize`
  (komunikat zawiera podaną liczbę awansujących i `koSize`). `warnings`: gdy `koSize > teamsCount`? (nie dotyczy — błąd, bo awansujących nie może być więcej niż drużyn).
- `validCombinations(teamsCount)` → tablica `{ groupsCount, groupSizes, advancePerGroup, koSize }` dla `G=1..8`, `K=1..najmniejsza grupa`,
  gdzie `G*K ∈ {2,4,8,16}` i najmniejsza grupa `≥2`; sortowana rosnąco po `groupsCount`, potem `advancePerGroup`.

Testy: `(12,2)→[6,6]`; `(13,2)→[7,6]`; `validateConfig` ok dla 12/2/4/8; ok dla 12/2/2/4; błąd dla 12/3/2/(koSize 4 lub 8); ok dla 16/4/2/8;
`validCombinations(12)` zawiera `{2,[6,6],4,8}` i `{2,[6,6],2,4}` i `{4,[3,3,3,3],2,8}` oraz **nie** zawiera `G=3`; zła liczba grup → `Error`.

## roundrobin.js  (agent B)

- `roundRobin(teamIds)` → `rounds`: tablica rund; runda = tablica par `[a,b]` (id drużyn). Metoda kołowa; nieparzysta liczba drużyn = jedna pauza w rundzie (bez wpisu z `null`).
  `n` parzyste → `n-1` rund po `n/2` meczów; `n` nieparzyste → `n` rund po `(n-1)/2` meczów. Każda para dokładnie raz. Deterministyczne (bez losowania).
- `flatten(rounds)` → płaska lista par `[a,b]` w kolejności grania: runda po rundzie; **wewnątrz rundy zmień kolejność meczów** tak, by pierwszy mecz rundy `r+1` nie
  zawierał żadnej drużyny z ostatniego meczu rundy `r` (jeśli to możliwe). Nie zmienia zestawu par.

Testy: 6 drużyn → 5 rund po 3 mecze, 15 par, każda dokładnie raz, w `flatten` brak dwóch kolejnych meczów z tą samą drużyną (sprawdź dla `[1..6]`);
5 drużyn → 5 rund po 2 mecze, 10 par, w każdej rundzie dokładnie jedna drużyna pauzuje (łącznie każda pauzuje raz); 4 drużyny → 3 rundy po 2; 2 drużyny → 1 mecz; 1 drużyna → `[]`.

## result.js  (agent B)

- `validateResult(input)` gdzie
  `input = { goals1, goals2, players1:[{playerId,goals}], players2:[{playerId,goals}], own1, own2, knockout:boolean, pen1?, pen2? }`
  (`own1` = samobójcze zawodników drużyny 1 → na korzyść drużyny 2; `own2` analogicznie).
  Zasady: wszystkie liczby to nieujemne liczby całkowite (`pen*` mogą być `null/undefined` poza przypadkiem poniżej);
  `goals1 === suma(players1.goals) + own2` oraz `goals2 === suma(players2.goals) + own1`.
  `knockout` i `goals1===goals2` → wymagane `pen1`,`pen2` (całkowite ≥0) i `pen1 !== pen2`. `knockout` i `goals1!==goals2` → `pen1/pen2` muszą być puste.
  Faza grupowa: `pen*` ignorowane/puste.
- Zwraca `{ ok, errors:[], winner:1|2|null, diff1, diff2 }`, gdzie `diff1 = goals1 - (suma1 + own2)`, `diff2 = goals2 - (suma2 + own1)`;
  `winner` = `1`/`2` z wyniku lub karnych, `null` przy remisie w grupie.
  Komunikaty błędów po polsku, z podaniem różnicy (np. „Drużyna 1: brakuje 1 bramki do wyniku 3”).

Testy: przykład `4:2` — drużyna 1: zawodnicy 3 + `own2=1` = 4 ✓; drużyna 2: zawodnicy 2 + `own1=0` = 2 ✓ → `ok`, `winner 1`;
niezgodność (wynik 3:1, zawodnicy 2) → `ok:false`, `diff1=1`; remis w grupie 1:1 ok `winner null`; KO 1:1 bez karnych → błąd; KO 1:1 karne 4:3 → `winner 1`;
KO 2:1 z karnymi → błąd; ujemne/ułamkowe liczby → błąd.

## standings.js  (agent C)

- `standings(teamIds, played, config, overrides)` → `{ rows:Row[], needsDecision:number[][] }`.
  `played` to **tylko zatwierdzone** mecze grupy (team1/team2 ∈ `teamIds`). Punkty z `config.pointsWin/Draw/Loss`. `gd = gf-ga`.
  `overrides` (opcjonalne) = tablica uporządkowań `[[idA,idB,...], ...]` — ręczna kolejność dla zbioru nierozstrzygniętych drużyn
  (użyta, gdy zbiór drużyn w uporządkowaniu jest **dokładnie** zbiorem nierozstrzygniętego remisu).
- Kolejność (UEFA), dla drużyn z równą liczbą punktów (zbiór `T`, `|T|>1`):
  1. mini-tabela tylko z meczów **pomiędzy drużynami z `T`**: punkty, potem różnica bramek, potem bramki zdobyte;
  2. jeśli mini-tabela rozdzieliła `T` na podzbiory **mniejsze niż `T`**, dla każdego podzbioru o `|·|>1` **ponów krok 1** (tylko dla niego);
  3. jeśli mini-tabela nie rozdzieliła nic (jedna grupa równa `T`) → różnica bramek w **całej** tabeli, potem bramki zdobyte w całej tabeli
     (bez ponownego liczenia meczów bezpośrednich);
  4. nadal remis → drużyny wchodzą do `needsDecision` jako jeden zbiór (kolejność wewnątrz: rosnąco po `teamId`), z `tied:true`; `overrides` może ją ustalić (wtedy `tied:false`).
- `position` = 1..n po kolejności; drużyny w nierozstrzygniętym remisie dostają kolejne pozycje w kolejności `teamId`, `tied:true`.

Testy: brak meczów → wszystkie 0, remis wszystkich (`needsDecision` = jeden zbiór wszystkich) ; zwykła tabela 4 drużyn; remis 2 drużyn rozstrzygnięty meczem bezpośrednim;
remis 3 drużyn rozstrzygnięty mini-tabelą; remis 3, mini-tabela wydziela jedną, pozostałe dwie liczone ponownie (krok 2);
mini-tabela nic nie rozdziela → różnica bramek ogółem; pełny remis → `needsDecision`; `overrides` ustala kolejność i zeruje `tied`.

## bracket.js  (agent D)

Nazwy etapów dla liczby par `p` w pierwszej rundzie: `p=8→['R16','QF','SF','FINAL']`, `p=4→['QF','SF','FINAL']`, `p=2→['SF','FINAL']`, `p=1→['FINAL']`.

- `qualifiedPlaces(groupNames, advancePerGroup)` → `['A1','A2',...,'B1',...]` (grupa po grupie, miejsce rosnąco).
- `validateFirstRound(pairs, qualified)` → `{ ok, errors:[], warnings:[] }`; `pairs` = `[[placeA,placeB],...]`, `qualified` = lista kodów miejsc.
  Błędy: liczba par `!== qualified.length/2`; miejsce spoza `qualified`; miejsce użyte więcej niż raz; brakujące miejsce; para z tym samym miejscem.
  Ostrzeżenie (nie błąd): para z jednej grupy (`warnings` zawiera kod pary, np. „Para 2: A1 i A2 są z tej samej grupy”).
- `buildBracket(pairs, { thirdPlace })` → tablica meczów `{ id, stage, pairNo, src1, src2 }` (pairNo = numer w rundzie od 1), wszystkie rundy od pierwszej do finału:
  id: `R16-1`…`R16-8`, `QF1`…`QF4`, `SF1`, `SF2`, **`FINAL`**, **`THIRD`** (dla `R16` z myślnikiem, dla pozostałych `stage+pairNo` bez myślnika). Pierwsza runda: `src1/src2` = kody miejsc z pary.
  Kolejne rundy: `src` = `'W:QF1'` (zwycięzca meczu o id `QF1`). Mecz `2k-1` i `2k` rundy prowadzą do meczu `k` następnej rundy (`src1` = zwycięzca `2k-1`, `src2` = zwycięzca `2k`).
  `THIRD` (gdy `thirdPlace` i `p≥2`): `src1='L:SF1'`, `src2='L:SF2'`. Przy `p=1` samo `FINAL` (bez `THIRD`).
- `resolve(bracket, placeToTeam, results)` → mecze z `team1Id/team2Id` (lub `null`, gdy nieznane). `placeToTeam` = obiekt `{ 'A1': teamId, ... }` (tylko rozstrzygnięte miejsca);
  `results` = obiekt `{ QF1: { winnerId, loserId }, ... }` (zatwierdzone mecze KO). `W:`/`L:` pobiera z `results`.
- `earliestSameGroupMeeting(pairs)` → `{ meetings:[{a,b,stage}], earliest: stage|null }` dla par miejsc z **tej samej grupy**, gdzie `stage` = etap, w którym drużyny **mogą** się spotkać
  (mecze pierwszej rundy indeksowane od 0; dwa mecze `i`,`j` łączą się po `k` poziomach, gdy `floor(i/2^k)==floor(j/2^k)` — najmniejsze takie `k`; `k=0` = ten sam mecz = etap pierwszej rundy).
  `earliest` = najwcześniejszy etap z listy lub `null`.

Testy: `qualifiedPlaces(['A','B'],4)` = 8 kodów; `validateFirstRound` ok dla `[[A1,B4],[A2,B3],[A3,B2],[A4,B1]]` (bez ostrzeżeń); ostrzeżenie dla `[[A1,A2],...]`; błąd dla duplikatu i dla złej liczby par;
`buildBracket` dla 4 par: `QF1..QF4`, `SF1`(W:QF1,W:QF2), `SF2`(W:QF3,W:QF4), `FINAL`(W:SF1,W:SF2), `THIRD`(L:SF1,L:SF2) gdy `thirdPlace`, razem 8 meczów (7 bez trzeciego);
dla 2 par: `SF1,SF2,FINAL,THIRD`; dla 1 pary tylko `FINAL`; dla 8 par: R16×8,QF×4,SF×2,FINAL(+THIRD) = 15(+1);
`resolve` podstawia zwycięzców; `earliestSameGroupMeeting` dla układu przykładu B (`A1–B2, C1–D2, B1–A2, D1–C2`): A1 i A2 → `FINAL`; dla `[[A1,A2],...]` → pierwsza runda (`QF`).

## schedule.js  (agent E)

Czas: `'YYYY-MM-DDTHH:MM'`; pomocnicze (eksportowane): `addMinutes(ts, n)`, `diffMinutes(a, b)` (b−a), `endOf(match)`.

- `generateGroupSchedule({ date, startTime, matchMinutes, breakMinutes, groups, orderMatches })` gdzie `groups = [{ id, pitchId, teamIds }]`
  i `orderMatches(teamIds)` zwraca listę par `[a,b]` w kolejności grania (domyślnie importuj `roundRobin`+`flatten` z `./roundrobin`).
  Zwraca `Match[]` (`stage:'GROUP'`, `groupId`, `pitchId`, `round`, `slot`, `team1Id`, `team2Id`, `start`, `durationMin`).
  Na każdym boisku mecze idą kolejno; start `slot k` = `date T startTime` + `k*(matchMinutes+breakMinutes)`. Gdy kilka grup dzieli boisko, ich mecze **przeplatają się**
  (grupa 1 mecz 1, grupa 2 mecz 1, grupa 1 mecz 2, …) w kolejności z tablicy `groups`. `round` = numer rundy (od 1) w obrębie grupy; `slot` = numer na boisku (od 0).
- `defaultKoStart(matches, breakMinutes)` → timestamp: koniec ostatniego meczu + `breakMinutes`.
- `generateKnockoutSchedule({ bracket, pitchIds, startAt, koMatchMinutes, finalMinutes, breakMinutes })` → `Match[]` (id z bracket; `stage`, `pitchId`, `round`, `slot`, `start`, `durationMin`; `team1Id/team2Id` = `null`).
  Etapy kolejno: `R16, QF, SF, THIRD, FINAL`; każdy etap zaczyna się po końcu ostatniego meczu poprzedniego + `breakMinutes`; w etapie mecze rozdzielone na boiska kolejno (`i % pitchIds.length`), na boisku jeden po drugim
  (`koMatchMinutes`; `FINAL` i `THIRD` mają `finalMinutes` dla finału, `koMatchMinutes` dla meczu o 3.).
- `findConflicts(matches)` → `[{ type:'PITCH'|'TEAM', matchIds:[a,b] }]` — nakładanie przedziałów `[start, start+durationMin)` na tym samym boisku lub dla tej samej drużyny (`team1Id/team2Id` niepuste).
- `shift(matches, { groupId, fromMatchId, minutes, includePitchMates })` → `{ matches, changed:[{id,from,to}], warnings:[] }` (bez mutowania wejścia).
  Przesuwa wskazany mecz **i wszystkie mecze tej samej grupy zaczynające się nie wcześniej niż on**. Z `includePitchMates:true` przesuwa też mecze **innych grup na tym samym boisku** zaczynające się nie wcześniej niż wskazany mecz.
  Bez tej flagi, gdy po przesunięciu pojawia się nakładanie na boisku z meczem innej grupy → `warnings` (tekst z id meczów). `minutes` może być ujemne. Błąd (`ok:false`) przy nieznanym `fromMatchId`.

Testy: 2 grupy po 6 (15 meczów każda), boiska 1 i 2, `09:00`, 8 min + 3 min przerwy: pierwszy mecz każdej grupy `09:00`, drugi `09:11`, piętnasty `11:34`, brak konfliktów;
dwie grupy na jednym boisku → przeplatanie `A1,B1,A2,B2…`, brak nakładania; `shift` od meczu nr 4 grupy A o +10: mecze 4–15 grupy A +10, grupa B bez zmian, `changed.length===12`;
`shift` grupy A na wspólnym boisku bez flagi → ostrzeżenie; z flagą → przesunięte też mecze grupy B od tej chwili; ujemne przesunięcie; `findConflicts` wykrywa nakładanie drużyny i boiska;
`generateKnockoutSchedule` dla 4 par + trzecie miejsce na 2 boiskach: QF×4 (po 2 na boisko), potem SF×2, THIRD, FINAL, każdy etap po poprzednim + przerwa.

## index.js  (kierownik)
Eksportuje wszystko z modułów (`module.exports = { ...config, ...roundrobin, ... }`).
