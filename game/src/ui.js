// ui.js - every screen made of HTML: the lobby, the HUD (clock, happiness, crisis, wallet, actions, news),
// the Emperor's posts and decree cards, NPC dialogs (jobs, parcels, stall, merchant, parade, boatman), the
// rebellion store, uprising offer / commander vote / succession, spectator controls, results, the escape gag.
// Buttons carry data-do="..." and are handled in one place (main.js passes `on(action, data)`).
import {CARDS, ECON, SHOP, GEAR, UPGRADES, MERCHANT, REBEL, DAYS, PHASE, fmtTime} from './rules.js';
import {NPCS, POSTS} from './island.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const show = (id, on) => $(id).classList.toggle('hidden', !on);
let cache = {};
const set = (id, html) => { if (cache[id] !== html) { cache[id] = html; $(id).innerHTML = html; } };
export const ui = {on: null, dialog: null, decreePick: {major: null, mini: null}, cutsceneOpen: false};

export function bindUI(on) {
    ui.on = on;
    document.addEventListener('click', (e) => {
        const b = e.target.closest('[data-do]');
        if (!b || b.disabled) return;
        on(b.dataset.do, {...b.dataset});
    });
    $('create').onclick = () => on('create', {});
    $('join').onclick = () => on('join', {});
    $('leave').onclick = () => on('leave', {});
    $('start').onclick = () => on('lobby', {a: 'start'});
    $('joincode').addEventListener('keydown', (e) => { if (e.key === 'Enter') on('join', {}); });
    $('name').value = localStorage.getItem('ironfront.name') || '';
}
export const lobbyMsg = (t) => { $('lobbyMsg').textContent = t || ''; };
export function statusBar(text, kind) {
    const s = $('status');
    s.textContent = text;
    s.style.color = kind === 'bad' ? '#ffb0a0' : kind === 'good' ? '#b8f0b0' : '#ffe0a0';
    show('status', !!text);
    clearTimeout(statusBar.t);
    if (kind === 'good') statusBar.t = setTimeout(() => show('status', false), 3500);
}
export function toast(text, kind = 'info') {
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = text;
    $('toasts').prepend(d);
    while ($('toasts').children.length > 4) $('toasts').lastChild.remove();
    setTimeout(() => d.remove(), kind === 'big' ? 7000 : 4500);
}

// ---------------- lobby ----------------
export function renderLobby(v, me, mode) {
    show('lobby', true); show('hud', false);
    show('enter', !v); show('room', !!v);
    if (!v) return;
    $('roomcode').textContent = v.code;
    $('lobbyNote').textContent = v.lobbyNote ? v.lobbyNote.text : '';
    const ps = Object.values(v.players).sort((a, b) => a.order - b.order);
    const isHost = v.hostId === me, vote = v.sel.vote, emp = v.sel.emperorId;
    const counts = {};
    if (vote) for (const c of Object.values(vote.ballots)) counts[c] = (counts[c] || 0) + 1;
    set('roster', ps.map((p) => {
        const b = [];
        if (p.id === me) b.push('<span class="badge you">you</span>');
        if (p.id === v.hostId) b.push('<span class="badge host">host</span>');
        if (p.id === emp) b.push('<span class="badge emp">EMPEROR</span>');
        if (p.willing) b.push('<span class="badge" title="Volunteers to be Emperor">wants the throne</span>');
        if (p.ready) b.push('<span class="badge ready">ready</span>');
        if (!p.connected) b.push('<span class="badge">away</span>');
        let ctl = '';
        if (isHost && p.willing && p.connected && !vote && p.id !== emp) ctl = `<button class="small" data-do="lobby" data-a="appoint" data-target="${p.id}">Appoint Emperor</button>`;
        if (vote && vote.candidates.includes(p.id) && !vote.tie) ctl = `<span class="muted">${counts[p.id] || 0} vote${counts[p.id] === 1 ? '' : 's'}</span> <button class="small" data-do="lobby" data-a="vote" data-target="${p.id}">${vote.ballots[me] === p.id ? '✔ Voted' : 'Vote'}</button>`;
        if (vote && vote.tie && vote.tie.includes(p.id)) ctl = isHost ? `<button class="small gold" data-do="lobby" data-a="breakTie" data-target="${p.id}">Choose (tie)</button>` : '<span class="muted">tied</span>';
        return `<tr><td><span style="color:#${(p.color || 0xffffff).toString(16).padStart(6, '0')}">●</span> ${esc(p.name)} ${b.join(' ')}</td><td style="text-align:right">${ctl}</td></tr>`;
    }).join(''));
    const mine = v.players[me] || {};
    set('myctl', `<label><input type="checkbox" data-do="willing" ${mine.willing ? 'checked' : ''}> I would like to be the Emperor</label>
        <button data-do="lobby" data-a="ready" data-on="${mine.ready ? '' : '1'}" class="${mine.ready ? '' : 'gold'}">${mine.ready ? 'Not ready' : 'I\'m ready'}</button>`);
    set('hostctl', isHost ? (vote ? (vote.tie ? '<span class="muted">The vote is tied: choose one of the tied players above.</span>' : `<button data-do="lobby" data-a="closeVote">Close the vote</button> <span class="muted">${Object.keys(vote.ballots).length}/${ps.filter((p) => p.connected).length} voted</span>`)
        : '<button data-do="lobby" data-a="openVote">Open a vote for Emperor</button> <span class="muted">or appoint a volunteer above</span>') : '');
    set('votectl', vote && !vote.tie ? '<span class="muted">Vote for one of the volunteers above. The vote closes when everyone has voted or the host closes it.</span>' : '');
    const live = ps.filter((p) => p.connected), waiting = live.filter((p) => !p.ready);
    let why = '';
    if (!emp) why = 'Choose an Emperor first.';
    else if (emp !== me) why = `Only ${esc(v.players[emp].name)} (the Emperor) can start.`;
    else if (live.length < 2) why = 'You need at least one villager.';
    else if (waiting.length) why = `Waiting for: ${waiting.map((p) => esc(p.name)).join(', ')}`;
    $('start').disabled = !!why;
    $('startwhy').innerHTML = why;
    show('devbox', isHost);
    if (isHost) {
        const opt = (lot) => Object.entries(CARDS).filter(([, c]) => c.lot === lot).map(([k, c]) => `<option value="${k}">${c.name}</option>`).join('');
        const h = v.dev.hand || {};
        set('dev', `<div class="row">Clock speed <select data-dev="speed">${[1, 4, 10, 30].map((s) => `<option ${v.dev.speed === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
            <label><input type="checkbox" data-dev="offer" ${v.dev.offer ? 'checked' : ''}> Force an uprising offer tonight</label></div>
            <div class="row">Forced draw: <select data-dev="m0"><option value="">random</option>${opt('major')}</select><select data-dev="m1"><option value="">random</option>${opt('major')}</select>
            <select data-dev="n0"><option value="">random</option>${opt('mini')}</select><select data-dev="n1"><option value="">random</option>${opt('mini')}</select></div>
            <div class="muted">Current: speed x${v.dev.speed}${h.major ? `, majors ${h.major.join(' / ')}` : ''}${h.mini ? `, minis ${h.mini.join(' / ')}` : ''}. Mode: ${mode}.</div>`);
        for (const sel of $('dev').querySelectorAll('select, input')) sel.onchange = () => {
            const g = (k) => $('dev').querySelector(`[data-dev="${k}"]`).value;
            const hand = {major: [g('m0'), g('m1')].filter(Boolean), mini: [g('n0'), g('n1')].filter(Boolean)};
            ui.on('lobby', {a: 'dev', speed: g('speed'), offer: $('dev').querySelector('[data-dev="offer"]').checked, hand: JSON.stringify(hand.major.length || hand.mini.length ? hand : null)});
        };
    }
}

// ---------------- in-match HUD ----------------
const face = (h) => h >= 60 ? '😊' : h >= 35 ? '😐' : '😠';
export function phaseInfo(M, t) {
    if (M.phase === 'over') return {label: 'The round is over', left: 0};
    if (M.up && (M.phase === 'interlude' || M.phase === 'final')) {
        const st = {offer: 'Uprising offer', prep: 'Rebels arming', vote: 'Rebels choose a commander', battle: 'Battle for the palace'}[M.up.stage];
        return {label: st, left: M.up.deadline - t};
    }
    const dayT = M.dayT + (t - M.t);
    if (M.phase === 'morning') return {label: 'Morning · decrees', left: PHASE.morning - dayT};
    if (M.phase === 'day') return {label: 'Day', left: M.len - PHASE.dusk - dayT};
    return {label: 'Dusk', left: M.len - dayT};
}
export function renderHUD(v, me, L) {
    show('lobby', false); show('hud', true);
    const M = v.match, a = M.actors[me], t = L.t;
    const d = DAYS[M.dayIdx], ph = phaseInfo(M, t);
    const crisis = M.crisis && !M.crisis.resolved ? M.crisis : null;
    let cr = '';
    if (crisis) {
        const mine = (crisis.ledger[me] || 0) > 0 || (a && a.ration);
        const isV = a && a.kind === 'villager';
        cr = `<div id="crisis" class="${mine ? 'safe' : ''}">🌾 Rice for the village: <b>${crisis.delivered}/${crisis.target}</b> · ⏱ ${fmtTime(crisis.deadline - t)}
            ${isV && a.status === 'alive' ? `<br>Your own ration: <b>${mine ? 'SECURED' + ((crisis.ledger[me] || 0) > 0 ? ' (you delivered)' : ' (relief ration)') : 'NOT secured'}</b>` : ''}</div>`;
    }
    const laws = [];
    if (M.laws.travelBan) laws.push('⚖ LAW: leaving town is forbidden');
    if (a && a.violation) laws.push('<b>You are outside the walls!</b>');
    const today = (M.today.cards || []).map((k) => CARDS[k].name).join(' · ');
    set('clock', `<div class="day">Day ${M.day} of 7 · ${esc(d.name)}</div>
        <div><span class="time">${fmtTime(ph.left)}</span> <span class="muted">${ph.label}</span></div>
        <div class="happy">${face(M.happiness)}<div class="bar"><div class="fill" style="width:${M.happiness}%;background:${M.happiness >= 60 ? '#6fcf6f' : M.happiness >= 35 ? '#e0c040' : '#e05030'}"></div></div>${Math.round(M.happiness)}</div>
        ${today ? `<div class="muted">Today: ${esc(today)}</div>` : ''}${cr}<div id="laws">${laws.join('<br>')}</div>`);
    // me
    if (a) {
        const role = roleOf(v, me);
        const job = a.job ? (a.job.type === 'smith' ? `Blacksmith (${['take a workpiece', 'heat it', 'hammer it', 'hand it in'][a.job.step]})` : `Courier${a.job.parcel ? ` → ${NPCS[a.job.parcel.to].name}` : ''}`) : '';
        const inv = Object.values(a.inv).filter(Boolean).map((k) => GEAR[k].name);
        if (a.strap) inv.push('Strap');
        set('me', `<div class="role">${role}</div><div>${esc(a.name)}</div><div class="muted">Match ${esc(M.id)}</div>
            ${a.kind === 'villager' ? `<div class="coins">${a.wallet} ${ECON.currency}</div>` : ''}
            <div class="hpbar"><div style="width:${Math.max(0, a.hp / a.maxHp * 100)}%;background:${a.commander ? '#40ff60' : ''}"></div></div>
            ${job ? `<div class="muted">${esc(job)}</div>` : ''}${a.carry || a.petSack ? '<div>🌾 Carrying rice</div>' : ''}${a.ration ? '<div>🍚 Relief ration</div>' : ''}
            ${inv.length ? `<div class="muted">${esc(inv.join(', '))}</div>` : ''}${a.inv.gun ? `<div class="muted">Ammo ${a.ammo}/${GEAR[a.inv.gun].ammo}${a.reloadT > 0 ? ' · reloading' : ''}</div>` : ''}`);
    }
    // objective line: the question each role needs answered
    const obj = objective(v, me, t);
    set('objective', obj); show('objective', !!obj);
    // actions
    const acts = [];
    if (a && a.status === 'alive' && a.kind === 'villager') {
        if (a.carry || a.petSack) acts.push('<button data-do="act" data-a="drop">Drop sack <kbd>G</kbd></button>');
        if (M.today.tax && !M.today.tax.over && M.today.tax.paid[me] === undefined) acts.push(`<button data-do="act" data-a="payTax">Pay tax (${L.taxRate} coins)</button>`);
        if (a.inv.gun) acts.push(`<button data-do="fire">Fire <kbd>F</kbd></button><button data-do="act" data-a="reload">Reload <kbd>R</kbd></button>`);
        if (a.inv.ability) acts.push(`<button data-do="act" data-a="ability" ${a.abilityCool > 0 ? 'disabled' : ''}>Second wind <kbd>Space</kbd>${a.abilityCool > 0 ? ` ${Math.ceil(a.abilityCool)}s` : ''}</button>`);
        if (a.inv.mount) acts.push(`<button data-do="act" data-a="mount">${a.mounted ? 'Dismount' : 'Mount'} <kbd>H</kbd></button>`);
        if (M.up && M.up.stage === 'prep' && a.rebel) acts.push('<button class="gold" data-do="store">Rebellion store</button>');
    }
    if (a && a.kind === 'emperor' && M.hand && !M.hand.done) acts.push(`<button class="gold" data-do="decrees">Choose decrees (${fmtTime(M.hand.deadline - t)})</button>`);
    if (L.devSkip) acts.push(`<span class="devbar">${L.test ? '<b>TEST</b> ' : ''}speed ${[1, 4, 10, 30].map((k) => `<button class="small ${L.speed === k ? 'gold' : ''}" data-do="speed" data-speed="${k}">x${k}</button>`).join('')}
        <button class="small" data-do="devSkip">skip phase</button><button class="small" data-do="devBoat">summon boatman</button></span>`);
    set('actions', acts.join(''));
    // news
    set('news', M.news.slice().reverse().slice(0, 9).map((n) => `<div class="${n.kind}">${/^Day \d/.test(n.text) || !n.day ? '' : `Day ${n.day} · `}${esc(n.text)}</div>`).join(''));
    set('help', a && a.kind === 'emperor' ? '<kbd>WASD</kbd> walk the palace / drive your guard · click a target, <kbd>F</kbd> strike'
        : '<kbd>WASD</kbd> move · click to pick up / talk / use · <kbd>G</kbd> drop sack · <kbd>F</kbd> fire · <kbd>R</kbd> reload · <kbd>Space</kbd> ability · <kbd>H</kbd> horse');
    // the Emperor's posts
    if (a && a.kind === 'emperor') renderEmperor(v, a); else show('emperor', false);
    // spectators
    if (a && a.status !== 'alive' && a.kind === 'villager') {
        const who = L.spectating && M.actors[L.spectating];
        set('spectate', `${a.status === 'escaped' ? 'You escaped the island.' : 'You are out.'} Watching <b>${who ? esc(who.name) : 'nobody alive'}</b>
            <button class="small" data-do="spec" data-d="-1">◀ <kbd>Q</kbd></button><button class="small" data-do="spec" data-d="1"><kbd>E</kbd> ▶</button>`);
        show('spectate', true);
    } else show('spectate', false);
    $('danger').classList.toggle('on', !!L.danger);
    renderUprising(v, me, t);
    if (ui.dialog) renderDialog(v, me, L);
    if (!$('store').classList.contains('hidden')) renderStore(v, me);
    if (!$('decree').classList.contains('hidden')) renderDecrees(v, t);
}
export function roleOf(v, me) {
    const M = v.match, a = M.actors[me];
    if (!a) return 'Watching';
    if (a.kind === 'emperor') return '👑 EMPEROR';
    if (a.status === 'escaped') return 'ESCAPED · spectator';
    if (a.status === 'dead') return 'ELIMINATED · spectator';
    if (a.commander) return '⚔ REBEL COMMANDER';
    if (a.rebel) return '⚔ REBEL';
    return 'VILLAGER';
}
function objective(v, me, t) {
    const M = v.match, a = M.actors[me];
    if (!a || M.phase === 'over') return '';
    const up = M.up;
    if (a.kind === 'emperor') {
        if (M.hand && !M.hand.done) return `Decision due: choose today's decrees (${fmtTime(M.hand.deadline - t)}) - or the court picks for you.`;
        if (up && up.stage === 'battle') return `REBELS ATTACK THE PALACE: survive ${fmtTime(up.deadline - t)}. Command your guards.`;
        if (up) return `Unrest in the village: ${up.stage === 'offer' ? 'will they rise?' : 'the rebels prepare.'} (${fmtTime(up.deadline - t)})`;
        const c = M.crisis && !M.crisis.resolved ? ` Food crisis resolves at dusk (${fmtTime(M.crisis.deadline - t)}).` : '';
        const w = a.watch && M.guards[a.watch] ? `${a.control ? 'Controlling' : 'Watching'} the ${M.guards[a.watch].name} guard.` : 'On the throne: pick a post to watch.';
        return w + c;
    }
    if (a.status !== 'alive') return '';
    if (up && up.stage === 'battle' && a.rebel) return a.commander ? `You lead: follow the gold arrows to the Emperor (${fmtTime(up.deadline - t)}). Rebels who die are out${up.kind === 'early' ? '; survivors return home if we lose' : ''}.`
        : `Follow your commander (green) to the palace and defeat the Emperor (${fmtTime(up.deadline - t)}).`;
    const c = M.crisis && !M.crisis.resolved ? M.crisis : null;
    if (c) {
        const mine = (c.ledger[me] || 0) > 0 || a.ration;
        return mine ? `You are safe from this crisis. The village still needs ${Math.max(0, c.target - c.delivered)} sack${c.target - c.delivered === 1 ? '' : 's'} - help, work, or wait.`
            : `FOOD CRISIS: bring rice from the Mill (west) to the granary before dusk, or trust the village to reach ${c.target}.`;
    }
    if (M.day === 1 && !a.job) return 'Work Day: find a job in the square - the Smith by the forge or the Dispatcher by the main gate.';
    if (a.carry) return 'Carry the rice to the granary in the village (south-east corner, through its entrance).';
    if (a.job && a.job.type === 'courier' && a.job.parcel) return `Deliver the parcel to ${NPCS[a.job.parcel.to].name}.`;
    return '';
}
function renderEmperor(v, a) {
    const M = v.match;
    const rows = Object.values(M.guards).filter((g) => g.kind === 'post' || g.kind === 'defender').filter((g, i, arr) => g.kind === 'post' || arr.indexOf(g) < 99);
    const posts = rows.filter((g) => g.kind === 'post');
    const defs = rows.filter((g) => g.kind === 'defender');
    const line = (g) => `<div class="post ${a.watch === g.id ? 'sel' : ''}"><span>${esc(g.name)} ${g.hp <= 0 ? '<span class="muted">(fallen)</span>' : ['alert', 'chase', 'search'].includes(g.state) ? '<span class="alertdot">● ' + g.state + '</span>' : ''}</span>
        ${g.hp > 0 && a.watch !== g.id ? `<button class="small" data-do="act" data-a="watch" data-guard="${g.id}">Watch</button>` : ''}</div>`;
    let ctl = '';
    if (a.watch && M.guards[a.watch]) {
        const g = M.guards[a.watch];
        ctl = `<div style="margin:8px 0 4px"><b>${a.control ? 'CONTROLLING' : 'WATCHING'}:</b> ${esc(g.name)}</div>
            ${a.control ? '<button data-do="act" data-a="release">Release to patrol</button>' : '<button class="gold" data-do="act" data-a="control">Take control</button>'}
            <button data-do="act" data-a="throne">Return to throne</button>`;
    } else ctl = '<div style="margin:8px 0 4px"><b>On the throne.</b> <span class="muted">Watch a post to see what its guard sees.</span></div>';
    set('emperor', `<h2>The Emperor's posts</h2>${posts.map(line).join('')}${defs.length ? `<div class="muted" style="margin-top:6px">Palace guards: ${defs.filter((g) => g.hp > 0).length}/${defs.length} standing</div>${defs.slice(0, 6).map(line).join('')}` : ''}${ctl}
        ${M.hand && !M.hand.done ? '<div style="margin-top:8px"><button class="gold" data-do="decrees">⚠ Decrees waiting</button></div>' : ''}`);
    show('emperor', true);
}

// ---------------- decrees ----------------
export function openDecrees(v, t) { ui.decreePick = {major: null, mini: null}; show('decree', true); renderDecrees(v, t); }
export function renderDecrees(v, t) {
    const M = v.match, h = M.hand;
    if (!h || h.done || !h.major) { show('decree', false); return; }
    const card = (k, lot) => {
        const c = CARDS[k];
        const happy = c.happy ? ` · happiness ${c.happy > 0 ? '+' : ''}${c.happy}` : '';
        const timing = {morning: 'starts now', dusk: 'acts at dusk', law: 'lasting law'}[c.timing];
        return `<div class="card ${ui.decreePick[lot] === k ? 'on' : ''}" data-do="pick" data-lot="${lot}" data-k="${k}"><div class="tone ${c.tone}">${c.tone}${c.obligation ? ' obligation' : ''} · ${timing}${happy}</div><h3>${c.name}</h3><p>${esc(c.text)}</p></div>`;
    };
    const p = ui.decreePick;
    set('decree', `<h2>Today's decrees · ${fmtTime(h.deadline - t)}</h2><div class="muted">Choose one MAJOR and one MINOR decree. If the morning runs out, the court chooses for you.</div>
        <div class="muted" style="margin-top:8px">MAJOR</div><div class="cards">${h.major.map((k) => card(k, 'major')).join('')}</div>
        <div class="muted">MINOR</div><div class="cards">${h.mini.map((k) => card(k, 'mini')).join('')}</div>
        ${p.major && p.mini ? `<div>You will decree: <b>${CARDS[p.major].name}</b> and <b>${CARDS[p.mini].name}</b>.</div>` : ''}
        <div class="row"><button class="gold" data-do="decree" ${p.major && p.mini ? '' : 'disabled'}>Confirm both decrees</button><button data-do="close" data-id="decree">Later</button></div>`);
}

// ---------------- NPC dialogs ----------------
export function openDialog(role, key) { ui.dialog = {role, key}; show('dialog', true); }
export function closeDialog() { ui.dialog = null; show('dialog', false); }
function renderDialog(v, me, L) {
    const M = v.match, a = M.actors[me], d = ui.dialog;
    if (!a || a.status !== 'alive') return closeDialog();
    if (L.outOfReach) { closeDialog(); return; }
    const money = `<div class="muted">You have <b style="color:#ffe08a">${a.wallet} ${ECON.currency}</b>.</div>`;
    let h = '';
    const close = '<button data-do="close" data-id="dialog">Close</button>';
    if (d.role === 'smith') {
        h = `<h2>Master Smith Tuấn</h2><p>"Village tools, made by hand. Take a workpiece from the rack, heat it in the fire, strike it three times on the anvil, and bring me the finished tool."</p>
            <p>Typical pay: <b>${ECON.smithPay} coins</b> per tool (about 20 seconds of work). The forge is right here, inside the walls.</p>
            ${a.job && a.job.type === 'smith' ? '<p class="owned">This is your job. Next: ' + ['take a workpiece from the rack', 'heat it in the forge fire', 'hammer it on the anvil', 'hand the tool to me (click me)'][a.job.step] + '.</p>' : '<button class="gold" data-do="act" data-a="takeJob" data-job="smith">Become a Blacksmith</button>'} ${close}`;
    } else if (d.role === 'dispatcher') {
        const routes = Object.entries(ECON.courier).map(([k, r]) => `<div class="item"><span class="price">${r.pay} coins</span><b>${esc(r.label)}</b><br>
            ${a.job && a.job.type === 'courier' ? `<button class="small" data-do="act" data-a="takeParcel" data-route="${k}" ${a.job.parcel ? 'disabled' : ''}>Take this parcel</button>` : ''}</div>`).join('');
        h = `<h2>Dispatcher Lan</h2><p>"Parcels for anyone who can walk. Longer roads pay better - but the roads are watched."</p>
            ${a.job && a.job.type === 'courier' ? (a.job.parcel ? `<p class="owned">You carry a parcel for ${esc(NPCS[a.job.parcel.to].name)} (${a.job.parcel.pay} coins on delivery).</p>` : '<p>Choose a parcel:</p>') : `<button class="gold" data-do="act" data-a="takeJob" data-job="courier">Become a Courier</button><p class="muted">Couriers follow the same gates, laws and guards as everyone.</p>`}
            <div class="items">${routes}</div><div class="row">${close}</div>`;
    } else if (d.role === 'stall') {
        const items = Object.entries(SHOP).map(([k, it]) => {
            let why = '';
            if (!L.stallOpen) why = 'Closed';
            else if (M.stock[k] <= 0) why = `Sold out${M.stockWhy && M.stockWhy[k] ? ` (${M.stockWhy[k]})` : ''}`;
            else if (k === 'meal' && a.hp >= a.maxHp) why = 'Your health is full';
            else if (k === 'strap' && a.strap) why = 'You own one';
            else if (a.wallet < it.price) why = 'Not enough coins';
            return `<div class="item"><span class="price">${it.price} coins</span><b>${it.name}</b><br><span class="muted">${it.text} · ${M.stock[k]} left${M.stockWhy && M.stockWhy[k] ? ` · ${esc(M.stockWhy[k])}` : ''}</span><br>
                <button class="small" data-do="act" data-a="buy" data-item="${k}" data-from="stall" ${why ? 'disabled' : ''}>Buy</button> <span class="muted">${why}</span></div>`;
        }).join('');
        h = `<h2>Village stall · ${L.stallOpen ? 'OPEN' : 'CLOSED'}</h2>${money}<div class="items">${items}</div><div class="row">${close}</div>`;
    } else if (d.role === 'merchant') {
        const items = Object.entries(MERCHANT.items).map(([k, price]) => {
            const g = GEAR[k], own = a.inv[g.slot] === k;
            const why = own ? 'Owned' : g.slot === 'pet' && a.inv.pet ? 'You already have a pet' : a.wallet < price ? 'Not enough coins' : '';
            return `<div class="item"><span class="price">${price} coins${price < g.price ? ` <s class="muted">${g.price}</s>` : ''}</span><b>${g.name}</b>${g.merchantOnly ? ' <span class="badge">merchant only</span>' : ''}<br><span class="muted">${g.text}</span><br>
                <button class="small" data-do="act" data-a="buy" data-item="${k}" data-from="merchant" ${why ? 'disabled' : ''}>Buy</button> <span class="muted">${why}</span></div>`;
        }).join('');
        h = `<h2>Traveling merchant · leaves at dusk</h2>${money}<div class="items">${items}</div><div class="row">${close}</div>`;
    } else if (d.role === 'parade') {
        h = `<h2>Parade master</h2><p>"Carry a lantern from the cart to the village shrine: ${ECON.paradePay} coins each, until sundown. Your regular job waits for you."</p>
            ${a.errand ? '<p class="owned">You have an errand: ' + (a.errand.step ? 'bring the lantern to the shrine.' : 'take a lantern from the cart.') + '</p>' : '<button class="gold" data-do="act" data-a="errand">Take an errand</button>'} ${close}`;
    } else if (d.role === 'boatman') {
        h = `<h2>The boatman</h2><p>"No questions. One seat off this island: <b>${ECON.boat.price} coins</b>. ${M.boatSeats} seat${M.boatSeats === 1 ? '' : 's'} left."</p>
            <p class="muted">Escaping takes you out of the round for good - but you live.</p>${money}
            <button class="gold" data-do="act" data-a="boat" ${a.wallet < ECON.boat.price || M.boatSeats <= 0 ? 'disabled' : ''}>Pay ${ECON.boat.price} and leave</button> ${close}`;
    }
    set('dialog', h);
}

// ---------------- the rebellion store ----------------
export function openStore() { show('store', true); }
function renderStore(v, me) {
    const M = v.match, a = M.actors[me];
    if (!M.up || M.up.stage !== 'prep' || !a || !a.rebel) { show('store', false); return; }
    const t = Object.entries(GEAR).filter(([, g]) => !g.merchantOnly).map(([k, g]) => {
        const own = a.inv[g.slot] === k;
        const why = own ? 'Owned' : g.slot === 'pet' && a.inv.pet ? 'One pet at a time' : a.wallet < g.price ? 'Not enough coins' : '';
        return `<div class="item"><span class="price">${g.price}</span><b>${g.name}</b> <span class="muted">(${g.slot})</span><br><span class="muted">${g.text}</span><br>
            <button class="small" data-do="act" data-a="buy" data-item="${k}" data-from="store" ${why ? 'disabled' : ''}>Buy</button> <span class="owned">${why === 'Owned' ? '✔ owned' : ''}</span><span class="muted">${why && why !== 'Owned' ? why : ''}</span></div>`;
    }).join('');
    const u = Object.entries(UPGRADES).map(([k, g]) => {
        const why = a.upg[k] ? 'Owned' : !a.inv[g.for] ? `Needs a ${g.for}` : a.wallet < g.price ? 'Not enough coins' : '';
        return `<div class="item"><span class="price">${g.price}</span><b>${g.name}</b><br><span class="muted">${g.text}</span><br>
            <button class="small" data-do="act" data-a="upgrade" data-item="${k}" ${why ? 'disabled' : ''}>Upgrade</button> <span class="${why === 'Owned' ? 'owned' : 'muted'}">${why}</span></div>`;
    }).join('');
    const slots = Object.entries(a.inv).map(([s, k]) => `${s}: <b>${k ? GEAR[k].name : '-'}</b>`).join(' · ');
    set('store', `<h2>Rebellion store · ${fmtTime(M.up.deadline - (M.t))}</h2><div>Balance <b style="color:#ffe08a">${a.wallet} coins</b> · boat fare ${ECON.boat.price}</div><div class="muted">${slots}</div>
        <div class="muted" style="margin:6px 0">Every purchase is optional. Click "Done" when you are ready.</div><div class="items">${t}</div><h2 style="margin-top:10px">Upgrades</h2><div class="items">${u}</div>
        <div class="row"><button class="gold" data-do="act" data-a="prepDone">${M.up.done[me] ? '✔ Done - waiting for others' : 'Done shopping'}</button><button data-do="close" data-id="store">Hide</button></div>`);
}

// ---------------- uprisings ----------------
function renderUprising(v, me, t) {
    const M = v.match, up = M.up, a = M.actors[me];
    let h = '';
    if (up && a && a.kind === 'villager') {
        const dl = fmtTime(up.deadline - t);
        if (up.stage === 'offer' && a.status === 'alive') {
            const joined = up.volunteers.includes(me), stayed = up.declined.includes(me);
            h = `<h2>${up.kind === 'final' ? 'The final rebellion' : 'The village stirs'} · ${dl}</h2>
                <p>Palace defences: <b>${up.defenders} guard${up.defenders === 1 ? '' : 's'}</b> at <b>${Math.round(up.readiness * 100)}%</b> readiness (set by the ${up.orig} villager${up.orig === 1 ? '' : 's'} who started and day ${up.day}). The Emperor has ${up.emperorHp} health.</p>
                <p class="muted">${up.kind === 'final' ? 'One volunteer is enough. If nobody rises, the Emperor wins.' : `At least ${REBEL.minEarly} volunteers are needed. Rebels who die are out. If the uprising fails, surviving rebels return home and the round goes on.`} Volunteers so far: ${up.volunteers.length}.</p>
                <div class="row"><button class="gold" data-do="act" data-a="rebel" data-on="1" ${joined ? 'disabled' : ''}>${joined ? '✔ You will rise' : 'Join the uprising'}</button>
                <button data-do="act" data-a="rebel" data-on="" ${stayed ? 'disabled' : ''}>${stayed ? '✔ Staying home' : 'Stay home'}</button></div>`;
        } else if (up.stage === 'vote' && a.rebel && a.status === 'alive') {
            const live = up.rebels.filter((id) => M.actors[id].status === 'alive');
            h = `<h2>Choose your commander · ${dl}</h2><p class="muted">The commander gets +${REBEL.commanderBonus} health and the route to the Emperor. If nobody votes or votes tie, the rebel who joined the room first leads.</p>
                <div class="items">${live.map((id) => { const r = M.actors[id]; const gear = Object.values(r.inv).filter(Boolean).map((k) => GEAR[k].name).join(', ') || 'no gear';
                    return `<div class="item"><b>${esc(r.name)}</b>${id === me ? ' (you)' : ''}<br><span class="muted">${esc(gear)} · ${Math.round(r.hp)} hp</span><br><button class="small" data-do="act" data-a="cvote" data-target="${id}">${up.votes[me] === id ? '✔ Your vote' : 'Vote'}</button></div>`; }).join('')}</div>`;
        } else if (up.succ && up.succ.from === me) {
            const live = up.rebels.filter((id) => M.actors[id].status === 'alive');
            h = `<h2>You fell, commander · ${fmtTime(up.succ.deadline - t)}</h2><p>Choose who leads the rebels now:</p>
                <div class="row">${live.map((id) => `<button class="gold" data-do="act" data-a="successor" data-target="${id}">${esc(M.actors[id].name)}</button>`).join('')}</div>`;
        }
    }
    set('uprising', h);
    show('uprising', !!h);
}

// ---------------- results ----------------
export function renderResults(v, me) {
    const r = v.result;
    show('hud', false);
    for (const id of ['decree', 'dialog', 'store', 'uprising']) show(id, false);
    ui.dialog = null;
    const village = r.faction === 'village';
    const rows = Object.entries(r.players).map(([id, p]) => {
        let out;
        if (id === r.emperorId) out = village ? '👑 Emperor · overthrown' : '👑 Emperor · <b>VICTORY</b>';
        else if (r.escaped.includes(id)) out = '⛵ Escaped the island';
        else if (id === r.survivor) out = '🏅 <b>SURVIVOR</b> - the last villager standing';
        else if (p.status === 'dead') { const e = r.eliminated.find((x) => x.id === id); out = `✝ Eliminated${e ? ` on day ${e.day} (${esc(e.cause)})` : ''}`; }
        else out = village ? '✊ Free villager' : 'Villager';
        if (r.rebels.includes(id)) out += r.commander === id ? ' · ⚔ commander' : ' · ⚔ rebel';
        return `<tr><td>${esc(p.name)}${id === me ? ' (you)' : ''}</td><td>${out}</td><td class="muted">${p.kind === 'villager' ? `${p.wallet} coins · ${p.delivered} rice` : ''}</td></tr>`;
    }).join('');
    const host = v.hostId === me;
    set('results', `<h1>${village ? 'THE VILLAGE IS FREE' : 'THE EMPEROR REIGNS'}</h1><div style="text-align:center">${esc(r.reason)}</div>
        ${r.rebels.length ? `<div style="text-align:center" class="muted">Rebels: ${r.rebels.map((id) => esc(r.players[id]?.name)).join(', ')}</div>` : ''}
        <table>${rows}</table><div class="muted">Match ${esc(r.matchId)} · day ${r.day} · ${fmtTime(r.duration)} of play</div>
        <div class="row">${host ? '<button class="gold" data-do="again">Play again (same room)</button>' : '<span class="muted">The host can start another round in this room.</span>'}<button data-do="leave">Leave the room</button></div>`);
    show('results', !ui.cutsceneOpen);
}

// ---------------- the escape gag ----------------
export function cutscene(done) {
    ui.cutsceneOpen = true;
    show('cutscene', true);
    $('cutscene').innerHTML = '<h2>Away from the island</h2><canvas width="640" height="300"></canvas><div class="row"><button class="gold" data-do="endCut">Continue</button></div>';
    const g = $('cutscene').querySelector('canvas').getContext('2d');
    const t0 = performance.now();
    const draw = () => {
        if (!ui.cutsceneOpen) return;
        const t = (performance.now() - t0) / 1000;
        g.fillStyle = '#f6c27a'; g.fillRect(0, 0, 640, 300);
        g.fillStyle = '#e9a050'; g.beginPath(); g.arc(520, 90, 40, 0, 7); g.fill();
        g.fillStyle = '#2c7f8a'; g.fillRect(0, 180, 640, 120);
        // the tiny island with one palm
        g.fillStyle = '#e0cf98'; g.beginPath(); g.ellipse(470, 190, 70, 16, 0, 0, 7); g.fill();
        g.strokeStyle = '#6a5038'; g.lineWidth = 7; g.beginPath(); g.moveTo(470, 185); g.quadraticCurveTo(480, 130, 462, 95); g.stroke();
        g.fillStyle = '#4a8a3a'; for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(462 + Math.cos(k) * 22, 95 + Math.sin(k) * 6, 28, 7, k, 0, 7); g.fill(); }
        // the boat rows in, the passenger hops out, a coconut drops
        const bx = Math.min(400, 40 + t * 90);
        g.fillStyle = '#5a3a1a'; g.beginPath(); g.moveTo(bx - 40, 185); g.lineTo(bx + 40, 185); g.lineTo(bx + 28, 200); g.lineTo(bx - 28, 200); g.fill();
        const out = t > 4.2;
        const px = out ? 455 : bx, py = out ? 168 : 170;
        g.fillStyle = '#3f7fbf'; g.fillRect(px - 6, py, 12, 16);
        g.fillStyle = '#d9a77a'; g.beginPath(); g.arc(px, py - 5, 6, 0, 7); g.fill();
        g.fillStyle = '#e6d29a'; g.beginPath(); g.moveTo(px - 12, py - 6); g.lineTo(px + 12, py - 6); g.lineTo(px, py - 16); g.fill();
        if (t > 5) { const cy = Math.min(py - 16, 100 + (t - 5) ** 2 * 300); g.fillStyle = '#6a4a2a'; g.beginPath(); g.arc(px + 2, cy, 6, 0, 7); g.fill(); }
        if (t > 5.6) { g.fillStyle = '#1d1206'; g.font = 'bold 20px Segoe UI'; g.fillText('BONK.', px - 30, py - 30); }
        g.fillStyle = '#1d1206'; g.font = '16px Segoe UI';
        g.fillText(t < 4 ? 'The boatman rows you away from the Emperor\'s island...' : t < 6.5 ? 'Freedom! A whole island, all to yourself.' : 'It is very small. But nobody here issues decrees.', 20, 30);
        requestAnimationFrame(draw);
    };
    draw();
    ui.endCut = () => { ui.cutsceneOpen = false; show('cutscene', false); done && done(); };
}
export {show, $};
