(function () {
  'use strict';

  // Edycje statyczne (repozytorium) + dynamiczne z /push-api/t/archive (dopisywane przy starcie).
  const EDITIONS = [
    {
      year: 2026,
      label: '2026 · I Memoriał',
      url: '/assets/data/editions/2026.json',
      dynamic: false,
    },
  ];

  const ARCHIVE_LIST_URL = '/push-api/t/archive';
  const REPORT_YEAR = 2026;
  const REPORT_URL = '/assets/raport-memorial-2026.html';

  const sections = [
    ['summary', 'Podsumowanie'],
    ['ranking', 'Klasyfikacja'],
    ['knockout', 'Faza pucharowa'],
    ['groups', 'Tabele grup'],
    ['schedule', 'Terminarz'],
    ['scorers', 'Strzelcy'],
    ['teams', 'Drużyny'],
    ['report', 'Raport'],
  ];

  // Etapy pucharowe v1 (zawsze wszystkie cztery, jak dotąd).
  const V1_KNOCKOUT_STAGES = [
    ['QF', '1/4 finału'],
    ['SF', 'Półfinały'],
    ['THIRD', 'Mecz o 3. miejsce'],
    ['FINAL', 'Finał'],
  ];

  // Kolumny strzelców v1 (zachowane nagłówki).
  const V1_SCORER_COLUMNS = [
    ['GROUP', 'Grupa'],
    ['QF', '1/4'],
    ['SF', '1/2'],
    ['FINAL', 'F/o3'],
  ];

  // Kolumny strzelców v2: pokazywane tylko etapy, w których któryś z wyświetlanych zawodników strzelił.
  const V2_SCORER_STAGES = [
    ['GROUP', 'Grupa'],
    ['R16', '1/8'],
    ['QF', '1/4'],
    ['SF', '1/2'],
    ['THIRD', 'M o 3.'],
    ['FINAL', 'Finał'],
  ];

  const $ = id => document.getElementById(id);
  let scrollSpyAttached = false;
  let currentYear = 2026;
  let loadSeq = 0;

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function hasValue(value) {
    return value !== undefined && value !== null && String(value).trim() !== '';
  }

  function valueOrDash(value) {
    const text = String(value ?? '').trim();
    return text ? text : '—';
  }

  function joinParts(parts) {
    return parts.map(part => String(part ?? '').trim()).filter(Boolean).join(' · ');
  }

  function score(match) {
    return `${valueOrDash(match.goals1)}:${valueOrDash(match.goals2)}`;
  }

  function isPlayed(match) {
    return String(match.goals1 ?? '') !== '' && String(match.goals2 ?? '') !== '';
  }

  function fullDate(date) {
    const text = String(date ?? '');
    const d = new Date(`${text}T12:00:00`);
    if (!Number.isFinite(d.getTime())) return text;
    return new Intl.DateTimeFormat('pl-PL', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
  }

  function groupTitle(name) {
    const text = String(name ?? '');
    return /^grupa/i.test(text) ? text : `Grupa ${text}`;
  }

  function sectionsFor(year) {
    return sections.filter(([id]) => id !== 'report' || Number(year) === REPORT_YEAR);
  }

  // Pusty stan: w v2 komunikat „Brak danych”; w v1 zostaje dotychczasowy markup.
  function orEmpty(ed, isEmpty, html) {
    if (isEmpty && ed.version === 2) {
      return '<div class="history-empty-lineup">Brak danych</div>';
    }
    return html;
  }

  function sectionTitle(icon, title, subtitle = '') {
    return `
      <div class="history-section-head">
        <div class="section-title">${icon} ${esc(title)}</div>
        ${subtitle ? `<div class="history-section-subtitle">${esc(subtitle)}</div>` : ''}
      </div>`;
  }

  function scrollToHistorySection(id) {
    const el = $(id);
    if (!el) return;
    const header = document.querySelector('header');
    const nav = document.getElementById('main-nav');
    const sidebar = document.querySelector('.history-sidebar');
    const mobileSidebarOffset = window.matchMedia('(max-width: 900px)').matches
      ? (sidebar?.offsetHeight || 0)
      : 0;
    const offset = (header?.offsetHeight || 0) + (nav?.offsetHeight || 0) + mobileSidebarOffset + 18;
    const top = el.getBoundingClientRect().top + window.pageYOffset - offset;
    window.scrollTo({ top, behavior: 'smooth' });
    setActiveHistorySection(id);
    if (window.history?.replaceState) window.history.replaceState(null, '', `#${id}`);
  }

  window.scrollToHistorySection = scrollToHistorySection;

  function setActiveHistorySection(id) {
    document.querySelectorAll('.history-section-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.target === id);
    });
  }

  function updateActiveHistorySection() {
    const header = document.querySelector('header');
    const nav = document.getElementById('main-nav');
    const threshold = (header?.offsetHeight || 0) + (nav?.offsetHeight || 0) + 44;
    let active = 'history-summary';

    sectionsFor(currentYear).forEach(([id]) => {
      const section = $(`history-${id}`);
      if (section && section.getBoundingClientRect().top <= threshold) {
        active = `history-${id}`;
      }
    });

    setActiveHistorySection(active);
  }

  function attachScrollSpy() {
    if (scrollSpyAttached) return;
    scrollSpyAttached = true;
    window.addEventListener('scroll', updateActiveHistorySection, { passive: true });
    window.addEventListener('resize', updateActiveHistorySection);
  }

  function renderEditionButtons(activeYear) {
    $('history-edition-picker').innerHTML = EDITIONS.map(edition => `
      <button class="history-edition-btn${edition.year === activeYear ? ' active' : ''}"
              type="button"
              onclick="window.loadHistoryEdition(${edition.year})">
        ${esc(edition.label)}
      </button>
    `).join('');
  }

  function renderEditionPicker(activeYear) {
    renderEditionButtons(activeYear);

    $('history-section-nav').innerHTML = sectionsFor(activeYear).map(([id, label]) => `
      <button class="history-section-btn" type="button" data-target="history-${id}" onclick="scrollToHistorySection('history-${id}')">
        <span>${esc(label)}</span>
      </button>
    `).join('');
    setActiveHistorySection('history-summary');
  }

  // ---------- Normalizacja danych (v1 i v2) do jednego modelu ----------

  function normalizeMatch(match, version) {
    const copy = { ...match };
    if (version === 2) {
      copy.penalties = match.penalties === 'TAK' || (hasValue(match.penalties1) && hasValue(match.penalties2))
        ? 'TAK'
        : '';
    }
    return copy;
  }

  function stageFirstMatch(knockout, stage) {
    const found = knockout.find(item => item.stage === stage);
    return found?.matches[0] || null;
  }

  function normalize(data) {
    const rawVersion = data?.schemaVersion ?? 1;
    const version = Number(rawVersion);
    if (version !== 1 && version !== 2) {
      throw new Error(`Nieobsługiwana wersja danych: ${rawVersion}`);
    }

    const parsed = data?.parsed || {};
    const results = parsed.results || {};
    const summaryIn = data?.summary || {};
    const edition = data?.edition || {};
    const toList = value => (Array.isArray(value) ? value : []);
    const matches = list => toList(list).map(match => normalizeMatch(match, version));

    let groups;
    let knockout;
    let ranking;
    let scorers;
    let lineups;
    let podium;

    if (version === 1) {
      groups = [
        { name: 'Grupa A', matches: matches(results.groupA), standings: toList(results.standingsA) },
        { name: 'Grupa B', matches: matches(results.groupB), standings: toList(results.standingsB) },
      ];
      knockout = [
        { stage: 'QF', label: V1_KNOCKOUT_STAGES[0][1], matches: matches(results.quarterFinals) },
        { stage: 'SF', label: V1_KNOCKOUT_STAGES[1][1], matches: matches(results.semiFinals) },
        { stage: 'THIRD', label: V1_KNOCKOUT_STAGES[2][1], matches: matches(results.thirdPlaceMatch) },
        { stage: 'FINAL', label: V1_KNOCKOUT_STAGES[3][1], matches: matches(results.final) },
      ];
      ranking = toList(results.generalRanking).map(item => ({
        place: item?.place,
        team: item?.team,
        label: '',
      }));
      scorers = toList(parsed.scorers).map(player => ({
        position: player?.position,
        name: player?.name,
        team: player?.team,
        total: player?.totalGoals,
        byStage: {
          GROUP: player?.groupGoals,
          QF: player?.quarterFinalGoals,
          SF: player?.semiFinalGoals,
          FINAL: player?.finalOrThirdPlaceGoals,
        },
      }));
      lineups = toList(parsed.lineups).map(team => ({
        name: team?.name,
        players: toList(team?.players).map(player => ({
          lp: player?.lp,
          name: player?.name || `${player?.firstName} ${player?.lastName}`,
          goals: player?.goals,
        })),
      }));
      podium = [ranking[0]?.team, ranking[1]?.team, ranking[2]?.team];
    } else {
      groups = toList(parsed.groups).map(group => ({
        name: String(group?.name ?? ''),
        matches: matches(group?.matches),
        standings: toList(group?.standings),
      }));
      knockout = toList(parsed.knockout).map(stage => ({
        stage: String(stage?.stage ?? ''),
        label: String(stage?.label ?? stage?.stage ?? ''),
        matches: matches(stage?.matches),
      }));
      ranking = toList(parsed.generalRanking).map(item => ({
        place: item?.place,
        team: item?.team,
        label: item?.label,
      }));
      scorers = toList(parsed.scorers).map(player => ({
        position: player?.position,
        name: player?.name,
        team: player?.team,
        total: player?.total,
        byStage: player?.byStage || {},
      }));
      lineups = toList(parsed.lineups).map(team => ({
        name: team?.name,
        players: toList(team?.players).map((player, index) => ({
          lp: index + 1,
          name: player?.name,
          goals: player?.goals,
        })),
      }));
      podium = [summaryIn.champion, summaryIn.runnerUp, summaryIn.thirdPlace];
    }

    return {
      version,
      edition: {
        year: Number(edition.year),
        name: edition.name,
        date: edition.date,
        location: edition.location,
      },
      summary: {
        teamCount: summaryIn.teamCount,
        matchCount: summaryIn.matchCount,
        goalCount: summaryIn.goalCount,
        champion: summaryIn.champion,
        runnerUp: summaryIn.runnerUp,
        thirdPlace: summaryIn.thirdPlace,
        topScorer: summaryIn.topScorer || null,
      },
      podium,
      ranking,
      groups,
      knockout,
      placements: {
        final: stageFirstMatch(knockout, 'FINAL'),
        third: stageFirstMatch(knockout, 'THIRD'),
      },
      scorers,
      teams: toList(parsed.teams).map(team => ({ position: team?.position, name: team?.name })),
      lineups,
    };
  }

  // ---------- Renderery ----------

  function podiumItem(place, team) {
    const medals = ['🥇', '🥈', '🥉'];
    return `
      <div class="podium-place p${place}">
        <div class="podium-medal">${medals[place - 1]}</div>
        <div class="podium-team">${esc(team || '—')}</div>
        <div class="podium-block">${place}</div>
      </div>`;
  }

  function renderSummary(ed) {
    const topScorer = ed.summary.topScorer || {};
    const podium = [ed.podium[1], ed.podium[0], ed.podium[2]];
    const { final, third } = ed.placements;

    return `
      <section class="history-section" id="history-summary">
        ${sectionTitle('🏆', 'Podsumowanie', joinParts([fullDate(ed.edition.date), ed.edition.location]))}
        <div class="history-stat-grid">
          <div class="history-stat"><strong>${esc(ed.summary.teamCount)}</strong><span>drużyn</span></div>
          <div class="history-stat"><strong>${esc(ed.summary.matchCount)}</strong><span>meczów</span></div>
          <div class="history-stat"><strong>${esc(ed.summary.goalCount)}</strong><span>bramki</span></div>
          <div class="history-stat"><strong>${esc(topScorer.goals || '—')}</strong><span>goli króla strzelców</span></div>
        </div>

        <div class="history-summary-grid">
          <div>
            <div class="round-title">Podium</div>
            <div class="podium history-podium">
              ${podium.map((team, index) => podiumItem(index === 0 ? 2 : index === 1 ? 1 : 3, team)).join('')}
            </div>
          </div>

          <div class="history-highlight-list">
            ${final ? renderHighlightMatch('Finał', final) : ''}
            ${third ? renderHighlightMatch('Mecz o 3. miejsce', third) : ''}
            <div class="history-highlight">
              <span>👑 Król strzelców</span>
              <strong>${esc(topScorer.name || '—')}</strong>
              <small>${esc(topScorer.team || '')}${topScorer.goals ? ` · ${esc(topScorer.goals)} goli` : ''}</small>
            </div>
          </div>
        </div>
      </section>`;
  }

  function renderHighlightMatch(label, match) {
    return `
      <div class="history-highlight">
        <span>${esc(label)}</span>
        <strong>${esc(match.team1)} ${esc(score(match))} ${esc(match.team2)}</strong>
        ${match.winner ? `<small>Wygrywa: ${esc(match.winner)}</small>` : ''}
      </div>`;
  }

  function renderPlacementMatch(label, match) {
    if (!match) return '';
    return `
      <div class="history-placement-match">
        <span>${esc(label)}</span>
        <strong>${esc(match.team1 || 'TBA')} <b>${esc(score(match))}</b> ${esc(match.team2 || 'TBA')}</strong>
        ${match.winner ? `<small>Wygrywa: ${esc(match.winner)}</small>` : ''}
      </div>`;
  }

  function renderRanking(ed) {
    const rows = ed.ranking.map(item => `
      <tr>
        <td class="rank">${esc(item.place)}</td>
        <td>${esc(item.team)}${item.label ? ` <small>${esc(item.label)}</small>` : ''}</td>
      </tr>`).join('');
    const placementMatches = [
      renderPlacementMatch('Finał', ed.placements.final),
      renderPlacementMatch('Mecz o 3. miejsce', ed.placements.third),
    ].join('');

    return `
      <section class="history-section" id="history-ranking">
        ${sectionTitle('📋', 'Klasyfikacja generalna')}
        <div class="history-ranking-layout">
          ${orEmpty(ed, !ed.ranking.length, `
          <div class="history-table-wrap history-rank-card">
            <table class="standings final-rank-table">
              <thead><tr><th>LP</th><th>Drużyna</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`)}
          <div class="history-details-card history-medal-matches">
            <div class="history-card-title">Mecze medalowe</div>
            <div class="history-placement-grid">${placementMatches}</div>
          </div>
        </div>
      </section>`;
  }

  function renderKOCard(match) {
    const finished = isPlayed(match);
    const penalties = match.penalties === 'TAK'
      ? `<div class="ko-penalties">Karne: ${esc(match.penalties1)} – ${esc(match.penalties2)}</div>`
      : '';
    const winner = match.winner ? `<div class="ko-winner">🏆 ${esc(match.winner)}</div>` : '';

    return `
      <div class="ko-card${finished ? ' played' : ''}">
        <div class="ko-card-head">
          <span>${esc(match.label || 'Mecz')}</span>
          <span>${esc(match.time || '')}</span>
        </div>
        <div class="ko-body">
          <div class="ko-matchup">
            <div class="ko-team">${esc(match.team1 || 'TBA')}</div>
            <div class="ko-score">
              <span class="score">${esc(valueOrDash(match.goals1))}</span>
              <span class="sep">:</span>
              <span class="score">${esc(valueOrDash(match.goals2))}</span>
            </div>
            <div class="ko-team right">${esc(match.team2 || 'TBA')}</div>
          </div>
          ${penalties}
          ${winner}
        </div>
      </div>`;
  }

  function renderKnockout(ed) {
    return `
      <section class="history-section" id="history-knockout">
        ${sectionTitle('🥊', 'Faza pucharowa')}
        ${orEmpty(ed, !ed.knockout.length, ed.knockout.map(stage => `
          <div class="ko-round">
            <div class="round-title">${esc(stage.label)}</div>
            ${orEmpty(ed, !stage.matches.length, `<div class="ko-grid history-ko-grid history-ko-grid-${stage.matches.length}">${stage.matches.map(match => renderKOCard(match)).join('')}</div>`)}
          </div>
        `).join(''))}
      </section>`;
  }

  function renderStandingsTable(ed, standings) {
    return orEmpty(ed, !standings.length, `
      <div class="history-table-wrap">
        <table class="standings">
          <thead>
            <tr><th>LP</th><th>Drużyna</th><th>M</th><th>PKT</th><th>Bilans</th><th>G+</th></tr>
          </thead>
          <tbody>
            ${standings.map(row => `
              <tr>
                <td class="rank">${esc(row.position)}</td>
                <td>${esc(row.team)}</td>
                <td>${esc(row.matches)}</td>
                <td class="pts-val">${esc(row.points)}</td>
                <td>${esc(row.balance)}</td>
                <td>${esc(row.goalsFor)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`);
  }

  function renderMatchRows(ed, matches) {
    return orEmpty(ed, !matches.length, `
      <div class="history-match-list">
        ${matches.map(match => `
          <div class="history-match-card${isPlayed(match) ? ' played' : ''}">
            <div class="history-match-meta">
              <span>${esc(match.time || '')}${match.label ? ` · ${esc(match.label)}` : ''}</span>
              <span>${isPlayed(match) ? 'Rozegrany' : 'Planowany'}</span>
            </div>
            <div class="history-match-body">
              <div class="history-match-team">${esc(match.team1 || 'TBA')}</div>
              <div class="history-match-score">
                <span>${esc(valueOrDash(match.goals1))}</span>
                <b>:</b>
                <span>${esc(valueOrDash(match.goals2))}</span>
              </div>
              <div class="history-match-team right">${esc(match.team2 || 'TBA')}</div>
            </div>
            <div class="history-match-points">Punkty: ${esc(valueOrDash(match.points1))} / ${esc(valueOrDash(match.points2))}</div>
          </div>`).join('')}
      </div>`);
  }

  function renderGroups(ed) {
    return `
      <section class="history-section" id="history-groups">
        ${sectionTitle('📊', 'Tabele grup')}
        ${orEmpty(ed, !ed.groups.length, `
        <div class="history-group-grid">
          ${ed.groups.map(group => `
          <div class="history-group">
            <div class="round-title">${esc(groupTitle(group.name))}</div>
            ${renderStandingsTable(ed, group.standings)}
          </div>`).join('')}
        </div>`)}
      </section>`;
  }

  function renderGroupSchedule(ed) {
    return `
      <section class="history-section" id="history-schedule">
        ${sectionTitle('📅', 'Terminarz grupowy', 'Wyniki meczów fazy grupowej')}
        ${orEmpty(ed, !ed.groups.length, `
        <div class="history-group-grid history-schedule-grid">
          ${ed.groups.map(group => `
          <div class="history-group history-schedule-card">
            <div class="round-title">${esc(groupTitle(group.name))}</div>
            ${renderMatchRows(ed, group.matches)}
          </div>`).join('')}
        </div>`)}
      </section>`;
  }

  function hasGoals(value) {
    return hasValue(value) && Number(value) > 0;
  }

  // v1: stałe kolumny jak dotąd. v2: tylko etapy, w których wyświetlani zawodnicy mają bramki.
  function scorerColumns(ed, rows) {
    if (ed.version === 1) return V1_SCORER_COLUMNS;
    return V2_SCORER_STAGES.filter(([key]) => rows.some(row => hasGoals(row.byStage?.[key])));
  }

  function renderScorers(ed) {
    const rows = ed.scorers.slice(0, 10);
    const columns = scorerColumns(ed, rows);
    const tableRows = rows.map(player => `
      <tr>
        <td class="rank">${esc(player.position)}</td>
        <td class="scorer-name-cell"><div class="team">${esc(player.name)}</div></td>
        <td class="scorer-team-cell"><div class="team">${esc(player.team)}</div></td>
        ${columns.map(([key]) => `<td>${esc(valueOrDash(player.byStage?.[key]))}</td>`).join('')}
        <td class="pts-val">${esc(valueOrDash(player.total))}</td>
      </tr>`).join('');

    return `
      <section class="history-section" id="history-scorers">
        ${sectionTitle('👑', 'Klasyfikacja strzelców', 'Top 10 zawodników turnieju')}
        <div class="history-scorer-card">
          <div class="card-header">👑 Top 10 strzelców</div>
          ${orEmpty(ed, !rows.length, `
          <div class="scorer-table-wrap expanded">
            <table class="standings scorer-table">
              <thead>
                <tr>
                  <th>LP</th><th>Zawodnik</th><th>Drużyna</th>${columns.map(([, label]) => `<th>${esc(label)}</th>`).join('')}<th>Razem</th>
                </tr>
              </thead>
              <tbody>${tableRows}</tbody>
            </table>
          </div>`)}
        </div>
      </section>`;
  }

  function renderLineupTable(ed, lineup) {
    if (!lineup) {
      return '<div class="history-empty-lineup">Brak zapisanego składu.</div>';
    }

    return orEmpty(ed, !lineup.players.length, `
      <div class="lineup-table-wrap">
        <table class="lineup-table">
          <thead><tr><th>LP</th><th>Zawodnik</th><th>Gole</th></tr></thead>
          <tbody>
            ${lineup.players.map(player => `
              <tr>
                <td>${esc(player.lp)}</td>
                <td>${esc(player.name)}</td>
                <td>${esc(valueOrDash(player.goals))}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`);
  }

  function renderTeams(ed) {
    const lineupsByTeam = new Map(ed.lineups.map(team => [team.name, team]));
    return `
      <section class="history-section" id="history-teams">
        ${sectionTitle('📋', 'Drużyny', 'Kliknij drużynę, żeby zobaczyć skład meczowy')}
        ${orEmpty(ed, !ed.teams.length, `
        <div class="history-team-grid">
          ${ed.teams.map(team => {
            const pos = Number.parseInt(team.position, 10);
            const reserve = Number.isFinite(pos) && pos > 12;
            const lineup = lineupsByTeam.get(team.name);
            return `
              <details class="history-team-item${reserve ? ' reserve' : ''}">
                <summary>
                  <span>${esc(team.position)}.</span>
                  <strong>${esc(team.name)}</strong>
                  <small>${lineup ? `${lineup.players.length} zawodników · pokaż skład` : 'pokaż skład'}</small>
                </summary>
                ${renderLineupTable(ed, lineup)}
              </details>`;
          }).join('')}
        </div>`)}
      </section>`;
  }

  function renderReport() {
    return `
      <section class="history-section" id="history-report">
        ${sectionTitle('📊', 'Raport turnieju')}
        <div class="history-action-row">
          <a class="history-report-card" href="${REPORT_URL}" target="_blank" rel="noopener">
            <span>📊</span>
            <strong>Pełny raport turnieju</strong>
          </a>
          <a class="history-action-btn secondary" href="/o-memoriale">📖 O Memoriale</a>
        </div>
      </section>`;
  }

  function renderEdition(ed) {
    const content = $('history-content');
    const matchCount = ed.groups.reduce((sum, group) => sum + group.matches.length, 0)
      + ed.knockout.reduce((sum, stage) => sum + stage.matches.length, 0);

    $('history-edition-meta').innerHTML = `
      <strong>${esc(ed.edition.name)}</strong>
      <span>${esc(joinParts([fullDate(ed.edition.date), ed.edition.location]))}</span>
      <span>${matchCount} meczów · ${esc(ed.summary.goalCount)} bramki · zwycięzca: ${esc(ed.summary.champion)}</span>
    `;

    content.innerHTML = [
      renderSummary(ed),
      renderRanking(ed),
      renderKnockout(ed),
      renderGroups(ed),
      renderGroupSchedule(ed),
      renderScorers(ed),
      renderTeams(ed),
      ed.edition.year === REPORT_YEAR ? renderReport() : '',
    ].join('');

    attachScrollSpy();
    setActiveHistorySection('history-summary');
    const targetFromHash = window.location.hash ? $(window.location.hash.slice(1)) : null;
    window.setTimeout(() => {
      if (targetFromHash) {
        scrollToHistorySection(targetFromHash.id);
      } else {
        if (window.history?.replaceState) {
          window.history.replaceState(null, '', window.location.pathname);
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
        setActiveHistorySection('history-summary');
      }
      updateActiveHistorySection();
    }, 0);
  }

  async function loadHistoryEdition(year) {
    const seq = ++loadSeq;
    const edition = EDITIONS.find(item => item.year === Number(year)) || EDITIONS.find(item => !item.dynamic);
    currentYear = edition.year;
    renderEditionPicker(edition.year);
    $('history-content').innerHTML = '<div class="loading">⏳ Ładowanie danych edycji...</div>';
    $('history-edition-meta').textContent = 'Ładowanie archiwum...';

    try {
      const res = await fetch(edition.url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (seq !== loadSeq) return;
      renderEdition(normalize(data));
    } catch (err) {
      if (seq !== loadSeq) return;
      $('history-content').innerHTML = `
        <div class="history-error">
          Nie udało się wczytać danych edycji. Spróbuj odświeżyć stronę.
          <small>${esc(err.message)}</small>
        </div>`;
      $('history-edition-meta').textContent = 'Błąd ładowania danych';
    }
  }

  // Lista edycji z archiwum turnieju; błąd lub brak listy = zostaje tylko edycja statyczna.
  async function loadArchiveEditions() {
    try {
      const res = await fetch(ARCHIVE_LIST_URL, { cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      const list = Array.isArray(body?.editions) ? body.editions : [];
      let added = false;

      list.forEach(item => {
        const year = Number(item?.year);
        if (!Number.isInteger(year) || year <= 0) return;
        if (EDITIONS.some(edition => edition.year === year)) return;
        const name = String(item?.name ?? '').trim();
        EDITIONS.push({
          year,
          label: name ? `${year} · ${name}` : String(year),
          url: `/push-api/t/archive/${year}`,
          dynamic: true,
        });
        added = true;
      });

      if (!added) return;
      EDITIONS.sort((a, b) => a.year - b.year);
      renderEditionButtons(currentYear);
    } catch {
      // Brak archiwum dynamicznego: ignorujemy.
    }
  }

  window.loadHistoryEdition = loadHistoryEdition;
  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  loadHistoryEdition(2026);
  loadArchiveEditions();
})();
