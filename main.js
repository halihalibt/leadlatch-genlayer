import {
  $,
  esc,
  read,
  cache,
  short,
  report,
  send,
  start,
  wallet,
} from './chain.js'
import './style.css'
import {
  createIcons,
  Plus,
  Check,
  ArrowUpRight,
  ShieldCheck,
  Gavel,
  Clock3,
  ArrowRight,
} from 'lucide'
const icons = () =>
  createIcons({
    icons: {
      Plus,
      Check,
      ArrowUpRight,
      ShieldCheck,
      Gavel,
      Clock3,
      ArrowRight,
    },
  })
let current = Number(new URLSearchParams(location.search).get('id')) || 1
let generation = 0,
  total = Math.max(...cache.keys()),
  record = cache.get(current)
const mark = (id) => String(id).padStart(2, '0')
const open = (selector) => () => $(selector).showModal()
$('#guide').onclick = open('#help')
$('#new').onclick = open('#editor')
$('#lookup').onsubmit = (e) => {
  e.preventDefault()
  go(Number($('#id').value))
}
$('#refresh').onclick = () => refresh().catch(report)
function go(id) {
  if (!Number.isSafeInteger(id) || id < 1)
    return report(Error('Enter a positive record number.'))
  current = id
  record = cache.get(id)
  reset()
  history.replaceState(null, '', '?id=' + id)
  if (record) render()
  else $('#board').textContent = 'Loading…'
  refresh().catch(report)
}
async function refresh(focus, actor) {
  const token = ++generation
  $('#fresh').textContent = 'Reading finalized state…'
  try {
    const n = Number(await read('size'))
    if (token !== generation) return
    total = n
    let id = focus === 'new' ? n : focus || current
    if (id < 1 || id > total)
      throw Error('Record unavailable. Open a number from 1 to ' + total)
    let next = JSON.parse(await read('inspect', id))
    if (focus === 'new') {
      while (next.author !== actor && id > Math.max(1, n - 12)) {
        next = JSON.parse(await read('inspect', --id))
      }
      if (next.author !== actor)
        throw Error('Look up your signed record by number.')
    }
    if (token !== generation) return
    if (id !== current || focus) reset()
    current = id
    record = next
    cache.set(id, record)
    history.replaceState(null, '', '?id=' + id)

    $('#fresh').textContent = 'Finalized · ' + total + ' records'
    render()
  } catch (e) {
    if (token !== generation) return
    $('#fresh').textContent = record
      ? 'Saved chain snapshot'
      : 'No record loaded'
    if (!record) {
      $('#board').textContent =
        'Unable to load this number. Try record 1 or refresh.'
      report(e)
    }
    if (focus) throw e
  }
}
function pager() {
  $('#id').value = current
  $('#total').textContent = '/ ' + mark(total)
  $('#prev').disabled = current <= 1
  $('#next').disabled = current >= total
  $('#prev').onclick = () => go(current - 1)
  $('#next').onclick = () => go(current + 1)
}

// Convenience labels for the two featured games. Only NHL player IDs are authoritative.
const directory = {
  8477933: 'Sam Reinhart',
  8477998: 'Warren Foegele',
  8475765: 'Vladimir Tarasenko',
  8477935: 'Sam Bennett',
  8477493: 'Aleksander Barkov',
  8481598: 'Philip Broberg',
  8480802: 'Ryan McLeod',
  8477409: 'Carter Verhaeghe',
  8477406: 'Mattias Janmark',
}
const label = (id) => directory[id] || 'Player ' + id
const names = { FLA: 'Florida', EDM: 'Edmonton' }
const icon = (n) => '<i data-lucide="' + n + '"></i>'
const ruleName = (r) => (r === 'held' ? 'Lasting lead' : 'Winning margin')
const rink = `<svg class="rink" viewBox="0 0 800 340" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">
<rect x="5" y="5" width="790" height="330" rx="113"/>
<path d="M400 5v330M250 5v330M550 5v330M68 17v306M732 17v306"/>
<circle cx="400" cy="170" r="66"/><circle cx="400" cy="170" r="6" fill="currentColor"/>
${[153, 647].map((x) => [90, 250].map((y) => '<circle cx="' + x + '" cy="' + y + '" r="47"/><circle cx="' + x + '" cy="' + y + '" r="4"/>').join('')).join('')}</svg>`
let selected = -1
function reset() {
  selected = -1
}
function shield(t, side) {
  return `<div class="team"><div class="badge side${side}"><span>${esc(t)}</span></div><b>${esc(names[t] || t)}</b><small>${side ? 'HOME' : 'AWAY'}</small></div>`
}
function matchup(p) {
  if (!p)
    return `<div class="empty">${rink}<div class="tag">Waiting for a second claim</div><h2>${label(record.claims[0])}</h2><p>Player #${record.claims[0]} · ${ruleName(record.rule)}</p></div>`
  return `<section class="score">${rink}
 <div class="row"><span>GAME ${record.game}</span><span>${esc(p.date)}</span></div>
 <div class="match">${shield(p.teams[0], 0)}
 <div class="final"><div class="tag">FINAL</div><div class="digits">${p.score[0]}<em>:</em>${p.score[1]}</div><div class="tag">AWAY &nbsp; / &nbsp; HOME</div></div>
 ${shield(p.teams[1], 1)}</div></section>`
}
function timeline(p) {
  if (!p)
    return '<p class="pending">The contract will fetch both records when a different wallet challenges the opening claim.</p>'
  const index = p[record.rule]
  const active = selected < 0 ? (index ?? 0) : selected
  const g = p.goals[active] || p.goals[0]
  return `<section class="timeline">
 <div class="row"><h2>Scoring sequence</h2><small>${p.goals.length} GOALS</small></div>
 <div class="ticks">${p.goals.map((goal, i) => `<button data-shot="${i}" aria-pressed="${active === i}" title="${label(goal[3])}" class="shot ${i === index ? 'decisive' : ''}"><small>P${goal[0]}</small><span class="dot side${goal[2]}"></span><b>${goal[4]}–${goal[5]}</b></button>`).join('')}</div>
 <div class="event">${icon('clock-3')}<small>P${g[0]} · ${g[1]}</small><b>${label(g[3])}</b><small>#${g[3]}</small>${index === active ? '<span class="chip">' + ruleName(record.rule) + '</span>' : ''}</div>
 </section>`
}
function decision(p) {
  const r = record,
    rev = r.history.length
  const action =
    r.state === 'OPEN'
      ? `<form id="challenge"><label>Counterclaim · player ID<input name="id" pattern="[1-9][0-9]{6}" required inputmode="numeric" list="players" placeholder="7-digit player ID"></label><button class="primary">Dispute &amp; check ${icon('arrow-right')}</button></form>`
      : ['HOLD', 'RULED'].includes(r.state)
        ? '<button class="primary" id="seal">Recheck &amp; ratify ' +
          icon('shield-check') +
          '</button>'
        : ''
  const note = !p
    ? 'The first independent challenger locks the second claim.'
    : p.status === 'CONFLICT'
      ? 'The official records disagree. Ratification is blocked until the data reconciles.'
      : r.rule === 'held'
        ? 'The winner broke the last tie here and never gave up the lead.'
        : 'The scorer took the winner one goal beyond the opponent’s final total.'
  const heading = r.scorer
    ? label(r.scorer)
    : r.state === 'OPEN'
      ? 'Open for dispute'
      : 'Review on hold'
  return `<aside><div class="row"><h2>${icon('gavel')} Ruling</h2><small>REV ${mark(rev)}</small></div>
 <div class="rule"><div class="tag">${ruleName(r.rule)}</div><h3>${heading}</h3><p>${note}</p></div>
 <div class="tag">Signed claims</div>
 ${r.parties.map((a, i) => `<div class="claim"><div class="letter">${i ? 'B' : 'A'}</div><div><strong>${label(r.claims[i])}</strong><small title="${a}">#${r.claims[i]} · ${short(a)}</small></div>${r.winner === a ? icon('check') : ''}</div>`).join('')}
 ${action}
 ${r.state === 'NEITHER' ? '<p>Neither claim names the verified scorer.</p>' : ''}
 ${r.state === 'AWARDED' ? '<div class="won">' + icon('shield-check') + ' Awarded to ' + short(r.winner) + '</div>' : ''}
 </aside>`
}
function render() {
  pager()
  const r = record,
    p = r.history.at(-1)
  $('#caseNo').textContent = 'Case ' + mark(current) + '   /   NHL ' + r.game
  $('#flag').textContent = r.state
  const base = 'https://api-web.nhle.com/v1/gamecenter/' + r.game + '/'
  $('#board').innerHTML =
    `<div class="panel">${matchup(p)}${timeline(p)}</div>${decision(p)}
 <article class="row proof"><div><h2>Official records</h2><p>${p ? (p.status === 'VERIFIED' ? 'The sequence and per-player goal totals agree.' : 'Conflicting official records.') : 'Inspect the records before filing a counterclaim.'}</p></div>
 <div class="row"><a href="${base}landing" target="_blank" rel="noopener">Scoring log ${icon('arrow-up-right')}</a><a href="${base}boxscore" target="_blank" rel="noopener">Box score ${icon('arrow-up-right')}</a></div>
 ${p ? '<details><summary>View revision history</summary><pre>' + esc(JSON.stringify(r.history, null, 2)) + '</pre></details>' : ''}</article>`
  document.querySelectorAll('[data-shot]').forEach(
    (b) =>
      (b.onclick = () => {
        const scroll = $('.ticks').scrollLeft
        selected = Number(b.dataset.shot)
        render()
        $('.ticks').scrollLeft = scroll
        document
          .querySelector('[data-shot="' + selected + '"]')
          .focus({ preventScroll: true })
      }),
  )
  if ($('#seal'))
    $('#seal').onclick = () =>
      send('ratify', [current, r.history.length], current)
  if ($('#challenge'))
    $('#challenge').onsubmit = (e) => {
      e.preventDefault()
      const player = Number(new FormData(e.target).get('id'))
      if (player === r.claims[0] || wallet === r.author)
        return report(
          Error('A different wallet and a different player are required.'),
        )
      send('dispute', [current, player], current)
    }
  icons()
}
$('#players').innerHTML = Object.entries(directory)
  .map(([id, name]) => '<option value="' + id + '">' + name + '</option>')
  .join('')
$('#file').onsubmit = (e) => {
  e.preventDefault()
  if (!wallet) {
    $('#access').showModal()
    return
  }
  const data = new FormData(e.target)
  const game = Number(data.get('game'))
  if (game < 2000020001 || game > 2099030999)
    return report(Error('Choose a supported game.'))
  $('#editor').close()
  send('file', [game, data.get('rule'), Number(data.get('player'))], 'new')
}
if (record) render()
else icons()
start(refresh)
