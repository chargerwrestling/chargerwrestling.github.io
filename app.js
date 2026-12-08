/*
 * Public volunteer sign-up. Talks to the Apps Script web app (Public.js) with JSON POSTs sent as
 * text/plain, so the browser makes no CORS preflight. Works inside Instagram's in-app browser.
 */
(function () {
  'use strict';

  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  var API = LOCAL ? '/api' : (window.CW_CONFIG && window.CW_CONFIG.api);
  var MAX = 8;

  var events = [];          // from the API
  var shiftsById = {};      // shift_id -> {shift, event, day}
  var selected = [];        // shift_ids in the order picked
  var who = null;           // lookup result
  var email = '';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  var toastTimer = null;
  function toast(msg, isError) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (isError ? ' error' : '');
    el.setAttribute('role', isError ? 'alert' : 'status');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, isError ? 7000 : 4000);
  }

  function call(body) {
    if (!API) return Promise.reject(new Error('This page isn’t set up yet.'));
    return fetch(API, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) {
        if (!r.ok) throw new Error('bad status');
        return r.json();
      }, function () { throw new Error('offline'); })
      .catch(function (err) {
        throw new Error(err.message === 'offline'
          ? 'Couldn’t reach the sign-up server. Check your connection and try again.'
          : 'Something went wrong. Please try again.');
      })
      .then(function (res) {
        if (!res.ok) throw new Error(res.error || 'Something went wrong. Please try again.');
        return res.data;
      });
  }

  // ------------------------------------------------------------ steps

  function show(step) {
    ['pick', 'who', 'done'].forEach(function (s) { $('step-' + s).hidden = s !== step; });
    $('selbar').hidden = step !== 'pick' || !selected.length;
    var titles = { pick: 'Volunteer sign-up', who: 'Almost done', done: 'Thank you!' };
    $('title').textContent = titles[step];
    $('lede').hidden = step !== 'pick';
    window.scrollTo(0, 0);
  }

  document.addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (!go) return;
    if (go.dataset.go === 'who') { renderPicked(); show('who'); focusFirst(); }
    else { renderEvents(); show('pick'); }
  });

  function focusFirst() {
    var f = !$('details-form').hidden ? $('details-form').querySelector('input:not([type=radio]):not([tabindex="-1"])') : $('email');
    if (f && !f.value) setTimeout(function () { f.focus(); }, 50);
  }

  // ------------------------------------------------------------ step 1: shifts

  function load() {
    $('events').innerHTML = '<div class="loading">Loading open shifts…</div>';
    return call({ action: 'shifts' }).then(function (d) {
      if (d.programName) { $('program').textContent = d.programName; document.title = 'Volunteer with ' + d.programName; }
      events = d.events || [];
      shiftsById = {};
      events.forEach(function (ev) {
        ev.days.forEach(function (day) {
          day.shifts.forEach(function (s) { shiftsById[s.shift_id] = { shift: s, event: ev, day: day }; });
        });
      });
      selected = selected.filter(function (id) { return shiftsById[id] && shiftsById[id].shift.left > 0; });
      renderEvents();
      $('selbar').hidden = !selected.length || $('step-pick').hidden;
    }).catch(function (err) {
      $('events').innerHTML = '<div class="card"><div class="empty">' + esc(err.message) +
        '<br><button class="btn quiet" type="button" id="retry">Try again</button></div></div>';
      $('retry').onclick = load;
    });
  }

  function dateSpan(ev) {
    var first = ev.days[0].dateLabel, last = ev.days[ev.days.length - 1].dateLabel;
    return first === last ? first : first + ' – ' + last.replace(/^\w+, /, '');
  }

  function renderEvents() {
    var withOpen = events.filter(function (ev) { return ev.left > 0; });
    if (!events.length || !withOpen.length) {
      $('events').innerHTML = '<div class="card"><div class="empty">Every shift is covered right now. Thank you! Check back later in the season.</div></div>';
      return;
    }
    var firstOpen = withOpen[0].event_id;
    var openNow = {};
    document.querySelectorAll('details.event[open]').forEach(function (d) { openNow[d.dataset.event] = true; });
    var anyOpen = Object.keys(openNow).length > 0;

    $('events').innerHTML = events.map(function (ev) {
      var isOpen = anyOpen ? openNow[ev.event_id] : ev.event_id === firstOpen;
      var days = ev.days.map(function (day) {
        return '<div class="day"><h3>' + esc(day.dateLabel) + '</h3>' + day.shifts.map(function (s) {
          var on = selected.indexOf(s.shift_id) !== -1;
          var full = s.left <= 0;
          var spots = full ? 'Full' : plural(s.left, 'spot', 'spots') + ' left';
          return '<div class="slot' + (full ? ' full' : '') + '"><div class="info"><span class="t">' + esc(s.timeLabel) + '</span>' +
            '<span class="r">' + esc(s.role) + ' · ' + spots + '</span></div>' +
            '<button class="pick" type="button" data-shift="' + esc(s.shift_id) + '" aria-pressed="' + on + '"' + (full ? ' disabled' : '') +
            ' aria-label="' + esc((on ? 'Remove ' : 'Add ') + s.role + ', ' + day.dateLabel + ', ' + s.timeLabel) + '">' +
            (full ? 'Full' : on ? '✓ Added' : 'Add') + '</button></div>';
        }).join('') + '</div>';
      }).join('');
      var spots = ev.left > 0 ? plural(ev.left, 'open spot', 'open spots') : 'Full';
      return '<details class="event card" data-event="' + esc(ev.event_id) + '"' + (isOpen ? ' open' : '') + '><summary>' +
        '<span class="what"><span class="name">' + esc(ev.name) + '</span><span class="when">' + esc(dateSpan(ev)) +
        (ev.location ? ' · ' + esc(ev.location) : '') + '</span></span>' +
        '<span class="spots' + (ev.left > 0 ? '' : ' none') + '">' + spots + '</span></summary>' + days + '</details>';
    }).join('');
  }

  $('events').addEventListener('click', function (e) {
    var b = e.target.closest('button.pick');
    if (!b || b.disabled) return;
    var id = b.dataset.shift;
    var i = selected.indexOf(id);
    if (i === -1) {
      if (selected.length >= MAX) { toast('You can pick up to ' + MAX + ' shifts at a time.', true); return; }
      selected.push(id);
    } else {
      selected.splice(i, 1);
    }
    var on = i === -1;
    var s = shiftsById[id];
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? '✓ Added' : 'Add';
    b.setAttribute('aria-label', (on ? 'Remove ' : 'Add ') + s.shift.role + ', ' + s.day.dateLabel + ', ' + s.shift.timeLabel);
    updateBar();
  });

  function updateBar() {
    $('selcount').textContent = plural(selected.length, 'shift', 'shifts') + ' selected';
    $('selbar').hidden = !selected.length;
  }

  // ------------------------------------------------------------ step 2: who

  function shiftLine(s) {
    return '<b>' + esc(s.eventName) + '</b><span class="r">' + esc(s.dateLabel) + ' · ' + esc(s.timeLabel) + ' · ' + esc(s.role) + '</span>';
  }
  function infoFor(id) {
    var x = shiftsById[id];
    return { eventName: x.event.name, dateLabel: x.day.dateLabel, timeLabel: x.shift.timeLabel, role: x.shift.role };
  }

  function renderPicked() {
    $('picked').innerHTML = selected.map(function (id) {
      return '<li><div class="info">' + shiftLine(infoFor(id)) + '</div>' +
        '<button class="x" type="button" data-remove="' + esc(id) + '">Remove</button></li>';
    }).join('');
  }

  $('picked').addEventListener('click', function (e) {
    var b = e.target.closest('[data-remove]');
    if (!b) return;
    selected.splice(selected.indexOf(b.dataset.remove), 1);
    updateBar();
    if (!selected.length) { renderEvents(); show('pick'); return; }
    renderPicked();
  });

  $('email-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var val = $('email').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) { toast('Enter a valid email address.', true); $('email').focus(); return; }
    var btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = 'Checking…';
    call({ action: 'lookup', email: val }).then(function (r) {
      email = val; who = r;
      renderDetails();
    }).catch(function (err) { toast(err.message, true); })
      .then(function () { btn.disabled = false; btn.textContent = 'Continue'; });
  });

  function renderDetails() {
    var known = who && who.known;
    $('email-form').hidden = true;
    $('details-form').hidden = false;
    $('email-line').innerHTML = esc(email) + '<button class="btn quiet" type="button" id="change-email">Change</button>';
    $('change-email').onclick = function () {
      who = null;
      $('details-form').hidden = true;
      $('email-form').hidden = false;
      $('email').focus();
    };

    var box = $('known');
    box.hidden = !known;
    if (known) {
      if (who.kind === 'family') {
        var p = who.progress;
        var status = p && !p.exempt && p.required > 0
          ? (p.covered >= p.required ? 'Your family’s shifts are covered. Extra help is always welcome!'
            : plural(p.covered, 'of ' + p.required + ' shift', 'of ' + p.required + ' shifts') + ' covered so far.')
          : 'Thanks for helping out.';
        box.innerHTML = '<b>Welcome back, ' + esc(who.family) + '</b>' + esc(status);
      } else if (who.kind === 'helper') {
        box.innerHTML = '<b>Welcome back' + (who.name ? ', ' + esc(who.name) : '') + '</b>Your shifts count toward the ' + esc(who.family) + '.';
      } else {
        box.innerHTML = '<b>Welcome back' + (who.name ? ', ' + esc(who.name) : '') + '</b>Thanks for helping out again.';
      }
    }

    $('new-fields').hidden = known;
    $('worker-field').hidden = !known;
    if (known) $('worker').value = $('worker').value || who.worker || '';
    syncWrestler();
    focusFirst();
  }

  function connection() {
    var c = document.querySelector('input[name=connection]:checked');
    return c ? c.value : '';
  }

  function syncWrestler() {
    var known = who && who.known;
    var c = connection();
    var show = known ? who.kind === 'volunteer' : (c === 'parent' || c === 'relative');
    $('wrestler-field').hidden = !show;
    if (known) {
      $('wrestler-label').innerHTML = 'Helping a wrestler’s family? <span class="opt">(optional)</span>';
      $('wrestler-hint').textContent = 'Their first and last name, so your shifts count toward the family.';
    } else {
      $('wrestler-label').textContent = c === 'parent' ? 'Your wrestler’s name' : 'Wrestler’s name';
      $('wrestler-hint').textContent = 'First and last name, so your shifts count toward their family.';
    }
  }
  document.querySelectorAll('input[name=connection]').forEach(function (r) { r.addEventListener('change', syncWrestler); });

  $('details-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var known = who && who.known;
    var req = {
      action: 'signup', email: email, shiftIds: selected.slice(),
      website: $('website').value
    };
    if (known) {
      req.worker = $('worker').value.trim();
      if (!req.worker) return fieldError('worker', 'Add the name of the person working these shifts.');
      if (!$('wrestler-field').hidden) req.wrestler = $('wrestler').value.trim();
    } else {
      req.name = $('name').value.trim();
      req.phone = $('phone').value.trim();
      req.connection = connection();
      if (!req.name) return fieldError('name', 'Add your name.');
      if (!req.connection) return fieldError(null, 'Choose how you’re connected to the team.');
      if (req.connection === 'parent' || req.connection === 'relative') {
        req.wrestler = $('wrestler').value.trim();
        if (req.wrestler.split(/\s+/).length < 2) return fieldError('wrestler', 'Add the wrestler’s first and last name.');
      }
    }
    var btn = $('submit');
    btn.disabled = true; btn.textContent = 'Signing you up…';
    call(req).then(renderDone).catch(function (err) { toast(err.message, true); })
      .then(function () { btn.disabled = false; btn.textContent = 'Sign me up'; });
  });

  function fieldError(id, msg) {
    toast(msg, true);
    if (id) $(id).focus();
  }

  // ------------------------------------------------------------ step 3: done

  function renderDone(r) {
    var n = r.claimed.length;
    $('done-title').textContent = n ? (n === 1 ? 'You’re signed up' : 'You’re signed up for ' + n + ' shifts') : 'Those shifts weren’t added';
    $('done-list').parentNode.hidden = !n;
    $('done-list').innerHTML = r.claimed.map(function (s) { return '<li><div class="info">' + shiftLine(s) + '</div></li>'; }).join('');

    var notes = [];
    if (r.failed.length) {
      notes.push('<div class="note warn"><b>' + (n ? 'These couldn’t be added:' : 'None of your shifts could be added:') + '</b><ul>' +
        r.failed.map(function (f) { return '<li>' + esc(f.label) + ': ' + esc(f.reason) + '</li>'; }).join('') + '</ul></div>');
    }
    if (n) {
      if (r.family) notes.push('<p class="note">These count toward the <b>' + esc(r.family) + '</b>’s volunteer shifts.</p>');
      if (r.pendingMatch) notes.push('<p class="note">We couldn’t find your wrestler on our roster yet. A coordinator will connect your shifts to their family.</p>');
      notes.push('<p class="note">We’re emailing a confirmation with calendar invites to <b>' + esc(r.email) + '</b>. ' +
        'It has your personal link to see or change your shifts. Check-in at the event is by name: <b>' + esc(r.worker) + '</b>.</p>');
    }
    $('done-notes').innerHTML = notes.join('');

    selected = [];
    updateBar();
    show('done');
  }

  $('again').addEventListener('click', function () {
    if (who && !who.known) {   // they're on file now: let the lookup welcome them back
      who = null;
      $('details-form').hidden = true;
      $('email-form').hidden = false;
    }
    load();
    show('pick');
  });

  load();
})();
