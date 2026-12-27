(function () {
  'use strict';

  /* ============ data ============ */

  var FALLBACK_CATEGORIES = [
    { id: 'shoes', label: 'Shoes', emoji: '👟' },
    { id: 'books', label: 'Books', emoji: '📚' },
    { id: 'clothes', label: 'Clothes', emoji: '👕' },
    { id: 'bags', label: 'Bags', emoji: '🎒' },
    { id: 'toys', label: 'Toys', emoji: '🧸' },
    { id: 'gadgets', label: 'Gadgets', emoji: '🎧' },
    { id: 'household', label: 'Household', emoji: '🏠' }
  ];

  var EMOJIS = ['👟','📚','👕','🎒','🧸','🎧','🏠','🪑','🍳','⌚','🕹️','🧢','👜','👖','📖','🧩','🛏️','☕','💡','🧴'];

  var AVATARS = ['🙂','🦊','🐝','🌍','🦁','🐧','🎈','🔥'];

  /* ============ state ============ */

  var me = null;            // { user, level, donations, orders, redemptions }
  var categories = FALLBACK_CATEGORIES;
  var items = [];
  var rewards = [];
  var leaders = [];
  var view = 'home';
  var filter = 'all';
  var query = '';
  var donatePhoto = null;   // resized photo data URL, sent with the donate form

  /* ============ helpers ============ */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cat(id) {
    for (var i = 0; i < categories.length; i++) if (categories[i].id === id) return categories[i];
    return { id: id, label: id, emoji: '📦' };
  }
  function money(n) { return '₦' + Number(n).toLocaleString('en-NG'); }
  function num(n) { return Number(n || 0).toLocaleString('en-NG'); }
  function user() { return me && me.user ? me.user : null; }
  function points() { return user() ? user().points : 0; }

  function toast(msg) {
    var wrap = $('#toastWrap');
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .3s, transform .3s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(10px)';
      setTimeout(function () { el.remove(); }, 320);
    }, 2600);
  }

  function api(path, opts) {
    opts = opts || {};
    return fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin'
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || 'Something went wrong.');
        return data;
      });
    });
  }

  /* ============ modal ============ */

  function openModal(html) {
    $('#modalCard').innerHTML = html;
    $('#modal').classList.remove('hidden');
  }
  function closeModal() {
    $('#modal').classList.add('hidden');
    $('#modalCard').innerHTML = '';
  }
  $('#modal').addEventListener('click', function (e) {
    if (e.target.id === 'modal') closeModal();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeModal();
  });
  document.addEventListener('click', function (e) {
    var closer = e.target.closest('[data-close]');
    if (closer) closeModal();
  });

  /* ============ chrome ============ */

  function paintChrome() {
    var who = user();
    $('#pointsChipValue').textContent = num(points());
    $('#loginBtn').classList.toggle('hidden', !!who);
    $('#logoutBtn').classList.toggle('hidden', !who);
    $('#adminNav').classList.toggle('hidden', !who || who.role !== 'admin');
    $$('.nav-link').forEach(function (b) {
      if (b.dataset.nav) b.classList.toggle('active', b.dataset.nav === view);
    });
  }

  /* ============ navigation ============ */

  function show(name) {
    view = name;
    ['home', 'browse', 'donate', 'rewards', 'profile'].forEach(function (v) {
      var el = document.getElementById('view-' + v);
      if (el) el.classList.toggle('hidden', v !== name);
    });
    paintChrome();
    if (name === 'browse') renderBrowse();
    if (name === 'rewards') renderRewards();
    if (name === 'profile') renderProfile();
    if (name === 'donate') renderDonate();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.addEventListener('click', function (e) {
    var navEl = e.target.closest('[data-nav]');
    if (navEl) {
      e.preventDefault();
      show(navEl.dataset.nav);
    }
  });

  /* ============ load ============ */

  function loadMe() {
    return api('/auth/me').then(function (data) {
      me = data.user ? data : null;
      paintChrome();
    }).catch(function () {
      me = null;
      paintChrome();
    });
  }

  function loadItems() {
    return api('/items').then(function (data) {
      items = data.items || [];
      if (data.categories && data.categories.length) categories = data.categories;
    });
  }

  function loadRewards() {
    return api('/rewards').then(function (data) { rewards = data.rewards || []; });
  }

  function loadLeaders() {
    return api('/leaderboard').then(function (data) { leaders = data.leaders || []; }).catch(function () {});
  }

  function refreshAll() {
    return Promise.all([loadMe(), loadItems(), loadRewards(), loadLeaders()]);
  }

  /* ============ browse ============ */

  function renderChips() {
    var wrap = $('#categoryChips');
    wrap.innerHTML = '<button class="chip active" data-filter="all">All</button>' +
      categories.map(function (c) {
        return '<button class="chip" data-filter="' + c.id + '">' + c.emoji + ' ' + esc(c.label) + '</button>';
      }).join('');
    wrap.onclick = function (e) {
      var chip = e.target.closest('.chip');
      if (!chip) return;
      filter = chip.dataset.filter;
      $$('.chip', wrap).forEach(function (c) { c.classList.toggle('active', c === chip); });
      renderItems();
    };
  }

  function itemCard(item) {
    var claimed = item.status === 'claimed';
    var c = cat(item.category);
    var art = item.photo
      ? '<div class="item-art has-photo">' +
          '<span class="cond">' + esc(item.condition) + '</span>' +
          '<img src="' + esc(item.photo) + '" alt="' + esc(item.title) + '" loading="lazy">' +
        '</div>'
      : '<div class="item-art tone-' + (item.tone || 1) + '">' +
          '<span class="cond">' + esc(item.condition) + '</span>' +
          esc(item.emoji || c.emoji) +
        '</div>';
    return '' +
      '<article class="item-card' + (claimed ? ' claimed' : '') + '">' +
        art +
        '<div class="item-body">' +
          '<span class="item-cat">' + esc(c.label) + '</span>' +
          '<span class="item-title">' + esc(item.title) + '</span>' +
          '<span class="item-meta">' + esc(item.size || 'One size') + ' · ' + esc(item.city) + ' · from ' + esc(item.donor) + '</span>' +
          '<div class="item-foot">' +
            '<span class="fee">Delivery<br><b>' + money(item.fee) + '</b></span>' +
            '<button class="claim-btn" data-claim="' + esc(item.id) + '">' + (claimed ? 'Claimed' : 'Claim') + '</button>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  function visibleItems() {
    return items.filter(function (it) {
      if (it.status === 'claimed') return false;
      var okCat = filter === 'all' || it.category === filter;
      var q = query.trim().toLowerCase();
      var okQ = !q || (it.title + ' ' + it.city + ' ' + it.condition + ' ' + cat(it.category).label).toLowerCase().indexOf(q) !== -1;
      return okCat && okQ;
    });
  }

  function renderItems() {
    var grid = $('#itemGrid');
    var list = visibleItems();
    grid.innerHTML = list.length
      ? list.map(itemCard).join('')
      : '<div class="empty">Nothing here yet. Try another category, or donate something yourself.</div>';
    $('#resultCount').textContent = list.length + (list.length === 1 ? ' item' : ' items');
  }

  function renderBrowse() {
    renderChips();
    renderItems();
  }

  $('#searchInput').addEventListener('input', function (e) {
    query = e.target.value;
    renderItems();
  });

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-claim]');
    if (!btn) return;
    var item = items.filter(function (i) { return i.id === btn.dataset.claim; })[0];
    if (!item) return;
    openClaim(item);
  });

  /* ============ auth ============ */

  function openAuth(mode, after) {
    mode = mode || 'login';
    function form() {
      var tabs = '<div class="auth-tabs">' +
        '<button class="auth-tab' + (mode === 'login' ? ' active' : '') + '" data-mode="login">Log in</button>' +
        '<button class="auth-tab' + (mode === 'signup' ? ' active' : '') + '" data-mode="signup">Create account</button>' +
        '</div>';

      var fields = mode === 'signup'
        ? '<label>Name<input id="aName" maxlength="30" placeholder="e.g. Alex Adeyemi"></label>' +
          '<label>Email<input id="aEmail" type="email" autocomplete="email" placeholder="you@email.com"></label>' +
          '<label>Phone<input id="aPhone" maxlength="15" placeholder="08xx xxx xxxx"></label>' +
          '<label>Your area<input id="aArea" maxlength="30" placeholder="e.g. Yaba, Lagos"></label>' +
          '<label>Pick an avatar<select id="aAvatar">' + AVATARS.map(function (a) { return '<option>' + a + '</option>'; }).join('') + '</select></label>'
        : '<label>Email<input id="aEmail" type="email" autocomplete="email" placeholder="you@email.com"></label>' +
          '<label>Password<input id="aPassword" type="password" autocomplete="current-password" placeholder="Your password"></label>';

      var passwordExtra = mode === 'signup'
        ? '<label>Password<input id="aPassword" type="password" autocomplete="new-password" placeholder="6 characters or more"></label>'
        : '';

      return tabs +
        '<h3>' + (mode === 'signup' ? 'Join the loop' : 'Welcome back') + '</h3>' +
        '<p>' + (mode === 'signup' ? 'Create an account to claim and donate items.' : 'Log in to claim items and spend your Loop points.') + '</p>' +
        '<p class="form-note" id="authError"></p>' +
        fields.slice(0, fields.length) + passwordExtra +
        '<div class="modal-actions">' +
          '<button class="btn btn-outline" data-close>Cancel</button>' +
          '<button class="btn btn-green" id="authSubmit">' + (mode === 'signup' ? 'Create account' : 'Log in') + '</button>' +
        '</div>' +
        '<p class="auth-hint">Demo login: demo@loopdey.ng / demo1234</p>';
    }

    openModal(form());

    $$('.auth-tab').forEach(function (tab) {
      tab.addEventListener('click', function () { openAuth(tab.dataset.mode, after); });
    });

    $('#authSubmit').addEventListener('click', function () {
      var errEl = $('#authError');
      errEl.textContent = '';
      var email = $('#aEmail').value.trim();
      var password = $('#aPassword').value;
      var body;
      var path;

      if (mode === 'signup') {
        body = {
          name: $('#aName').value.trim(),
          email: email,
          password: password,
          phone: $('#aPhone').value.trim(),
          area: $('#aArea').value.trim(),
          avatar: $('#aAvatar').value
        };
        path = '/auth/signup';
      } else {
        body = { email: email, password: password };
        path = '/auth/login';
      }

      api(path, { method: 'POST', body: body }).then(function (data) {
        me = data;
        paintChrome();
        closeModal();
        toast((mode === 'signup' ? 'Welcome to the loop, ' : 'Welcome back, ') + (user().name.split(' ')[0]) + ' 👋');
        return refreshAll();
      }).then(function () {
        show(view);
        if (typeof after === 'function') after();
      }).catch(function (err) {
        errEl.textContent = err.message;
      });
    });
  }

  $('#loginBtn').addEventListener('click', function () { openAuth('login'); });

  $('#logoutBtn').addEventListener('click', function () {
    api('/auth/logout', { method: 'POST' }).then(function () {
      me = null;
      paintChrome();
      closeModal();
      show('home');
      toast('Logged out.');
    }).catch(function (err) { toast(err.message); });
  });

  $('#profileLoginBtn').addEventListener('click', function () {
    if (!user()) { openAuth('login', renderProfile); return; }
    openModal(
      '<h3>Your account</h3>' +
      '<p>Signed in as ' + esc(user().email) + '</p>' +
      '<div class="modal-row"><span>Name</span><b>' + esc(user().name) + '</b></div>' +
      '<div class="modal-row"><span>Phone</span><b>' + esc(user().phone || 'Not set') + '</b></div>' +
      '<div class="modal-row"><span>Area</span><b>' + esc(user().area) + '</b></div>' +
      '<div class="modal-row"><span>Balance</span><b>' + num(points()) + ' LP</b></div>' +
      '<div class="modal-row"><span>Level</span><b>' + esc(me.level.name) + '</b></div>' +
      '<div class="modal-actions"><button class="btn btn-outline" data-close>Close</button></div>'
    );
  });

  /* ============ claim flow ============ */

  function openClaim(item) {
    if (!user()) {
      openAuth('login', function () { openClaim(item); });
      return;
    }
    var c = cat(item.category);
    openModal(
      '<div class="pill" style="margin-bottom:16px"><span class="dot"></span> ' + esc(c.label) + '</div>' +
      '<h3>' + esc(item.title) + '</h3>' +
      '<p>Item price is free. You pay delivery only.</p>' +
      '<div class="modal-row"><span>Condition</span><b>' + esc(item.condition) + '</b></div>' +
      '<div class="modal-row"><span>Size</span><b>' + esc(item.size || 'One size') + '</b></div>' +
      '<div class="modal-row"><span>Pickup</span><b>' + esc(item.city) + '</b></div>' +
      '<div class="modal-row"><span>Delivery fee</span><b style="color:var(--green)">' + money(item.fee) + '</b></div>' +
      '<div class="modal-row"><span>Loop points on claim</span><b style="color:var(--green)">+20 LP</b></div>' +
      '<label>Drop-off point<input id="claimAddress" maxlength="60" placeholder="Building, street, area" value="' + esc(user().area) + '"></label>' +
      '<label>Delivery note (optional)<input id="claimNote" maxlength="60" placeholder="Call when outside"></label>' +
      '<p class="muted" style="margin:12px 0 0">You pay on Paystack. Test card: 4084 0840 8408 4081 · any future date · CVV 408 · PIN 0000 · OTP 123456.</p>' +
      '<div class="modal-actions">' +
        '<button class="btn btn-outline" data-close>Not now</button>' +
        '<button class="btn btn-outline" id="transferBtn">Bank transfer</button>' +
        '<button class="btn btn-green" id="payBtn">Pay ' + money(item.fee) + '</button>' +
      '</div>'
    );

    $('#payBtn').addEventListener('click', function () {
      var addr = $('#claimAddress').value.trim();
      if (!addr) { toast('Add a drop-off point'); return; }
      var btn = $('#payBtn');
      btn.disabled = true;
      btn.textContent = 'Opening Paystack…';

      api('/items/' + encodeURIComponent(item.id) + '/checkout', {
        method: 'POST',
        body: { address: addr, note: $('#claimNote').value.trim() }
      }).then(function (data) {
        if (!data.authorization_url) throw new Error('Paystack did not send a payment page.');
        window.location.href = data.authorization_url;
      }).catch(function (err) {
        toast(err.message);
        btn.disabled = false;
        btn.textContent = 'Pay ' + money(item.fee);
      });
    });

    /* Direct transfer to the Loopdey account. Staff confirm the money later. */
    $('#transferBtn').addEventListener('click', function () {
      var addr = $('#claimAddress').value.trim();
      if (!addr) { toast('Add a drop-off point'); return; }
      var tBtn = $('#transferBtn');
      tBtn.disabled = true;
      tBtn.textContent = 'Please wait…';

      api('/items/' + encodeURIComponent(item.id) + '/transfer', {
        method: 'POST',
        body: { address: addr, note: $('#claimNote').value.trim() }
      }).then(function (data) {
        showTransfer(data);
      }).catch(function (err) {
        toast(err.message);
        tBtn.disabled = false;
        tBtn.textContent = 'Bank transfer';
      });
    });
  }

  function showTransfer(data) {
    var b = data.bank || {};
    openModal(
      '<div class="pill" style="margin-bottom:16px"><span class="dot"></span> Bank transfer</div>' +
      '<h3>Send ' + money(data.order.fee) + '</h3>' +
      '<p>Transfer the delivery fee to the Loopdey account below. We hold the item for you until the money shows.</p>' +
      '<div class="modal-row"><span>Bank</span><b>' + esc(b.bank) + '</b></div>' +
      '<div class="modal-row"><span>Account number</span><b>' + esc(b.number) + '</b></div>' +
      '<div class="modal-row"><span>Account name</span><b>' + esc(b.name) + '</b></div>' +
      '<div class="modal-row"><span>Amount</span><b style="color:var(--green)">' + money(data.order.fee) + '</b></div>' +
      '<div class="modal-row"><span>Put this in the remark</span><b>' + esc(data.reference) + '</b></div>' +
      '<p class="muted" style="margin:12px 0 0">The remark helps us find your money fast. We confirm payments during the day, usually within 30 minutes.</p>' +
      '<div class="modal-actions">' +
        '<button class="btn btn-outline" id="copyAcctBtn">Copy account number</button>' +
        '<button class="btn btn-green" data-close>I have sent it</button>' +
      '</div>'
    );

    $('#copyAcctBtn').addEventListener('click', function () {
      var text = String(b.number || '');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('Account number copied.'); })
          .catch(function () { toast('Account number: ' + text); });
        return;
      }
      toast('Account number: ' + text);
    });
  }

  function showPaid(order, earned) {
    openModal(
      '<div class="success-burst">🎉</div>' +
      '<div class="center">' +
        '<h3>It is yours.</h3>' +
        '<p>Delivery paid. A rider will pick it up and bring it to ' + esc(order.address) + '.</p>' +
        '<div class="earned">+' + (earned || 20) + ' LP</div>' +
        '<p class="muted">Order <b style="color:#fff">' + esc(order.code) + '</b> · ' + money(order.fee) + ' paid</p>' +
        '<div class="modal-actions"><button class="btn btn-green" data-close>Nice</button></div>' +
      '</div>'
    );
  }

  /* Paystack sends the payer back here with a reference. Check it with the server. */
  function handlePaymentReturn() {
    var params = new URLSearchParams(window.location.search);
    if (params.get('payment') !== 'return') return Promise.resolve(false);
    var ref = params.get('reference') || params.get('trxref');
    window.history.replaceState({}, '', window.location.pathname);
    if (!ref) return Promise.resolve(false);
    show('home');
    openModal('<h3>Checking your payment…</h3><p>Please wait a moment.</p>');
    return api('/payments/verify', { method: 'POST', body: { reference: ref } }).then(function (data) {
      me = data.me || me;
      paintChrome();
      showPaid(data.order, data.earned);
      return Promise.all([loadItems(), loadLeaderboardSafe()]).then(function () { renderItems(); });
    }).catch(function (err) {
      openModal(
        '<h3>We could not confirm the payment</h3>' +
        '<p>' + esc(err.message) + '</p>' +
        '<p class="muted">If money left your account, tap check again. Do not pay twice.</p>' +
        '<div class="modal-actions">' +
          '<button class="btn btn-outline" data-close>Close</button>' +
          '<button class="btn btn-green" id="retryVerify">Check again</button>' +
        '</div>'
      );
      $('#retryVerify').addEventListener('click', function () {
        closeModal();
        window.location.search = '?payment=return&reference=' + encodeURIComponent(ref);
      });
    });
  }

  function loadLeaderboardSafe() {
    return loadLeaders().catch(function () {});
  }

  /* ============ donate ============ */

  /* Shrink a picked picture in the browser, so uploads stay small. */
  function shrinkPhoto(file, done) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 1000;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = function () { toast('We could not read that picture. Try another one.'); };
      img.src = reader.result;
    };
    reader.onerror = function () { toast('We could not read that picture. Try another one.'); };
    reader.readAsDataURL(file);
  }

  function paintPhotoPreview() {
    var box = $('#photoPreview');
    if (!box) return;
    if (donatePhoto) {
      $('img', box).src = donatePhoto;
      box.classList.remove('hidden');
    } else {
      $('img', box).removeAttribute('src');
      box.classList.add('hidden');
    }
  }

  function renderDonate() {
    var catSel = $('#donateCategory');
    catSel.innerHTML = categories.map(function (c) {
      return '<option value="' + c.id + '">' + c.emoji + ' ' + esc(c.label) + '</option>';
    }).join('');

    var emoSel = $('#donateEmoji');
    if (!emoSel.dataset.ready) {
      emoSel.innerHTML = EMOJIS.map(function (em) { return '<option>' + em + '</option>'; }).join('');
      emoSel.dataset.ready = '1';
    }

    var photoInput = $('#donatePhoto');
    if (photoInput && !photoInput.dataset.ready) {
      photoInput.dataset.ready = '1';
      photoInput.addEventListener('change', function () {
        var file = photoInput.files && photoInput.files[0];
        if (!file) { donatePhoto = null; paintPhotoPreview(); return; }
        if (!/^image\//.test(file.type)) { toast('Pick a picture file.'); photoInput.value = ''; return; }
        shrinkPhoto(file, function (dataUrl) {
          donatePhoto = dataUrl;
          paintPhotoPreview();
        });
      });
      var removeBtn = $('#removePhoto');
      if (removeBtn) {
        removeBtn.addEventListener('click', function () {
          donatePhoto = null;
          photoInput.value = '';
          paintPhotoPreview();
        });
      }
    }
    paintPhotoPreview();

    $('#leaders').innerHTML = leaders.length
      ? leaders.map(function (l, i) {
          return '<li><span class="rank">' + (i + 1) + '</span><b>' + esc(l.name) + '</b><span class="lp">' + num(l.lp) + ' LP</span></li>';
        }).join('')
      : '<li class="muted">No donors yet.</li>';

    if (user()) $('#leadAvatar').textContent = user().avatar || '🙂';
  }

  $('#donateForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!user()) {
      openAuth('login', function () { toast('Now list your item'); });
      return;
    }
    var f = e.target;
    var condition = f.condition.value;
    var earnedPoints = 120;
    var btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Listing…';

    api('/items', {
      method: 'POST',
      body: {
        title: f.title.value.trim(),
        category: f.category.value,
        emoji: f.emoji.value,
        condition: condition,
        size: f.size.value.trim() || 'One size',
        city: f.city.value.trim(),
        photo: donatePhoto || null
      }
    }).then(function (data) {
      earnedPoints = data.earned;
      me = data.me;
      paintChrome();
      f.reset();
      donatePhoto = null;
      paintPhotoPreview();
      return loadItems();
    }).then(function () {
      renderDonate();
      openModal(
        '<div class="success-burst">∞</div>' +
        '<div class="center">' +
          '<h3>Listed and looping.</h3>' +
          '<p>Your item is live in the feed. We will collect it from your area.</p>' +
          '<div class="earned">+' + earnedPoints + ' LP</div>' +
          '<p class="muted">Total balance ' + num(points()) + ' LP</p>' +
          '<div class="modal-actions">' +
            '<button class="btn btn-outline" data-close>Add another</button>' +
            '<button class="btn btn-green" id="goBrowse">See feed</button>' +
          '</div>' +
        '</div>'
      );
      $('#goBrowse').addEventListener('click', function () { closeModal(); show('browse'); });
      loadLeaderboardSafe();
    }).catch(function (err) {
      toast(err.message);
    }).then(function () {
      if (btn) { btn.disabled = false; btn.textContent = 'List item & earn points'; }
    });
  });

  /* ============ rewards ============ */

  function badges() {
    var who = me || { donations: [], orders: [] };
    var myDonations = who.donations || [];
    var myOrders = who.orders || [];
    var cats = {};
    myDonations.forEach(function (d) { cats[d.category] = 1; });
    return [
      { label: '🎁 First loop', on: myDonations.length >= 1 },
      { label: '🙌 Claimer', on: myOrders.length >= 1 },
      { label: '🔥 3 donations', on: myDonations.length >= 3 },
      { label: '👑 Legend', on: user() && user().earned >= 1500 }
    ];
  }

  function renderRewards() {
    $('#balanceValue').textContent = num(points());

    if (!me) {
      $('#levelName').textContent = 'LOOP ROOKIE';
      $('#levelNext').textContent = 'Log in to start';
      $('#levelBar').style.width = '0%';
      $('#balanceHint').textContent = 'Log in to redeem rewards.';
      $('#badgeRow').innerHTML = '';
    } else {
      $('#levelName').textContent = me.level.name;
      $('#levelNext').textContent = me.level.toGo > 0 ? num(me.level.toGo) + ' LP to ' + me.level.next : 'Top level reached';
      $('#levelBar').style.width = me.level.pct + '%';
      $('#balanceHint').textContent = points() >= 300
        ? 'You can redeem right now. Tap a reward below.'
        : 'You need 300 LP for the cheapest reward. Donate an item to grow your balance.';
      $('#badgeRow').innerHTML = badges().map(function (b) {
        return '<span class="badge' + (b.on ? ' on' : '') + '">' + b.label + '</span>';
      }).join('');
    }

    $('#rewardGrid').innerHTML = rewards.map(function (r) {
      var can = points() >= r.cost;
      return '<article class="reward-card">' +
        '<span class="emoji">' + r.emoji + '</span>' +
        '<h4>' + esc(r.title) + '</h4>' +
        '<span class="val">' + esc(r.detail) + '</span>' +
        '<span class="reward-cost">' + num(r.cost) + ' LP</span>' +
        '<button class="btn ' + (can ? 'btn-green' : 'btn-outline') + '" data-reward="' + esc(r.id) + '"' + (can ? '' : ' disabled') + '>' +
          (can ? 'Redeem' : 'Need ' + num(r.cost - points()) + ' more LP') +
        '</button>' +
        '</article>';
    }).join('');
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-reward]');
    if (!btn || btn.disabled) return;
    var r = rewards.filter(function (x) { return x.id === btn.dataset.reward; })[0];
    if (!r) return;
    if (!user()) { openAuth('login', renderRewards); return; }
    if (points() < r.cost) { toast('Not enough points yet'); return; }

    openModal(
      '<h3>Redeem ' + esc(r.title) + '?</h3>' +
      '<p>We send the voucher to your phone by SMS within 5 minutes.</p>' +
      '<div class="modal-row"><span>Cost</span><b>' + num(r.cost) + ' LP</b></div>' +
      '<div class="modal-row"><span>Balance after</span><b>' + num(points() - r.cost) + ' LP</b></div>' +
      '<div class="modal-row"><span>Phone</span><b>' + esc(user().phone || 'Not set') + '</b></div>' +
      '<div class="modal-actions">' +
        '<button class="btn btn-outline" data-close>Keep points</button>' +
        '<button class="btn btn-green" id="redeemNow">Redeem</button>' +
      '</div>'
    );

    $('#redeemNow').addEventListener('click', function () {
      api('/rewards/' + encodeURIComponent(r.id) + '/redeem', { method: 'POST' }).then(function (data) {
        me = data.me;
        paintChrome();
        renderRewards();
        openModal(
          '<div class="success-burst">🎁</div>' +
          '<div class="center">' +
            '<h3>Voucher sent.</h3>' +
            '<p>' + esc(r.title) + ' is on the way to ' + esc(user().phone || 'your phone') + '.</p>' +
            '<p class="muted" style="margin-top:8px">Balance ' + num(points()) + ' LP</p>' +
            '<div class="modal-actions"><button class="btn btn-green" data-close>Done</button></div>' +
          '</div>'
        );
        loadRewards().then(function () {});
      }).catch(function (err) { toast(err.message); });
    });
  });

  /* ============ profile ============ */

  function renderProfile() {
    var who = user() || {};
    $('#profileAvatar').textContent = who.avatar || '🙂';
    $('#profileName').textContent = user() ? user().name : 'Guest';
    $('#profileMeta').textContent = user()
      ? (user().area + ' · ' + (user().phone || 'no phone on file'))
      : 'Log in to track your loop';
    $('#statGiven').textContent = me ? me.donations.length : 0;
    $('#statGot').textContent = me ? me.orders.length : 0;
    $('#statPoints').textContent = num(me ? user().earned : 0);

    var given = me ? me.donations : [];
    $('#givenList').innerHTML = given.length ? given.map(function (it) {
      var used = it.status === 'claimed';
      return '<div class="row">' +
        '<span class="r-emoji">' + esc(it.emoji) + '</span>' +
        '<span class="r-main"><b>' + esc(it.title) + '</b><small>' + esc(it.condition) + ' · ' + esc(it.city) + '</small></span>' +
        '<span class="r-end' + (used ? '' : ' grey') + '">' + (used ? 'Claimed' : 'In feed') + '</span>' +
      '</div>';
    }).join('') : '<div class="empty-row">You have not donated yet. First item earns 100 LP.</div>';

    var orders = me ? me.orders : [];
    $('#orderList').innerHTML = orders.length ? orders.map(function (o) {
      var unpaid = o.status === 'pending';
      return '<div class="row">' +
        '<span class="r-emoji">' + esc(o.emoji) + '</span>' +
        '<span class="r-main"><b>' + esc(o.title) + '</b><small>' + esc(o.code) + ' · ' + esc(o.address) + ' · ' + esc(o.date) + '</small></span>' +
        '<span class="r-end' + (unpaid ? ' grey' : '') + '">' + (unpaid ? 'Unpaid' : money(o.fee)) + '</span>' +
      '</div>';
    }).join('') : '<div class="empty-row">No claims yet. Browse the feed and grab something free.</div>';
  }

  /* ============ start ============ */

  refreshAll().then(function () {
    show('home');
    renderDonate();
    return handlePaymentReturn();
  }).catch(function (err) {
    toast('Could not load the site: ' + err.message);
    show('home');
  });
})();
