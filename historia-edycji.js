(function () {
  'use strict';

  const EDITIONS = [
    {
      year: 2026,
      label: '2026 · I Memoriał',
      url: '/assets/data/editions/2026.json',
    },
  ];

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

  const $ = id => document.getElementById(id);
  let scrollSpyAttached = false;

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function valueOrDash(value) {
    const text = String(value ?? '').trim();
    return text ? text : '—';
  }

  function score(match) {
    return `${valueOrDash(match.goals1)}:${valueOrDash(match.goals2)}`;
  }

  function isPlayed(match) {
    return String(match.goals1 ?? '') !== '' && String(match.goals2 ?? '') !== '';
  }

  function fullDate(date) {
    const d = new Date(`${date}T12:00:00`);
    if (!Number.isFinite(d.getTime())) return date;
    return new Intl.DateTimeFormat('pl-PL', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
  }

  function allMatches(results) {
    return [
      ...(results.groupA || []),
      ...(results.groupB || []),
      ...(results.quarterFinals || []),
      ...(results.semiFinals || []),
      ...(results.thirdPlaceMatch || []),
      ...(results.final || []),
    ];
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

    sections.forEach(([id]) => {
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

  function renderEditionPicker(activeYear) {
    $('history-edition-picker').innerHTML = EDITIONS.map(edition => `
      <button class="history-edition-btn${edition.year === activeYear ? ' active' : ''}"
              type="button"
              onclick="window.loadHistoryEdition(${edition.year})">
        ${esc(edition.label)}
      </button>
    `).join('');

    $('history-section-nav').innerHTML = sections.map(([id, label]) => `
      <button class="history-section-btn" type="button" data-target="history-${id}" onclick="scrollToHistorySection('history-${id}')">
        <span>${esc(label)}</span>
      </button>
    `).join('');
    setActiveHistorySection('history-summary');
  }

  function podiumItem(place, team) {
    const medals = ['🥇', '🥈', '🥉'];
    return `
      <div class="podium-place p${place}">
        <div class="podium-medal">${medals[place - 1]}</div>
        <div class="podium-team">${esc(team || '—')}</div>
        <div class="podium-block">${place}</div>
      </div>`;
  }

  function renderSummary(data) {
    const ranking = data.parsed.results.generalRanking || [];
    const podium = [ranking[1], ranking[0], ranking[2]];
    const final = data.parsed.results.final?.[0];
    const third = data.parsed.results.thirdPlaceMatch?.[0];
    const topScorer = data.summary.topScorer || {};

    return `
      <section class="history-section" id="history-summary">
        ${sectionTitle('🏆', 'Podsumowanie', `${fullDate(data.edition.date)} · ${data.edition.location}`)}
        <div class="history-stat-grid">
          <div class="history-stat"><strong>${esc(data.summary.teamCount)}</strong><span>drużyn</span></div>
          <div class="history-stat"><strong>${esc(data.summary.matchCount)}</strong><span>meczów</span></div>
          <div class="history-stat"><strong>${esc(data.summary.goalCount)}</strong><span>bramki</span></div>
          <div class="history-stat"><strong>${esc(topScorer.goals || '—')}</strong><span>goli króla strzelców</span></div>
        </div>

        <div class="history-summary-grid">
          <div>
            <div class="round-title">Podium</div>
            <div class="podium history-podium">
              ${podium.map((item, index) => podiumItem(index === 0 ? 2 : index === 1 ? 1 : 3, item?.team)).join('')}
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

  function renderRanking(data) {
    const results = data.parsed.results;
    const rows = (results.generalRanking || []).map(item => `
      <tr>
        <td class="rank">${esc(item.place)}</td>
        <td>${esc(item.team)}</td>
      </tr>`).join('');
    const placementMatches = [
      renderPlacementMatch('Finał', results.final?.[0]),
      renderPlacementMatch('Mecz o 3. miejsce', results.thirdPlaceMatch?.[0]),
    ].join('');

    return `
      <section class="history-section" id="history-ranking">
        ${sectionTitle('📋', 'Klasyfikacja generalna')}
        <div class="history-ranking-layout">
          <div class="history-table-wrap history-rank-card">
            <table class="standings final-rank-table">
              <thead><tr><th>LP</th><th>Drużyna</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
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

  function renderKnockout(data) {
    const results = data.parsed.results;
    const rounds = [
      ['1/4 finału', results.quarterFinals || []],
      ['Półfinały', results.semiFinals || []],
      ['Mecz o 3. miejsce', results.thirdPlaceMatch || []],
      ['Finał', results.final || []],
    ];

    return `
      <section class="history-section" id="history-knockout">
        ${sectionTitle('🥊', 'Faza pucharowa')}
        ${rounds.map(([title, matches]) => `
          <div class="ko-round">
            <div class="round-title">${esc(title)}</div>
            <div class="ko-grid history-ko-grid history-ko-grid-${matches.length}">${matches.map(renderKOCard).join('')}</div>
          </div>
        `).join('')}
      </section>`;
  }

  function renderStandingsTable(standings) {
    return `
      <div class="history-table-wrap">
        <table class="standings">
          <thead>
            <tr><th>LP</th><th>Drużyna</th><th>M</th><th>PKT</th><th>Bilans</th><th>G+</th></tr>
          </thead>
          <tbody>
            ${(standings || []).map(row => `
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
      </div>`;
  }

  function renderMatchRows(matches) {
    return `
      <div class="history-match-list">
        ${(matches || []).map(match => `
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
      </div>`;
  }

  function renderGroups(data) {
    const results = data.parsed.results;
    return `
      <section class="history-section" id="history-groups">
        ${sectionTitle('📊', 'Tabele grup')}
        <div class="history-group-grid">
          <div class="history-group">
            <div class="round-title">Grupa A</div>
            ${renderStandingsTable(results.standingsA)}
          </div>
          <div class="history-group">
            <div class="round-title">Grupa B</div>
            ${renderStandingsTable(results.standingsB)}
          </div>
        </div>
      </section>`;
  }

  function renderGroupSchedule(data) {
    const results = data.parsed.results;
    return `
      <section class="history-section" id="history-schedule">
        ${sectionTitle('📅', 'Terminarz grupowy', 'Wyniki meczów fazy grupowej')}
        <div class="history-group-grid history-schedule-grid">
          <div class="history-group history-schedule-card">
            <div class="round-title">Grupa A</div>
            ${renderMatchRows(results.groupA)}
          </div>
          <div class="history-group history-schedule-card">
            <div class="round-title">Grupa B</div>
            ${renderMatchRows(results.groupB)}
          </div>
        </div>
      </section>`;
  }

  function renderScorers(data) {
    const scorers = data.parsed.scorers || [];
    const rows = scorers.slice(0, 10).map(player => `
      <tr>
        <td class="rank">${esc(player.position)}</td>
        <td class="scorer-name-cell"><div class="team">${esc(player.name)}</div></td>
        <td class="scorer-team-cell"><div class="team">${esc(player.team)}</div></td>
        <td>${esc(valueOrDash(player.groupGoals))}</td>
        <td>${esc(valueOrDash(player.quarterFinalGoals))}</td>
        <td>${esc(valueOrDash(player.semiFinalGoals))}</td>
        <td>${esc(valueOrDash(player.finalOrThirdPlaceGoals))}</td>
        <td class="pts-val">${esc(valueOrDash(player.totalGoals))}</td>
      </tr>`).join('');

    return `
      <section class="history-section" id="history-scorers">
        ${sectionTitle('👑', 'Klasyfikacja strzelców', 'Top 10 zawodników turnieju')}
        <div class="history-scorer-card">
          <div class="card-header">👑 Top 10 strzelców</div>
          <div class="scorer-table-wrap expanded">
            <table class="standings scorer-table">
              <thead>
                <tr>
                  <th>LP</th><th>Zawodnik</th><th>Drużyna</th><th>Grupa</th><th>1/4</th><th>1/2</th><th>F/o3</th><th>Razem</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>
      </section>`;
  }

  function renderLineupTable(lineup) {
    if (!lineup) {
      return '<div class="history-empty-lineup">Brak zapisanego składu.</div>';
    }

    return `
      <div class="lineup-table-wrap">
        <table class="lineup-table">
          <thead><tr><th>LP</th><th>Zawodnik</th><th>Gole</th></tr></thead>
          <tbody>
            ${lineup.players.map(player => `
              <tr>
                <td>${esc(player.lp)}</td>
                <td>${esc(player.name || `${player.firstName} ${player.lastName}`)}</td>
                <td>${esc(valueOrDash(player.goals))}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  function renderTeams(data) {
    const teams = data.parsed.teams || [];
    const lineupsByTeam = new Map((data.parsed.lineups || []).map(team => [team.name, team]));
    return `
      <section class="history-section" id="history-teams">
        ${sectionTitle('📋', 'Drużyny', 'Kliknij drużynę, żeby zobaczyć skład meczowy')}
        <div class="history-team-grid">
          ${teams.map(team => {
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
                ${renderLineupTable(lineup)}
              </details>`;
          }).join('')}
        </div>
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

  function renderEdition(data) {
    const content = $('history-content');
    const all = allMatches(data.parsed.results);

    $('history-edition-meta').innerHTML = `
      <strong>${esc(data.edition.name)}</strong>
      <span>${fullDate(data.edition.date)} · ${esc(data.edition.location)}</span>
      <span>${all.length} meczów · ${esc(data.summary.goalCount)} bramki · zwycięzca: ${esc(data.summary.champion)}</span>
    `;

    content.innerHTML = [
      renderSummary(data),
      renderRanking(data),
      renderKnockout(data),
      renderGroups(data),
      renderGroupSchedule(data),
      renderScorers(data),
      renderTeams(data),
      renderReport(),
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
    const edition = EDITIONS.find(item => item.year === Number(year)) || EDITIONS[0];
    renderEditionPicker(edition.year);
    $('history-content').innerHTML = '<div class="loading">⏳ Ładowanie danych edycji...</div>';
    $('history-edition-meta').textContent = 'Ładowanie archiwum...';

    try {
      const res = await fetch(edition.url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      renderEdition(data);
    } catch (err) {
      $('history-content').innerHTML = `
        <div class="history-error">
          Nie udało się wczytać danych edycji. Spróbuj odświeżyć stronę.
          <small>${esc(err.message)}</small>
        </div>`;
      $('history-edition-meta').textContent = 'Błąd ładowania danych';
    }
  }

  window.loadHistoryEdition = loadHistoryEdition;
  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  loadHistoryEdition(2026);
})();
