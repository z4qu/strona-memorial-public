#!/usr/bin/env bash
# generate-report.sh — generowanie raportu końcowego turnieju.
# Użycie:
#   bash generate-report.sh            # HTML do /tmp
#   bash generate-report.sh --pdf      # HTML + PDF do assets
#   bash generate-report.sh --deploy   # HTML + kopiowanie do assets

set -euo pipefail

CSV_BASE="https://memorial.z4quuu.com/push-api/csv"
OUT_HTML="${REPORT_HTML_OUT:-/tmp/raport-memorial-2026.html}"
OUT_PDF="${REPORT_PDF_OUT:-/var/www/html/memorial/assets/Raport-I-Memorial-2026.pdf}"
DEPLOY_HTML="${REPORT_DEPLOY_HTML_OUT:-/var/www/html/memorial/assets/raport-memorial-2026.html}"
ARCHIVE_HTML="${REPORT_ARCHIVE_HTML_OUT:-/var/www/html/memorial/assets/editions/2026/raport-i-memorial-2026-final.html}"
ASSET_BASE="${REPORT_ASSET_BASE:-/var/www/html/memorial/assets}"
DO_PDF=0
DO_DEPLOY=0

red()    { echo -e "\e[31m✗ $*\e[0m"; }
green()  { echo -e "\e[32m✓ $*\e[0m"; }
yellow() { echo -e "\e[33m⚠ $*\e[0m"; }
header() { echo -e "\n\e[1;34m── $1 ──\e[0m"; }

for arg in "$@"; do
  case "$arg" in
    --pdf) DO_PDF=1 ;;
    --deploy) DO_DEPLOY=1 ;;
    *) red "Nieznana opcja: $arg"; exit 1 ;;
  esac
done

header "Pobieranie danych z CSV"
RESULTS="$(curl -fsS "$CSV_BASE?type=results")"
SCORERS="$(curl -fsS "$CSV_BASE?type=scorers")"
[ -z "$RESULTS" ] && { red "Brak danych wyników"; exit 1; }
[ -z "$SCORERS" ] && { red "Brak danych strzelców"; exit 1; }
green "Wyniki pobrane ($(printf '%s' "$RESULTS" | wc -c) znaków)"
green "Strzelcy pobrani ($(printf '%s' "$SCORERS" | wc -c) znaków)"

header "Generowanie HTML"
REPORT_HTML_OUT="$OUT_HTML" REPORT_TEST_MODE=0 REPORT_ASSET_BASE="$ASSET_BASE" python3 - "$RESULTS" "$SCORERS" <<'PYEOF'
import base64
import csv
import datetime as dt
import html
import io
import os
import sys

results_raw, scorers_raw = sys.argv[1], sys.argv[2]
out_html = os.environ["REPORT_HTML_OUT"]
test_mode = os.environ.get("REPORT_TEST_MODE") == "1"
asset_base = os.environ.get("REPORT_ASSET_BASE", "")


def logo_path(filename):
    candidates = [
        os.path.join(asset_base, filename),
        os.path.join(asset_base, "logos", filename),
        os.path.join(os.path.dirname(asset_base), "logos", filename),
    ]
    png_name = filename.rsplit(".", 1)[0] + ".png"
    candidates.extend([
        os.path.join(asset_base, png_name),
        os.path.join(asset_base, "logos", png_name),
        os.path.join(os.path.dirname(asset_base), "logos", png_name),
    ])
    for path in candidates:
        if path and os.path.exists(path):
            return path
    return ""


def logo_b64(filename):
    path = logo_path(filename)
    if not path:
        return ""
    mime = "image/png" if path.lower().endswith(".png") else "image/webp"
    try:
        with open(path, 'rb') as f:
            return f"data:{mime};base64,{base64.b64encode(f.read()).decode()}"
    except:
        return ""


logo_gmina = logo_b64("logo-gmina-bratian.webp")
logo_wicher = logo_b64("logo-wicher.webp")
logo_solectwo = logo_b64("logo-solectwo-gwizdziny.webp")
logo_klik = logo_b64("logo-Klik-nml.webp")
logos_loaded = sum(1 for logo in (logo_gmina, logo_wicher, logo_solectwo, logo_klik) if logo)

qr_url = "https://memorial.z4quuu.com"
qr_fallback_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKUAAAClAQAAAAAVUAB3AAABo0lEQVR42t2XQW7cMAxFH8cDyDvNDeSL1G6OFcDTmdQBcqzY6UXkG8g7G/D4d9Hs2i0LtFxqQ5H/P1Iy8XtsJ/4U/9opGoEwFaCNEkBa/e5gkmijtNp8bYK0u1a8WMN0eZ3DewqZye7u/W2Xa7edeG7+kpq3jM1D9nbJJClMUg4jfQrS7ukSmRks1w4rsJmdPWv7jCFL2pMkaXXsZLmJliqvpkFrV3rXTiZrVtPWhZGH1cSzpyfbZSeOyzDVLEMO77a76laqvEKfsHITREfdTkxpJ44whyOeoSuPxpfutHzjLaPLowFefWfJw2orfVqeCrO+03tms/mMXtJ5DuOys32lyo7ZdAF7KrCdYlDd4qpbG6X1y+W5C+8XgMWVt4/lavUHb1MNDwsvyZm3mzTGQVip8tr5zskRCEfcCQc9EAdPujtJ6wevQDwnjcvm6ZLJzGorlZan0lOb7u67+4jKOuI9adLdc+OwWIOVl2Y7wWzdxZFuNBVSOCBp0o5GKk+XAPCj3HItGzKma+OuG5Ww0v96nnvzNmlP4fgkz88l9h//qH4CxOwCSKu8nq4AAAAASUVORK5CYII="
qr_svg = ""
try:
    import qrcode
    import qrcode.image.svg
    factory = qrcode.image.svg.SvgPathImage
    qr = qrcode.make(qr_url, image_factory=factory, box_size=4)
    import io as _io
    buf = _io.BytesIO()
    qr.save(buf)
    qr_svg = buf.getvalue().decode('utf-8')
except:
    qr_svg = f'<img src="{qr_fallback_png}" alt="QR memorial.z4quuu.com">'


def rows(raw):
    return list(csv.reader(io.StringIO(raw)))


def cell(row, idx):
    return row[idx].strip() if idx < len(row) and row[idx] and row[idx].strip() else ""


def esc(val):
    return html.escape(str("—" if val is None or val == "" else val))


def real_team(val):
    low = (val or "").strip().lower()
    return bool(low) and low not in {
        "tba", "nazwa drużyny", "nazwa druzyny", "tabela grupy a", "tabela grupy b", "robocze a", "robocze b"
    }


def as_int(val):
    try:
        return int(str(val).strip())
    except:
        return 0


def parse_goals(a, b):
    try:
        return int(str(a).strip()), int(str(b).strip())
    except:
        return None


def score(a, b):
    return f"{a or '—'}:{b or '—'}"


def total_display(a, b):
    parsed = parse_goals(a, b)
    return str(parsed[0] + parsed[1]) if parsed else "—"


def ko_label(val):
    val = (val or "").strip()
    return val.startswith("Mecz ") or val.startswith("Półfinał") or val.startswith("Finał")


def table(headers, body_html, empty="Brak danych", class_name=""):
    if not body_html:
        body_html = f'<tr><td colspan="{len(headers)}" class="empty">{esc(empty)}</td></tr>'
    head_html = ''.join(f'<th>{esc(header)}</th>' for header in headers)
    class_attr = f' class="{html.escape(class_name, quote=True)}"' if class_name else ""
    return f"<table{class_attr}><thead><tr>{head_html}</tr></thead><tbody>{body_html}</tbody></table>"


def body(rows_):
    return ''.join('<tr>' + ''.join(f'<td>{esc(value)}</td>' for value in row) + '</tr>' for row in rows_)


def compact_join(values, limit=4):
    values = [str(v) for v in values if str(v)]
    if not values:
        return "—"
    if len(values) <= limit:
        return ", ".join(values)
    return f"{', '.join(values[:limit])} + {len(values) - limit} więcej"


def format_goals_count(value):
    value = int(value)
    if value == 1:
        return "1 gol"
    if 2 <= value <= 4:
        return f"{value} gole"
    return f"{value} goli"


def format_conceded_count(value):
    value = int(value)
    if value == 1:
        return "1 stracony"
    if 2 <= value <= 4:
        return f"{value} stracone"
    return f"{value} straconych"


def parse_score_value(value):
    parts = str(value).split(":", 1)
    if len(parts) != 2:
        return None
    return parse_goals(parts[0], parts[1])


def match_label(match):
    return f"{match['label']}: {match['team1']} {match['score']} {match['team2']}"


def time_sort_key(value):
    value = (value or "").strip()
    value = value.split("–", 1)[0].split("-", 1)[0].strip()
    parts = value.split(':')
    if len(parts) == 2 and all(part.isdigit() for part in parts):
        return int(parts[0]), int(parts[1]), value
    return 99, 99, value


def render_logos():
    row_html = ''.join(
        '<div class="report-logo-card">'
        f'<img src="{html.escape(src, quote=True)}" alt="{html.escape(alt, quote=True)}">'
        '</div>'
        for src, alt in [
            (logo_gmina, "Gmina Bratiań"),
            (logo_wicher, "KS Wicher Gwiździny"),
            (logo_solectwo, "Sołectwo Gwiździny"),
        ]
        if src
    )
    parts = []
    if row_html:
        parts.append(f'<div class="report-logo-row">{row_html}</div>')
    if logo_klik:
        parts.append(
            '<div class="report-patronat-label">PATRONAT MEDIALNY</div>'
            '<div class="report-media-card">'
            f'<img src="{html.escape(logo_klik, quote=True)}" alt="Klik NML">'
            '</div>'
        )
    return f'<div class="report-logos">{"".join(parts)}</div>' if parts else ''


results, scorers = rows(results_raw), rows(scorers_raw)
now = dt.datetime.now().strftime("%d.%m.%Y %H:%M")
teams, table_a, table_b, general = [], [], [], []
group_a, group_b, group_a_schedule, group_b_schedule, ko, ko_schedule = [], [], [], [], [], []
team_goal_stats = {}
current_table = ""

for row in results:
    match_id, label = cell(row, 1), cell(row, 10)
    if cell(row, 17) == "TABELA GRUPY A":
        current_table = "A"
    elif cell(row, 17) == "TABELA GRUPY B":
        current_table = "B"

    lp_team, team_name = cell(row, 9), cell(row, 10)
    if lp_team.isdigit() and 1 <= int(lp_team) <= 12 and real_team(team_name):
        teams.append((int(lp_team), team_name))

    if match_id.startswith("A") and cell(row, 0):
        g1, g2 = cell(row, 3), cell(row, 4)
        group_a.append((cell(row, 0), match_id, cell(row, 2), score(g1, g2), total_display(g1, g2), cell(row, 5)))
        group_a_schedule.append((cell(row, 0), match_id, cell(row, 2), cell(row, 5)))
        parsed = parse_goals(g1, g2)
        if parsed:
            for team, goals in ((cell(row, 2), parsed[0]), (cell(row, 5), parsed[1])):
                if real_team(team):
                    stats = team_goal_stats.setdefault(team, {"goals": 0, "matches": 0})
                    stats["goals"] += goals
                    stats["matches"] += 1

    if match_id.startswith("B") and cell(row, 0):
        g1, g2 = cell(row, 3), cell(row, 4)
        group_b.append((cell(row, 0), match_id, cell(row, 2), score(g1, g2), total_display(g1, g2), cell(row, 5)))
        group_b_schedule.append((cell(row, 0), match_id, cell(row, 2), cell(row, 5)))
        parsed = parse_goals(g1, g2)
        if parsed:
            for team, goals in ((cell(row, 2), parsed[0]), (cell(row, 5), parsed[1])):
                if real_team(team):
                    stats = team_goal_stats.setdefault(team, {"goals": 0, "matches": 0})
                    stats["goals"] += goals
                    stats["matches"] += 1

    rank, team = cell(row, 16), cell(row, 17)
    if rank.isdigit() and 1 <= int(rank) <= 6 and real_team(team):
        item = (rank, team, cell(row, 18), cell(row, 19), cell(row, 20), cell(row, 21))
        (table_a if current_table == "A" else table_b if current_table == "B" else []).append(item)

    grp_rank, grp_team = cell(row, 23), cell(row, 24)
    if grp_rank and real_team(grp_team):
        general.append((grp_rank, grp_team))

    if ko_label(label):
        g1, g2 = cell(row, 12), cell(row, 13)
        penalties = ""
        if cell(row, 15).upper() == "TAK" or cell(row, 16) or cell(row, 17):
            penalties = f"k. {cell(row, 16) or '—'}:{cell(row, 17) or '—'}"
        ko.append((cell(row, 9), label, cell(row, 11), score(g1, g2), total_display(g1, g2), cell(row, 14), penalties, cell(row, 18)))
        ko_schedule.append((cell(row, 9), label, cell(row, 11), cell(row, 14)))
        parsed = parse_goals(g1, g2)
        if parsed:
            for team, goals in ((cell(row, 11), parsed[0]), (cell(row, 14), parsed[1])):
                if real_team(team):
                    stats = team_goal_stats.setdefault(team, {"goals": 0, "matches": 0})
                    stats["goals"] += goals
                    stats["matches"] += 1

scorers_rows = []
total_tournament_players = 0
for row in scorers:
    lp, first, last, team, group_goals, total = cell(row, 15), cell(row, 16), cell(row, 17), cell(row, 18), cell(row, 24), cell(row, 28)
    if lp.isdigit() and int(lp) > 0 and first and last and team:
        total_tournament_players += 1
    if lp.isdigit() and int(lp) > 0 and first and last and as_int(total) > 0:
        scorers_rows.append((int(lp), f"{first} {last}", team or "—", group_goals or "0", total))

teams = sorted({lp: name for lp, name in teams}.items())
general_seen = set()
general_ordered = []
for place, name in general:
    if name in general_seen:
        continue
    general_seen.add(name)
    general_ordered.append((place, name))
general = general_ordered
group_a_schedule = sorted(group_a_schedule, key=lambda row: (time_sort_key(row[0]), row[1], row[2], row[3]))
group_b_schedule = sorted(group_b_schedule, key=lambda row: (time_sort_key(row[0]), row[1], row[2], row[3]))
ko_schedule = sorted(ko_schedule, key=lambda row: (time_sort_key(row[0]), row[1], row[2], row[3]))

finished_group = [row for row in group_a + group_b if row[4] != "—"]
finished_ko = [row for row in ko if row[4] != "—"]
total_goals = sum(as_int(row[4]) for row in finished_group + finished_ko)
matches_played = len(finished_group) + len(finished_ko)

team_goals_rows = []
for team, stats in sorted(team_goal_stats.items(), key=lambda item: (-item[1]["goals"], item[0])):
    average = stats["goals"] / stats["matches"] if stats["matches"] else 0
    team_goals_rows.append((team, stats["goals"], stats["matches"], f"{average:.1f}"))

finished_matches = []
for phase, rows_ in (("Grupa A", group_a), ("Grupa B", group_b)):
    for row in rows_:
        parsed = parse_score_value(row[3])
        if not parsed:
            continue
        finished_matches.append({
            "phase": phase,
            "time": row[0],
            "label": row[1],
            "team1": row[2],
            "team2": row[5],
            "goals1": parsed[0],
            "goals2": parsed[1],
            "score": row[3],
            "penalties": "",
            "winner": "",
        })

for row in ko:
    parsed = parse_score_value(row[3])
    if not parsed:
        continue
    finished_matches.append({
        "phase": "Faza pucharowa",
        "time": row[0],
        "label": row[1],
        "team1": row[2],
        "team2": row[5],
        "goals1": parsed[0],
        "goals2": parsed[1],
        "score": row[3],
        "penalties": row[6],
        "winner": row[7],
    })

team_defense = {}
phase_goals = {"Grupa A": 0, "Grupa B": 0, "Faza pucharowa": 0}
draw_matches = 0
goalless_matches = 0
penalty_matches = 0
max_match_goals = -1
highest_scoring_matches = []
max_margin = -1
biggest_wins = []

for match in finished_matches:
    g1, g2 = match["goals1"], match["goals2"]
    total = g1 + g2
    phase_goals[match["phase"]] = phase_goals.get(match["phase"], 0) + total
    if g1 == g2:
        draw_matches += 1
    if g1 == 0 and g2 == 0:
        goalless_matches += 1
    if match["penalties"]:
        penalty_matches += 1

    if total > max_match_goals:
        max_match_goals = total
        highest_scoring_matches = [match]
    elif total == max_match_goals:
        highest_scoring_matches.append(match)

    margin = abs(g1 - g2)
    if margin > 0:
        if margin > max_margin:
            max_margin = margin
            biggest_wins = [match]
        elif margin == max_margin:
            biggest_wins.append(match)

    for team, goals_for, goals_against in (
        (match["team1"], g1, g2),
        (match["team2"], g2, g1),
    ):
        if not real_team(team):
            continue
        stats = team_defense.setdefault(team, {"against": 0, "matches": 0, "clean": 0})
        stats["against"] += goals_against
        stats["matches"] += 1
        if goals_against == 0:
            stats["clean"] += 1

most_goals_match_display = "—"
if highest_scoring_matches and max_match_goals >= 0:
    labels = [f"{match_label(m)} ({format_goals_count(max_match_goals)})" for m in highest_scoring_matches]
    most_goals_match_display = compact_join(labels, 3)

biggest_win_display = "—"
if biggest_wins and max_margin > 0:
    labels = [f"{match_label(m)} (różnica {max_margin})" for m in biggest_wins]
    biggest_win_display = compact_join(labels, 3)

best_phase_display = "—"
if phase_goals:
    best_phase_goals = max(phase_goals.values())
    best_phases = [phase for phase, goals in phase_goals.items() if goals == best_phase_goals]
    best_phase_display = f"{compact_join(best_phases)} ({format_goals_count(best_phase_goals)})"

best_defense_display = "—"
if team_defense:
    min_against = min(stats["against"] for stats in team_defense.values() if stats["matches"] > 0)
    best_defenses = [team for team, stats in team_defense.items() if stats["matches"] > 0 and stats["against"] == min_against]
    best_defense_display = f"{compact_join(sorted(best_defenses))} ({format_conceded_count(min_against)})"

clean_sheets_display = "—"
if team_defense:
    max_clean = max(stats["clean"] for stats in team_defense.values())
    if max_clean > 0:
        clean_sheet_teams = [team for team, stats in team_defense.items() if stats["clean"] == max_clean]
        clean_sheets_display = f"{compact_join(sorted(clean_sheet_teams))} ({max_clean})"

team_scorers = {}
for _, name, team, _, total in scorers_rows:
    if as_int(total) <= 0 or not real_team(team):
        continue
    team_scorers.setdefault(team, set()).add(name)

most_scorers_display = "—"
if team_scorers:
    max_scorers = max(len(players) for players in team_scorers.values())
    scorer_teams = [team for team, players in team_scorers.items() if len(players) == max_scorers]
    most_scorers_display = f"{compact_join(sorted(scorer_teams))} ({max_scorers})"

win_streaks = {team: {"current": 0, "best": 0} for _, team in teams}
for match in sorted(finished_matches, key=lambda m: (time_sort_key(m["time"]), m["label"])):
    winner = ""
    if match["winner"] and real_team(match["winner"]):
        winner = match["winner"]
    elif match["goals1"] > match["goals2"]:
        winner = match["team1"]
    elif match["goals2"] > match["goals1"]:
        winner = match["team2"]

    for team in (match["team1"], match["team2"]):
        if not real_team(team):
            continue
        stats = win_streaks.setdefault(team, {"current": 0, "best": 0})
        if winner and team == winner:
            stats["current"] += 1
            stats["best"] = max(stats["best"], stats["current"])
        else:
            stats["current"] = 0

longest_win_streak_display = "—"
if win_streaks:
    max_streak = max(stats["best"] for stats in win_streaks.values())
    if max_streak > 0:
        streak_teams = [team for team, stats in win_streaks.items() if stats["best"] == max_streak]
        longest_win_streak_display = f"{compact_join(sorted(streak_teams))} ({max_streak})"

top_team_display = "—"
if team_goals_rows:
    top_team_goals = team_goals_rows[0][1]
    top_team_names = [row[0] for row in team_goals_rows if row[1] == top_team_goals]
    top_team_display = f"{', '.join(top_team_names)} ({top_team_goals} goli)"

top_scorer_display = "—"
if scorers_rows:
    top_scorer_goals = max(as_int(row[4]) for row in scorers_rows)
    top_scorers = [row for row in scorers_rows if as_int(row[4]) == top_scorer_goals]
    top_scorer_names = [f"{row[1]} ({row[2]})" if row[2] != "—" else row[1] for row in top_scorers]
    top_scorer_display = f"{', '.join(top_scorer_names)} ({top_scorer_goals} goli)"

final = next((row for row in ko if row[1].strip().startswith("Finał")), None)
third = next((row for row in ko if "o 3 miejsce" in row[1]), None)
champion = final[7] if final and final[7] else "—"
runner_up = "—"
if final and final[7] and final[2] and final[5]:
    if final[7] == final[2]:
        runner_up = final[5]
    elif final[7] == final[5]:
        runner_up = final[2]
bronze = third[7] if third and third[7] else "—"

team_items = ''.join(f'<li><span>{lp}.</span><strong>{esc(name)}</strong></li>' for lp, name in teams)
podium_items = ''.join([
    f'<div class="team-podium-place p2"><div class="podium-team">{esc(runner_up)}</div><div class="podium-medal">🥈</div><div class="podium-block">2</div></div>',
    f'<div class="team-podium-place p1"><div class="podium-team">{esc(champion)}</div><div class="podium-medal">🥇</div><div class="podium-block">1</div></div>',
    f'<div class="team-podium-place p3"><div class="podium-team">{esc(bronze)}</div><div class="podium-medal">🥉</div><div class="podium-block">3</div></div>',
])
scorer_medals = [("🥇", "s1"), ("🥈", "s2"), ("🥉", "s3")]
scorer_podium_items = ''.join(
    f'<div class="scorer-podium-card {cls}"><div class="scorer-medal">{medal}</div><strong>{esc(row[1])}</strong><span>{esc(row[2])}</span><em>{esc(row[4])} goli</em></div>'
    for (medal, cls), row in zip(scorer_medals, scorers_rows[:3])
)
if not scorer_podium_items:
    scorer_podium_items = '<p class="empty">Brak danych o strzelcach.</p>'
logos_html = render_logos()
stats_rows = [
    ("Łączna liczba goli", total_goals),
    ("Rozegrane mecze", matches_played),
    ("Średnia goli/mecz", f"{(total_goals / matches_played):.1f}" if matches_played else "0.0"),
    ("Najskuteczniejsza drużyna", top_team_display),
    ("Lider klasyfikacji strzelców", top_scorer_display),
    ("Liczba zawodników turnieju", total_tournament_players),
    ("Liczba drużyn", len(teams)),
    ("Zawodnicy z bramką", f"{len(scorers_rows)} z {total_tournament_players}" if total_tournament_players else len(scorers_rows)),
    ("Średnia liczba zawodników na drużynę", f"{(total_tournament_players / len(teams)):.1f}" if teams else "0.0"),
    ("Mecze z remisem", draw_matches),
    ("Mecze bezbramkowe", goalless_matches),
    ("Mecze zakończone karnymi", penalty_matches),
    ("Najbardziej bramkostrzelny etap", best_phase_display),
    ("Najwięcej goli w jednym meczu", most_goals_match_display),
    ("Najwyższa wygrana", biggest_win_display),
    ("Najlepsza defensywa", best_defense_display),
    ("Najwięcej czystych kont", clean_sheets_display),
    ("Drużyna z największą liczbą strzelców", most_scorers_display),
    ("Najdłuższa seria zwycięstw", longest_win_streak_display),
]

title_prefix = "[TEST] " if test_mode else ""
banner_html = '<div class="banner">⚠️ WERSJA TESTOWA — raport nie jest jeszcze opublikowany</div>' if test_mode else ''
html_out = f'''<!DOCTYPE html><html lang="pl"><head><meta charset="UTF-8"><title>{title_prefix}Raport — I Memoriał 2026</title>
<style>
@page{{size:A4;margin:12mm 12mm 24mm 12mm}}
*{{box-sizing:border-box}}
body{{font-family:Arial,sans-serif;color:#1e293b;max-width:980px;margin:0 auto;padding:24px;line-height:1.45}}
h1{{margin:0;text-align:center;color:#1d4ed8;font-size:28px}}
h2{{color:#1d4ed8;border-left:6px solid #1d4ed8;padding-left:12px;margin:24px 0 12px}}
h3{{margin:20px 0 10px;color:#0f172a;font-size:18px}}
.meta{{text-align:center;color:#64748b;margin:10px 0 18px}}
.banner{{border:2px solid #f59e0b;color:#92400e;border-radius:10px;padding:12px 16px;text-align:center;font-weight:700;margin-bottom:20px}}
.report-logos{{border:0;border-radius:0;padding:0;margin:0 0 18px;page-break-inside:avoid}}
.report-logo-row{{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;align-items:center}}
.report-logo-card,.report-media-card{{border:0;border-radius:0;display:flex;align-items:center;justify-content:center}}
.report-logo-card{{height:112px}}
.report-logo-card img{{max-width:88%;max-height:98px;object-fit:contain}}
.report-patronat-label{{font-size:22px;font-weight:800;text-transform:uppercase;letter-spacing:.12em;color:#f59e0b;text-align:center;margin:12px 0 8px}}
.report-media-card{{width:330px;height:105px;margin:0 auto}}
.report-media-card img{{max-width:84%;max-height:92px;object-fit:contain}}
table{{width:100%;border-collapse:collapse;margin:0 0 18px;font-size:14px;page-break-inside:auto}}
tr{{page-break-inside:avoid;break-inside:avoid}}
th{{color:#1d4ed8;padding:10px;text-align:left;border-top:2px solid #1d4ed8;border-bottom:2px solid #1d4ed8}}
td{{padding:8px 10px;border-bottom:1px solid #dbeafe;vertical-align:top;overflow-wrap:anywhere}}
.stats-table{{font-size:13px;table-layout:fixed}}
.stats-table td{{padding:6px 8px;line-height:1.32}}
.stats-table td:first-child{{width:35%;font-weight:700;color:#334155}}
.stats-table td:last-child{{width:65%}}
.empty{{text-align:center;color:#94a3b8}}
.teams{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:0;list-style:none}}
.teams li,.podium{{border:1px solid #bfdbfe;border-radius:10px;padding:10px 12px}}
.teams span{{display:inline-block;width:28px;color:#1d4ed8;font-weight:700}}
.podiums{{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}}
.gold{{border-color:#fbbf24}}
.silver{{border-color:#cbd5e1}}
.bronze{{border-color:#d97706}}
.medal{{font-size:28px;margin-bottom:6px}}
.pb{{page-break-before:always;break-before:page}}
.page-footer{{position:fixed;bottom:0;left:0;right:0;color:#1d4ed8;border-top:1px solid #1d4ed8;font-size:11px;padding:5px 14px;display:flex;justify-content:space-between;align-items:center;z-index:9999}}
.page-footer .pf-left{{font-weight:600}}
.page-footer .pf-right{{opacity:.85}}
footer{{margin-top:28px;padding-top:12px;border-top:1px solid #cbd5e1;text-align:center;color:#64748b;font-size:13px}}
.footer-qr{{margin-bottom:10px}}
.footer-qr svg,.footer-qr img{{width:80px;height:80px}}
.final-summary-section{{break-inside:auto;page-break-inside:auto}}
.final-podium-grid{{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:14px;page-break-inside:avoid;break-inside:avoid}}
.report-podium-panel{{border:1.5px solid #dbeafe;border-radius:8px;padding:12px}}
.report-mini-title{{color:#2563eb;border-left:5px solid #2563eb;padding-left:10px;margin:0 0 14px;font-size:20px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}}
.team-podium{{display:flex;align-items:flex-end;justify-content:center;gap:8px;min-height:155px}}
.team-podium-place{{flex:1;display:flex;flex-direction:column;align-items:center;gap:5px;min-width:0}}
.team-podium-place .podium-team{{height:36px;display:flex;align-items:flex-end;justify-content:center;text-align:center;font-weight:800;font-size:13px;line-height:1.18;word-break:normal;overflow-wrap:anywhere}}
.team-podium-place .podium-medal{{font-size:22px;line-height:1}}
.team-podium-place .podium-block{{width:100%;border-radius:8px 8px 0 0;display:flex;align-items:center;justify-content:center;color:#1e293b;font-size:22px;font-weight:900;border:2px solid currentColor;border-bottom-width:4px}}
.team-podium-place.p1 .podium-block{{height:70px;color:#d97706}}
.team-podium-place.p2 .podium-block{{height:52px;color:#64748b}}
.team-podium-place.p3 .podium-block{{height:42px;color:#92400e}}
.scorer-podium{{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}}
.scorer-podium-card{{border:1.5px solid #cbd5e1;border-radius:8px;padding:10px 6px;text-align:center;min-height:135px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px}}
.scorer-podium-card.s1{{border-color:#f59e0b}}
.scorer-podium-card.s2{{border-color:#94a3b8}}
.scorer-podium-card.s3{{border-color:#b45309}}
.scorer-podium-card .scorer-medal{{font-size:22px;line-height:1}}
.scorer-podium-card strong{{font-size:14px;line-height:1.18;overflow-wrap:anywhere}}
.scorer-podium-card span{{font-size:11px;line-height:1.2;color:#64748b;font-weight:700}}
.scorer-podium-card em{{font-style:normal;font-size:18px;font-weight:800;color:#1e293b}}
.general-ranking-block{{page-break-inside:avoid;break-inside:avoid}}
.general-ranking-block h2{{margin-top:16px}}
@media print{{body{{padding:0}}.section{{break-inside:avoid}}.stats-section{{break-inside:auto;page-break-inside:auto}}.stats-table{{page-break-inside:auto}}.final-summary-section{{break-inside:auto;page-break-inside:auto}}.general-ranking-block{{page-break-inside:avoid;break-inside:avoid}}.page-footer{{position:fixed;bottom:0;left:0;right:0}}}}
</style></head><body>{banner_html}
<h1>I Memoriał im. Bolesława Groszkowskiego,<br>Gwiździny, 28 czerwca 2026 r.</h1><div class="meta">Wygenerowano: {esc(now)}</div>
<div class="section">{logos_html}<h2>Lista drużyn</h2>{f'<ul class="teams">{team_items}</ul>' if team_items else '<p class="empty">Brak danych.</p>'}</div>
<div class="section pb"><h2>Harmonogram</h2><h3>Grupa A</h3>{table(['Godzina', 'Mecz', 'Drużyna 1', 'Drużyna 2'], body(group_a_schedule), 'Brak meczów w harmonogramie')}</div>
<div class="section pb"><h2>Harmonogram</h2><h3>Grupa B</h3>{table(['Godzina', 'Mecz', 'Drużyna 1', 'Drużyna 2'], body(group_b_schedule), 'Brak meczów w harmonogramie')}</div>
<div class="section pb"><h2>Harmonogram</h2><h3>Faza pucharowa</h3>{table(['Godzina', 'Mecz', 'Drużyna 1', 'Drużyna 2'], body(ko_schedule), 'Brak meczów w harmonogramie')}</div>
<div class="section pb"><h2>Wyniki Grupy A</h2>{table(['Godzina', 'Mecz', 'Drużyna 1', 'Wynik', 'Razem', 'Drużyna 2'], body(group_a))}</div>
<div class="section pb"><h2>Tabela Grupy A</h2>{table(['LP', 'Drużyna', 'Mecze', 'Punkty', 'Bilans', 'Gole+'], body(table_a))}</div>
<div class="section pb"><h2>Wyniki Grupy B</h2>{table(['Godzina', 'Mecz', 'Drużyna 1', 'Wynik', 'Razem', 'Drużyna 2'], body(group_b))}</div>
<div class="section pb"><h2>Tabela Grupy B</h2>{table(['LP', 'Drużyna', 'Mecze', 'Punkty', 'Bilans', 'Gole+'], body(table_b))}</div>
<div class="section pb"><h2>Faza Pucharowa</h2>{table(['Godzina', 'Mecz', 'Drużyna 1', 'Wynik', 'Razem', 'Drużyna 2', 'Karne', 'Wygrany'], body(ko))}</div>
<div class="section pb final-summary-section"><div class="final-podium-grid"><div class="report-podium-panel"><div class="report-mini-title">🏆 Podium</div><div class="team-podium">{podium_items}</div></div><div class="report-podium-panel"><div class="report-mini-title">👑 Król Strzelców</div><div class="scorer-podium">{scorer_podium_items}</div></div></div><div class="general-ranking-block"><h2>Klasyfikacja Generalna</h2>{table(['Miejsce', 'Drużyna'], body(general))}</div></div>
<div class="section pb"><h2>Klasyfikacja Strzelców</h2>{table(['LP', 'Zawodnik', 'Drużyna', 'Gole grupa', 'Gole razem'], body(scorers_rows[:10]))}</div>
<div class="section pb"><h2>Statystyki drużynowe</h2>{table(['Drużyna', 'Gole strzelone', 'Mecze rozegrane', 'Śr. goli/mecz'], body(team_goals_rows), 'Brak danych o golach drużyn')}</div>
<div class="section pb stats-section"><h2>Statystyki ogólne</h2>{table(['Statystyka', 'Wartość'], body(stats_rows), 'Brak statystyk', 'stats-table')}</div>
<div class="page-footer"><span class="pf-left">I Memoriał im. Bolesława Groszkowskiego • Gwiździny, 28.06.2026</span><span class="pf-right">© 2026 Jan Gawiński · z4quuu</span></div>
<footer><div class="footer-qr">{qr_svg}</div><div>I Memoriał im. Bolesława Groszkowskiego • KS Wicher Gwiździny</div><div>memorial.z4quuu.com</div></footer></body></html>'''

with open(out_html, 'w', encoding='utf-8') as fh:
    fh.write(html_out)

print(f"HTML zapisany: {out_html}")
print(f"Drużyny: {len(teams)} | Zawodnicy: {total_tournament_players} | Mecze A: {len(group_a)} | Mecze B: {len(group_b)} | KO: {len(ko)} | Strzelcy z golami: {len(scorers_rows)} | Logotypy: {logos_loaded}/4")
PYEOF

green "HTML wygenerowany: $OUT_HTML"

if [ "$DO_PDF" -eq 1 ]; then
  header "Generowanie PDF"
  if command -v wkhtmltopdf >/dev/null 2>&1; then
    mkdir -p "$(dirname "$OUT_PDF")"
    wkhtmltopdf --quiet --print-media-type --page-size A4 --margin-top 12 --margin-bottom 22 --margin-left 12 --margin-right 12 "$OUT_HTML" "$OUT_PDF"
    green "PDF wygenerowany: $OUT_PDF"
  else
    yellow "wkhtmltopdf nie jest zainstalowany — pomijam PDF"
  fi
fi

if [ "$DO_DEPLOY" -eq 1 ]; then
  header "Publikowanie HTML"
  mkdir -p "$(dirname "$DEPLOY_HTML")"
  cp "$OUT_HTML" "$DEPLOY_HTML"
  green "HTML opublikowany: $DEPLOY_HTML"

  mkdir -p "$(dirname "$ARCHIVE_HTML")"
  if [ -f "$ARCHIVE_HTML" ]; then
    yellow "Archiwalny raport istnieje — nie nadpisuję: $ARCHIVE_HTML"
  else
    cp "$OUT_HTML" "$ARCHIVE_HTML"
    green "Archiwalny raport zapisany: $ARCHIVE_HTML"
  fi
fi

echo ""
echo "════════════════════════════════════════"
echo "✅ Raport gotowy"
echo "   HTML: $OUT_HTML"
[ "$DO_PDF" -eq 1 ] && [ -f "$OUT_PDF" ] && echo "   PDF:  $OUT_PDF"
[ "$DO_DEPLOY" -eq 1 ] && echo "   Deploy HTML: $DEPLOY_HTML"
[ "$DO_DEPLOY" -eq 1 ] && echo "   Archiwum: $ARCHIVE_HTML"
if [ "$DO_DEPLOY" -eq 1 ]; then
  echo "   Podgląd: https://memorial.z4quuu.com/assets/raport-memorial-2026.html"
  echo "   Archiwum: https://memorial.z4quuu.com/assets/editions/2026/raport-i-memorial-2026-final.html"
else
  echo "   Podgląd: python3 -m http.server 8888 --directory /tmp"
  echo "   Otwórz:  http://YOUR_SERVER_IP:8888/raport-memorial-2026.html"
fi
echo "════════════════════════════════════════"
