import {
  auth,
  db,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  collection,
  doc,
  getDoc,
  updateDoc,
  query,
  orderBy,
  onSnapshot
} from "./firebase-init.js";

document.addEventListener('DOMContentLoaded', () => {

  /* ============ ELEMENTS ============ */
  const loginGate = document.getElementById('loginGate');
  const notAuthorized = document.getElementById('notAuthorized');
  const dashboard = document.getElementById('dashboard');

  const loginForm = document.getElementById('loginForm');
  const loginStatus = document.getElementById('loginStatus');
  const loginSubmitBtn = document.getElementById('loginSubmitBtn');

  const adminEmailEl = document.getElementById('adminEmail');
  const logoutBtn = document.getElementById('logoutBtn');
  const notAuthorizedLogoutBtn = document.getElementById('notAuthorizedLogoutBtn');

  const statDay = document.getElementById('statDay');
  const statWeek = document.getElementById('statWeek');
  const statMonth = document.getElementById('statMonth');
  const statYear = document.getElementById('statYear');
  const deltaDay = document.getElementById('deltaDay');
  const deltaWeek = document.getElementById('deltaWeek');
  const deltaMonth = document.getElementById('deltaMonth');
  const deltaYear = document.getElementById('deltaYear');

  const periodToggle = document.getElementById('periodToggle');
  const statusFilter = document.getElementById('statusFilter');
  const bookingsBody = document.getElementById('bookingsBody');
  const bookingCount = document.getElementById('bookingCount');
  const chartCanvas = document.getElementById('growthChart');

  let allBookings = [];
  let unsubscribeBookings = null;
  let currentRange = 'daily';
  let currentStatusFilter = 'all';
  let chartInstance = null;

  /* ============ DATE HELPERS ============ */
  const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfWeek = d => { const x = startOfDay(d); const day = x.getDay(); const diff = day === 0 ? 6 : day - 1; return addDays(x, -diff); };
  const addWeeks = (d, n) => addDays(d, n * 7);
  const startOfMonth = d => new Date(d.getFullYear(), d.getMonth(), 1);
  const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
  const startOfYear = d => new Date(d.getFullYear(), 0, 1);
  const addYears = (d, n) => new Date(d.getFullYear() + n, 0, 1);

  function countInRange(start, end) {
    return allBookings.filter(b => b.createdAtDate && b.createdAtDate >= start && b.createdAtDate < end).length;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
  }

  function friendlyAuthError(err) {
    const code = err && err.code ? err.code : '';
    if (code.includes('user-not-found') || code.includes('invalid-credential') || code.includes('wrong-password')) {
      return 'No account matches that email and password.';
    }
    if (code.includes('too-many-requests')) return 'Too many attempts — try again shortly.';
    return 'Something went wrong. Please try again.';
  }

  /* ============ GATE STATES ============ */
  function showLoginGate() {
    loginGate.hidden = false;
    notAuthorized.hidden = true;
    dashboard.hidden = true;
    adminEmailEl.hidden = true;
    logoutBtn.hidden = true;
  }

  function showNotAuthorized(user) {
    loginGate.hidden = true;
    notAuthorized.hidden = false;
    dashboard.hidden = true;
    adminEmailEl.hidden = false;
    adminEmailEl.textContent = user.email;
    logoutBtn.hidden = false;
  }

  function showDashboard(user) {
    loginGate.hidden = true;
    notAuthorized.hidden = true;
    dashboard.hidden = false;
    adminEmailEl.hidden = false;
    adminEmailEl.textContent = user.email;
    logoutBtn.hidden = false;
  }

  /* ============ AUTH ============ */
  onAuthStateChanged(auth, async (user) => {
    if (unsubscribeBookings) {
      unsubscribeBookings();
      unsubscribeBookings = null;
    }

    if (!user) {
      showLoginGate();
      return;
    }

    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      if (adminSnap.exists()) {
        showDashboard(user);
        subscribeBookings();
      } else {
        showNotAuthorized(user);
      }
    } catch (err) {
      showNotAuthorized(user);
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    loginSubmitBtn.disabled = true;
    loginStatus.textContent = 'Signing in…';
    loginStatus.classList.remove('logged-in');

    try {
      await signInWithEmailAndPassword(auth, email, password);
      loginStatus.textContent = '';
    } catch (err) {
      loginStatus.textContent = friendlyAuthError(err);
    } finally {
      loginSubmitBtn.disabled = false;
    }
  });

  logoutBtn.addEventListener('click', () => signOut(auth));
  notAuthorizedLogoutBtn.addEventListener('click', () => signOut(auth));

  /* ============ BOOKINGS SUBSCRIPTION ============ */
  function subscribeBookings() {
    const q = query(collection(db, 'bookings'), orderBy('createdAt', 'desc'));
    unsubscribeBookings = onSnapshot(q, (snap) => {
      allBookings = snap.docs.map(d => {
        const data = d.data();
        return {
          id: d.id,
          ...data,
          createdAtDate: (data.createdAt && data.createdAt.toDate) ? data.createdAt.toDate() : null
        };
      });
      renderStats();
      renderChart();
      renderTable();
    }, (err) => {
      bookingsBody.innerHTML = `<tr><td colspan="6" class="empty-row">Couldn't load bookings: ${escapeHtml(err.message)}</td></tr>`;
    });
  }

  /* ============ GROWTH STATS ============ */
  function formatDelta(el, current, previous, label) {
    let text, cls;
    if (previous === 0 && current === 0) {
      text = `No bookings vs ${label}`;
      cls = '';
    } else if (previous === 0) {
      text = `+${current} vs ${label} (from 0)`;
      cls = 'up';
    } else {
      const pct = Math.round(((current - previous) / previous) * 100);
      if (pct === 0) {
        text = `No change vs ${label}`;
        cls = '';
      } else {
        text = `${pct > 0 ? '+' : ''}${pct}% vs ${label}`;
        cls = pct > 0 ? 'up' : 'down';
      }
    }
    el.textContent = text;
    el.className = 'growth-delta' + (cls ? ' ' + cls : '');
  }

  function renderStats() {
    const now = new Date();

    const todayStart = startOfDay(now);
    const dayCur = countInRange(todayStart, addDays(todayStart, 1));
    const dayPrev = countInRange(addDays(todayStart, -1), todayStart);
    statDay.textContent = dayCur;
    formatDelta(deltaDay, dayCur, dayPrev, 'yesterday');

    const weekStart = startOfWeek(now);
    const weekCur = countInRange(weekStart, addWeeks(weekStart, 1));
    const weekPrev = countInRange(addWeeks(weekStart, -1), weekStart);
    statWeek.textContent = weekCur;
    formatDelta(deltaWeek, weekCur, weekPrev, 'last week');

    const monthStart = startOfMonth(now);
    const monthCur = countInRange(monthStart, addMonths(monthStart, 1));
    const monthPrev = countInRange(addMonths(monthStart, -1), monthStart);
    statMonth.textContent = monthCur;
    formatDelta(deltaMonth, monthCur, monthPrev, 'last month');

    const yearStart = startOfYear(now);
    const yearCur = countInRange(yearStart, addYears(yearStart, 1));
    const yearPrev = countInRange(addYears(yearStart, -1), yearStart);
    statYear.textContent = yearCur;
    formatDelta(deltaYear, yearCur, yearPrev, 'last year');
  }

  /* ============ TREND CHART ============ */
  function buildBuckets(range) {
    const now = new Date();
    const buckets = [];

    if (range === 'daily') {
      const start = startOfDay(now);
      for (let i = 13; i >= 0; i--) {
        const bStart = addDays(start, -i);
        buckets.push({ label: bStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), start: bStart, end: addDays(bStart, 1) });
      }
    } else if (range === 'weekly') {
      const start = startOfWeek(now);
      for (let i = 7; i >= 0; i--) {
        const bStart = addWeeks(start, -i);
        buckets.push({ label: 'Wk of ' + bStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), start: bStart, end: addWeeks(bStart, 1) });
      }
    } else if (range === 'monthly') {
      const start = startOfMonth(now);
      for (let i = 11; i >= 0; i--) {
        const bStart = addMonths(start, -i);
        buckets.push({ label: bStart.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }), start: bStart, end: addMonths(bStart, 1) });
      }
    } else {
      const start = startOfYear(now);
      for (let i = 4; i >= 0; i--) {
        const bStart = addYears(start, -i);
        buckets.push({ label: String(bStart.getFullYear()), start: bStart, end: addYears(bStart, 1) });
      }
    }
    return buckets;
  }

  function renderChart() {
    if (typeof Chart === 'undefined') return;
    const buckets = buildBuckets(currentRange);
    const labels = buckets.map(b => b.label);
    const data = buckets.map(b => countInRange(b.start, b.end));

    if (chartInstance) chartInstance.destroy();
    chartInstance = new Chart(chartCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Bookings',
          data,
          backgroundColor: 'rgba(240,147,43,0.55)',
          borderColor: 'rgba(240,147,43,1)',
          borderWidth: 1,
          borderRadius: 5,
          maxBarThickness: 38
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: '#17130F', borderColor: '#33291E', borderWidth: 1, padding: 10 }
        },
        scales: {
          x: { ticks: { color: '#A79A87', font: { family: 'JetBrains Mono', size: 11 } }, grid: { color: '#241E17' } },
          y: { beginAtZero: true, ticks: { color: '#A79A87', precision: 0 }, grid: { color: '#241E17' } }
        }
      }
    });
  }

  periodToggle.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    currentRange = btn.dataset.range;
    Array.from(periodToggle.children).forEach(c => c.setAttribute('aria-pressed', c === btn ? 'true' : 'false'));
    renderChart();
  });

  /* ============ BOOKINGS TABLE ============ */
  statusFilter.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    currentStatusFilter = btn.dataset.status;
    Array.from(statusFilter.children).forEach(c => c.setAttribute('aria-pressed', c === btn ? 'true' : 'false'));
    renderTable();
  });

  function renderTable() {
    const filtered = currentStatusFilter === 'all'
      ? allBookings
      : allBookings.filter(b => (b.status || 'pending') === currentStatusFilter);

    bookingCount.textContent = `${filtered.length} ${filtered.length === 1 ? 'booking' : 'bookings'}`;

    if (!filtered.length) {
      bookingsBody.innerHTML = '<tr><td colspan="6" class="empty-row">No bookings match this filter yet.</td></tr>';
      return;
    }

    bookingsBody.innerHTML = filtered.map(b => {
      const submitted = b.createdAtDate
        ? b.createdAtDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : 'Just now';
      const status = b.status || 'pending';

      return `
        <tr>
          <td class="ref-cell">${escapeHtml(b.ref || '—')}</td>
          <td>
            <span class="client-name">${escapeHtml(b.name || '—')}</span>
            <span class="client-email">${escapeHtml(b.email || '')}</span>
            ${b.details ? `<span class="details-preview" title="${escapeHtml(b.details)}">${escapeHtml(b.details)}</span>` : ''}
          </td>
          <td>${escapeHtml(b.serviceLabel || 'Unspecified')}</td>
          <td>${b.startDate ? escapeHtml(b.startDate) : '—'}</td>
          <td>${submitted}</td>
          <td>
            <span class="status-pill status-${status}">${status}</span><br>
            <select class="status-select" data-id="${b.id}">
              <option value="pending" ${status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="confirmed" ${status === 'confirmed' ? 'selected' : ''}>Confirmed</option>
              <option value="completed" ${status === 'completed' ? 'selected' : ''}>Completed</option>
              <option value="cancelled" ${status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
            </select>
          </td>
        </tr>
      `;
    }).join('');

    bookingsBody.querySelectorAll('.status-select').forEach(sel => {
      sel.addEventListener('change', async (e) => {
        const id = e.target.dataset.id;
        const newStatus = e.target.value;
        try {
          await updateDoc(doc(db, 'bookings', id), { status: newStatus });
        } catch (err) {
          alert('Could not update status: ' + err.message);
        }
      });
    });
  }
});
