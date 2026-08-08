import {
  auth,
  db,
  googleProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  signOut,
  collection,
  addDoc,
  doc,
  getDoc,
  setDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  serverTimestamp
} from "./firebase-init.js";

document.addEventListener('DOMContentLoaded', () => {

  /* ============ ELEMENTS ============ */
  const chips = Array.from(document.querySelectorAll('.chip'));
  const authOverlay = document.getElementById('authOverlay');
  const form = document.getElementById('bookingForm');
  const confirmPanel = document.getElementById('confirmPanel');
  const refCode = document.getElementById('refCode');
  const noteForm = document.getElementById('clientNoteForm');
  const noteList = document.getElementById('clientNotesList');
  const notesStorageKey = 'zorootech-client-notes';

  let selectedService = null;
  let guestApproved = false;
  let modalIntent = null;
  let pendingService = null;
  let currentUser = null;
  let unsubscribeMyBookings = null;
  let authMode = 'signin';
  let pendingBookingSubmit = false;

  closeAuthModal();
  const authClose = document.getElementById('authClose');
  const authModalTitle = document.getElementById('authModalTitle');
  const authModalSub = document.getElementById('authModalSub');
  const signinForm = document.getElementById('signinForm');
  const signinStatus = document.getElementById('signinStatus');
  const signupForm = document.getElementById('signupForm');
  const signupStatus = document.getElementById('signupStatus');
  const guestContinue = document.getElementById('guestContinue');
  const accountPill = document.getElementById('accountPill');
  const googleSignIn = document.getElementById('googleSignIn');
  const forgotPassword = document.getElementById('forgotPassword');
  const authSwitchBtn = document.getElementById('authSwitchBtn');
  const authSwitchText = document.getElementById('authSwitchText');
  const inlineLoginBtn = document.getElementById('inlineLoginBtn');

  const myBookingsPanel = document.getElementById('myBookingsPanel');
  const myBookingsList = document.getElementById('myBookingsList');

  const serviceLabels = { web: 'Web Design', sec: 'Cyber Security', gfx: 'Graphic Design' };

  /* ============ TESTIMONIAL NOTES (local, unchanged) ============ */
  function renderNotes() {
    if (!noteList) return;
    let storedNotes = [];
    try {
      storedNotes = JSON.parse(localStorage.getItem(notesStorageKey) || '[]');
    } catch (error) {
      storedNotes = [];
    }
    if (!storedNotes.length) {
      noteList.innerHTML = '<div class="client-note-card empty">No notes yet. Be the first person to leave a comment.</div>';
      return;
    }
    noteList.innerHTML = storedNotes.map(note => `
      <article class="client-note-card">
        <p>"${note.comment}"</p>
        <div class="client-note-meta">
          <strong>${note.name}</strong>
          <span>${note.role || 'Client'} • ${note.date}</span>
        </div>
      </article>
    `).join('');
  }

  if (noteForm) {
    noteForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('clientName').value.trim();
      const role = document.getElementById('clientRole').value.trim();
      const comment = document.getElementById('clientComment').value.trim();
      if (!name || !comment) return;

      const noteEntry = {
        name, role, comment,
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      };
      let storedNotes = [];
      try {
        storedNotes = JSON.parse(localStorage.getItem(notesStorageKey) || '[]');
      } catch (error) {
        storedNotes = [];
      }
      storedNotes.unshift(noteEntry);
      localStorage.setItem(notesStorageKey, JSON.stringify(storedNotes.slice(0, 8)));
      noteForm.reset();
      renderNotes();
    });
  }
  renderNotes();

  /* ============ CHIP / SERVICE SELECTION ============ */
  function selectChip(accent) {
    selectedService = accent;
    chips.forEach(c => c.setAttribute('aria-pressed', c.dataset.accent === accent ? 'true' : 'false'));
  }
  chips.forEach(chip => {
    chip.addEventListener('click', () => selectChip(chip.dataset.accent));
  });

  /* ============ AUTH MODAL ============ */
  function isBookingUnlocked() {
    return !!currentUser || guestApproved;
  }

  function resetAuthForms() {
    signinForm.reset();
    signupForm.reset();
    signinStatus.textContent = '';
    signupStatus.textContent = '';
  }

  function setAuthMode(mode) {
    authMode = mode;
    const isSignup = mode === 'signup';
    signinForm.hidden = isSignup;
    signupForm.hidden = !isSignup;
    authModalTitle.textContent = isSignup ? 'Create account' : 'Welcome back';
    authModalSub.textContent = isSignup ? 'Book faster next time' : 'Sign in to your account';
    authSwitchText.textContent = isSignup ? 'Already have an account?' : "Don't have an account?";
    authSwitchBtn.textContent = isSignup ? 'Sign in' : 'Sign up';
  }

  authSwitchBtn.addEventListener('click', () => setAuthMode(authMode === 'signup' ? 'signin' : 'signup'));
  inlineLoginBtn.addEventListener('click', () => setAuthMode('signin'));

  function openAuthModal(intent) {
    modalIntent = intent;
    resetAuthForms();
    setAuthMode('signin');
    authOverlay.hidden = false;
    authOverlay.style.display = 'flex';
    authOverlay.classList.add('is-visible');
    authOverlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    signinForm.querySelector('input').focus();
  }

  function closeAuthModal() {
    if (authOverlay) {
      authOverlay.hidden = true;
      authOverlay.style.display = 'none';
      authOverlay.classList.remove('is-visible');
      authOverlay.setAttribute('aria-hidden', 'true');
    }
    document.body.style.overflow = '';
    modalIntent = null;
  }

  authClose.addEventListener('click', closeAuthModal);
  authOverlay.addEventListener('click', (e) => {
    if (e.target === authOverlay) closeAuthModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !authOverlay.hidden) closeAuthModal();
  });

  // Password show/hide toggles
  document.querySelectorAll('.pw-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    });
  });

  function goToBookingSection() {
    if (pendingService) selectChip(pendingService);
    pendingService = null;
    document.getElementById('book').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function resolveModal() {
    const intent = modalIntent;
    closeAuthModal();

    if (intent === 'book') {
      if (pendingBookingSubmit) {
        pendingBookingSubmit = false;
        requestAnimationFrame(() => form.requestSubmit());
        return;
      }
      goToBookingSection();
    }
  }

  guestContinue.addEventListener('click', () => {
    guestApproved = true;
    resolveModal();
  });

  signinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('signinEmail').value.trim();
    const password = document.getElementById('signinPassword').value;
    const remember = document.getElementById('rememberMe').checked;
    signinStatus.textContent = 'Signing in…';
    signinStatus.className = 'auth-status';
    try {
      await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
      const cred = await signInWithEmailAndPassword(auth, email, password);
      currentUser = cred.user;
      pendingBookingSubmit = false;
      resolveModal();
    } catch (err) {
      signinStatus.textContent = friendlyAuthError(err);
    }
  });

  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('signupName').value.trim();
    const email = document.getElementById('signupEmail').value.trim();
    const password = document.getElementById('signupPassword').value;
    signupStatus.textContent = 'Creating account…';
    signupStatus.className = 'auth-status';
    try {
      await setPersistence(auth, browserLocalPersistence);
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      currentUser = cred.user;
      pendingBookingSubmit = false;
      await setDoc(doc(db, 'users', cred.user.uid), {
        name, email, createdAt: serverTimestamp()
      });
      resolveModal();
    } catch (err) {
      signupStatus.textContent = friendlyAuthError(err);
    }
  });

  googleSignIn.addEventListener('click', async () => {
    const statusEl = authMode === 'signup' ? signupStatus : signinStatus;
    statusEl.textContent = 'Opening Google sign-in…';
    statusEl.className = 'auth-status';
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      currentUser = cred.user;
      pendingBookingSubmit = false;
      await setDoc(doc(db, 'users', cred.user.uid), {
        name: cred.user.displayName || '',
        email: cred.user.email || '',
        createdAt: serverTimestamp()
      }, { merge: true });
      resolveModal();
    } catch (err) {
      statusEl.textContent = friendlyAuthError(err);
    }
  });

  forgotPassword.addEventListener('click', async () => {
    const email = document.getElementById('signinEmail').value.trim();
    if (!email) {
      signinStatus.textContent = 'Enter your email above first, then click "Forgot password?"';
      signinStatus.className = 'auth-status';
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      signinStatus.textContent = `Password reset email sent to ${email}.`;
      signinStatus.className = 'auth-status ok';
    } catch (err) {
      signinStatus.textContent = friendlyAuthError(err);
      signinStatus.className = 'auth-status';
    }
  });

  function friendlyAuthError(err) {
    const code = err && err.code ? err.code : '';
    if (code.includes('email-already-in-use')) return 'That email already has an account — try signing in instead.';
    if (code.includes('user-not-found') || code.includes('invalid-credential') || code.includes('wrong-password')) return 'No account matches that email and password.';
    if (code.includes('weak-password')) return 'Password should be at least 6 characters.';
    if (code.includes('invalid-email')) return 'That email address doesn\'t look right.';
    if (code.includes('popup-closed-by-user')) return 'Google sign-in was closed before finishing.';
    return 'Something went wrong. Please try again.';
  }

  /* ============ BOOKING GATE ============ */
  document.querySelectorAll('a[href="#book"]').forEach(link => {
    link.addEventListener('click', () => {
      const service = link.dataset.service || null;
      if (service) selectChip(service);
    });
  });

  accountPill.addEventListener('click', () => {
    if (currentUser) {
      signOut(auth);
    } else {
      openAuthModal('account');
    }
  });

  /* ============ AUTH STATE ============ */
  onAuthStateChanged(auth, async (user) => {
    currentUser = user;

    if (unsubscribeMyBookings) {
      unsubscribeMyBookings();
      unsubscribeMyBookings = null;
    }

    if (!user) {
      accountPill.textContent = 'Sign in';
      myBookingsPanel.hidden = true;
      myBookingsList.innerHTML = '';
      return;
    }

    let displayName = user.email;
    try {
      const profile = await getDoc(doc(db, 'users', user.uid));
      if (profile.exists() && profile.data().name) {
        displayName = profile.data().name.split(' ')[0];
        const nameField = document.getElementById('name');
        const emailField = document.getElementById('email');
        if (nameField && !nameField.value) nameField.value = profile.data().name;
        if (emailField && !emailField.value) emailField.value = user.email;
      }
    } catch (err) {
      // profile lookup failing shouldn't block sign-in
    }
    accountPill.textContent = `Hi, ${displayName} · Sign out`;

    myBookingsPanel.hidden = false;
    subscribeMyBookings(user.uid);
  });

  function subscribeMyBookings(uid) {
    const q = query(collection(db, 'bookings'), where('uid', '==', uid), orderBy('createdAt', 'desc'));
    unsubscribeMyBookings = onSnapshot(q, (snap) => {
      if (snap.empty) {
        myBookingsList.innerHTML = '<div class="my-bookings-item">No bookings yet — submit one below.</div>';
        return;
      }
      myBookingsList.innerHTML = snap.docs.map(d => {
        const b = d.data();
        const status = b.status || 'pending';
        return `
          <div class="my-bookings-item">
            <span><span class="ref">${escapeHtml(b.ref || '—')}</span> · ${escapeHtml(b.serviceLabel || 'Unspecified')}</span>
            <span class="mb-status">${escapeHtml(status)}</span>
          </div>`;
      }).join('');
    }, () => {
      myBookingsList.innerHTML = '<div class="my-bookings-item">Couldn\'t load your bookings right now.</div>';
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
  }

  /* ============ BOOKING FORM SUBMIT ============ */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!isBookingUnlocked()) {
      pendingBookingSubmit = true;
      openAuthModal('book');
      return;
    }

    pendingBookingSubmit = false;
    const submitBtn = form.querySelector('button[type="submit"]');

    const name = document.getElementById('name').value.trim();
    const email = document.getElementById('email').value.trim();
    const company = document.getElementById('company').value.trim();
    const startDate = document.getElementById('startDate').value;
    const details = document.getElementById('details').value.trim();
    const serviceLabel = selectedService ? (serviceLabels[selectedService] || 'Unspecified') : 'Unspecified';
    const code = 'ZT-' + Math.random().toString(36).slice(2, 7).toUpperCase();

    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending…';

    try {
      await addDoc(collection(db, 'bookings'), {
        name,
        email,
        company: company || null,
        service: selectedService || null,
        serviceLabel,
        startDate: startDate || null,
        details,
        status: 'pending',
        uid: currentUser ? currentUser.uid : null,
        ref: code,
        createdAt: serverTimestamp()
      });

      refCode.textContent = code;
      confirmPanel.innerHTML = `
        <strong>Booking requested.</strong>
        <p style="margin:8px 0 0;">Reference <span class="ref">${code}</span> — a specialist will confirm your start date within one business day.</p>
      `;
      confirmPanel.classList.add('show');
      confirmPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      form.reset();
      selectChip(null);
      if (currentUser) {
        document.getElementById('name').value = name;
        document.getElementById('email').value = email;
      }
    } catch (err) {
      confirmPanel.innerHTML = `
        <strong>Couldn't send that.</strong>
        <p style="margin:8px 0 0;">${escapeHtml(err.message || 'Please try again in a moment.')}</p>
      `;
      confirmPanel.classList.add('show');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Request booking';
    }
  });
});
