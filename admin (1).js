(function () {
  'use strict';

  var app = document.getElementById('adminApp');
  var logoutBtn = document.getElementById('adminLogout');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function bankInput(id, label, value, hint) {
    return '<label style="display:flex;flex-direction:column;gap:8px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)">' +
      esc(label) +
      '<input id="' + id + '" value="' + esc(value) + '" placeholder="' + esc(hint) + '" ' +
      'style="background:#0a0d0c;border:1px solid var(--line);border-radius:11px;padding:12px 14px;color:#fff;font-size:15px;outline:none;text-transform:none;letter-spacing:0;font-weight:500">' +
    '</label>';
  }

  function money(n) { return '₦' + Number(n || 0).toLocaleString('en-NG'); }
  function num(n) { return Number(n || 0).toLocaleString('en-NG'); }

  function toast(msg) {
    var wrap = document.getElementById('toastWrap');
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () { el.remove(); }, 2600);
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
        if (!res.ok) {
          var err = new Error(data.error || 'Request failed.');
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function loginScreen(message) {
    logoutBtn.classList.add('hidden');
    app.innerHTML =
      '<div class="login-box">' +
        '<h1>Admin log in</h1>' +
        '<p>Only Loopdey staff can open this page.</p>' +
        '<label>Email<input id="adminEmail" type="email" value="admin@loopdey.ng"></label>' +
        '<label>Password<input id="adminPassword" type="password" placeholder="Password"></label>' +
        '<p class="err" id="adminErr">' + esc(message || '') + '</p>' +
        '<button class="btn btn-green" id="adminLoginBtn">Log in</button>' +
      '</div>';

    document.getElementById('adminLoginBtn').addEventListener('click', function () {
      var email = document.getElementById('adminEmail').value.trim();
      var password = document.getElementById('adminPassword').value;
      api('/auth/login', { method: 'POST', body: { email: email, password: password } })
        .then(function (data) {
          if (!data.user || data.user.role !== 'admin') {
            throw new Error('This account is not an admin.');
          }
          document.getElementById('adminErr').textContent = '';
          return render();
        })
        .catch(function (err) {
          document.getElementById('adminErr').textContent = err.message;
        });
    });
  }

  function table(headers, rows, emptyText) {    if (!rows.length) return '<div class="empty-row">' + esc(emptyText) + '</div>';
    return '<table><thead><tr>' +
      headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }

  function render() {
    return Promise.all([
      api('/admin/overview'),
      api('/admin/users'),
      api('/admin/items'),
      api('/admin/orders'),
      api('/admin/settings')
    ]).then(function (res) {
      var o = res[0], users = res[1].users, items = res[2].items, orders = res[3].orders, bank = res[4];
      logoutBtn.classList.remove('hidden');

      var userRows = users.map(function (u) {
        return '<tr>' +
          '<td><b>' + esc(u.name) + '</b><br><small class="muted">' + esc(u.email) + '</small></td>' +
          '<td>' + esc(u.area) + '</td>' +
          '<td>' + (u.role === 'admin' ? '<span class="tag warn">admin</span>' : '<span class="tag">user</span>') + '</td>' +
          '<td>' + num(u.points) + ' LP</td>' +
          '<td>' + num(u.earned) + ' LP</td>' +
          '<td>' + u.donations + ' / ' + u.claims + '</td>' +
          '<td><button class="mini-btn" data-add-points="' + esc(u.id) + '">+100 LP</button></td>' +
        '</tr>';
      });

      var itemRows = items.map(function (i) {
        return '<tr>' +
          '<td><b>' + esc(i.title) + '</b></td>' +
          '<td>' + esc(i.category) + '</td>' +
          '<td>' + esc(i.donor) + '</td>' +
          '<td>' + esc(i.city) + '</td>' +
          '<td>' + money(i.fee) + '</td>' +
          '<td>' + (i.status === 'claimed' ? '<span class="tag ok">claimed</span>' : '<span class="tag">available</span>') + '</td>' +
          '<td><button class="mini-btn" data-toggle="' + esc(i.id) + '" data-status="' + esc(i.status) + '">' +
            (i.status === 'claimed' ? 'Relist' : 'Mark claimed') + '</button></td>' +
        '</tr>';
      });

      var orderRows = orders.map(function (ord) {
        var paid = ord.status !== 'pending';
        return '<tr>' +
          '<td><b>' + esc(ord.code) + '</b></td>' +
          '<td>' + esc(ord.title) + '</td>' +
          '<td>' + esc(ord.buyer) + '</td>' +
          '<td>' + esc(ord.address) + '</td>' +
          '<td>' + money(ord.fee) + '</td>' +
          '<td>' + (paid ? '<span class="tag ok">paid</span>' : '<span class="tag warn">unpaid</span>') +
            (ord.channel ? '<br><small class="muted">' + esc(ord.channel) + '</small>' : '') + '</td>' +
          '<td>' + esc(ord.date) + '</td>' +
          '<td>' + (paid ? '' : '<button class="mini-btn" data-confirm="' + esc(ord.code) + '">Mark money in</button>') + '</td>' +
        '</tr>';
      });

      app.innerHTML =
        '<div class="admin-head">' +
          '<div><span class="kicker">CONTROL ROOM</span><h1>Loopdey admin</h1></div>' +
        '</div>' +
        '<div class="stat-grid">' +
          '<div class="stat"><span>Users</span><b>' + num(o.users) + '</b></div>' +
          '<div class="stat"><span>Items listed</span><b>' + num(o.items) + '</b></div>' +
          '<div class="stat"><span>Available now</span><b>' + num(o.available) + '</b></div>' +
          '<div class="stat"><span>Deliveries paid</span><b>' + num(o.orders) + '</b></div>' +
          '<div class="stat"><span>Awaiting payment</span><b>' + num(o.pending) + '</b></div>' +
          '<div class="stat"><span>Delivery money</span><b>' + money(o.revenue) + '</b></div>' +
          '<div class="stat"><span>Points redeemed</span><b>' + num(o.pointsOut) + '</b></div>' +
        '</div>' +
        '<div class="panel"><h2>Bank transfer account</h2>' +
          '<p class="muted" style="font-size:13px;margin-bottom:14px">Buyers see these details when they pick bank transfer. Fill all three boxes, then press Save.</p>' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;max-width:780px">' +
            bankInput('tbBank', 'Bank name', bank.bank, 'Kuda') +
            bankInput('tbNumber', 'Account number', bank.accountNumber, '0123456789') +
            bankInput('tbName', 'Account name', bank.accountName, 'LOOPDEY LTD') +
          '</div>' +
          '<button class="btn btn-green btn-sm" data-save-bank="1" style="margin-top:16px">Save bank account</button>' +
          '<p class="muted" style="margin-top:10px;font-size:13px" id="bankStatus">' +
            (bank.ready ? 'Bank transfer is on. Buyers can see these details now.' : 'Bank transfer is off until you fill all three boxes.') +
          '</p>' +
        '</div>' +
        '<div class="panel"><h2>Users</h2>' +
          table(['Name', 'Area', 'Role', 'Balance', 'Earned', 'Given / claimed', ''], userRows, 'No users yet.') +
        '</div>' +
        '<div class="panel"><h2>Items</h2>' +
          table(['Item', 'Category', 'Donor', 'Pickup', 'Delivery', 'Status', ''], itemRows, 'No items yet.') +
        '</div>' +
        '<div class="panel"><h2>Deliveries</h2>' +
          table(['Order', 'Item', 'Claimer', 'Drop-off', 'Fee', 'Payment', 'Date', ''], orderRows, 'No deliveries yet.') +
        '</div>';

      app.addEventListener('click', handleClick);
    }).catch(function (err) {
      if (err.status === 403 || err.status === 401) {
        loginScreen('Log in with an admin account.');
        return;
      }
      app.innerHTML = '<div class="panel"><p class="muted">' + esc(err.message) + '</p></div>';
    });
  }

  function handleClick(e) {
    var addBtn = e.target.closest('[data-add-points]');
    if (addBtn) {
      api('/admin/users/' + encodeURIComponent(addBtn.dataset.addPoints) + '/points', {
        method: 'POST',
        body: { amount: 100 }
      }).then(function () {
        toast('100 LP added.');
        render();
      }).catch(function (err) { toast(err.message); });
      return;
    }

    var saveBankBtn = e.target.closest('[data-save-bank]');
    if (saveBankBtn) {
      var bank = document.getElementById('tbBank').value.trim();
      var accountNumber = document.getElementById('tbNumber').value.trim();
      var accountName = document.getElementById('tbName').value.trim();
      if (!bank || !accountNumber || !accountName) {
        toast('Fill all three boxes first.');
        return;
      }
      api('/admin/settings', {
        method: 'POST',
        body: { bank: bank, accountNumber: accountNumber, accountName: accountName }
      }).then(function () {
        toast('Bank account saved.');
        render();
      }).catch(function (err) { toast(err.message); });
      return;
    }

    var confirmBtn = e.target.closest('[data-confirm]');
    if (confirmBtn) {
      if (!window.confirm('Has the money landed in the Loopdey account for ' + confirmBtn.dataset.confirm + '?')) return;
      api('/admin/orders/' + encodeURIComponent(confirmBtn.dataset.confirm) + '/confirm', { method: 'POST' })
        .then(function () {
          toast('Marked as paid.');
          render();
        })
        .catch(function (err) { toast(err.message); });
      return;
    }

    var toggleBtn = e.target.closest('[data-toggle]');
    if (toggleBtn) {
      var next = toggleBtn.dataset.status === 'claimed' ? 'available' : 'claimed';
      api('/admin/items/' + encodeURIComponent(toggleBtn.dataset.toggle) + '/status', {
        method: 'POST',
        body: { status: next }
      }).then(function () {
        toast('Item updated.');
        render();
      }).catch(function (err) { toast(err.message); });
    }
  }

  logoutBtn.addEventListener('click', function () {
    api('/auth/logout', { method: 'POST' }).then(function () {
      loginScreen('Logged out.');
    });
  });

  render();
})();
