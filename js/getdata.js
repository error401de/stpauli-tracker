let nextMatchdayBl2 = "";
let nextMatchdayDfb = "";
const STPAULI_TEAM_ID = 98;
const API_BASE = 'https://api.openligadb.de/';
const API_TIMEOUT_MS = 10000;

let upcomingMatchdaysCache = null;
let upcomingMatchdaysCachePromise = null;

function getSeason() {
	let currentYear = new Date().getFullYear();
	let currentMonth = new Date().getMonth();
	if (currentMonth < 6) {
		currentYear--;
	}
	return currentYear;
}

const STATUS_MESSAGES = {
	bl2: {
		Next: {
			loading: 'Lade nächstes Ligaspiel…',
			error: 'Nächstes Ligaspiel konnte nicht geladen werden',
			empty: 'Kein bevorstehendes Ligaspiel'
		},
		Last: {
			loading: 'Lade letztes Ligaspiel…',
			error: 'Letztes Ligaspiel konnte nicht geladen werden',
			empty: 'Noch kein Ligaspiel gespielt'
		}
	},
	dfb: {
		Next: {
			loading: 'Lade nächstes Pokalspiel…',
			error: 'Nächstes Pokalspiel konnte nicht geladen werden',
			empty: 'Kein bevorstehendes Pokalspiel'
		},
		Last: {
			loading: 'Lade letztes Pokalspiel…',
			error: 'Letztes Pokalspiel konnte nicht geladen werden',
			empty: 'Noch kein Pokalspiel gespielt'
		}
	}
};

/* ---------- Validation / sanitizing helpers ---------- */

function isObject(v) {
	return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asText(v) {
	if (typeof v === 'string') return v;
	if (typeof v === 'number' && Number.isFinite(v)) return String(v);
	return '';
}

function asInt(v) {
	const n = Number(v);
	return Number.isInteger(n) ? n : null;
}

// Only allow absolute https URLs for images coming from the API.
function safeImageUrl(url) {
	if (typeof url !== 'string' || url === '') return '';
	try {
		const parsed = new URL(url);
		return parsed.protocol === 'https:' ? parsed.href : '';
	} catch (e) {
		return '';
	}
}

function setImage(img, url) {
	if (!img) return;
	const safe = safeImageUrl(url);
	if (safe) {
		img.src = safe;
	} else {
		img.removeAttribute('src');
	}
}

function isValidDate(value) {
	return typeof value === 'string' && !Number.isNaN(new Date(value).getTime());
}

function isValidTeam(team) {
	return isObject(team) && typeof team.shortName === 'string';
}

function isValidMatch(m) {
	return isObject(m) &&
		isValidTeam(m.team1) &&
		isValidTeam(m.team2) &&
		isObject(m.group) &&
		isValidDate(m.matchDateTime);
}

function formatMatchday(data, options) {
	return asText(data.group.groupName) + ' - ' + new Date(data.matchDateTime).toLocaleString('de-DE', options);
}

/* ---------- API ---------- */

async function callApi(path) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
	let response;
	try {
		response = await fetch(API_BASE + path, { signal: controller.signal, credentials: 'omit' });
	} catch (e) {
		clearTimeout(timer);
		return { status: 'error' };
	}

	try {
		if (response.status === 404) return { status: 'empty' };
		if (!response.ok) return { status: 'error' };

		const text = await response.text();
		if (text.trim() === '') return { status: 'empty' };

		const json = JSON.parse(text);
		if (json === null || json === undefined || (Array.isArray(json) && json.length === 0)) {
			return { status: 'empty' };
		}
		return { status: 'ok', data: json };
	} catch (e) {
		return { status: 'error' };
	} finally {
		clearTimeout(timer);
	}
}

/* ---------- Status display ---------- */

function setGameStatus(league, type, status) {
	const messages = STATUS_MESSAGES[league] && STATUS_MESSAGES[league][type];
	const message = (messages && messages[status]) || '';

	const icons = document.getElementById(league + type + 'GameIcons');
	const teams = document.getElementById(league + type + 'GameTeams');
	const matchday = document.getElementById(league + type + 'GameMatchday');

	if (icons) icons.classList.add('game-hidden');
	if (teams) teams.classList.add('game-hidden');

	if (matchday) {
		matchday.textContent = message;
		matchday.classList.remove('game-hidden', 'game-status-error', 'game-status-loading');
		if (status === 'error') matchday.classList.add('game-status-error');
		if (status === 'loading') matchday.classList.add('game-status-loading');
	}

	if (type === 'Last') {
		const points = document.getElementById(league + type + 'GamePoints');
		if (points) points.textContent = '';
	}
}

function clearGameStatus(league, type) {
	const icons = document.getElementById(league + type + 'GameIcons');
	const teams = document.getElementById(league + type + 'GameTeams');
	const matchday = document.getElementById(league + type + 'GameMatchday');

	if (icons) icons.classList.remove('game-hidden');
	if (teams) teams.classList.remove('game-hidden');
	if (matchday) matchday.classList.remove('game-hidden', 'game-status-error', 'game-status-loading');
}

/* ---------- League entry points ---------- */

function triggerLeague(result, league) {
	if (result.status !== 'ok') {
		setGameStatus(league, 'Next', result.status);
		setGameStatus(league, 'Last', result.status);
		return;
	}
	const first = Array.isArray(result.data) ? result.data[0] : null;
	const leagueId = isObject(first) ? asInt(first.leagueId) : null;
	if (leagueId === null) {
		setGameStatus(league, 'Next', 'error');
		setGameStatus(league, 'Last', 'error');
		return;
	}
	callApi('getnextmatchbyleagueteam/' + leagueId + '/' + STPAULI_TEAM_ID).then(res => printNextGame(res, league));
	callApi('getlastmatchbyleagueteam/' + leagueId + '/' + STPAULI_TEAM_ID).then(res => printLastGame(res, league));
}

function triggerDfbPokal(result) {
	triggerLeague(result, 'dfb');
}

function triggerBl2(result) {
	triggerLeague(result, 'bl2');
}

/* ---------- Rendering ---------- */

function renderGameHeader(data, league, type) {
	document.getElementById(league + type + 'GameMatchday').textContent = formatMatchday(data, {
		weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
	});
	document.getElementById(league + type + 'GameTeam1').textContent = data.team1.shortName;
	document.getElementById(league + type + 'GameTeam2').textContent = data.team2.shortName;

	const icon1 = document.getElementById(league + type + 'GameIconTeam1');
	const icon2 = document.getElementById(league + type + 'GameIconTeam2');
	setImage(icon1, data.team1.teamIconUrl);
	setImage(icon2, data.team2.teamIconUrl);
	icon1.setAttribute('class', 'img-icon-big');
	icon2.setAttribute('class', 'img-icon-big');
}

function printNextGame(result, league) {
	if (result.status !== 'ok') return setGameStatus(league, 'Next', result.status);
	const data = result.data;
	if (!isValidMatch(data)) return setGameStatus(league, 'Next', 'error');

	try {
		renderGameHeader(data, league, 'Next');
		clearGameStatus(league, 'Next');
	} catch (e) {
		console.error(e);
		return setGameStatus(league, 'Next', 'error');
	}

	const matchday = asInt(data.group.groupOrderID);
	if (league === 'bl2') {
		nextMatchdayBl2 = matchday === null ? '' : matchday;
	} else {
		nextMatchdayDfb = matchday === null ? '' : matchday;
	}
}

// OpenLigaDB: resultTypeID 1 = Halbzeit, 2 = Endergebnis.
function findResult(results, typeId, fallbackIndex) {
	if (!Array.isArray(results)) return null;
	const isScore = r => isObject(r) && asInt(r.pointsTeam1) !== null && asInt(r.pointsTeam2) !== null;
	const byType = results.find(r => isObject(r) && r.resultTypeID === typeId);
	if (byType) return isScore(byType) ? byType : null;
	const hasTypes = results.some(r => isObject(r) && r.resultTypeID !== undefined);
	const byIndex = hasTypes ? null : results[fallbackIndex];
	return isScore(byIndex) ? byIndex : null;
}

function formatScore(data) {
	if (data.matchIsFinished !== true) return 'Spielstand noch nicht verfügbar';
	const final = findResult(data.matchResults, 2, 1);
	if (!final) return 'Spielstand noch nicht verfügbar';
	let text = final.pointsTeam1 + ' - ' + final.pointsTeam2;
	const half = findResult(data.matchResults, 1, 0);
	if (half) text += ' (' + half.pointsTeam1 + ' - ' + half.pointsTeam2 + ')';
	return text;
}

function printLastGame(result, league) {
	if (result.status !== 'ok') return setGameStatus(league, 'Last', result.status);
	const data = result.data;
	if (!isValidMatch(data)) return setGameStatus(league, 'Last', 'error');

	try {
		renderGameHeader(data, league, 'Last');
		document.getElementById(league + 'LastGamePoints').textContent = formatScore(data);
		clearGameStatus(league, 'Last');
	} catch (e) {
		console.error(e);
		setGameStatus(league, 'Last', 'error');
	}
}

function printTable(result) {
	let table = document.getElementById('leagueTable');

	if (result.status !== 'ok' || !Array.isArray(result.data)) {
		let row = table.insertRow(1);
		let cell = row.insertCell(-1);
		cell.colSpan = 7;
		cell.textContent = result.status === 'empty'
			? 'Tabelle noch nicht verfügbar'
			: 'Tabelle konnte nicht geladen werden';
		return;
	}

	let helper = 1;
	for (const entry of result.data) {
		if (!isObject(entry)) continue;

		let newRow = table.insertRow(helper);
		let newCellPosition = newRow.insertCell(-1);

		if (helper >= 1 && helper <= 2) {
			newCellPosition.setAttribute("class", "table-up");
		} else if (helper === 3) {
			newCellPosition.setAttribute("class", "table-rel-up");
		} else if (helper === 16) {
			newCellPosition.setAttribute("class", "table-rel");
		} else if (helper >= 17) {
			newCellPosition.setAttribute("class", "table-down");
		}

		let newCellLogo = newRow.insertCell(-1);
		let newCellTeam = newRow.insertCell(-1);
		let newCellMatches = newRow.insertCell(-1);
		let newCellSUN = newRow.insertCell(-1);
		let newCellGoalDiff = newRow.insertCell(-1);
		let newCellPoints = newRow.insertCell(-1);

		let textLogo = document.createElement('img');
		setImage(textLogo, entry.teamIconUrl);
		textLogo.setAttribute("class", "img-icon");
		textLogo.alt = '';

		if (entry.teamInfoId === STPAULI_TEAM_ID || entry.shortName === 'St. Pauli') {
			newRow.classList.add('stpauli-highlight');
		}

		newCellPosition.textContent = helper;
		newCellLogo.appendChild(textLogo);
		newCellTeam.textContent = asText(entry.shortName);
		newCellMatches.textContent = asText(entry.matches);
		newCellSUN.textContent = asText(entry.won) + "/" + asText(entry.draw) + "/" + asText(entry.lost);
		newCellGoalDiff.textContent = asText(entry.goalDiff);
		newCellPoints.textContent = asText(entry.points);

		helper++;
	}
}

/* ---------- Upcoming matchdays ---------- */

function isScheduled(matchdayData) {
	const times = matchdayData.map(m => m.matchDateTime);
	return times.some(t => t !== times[0]);
}

function isFuture(dateStr) {
	return isValidDate(dateStr) && new Date(dateStr) >= new Date();
}

function isPauliTeam(team) {
	return isObject(team) && team.teamId === STPAULI_TEAM_ID;
}

async function loadUpcomingMatchdays() {
	if (upcomingMatchdaysCache !== null) return upcomingMatchdaysCache;
	if (upcomingMatchdaysCachePromise !== null) return upcomingMatchdaysCachePromise;

	upcomingMatchdaysCachePromise = (async () => {
		const season = getSeason();
		const startMd = (Number.isInteger(nextMatchdayBl2) && nextMatchdayBl2 >= 1 && nextMatchdayBl2 <= 34)
			? nextMatchdayBl2
			: 1;

		const result = [];
		let hadError = false;
		for (let md = startMd; md <= 34; md++) {
			const res = await callApi('getmatchdata/bl2/' + season + '/' + md);
			if (res.status === 'error') { hadError = true; break; }
			if (res.status !== 'ok' || !Array.isArray(res.data) || res.data.length === 0) break;
			const data = res.data.filter(isValidMatch);

			if (!data.length || !isScheduled(data)) break;

			const futureGames = data.filter(m =>
				(isPauliTeam(m.team1) || isPauliTeam(m.team2)) && isFuture(m.matchDateTime)
			);
			if (futureGames.length) {
				result.push({ matchday: md, games: futureGames });
			}
		}

		// Only cache complete, successful results so a later click can retry.
		if (!hadError && result.length) upcomingMatchdaysCache = result;
		return { matchdays: result, error: hadError };
	})();

	try {
		return await upcomingMatchdaysCachePromise;
	} finally {
		upcomingMatchdaysCachePromise = null;
	}
}

async function getUpcomingMatchdays() {
	const res = await loadUpcomingMatchdays();
	return Array.isArray(res) ? { matchdays: res, error: false } : res;
}

/* ---------- ICS export ---------- */

// RFC 5545, 3.3.11: escape TEXT values and strip line breaks to prevent property injection.
function escapeIcsText(value) {
	return asText(value)
		.replace(/[\r\n]+/g, ' ')
		.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
		.replace(/\\/g, '\\\\')
		.replace(/;/g, '\\;')
		.replace(/,/g, '\\,');
}

function pad2(n) {
	return String(n).padStart(2, '0');
}

// OpenLigaDB matchDateTime is German wall-clock time without offset, e.g. 2025-08-02T13:00:00.
// Returns start/end as YYYYMMDDTHHMMSS (TZID=Europe/Berlin), end = start + 2h.
function icsTimes(dateStr) {
	const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(typeof dateStr === 'string' ? dateStr : '');
	if (!m) return null;
	const start = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
	const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
	const fmt = d => d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) +
		'T' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds());
	return { start: fmt(start), end: fmt(end) };
}

async function triggerIcs(league) {
	if (league !== 'bl2') return;
	try {
		const { matchdays, error } = await getUpcomingMatchdays();
		if (!matchdays.length) {
			alert(error ? 'Spieltage konnten nicht geladen werden.' : 'Keine kommenden Spiele gefunden.');
			return;
		}
		generateIcs(matchdays);
	} catch (e) {
		console.error(e);
		alert('ICS-Export fehlgeschlagen.');
	}
}

function generateIcs(matchdays) {
	let icsTemplateBody = '';
	const allGames = matchdays.flatMap(item => item.games);

	allGames.forEach((g, index) => {
		const times = icsTimes(g.matchDateTime);
		if (!times) return;

		const isLast = index === allGames.length - 1;
		let title = g.team1.shortName + ' - ' + g.team2.shortName;
		if (isLast) title = 'Letzter Termin! ' + title;

		icsTemplateBody += icsTemplateEvent1 + times.start + "\n" + icsTemplateEvent2 + times.end + "\n" + icsTemplateEvent3 + escapeIcsText(title) + "\n" + icsTemplateEvent4 + "\n";
	});

	const blob = new Blob([icsTemplateHeader + icsTemplateBody + icsTemplateFooter + "\n"], { type: "text/calendar;charset=utf-8" });
	downloadBlob(blob, 'bl2.ics');
}

function downloadBlob(blob, filename) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.rel = 'noopener';
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Modal ---------- */

function openNextMatchdaysModal() {
	const modal = document.getElementById('nextMatchdaysModal');
	if (!modal) return;
	modal.classList.remove('hidden');
	loadAndRenderPauliUpcomingMatchdays().catch(console.error);
}

function closeNextMatchdaysModal() {
	const modal = document.getElementById('nextMatchdaysModal');
	if (!modal) return;
	modal.classList.add('hidden');
}

function setModalMessage(container, text) {
	const p = document.createElement('p');
	p.textContent = text;
	container.replaceChildren(p);
}

function renderGameItem(g) {
	const isHome = isPauliTeam(g.team1);
	const oppTeam = (isHome ? g.team2 : g.team1) || {};
	const opp = asText(oppTeam.teamName) || 'Gegner';
	const when = new Date(g.matchDateTime).toLocaleString('de-DE', {
		weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
	});

	const div = document.createElement('div');
	div.className = 'games';

	const logoUrl = safeImageUrl(oppTeam.teamIconUrl);
	if (logoUrl) {
		const img = document.createElement('img');
		img.className = 'team-logo';
		img.src = logoUrl;
		img.alt = opp + ' Logo';
		div.appendChild(img);
	}
	div.appendChild(document.createTextNode(opp + ' (' + (isHome ? 'H' : 'A') + ') – ' + when));
	return div;
}

async function loadAndRenderPauliUpcomingMatchdays() {
	const container = document.getElementById('nextMatchdaysList');
	if (!container) return;
	setModalMessage(container, 'Lade Spieltage…');
	try {
		const { matchdays, error } = await getUpcomingMatchdays();
		if (!matchdays.length) {
			setModalMessage(container, error ? 'Fehler beim Laden.' : 'Keine kommenden St. Pauli-Spieltage gefunden.');
			return;
		}
		const items = matchdays.map(item => {
			const wrapper = document.createElement('div');
			wrapper.className = 'matchday-item';
			const label = document.createElement('span');
			label.className = 'label';
			label.textContent = 'Spieltag ' + item.matchday;
			wrapper.appendChild(label);
			item.games.forEach(g => wrapper.appendChild(renderGameItem(g)));
			return wrapper;
		});
		container.replaceChildren(...items);
	} catch (e) {
		setModalMessage(container, 'Fehler beim Laden.');
		console.error(e);
	}
}

/* ---------- Init ---------- */

function bindEvents() {
	const icsLink = document.getElementById('linkIcsExport');
	if (icsLink) icsLink.addEventListener('click', e => { e.preventDefault(); triggerIcs('bl2'); });

	const mdLink = document.getElementById('linkNextMatchdays');
	if (mdLink) mdLink.addEventListener('click', e => { e.preventDefault(); openNextMatchdaysModal(); });

	document.querySelectorAll('[data-close-modal]').forEach(el =>
		el.addEventListener('click', closeNextMatchdaysModal)
	);
	document.addEventListener('keydown', e => { if (e.key === 'Escape') closeNextMatchdaysModal(); });
}

bindEvents();

setGameStatus('bl2', 'Next', 'loading');
setGameStatus('bl2', 'Last', 'loading');
setGameStatus('dfb', 'Next', 'loading');
setGameStatus('dfb', 'Last', 'loading');

callApi('getbltable/bl2/' + getSeason()).then(printTable);
callApi('getmatchdata/dfb/').then(triggerDfbPokal);
callApi('getmatchdata/bl2').then(triggerBl2);
