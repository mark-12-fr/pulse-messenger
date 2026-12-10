/* ============================================================
   Pulse Messenger — client application
   SOURCE: src/client/app.ts
   Compiled to public/app.js by `npm run build:client` (tsc).
   Do not edit public/app.js directly — edit this file.
   ============================================================ */
(function () {
    'use strict';
    // Maintenance mode (set in index.html <head>): show only the notice and do
    // no work — no network calls, no splash, no listeners.
    if (window.__MAINTENANCE__)
        return;
    // ---------- backend location ----------
    // "" means same-origin (local dev). In production config.js sets the Render URL.
    const API_BASE = ((window.PULSE_CONFIG && window.PULSE_CONFIG.backendUrl) || '').replace(/\/$/, '');
    // Resolve a media URL: absolute (Supabase) URLs are used as-is, relative ones
    // (local-storage dev) are prefixed with the backend base.
    const mediaUrl = (u) => (!u ? '' : /^https?:\/\//i.test(u) ? u : API_BASE + u);
    // ---------- tiny DOM helpers ----------
    // The default `any` keeps 6k lines of legacy call sites compiling; pass an
    // explicit element type (`$<HTMLInputElement>('#x')`) in new code.
    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
    // ---------- branded intro splash ----------
    // The animated Tea wordmark plays on every open; we never hide the splash
    // before the wordmark has had time to show (~2.4s), so a fast app start
    // still feels like a deliberate, polished intro.
    const splashBootAt = Date.now();
    function hideSplash(immediate) {
        const el = document.getElementById('splash');
        if (!el || el.classList.contains('leave') || el.classList.contains('hidden'))
            return;
        const doHide = () => {
            el.classList.add('leave');
            setTimeout(() => {
                el.classList.add('hidden');
                document.documentElement.classList.remove('resume');
            }, 480);
        };
        if (immediate)
            return doHide();
        const remain = 1950 - (Date.now() - splashBootAt);
        if (remain > 0)
            setTimeout(doHide, remain);
        else
            doHide();
    }
    // ---- deter casual right-click / view-source / inspect (NOT real security) ----
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('keydown', (e) => {
        const k = (e.key || '').toLowerCase();
        if (e.key === 'F12'
            || (e.ctrlKey && !e.shiftKey && k === 'u') // view source
            || ((e.ctrlKey || e.metaKey) && e.shiftKey && (k === 'i' || k === 'j' || k === 'c'))) { // devtools
            e.preventDefault();
        }
    });
    const escapeHtml = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    function initials(name) {
        const parts = String(name || '?').trim().split(/\s+/);
        if (parts.length === 1)
            return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    // A friend's display name, overridden by the user's private nickname if set.
    const friendName = (f) => (f && (f.nickname || f.displayName)) || '';
    // Is it this user's birthday today? (birthday is stored as "MM-DD")
    const isBdayToday = (u) => {
        if (!u || !u.birthday)
            return false;
        const d = new Date();
        return u.birthday === String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    };
    // Subtle haptic feedback (mobile only; no-op where unsupported).
    function haptic(ms = 12) { try {
        if (navigator.vibrate)
            navigator.vibrate(ms);
    }
    catch (e) { } }
    // Lightweight WhatsApp-style formatting on already-escaped text + clickable links.
    function fmtInline(s) {
        s = s
            .replace(/`([^`\n]+)`/g, '<code>$1</code>')
            .replace(/(^|\s)\*(\S(?:[^*\n]*\S)?)\*(?=\s|$|[.,!?;:])/g, '$1<strong>$2</strong>')
            .replace(/(^|\s)_(\S(?:[^_\n]*\S)?)_(?=\s|$|[.,!?;:])/g, '$1<em>$2</em>')
            .replace(/(^|\s)~(\S(?:[^~\n]*\S)?)~(?=\s|$|[.,!?;:])/g, '$1<del>$2</del>');
        const meU = state.me ? String(state.me.username).toLowerCase() : '';
        s = s.replace(/(^|\s)@(\w{2,32})/g, (mm, pre, name) => `${pre}<span class="mention${name.toLowerCase() === meU ? ' mention-me' : ''}">@${name}</span>`);
        return s;
    }
    function formatText(escaped) {
        const urlRe = /(https?:\/\/[^\s<]+)/g;
        let out = '', last = 0, m;
        while ((m = urlRe.exec(escaped))) {
            out += fmtInline(escaped.slice(last, m.index));
            out += `<a href="${m[0]}" target="_blank" rel="noopener" class="msg-link">${m[0]}</a>`;
            last = m.index + m[0].length;
        }
        return out + fmtInline(escaped.slice(last));
    }
    function avatarHtml(user, opts = {}) {
        const cls = opts.cls || '';
        const color = user.avatarColor || '#0084ff';
        const dot = opts.dot === undefined
            ? ''
            : `<span class="dot ${opts.dot ? 'on' : ''}"></span>`;
        const inner = user.avatarUrl
            ? `<img class="av-img" src="${escapeHtml(mediaUrl(user.avatarUrl))}" alt="" loading="lazy" />`
            : escapeHtml(initials(user.displayName));
        const frame = user.frame ? ' af-' + String(user.frame).replace(/[^a-z]/g, '') : '';
        const mood = (user.mood && opts.mood !== false) ? `<span class="av-mood">${escapeHtml(user.mood)}</span>` : '';
        return `<div class="avatar ${cls}${frame}" style="background:${color}">${inner}${dot}${mood}</div>`;
    }
    function fmtTime(iso) {
        const d = new Date(iso);
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    function dayLabel(iso) {
        const d = new Date(iso);
        const today = new Date();
        const y = new Date();
        y.setDate(today.getDate() - 1);
        if (d.toDateString() === today.toDateString())
            return 'Today';
        if (d.toDateString() === y.toDateString())
            return 'Yesterday';
        return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    }
    function lastSeenText(user) {
        if (user.online)
            return 'Active now';
        if (!user.lastSeen)
            return 'Offline';
        const diff = Date.now() - new Date(user.lastSeen).getTime();
        const min = Math.floor(diff / 60000);
        if (min < 1)
            return 'Active just now';
        if (min < 60)
            return `Active ${min}m ago`;
        const hr = Math.floor(min / 60);
        if (hr < 24)
            return `Active ${hr}h ago`;
        return `Active ${dayLabel(user.lastSeen)}`;
    }
    function fmtSize(bytes) {
        if (!bytes && bytes !== 0)
            return '';
        if (bytes < 1024)
            return bytes + ' B';
        if (bytes < 1024 * 1024)
            return (bytes / 1024).toFixed(0) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }
    // ---------- state ----------
    const state = {
        token: localStorage.getItem('pulse_token') || null,
        me: null,
        socket: null,
        activeTab: 'chats',
        friends: new Map(), // id -> friend
        conversations: new Map(), // convId -> {id, friend, lastMessage, unread}
        requests: { incoming: [], outgoing: [] },
        current: null, // {conversationId, peer}
        messages: [],
        attachment: null,
        replyTo: null,
        editing: null,
        partnerLastRead: 0,
        peerTypingTimer: null,
        sendTypingTimer: null,
        isTypingSent: false,
        starredIds: new Set(), // message ids I starred (loaded after login)
        showArchived: false, // archived section expanded in the chat list?
    };
    async function api(path, { method = 'GET', body, raw } = {}) {
        const headers = {};
        if (state.token)
            headers.Authorization = 'Bearer ' + state.token;
        let payload = body;
        if (body && !raw) {
            headers['Content-Type'] = 'application/json';
            payload = JSON.stringify(body);
        }
        let res;
        try {
            res = await fetch(API_BASE + path, { method, headers, body: payload });
        }
        catch (netErr) {
            // fetch rejects when the connection can't be made — typically the Render
            // free tier still cold-starting from sleep. Tag it so callers can wait
            // and retry instead of treating it as a hard failure.
            const e = new Error('Server is waking up — please try again.');
            e.coldStart = true;
            throw e;
        }
        // 502/503/504 come back from the platform while the app is still booting.
        if (res.status === 502 || res.status === 503 || res.status === 504) {
            const e = new Error('Server is waking up — please try again.');
            e.coldStart = true;
            throw e;
        }
        let data = null;
        try {
            data = await res.json();
        }
        catch { /* no body */ }
        if (!res.ok)
            throw new Error((data && data.error) || 'Something went wrong.');
        return data;
    }
    // Ping the health endpoint until the backend answers. Render's free tier can
    // take ~30-60s to wake from sleep, so we poll patiently. Resolves true once
    // it's up, false on timeout.
    async function waitForServer(maxMs = 90000) {
        const started = Date.now();
        while (Date.now() - started < maxMs) {
            try {
                const ctrl = new AbortController();
                const t = setTimeout(() => ctrl.abort(), 8000);
                const res = await fetch(API_BASE + '/api/health', { cache: 'no-store', signal: ctrl.signal });
                clearTimeout(t);
                if (res.ok)
                    return true;
            }
            catch (e) { /* still asleep */ }
            await new Promise((r) => setTimeout(r, 2500));
        }
        return false;
    }
    // ============================================================
    // AUTH
    // ============================================================
    const authScreen = $('#auth-screen');
    const appScreen = $('#app-screen');
    function setAuthMode(mode) {
        authScreen.dataset.mode = mode;
        $$('.auth-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
        $('#auth-submit').textContent = mode === 'login' ? 'Log in' : 'Create account';
        showAuthError('');
        const f = $('#auth-form');
        if (f) {
            f.classList.remove('mode-anim');
            void f.offsetWidth;
            f.classList.add('mode-anim');
        }
    }
    // Auth feedback shows as a top-right toast (outside the card), auto-dismiss 3s.
    function showAuthMsg(msg, type = 'error') {
        if (!msg)
            return;
        toast(type === 'success' ? '✅' : '⚠️', msg, '');
    }
    function showAuthError(msg) { showAuthMsg(msg, 'error'); }
    $$('.auth-tab').forEach((b) => b.addEventListener('click', () => setAuthMode(b.dataset.mode)));
    $$('[data-switch]').forEach((a) => a.addEventListener('click', (e) => {
        e.preventDefault();
        setAuthMode(a.dataset.switch);
    }));
    $('#auth-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const mode = authScreen.dataset.mode || 'login';
        const username = $('#f-username').value.trim();
        const password = $('#f-password').value;
        const displayName = $('#f-displayname').value.trim();
        const submit = $('#auth-submit');
        submit.disabled = true;
        const doAuth = () => mode === 'register'
            ? api('/api/register', { method: 'POST', body: { username, displayName, password } })
            : api('/api/login', { method: 'POST', body: { username, password } });
        try {
            let data;
            try {
                data = await doAuth();
            }
            catch (err) {
                // Server asleep (Render free tier)? Wait for it to wake, then retry
                // once so the user doesn't have to tap Log in again.
                if (!err || !err.coldStart)
                    throw err;
                showAuthMsg('Waking the server… this can take up to a minute.', 'info');
                const up = await waitForServer();
                if (!up)
                    throw new Error('Server is taking longer than usual — please try again.');
                data = await doAuth();
            }
            state.token = data.token;
            localStorage.setItem('pulse_token', data.token);
            state.me = data.user;
            showAuthMsg(mode === 'register' ? 'Account created!' : 'Welcome back!', 'success');
            await enterApp();
        }
        catch (err) {
            showAuthError(err.message);
        }
        finally {
            submit.disabled = false;
        }
    });
    // Wipe everything the previous account rendered so nothing flashes when the
    // next account (or a brand-new sign-up) logs in.
    function clearAppUI() {
        ['#tab-chats', '#tab-friends', '#tab-requests', '#search-results', '#messages'].forEach((sel) => {
            const el = $(sel);
            if (el)
                el.innerHTML = '';
        });
        const ca = $('#chat-active');
        if (ca)
            ca.classList.add('hidden');
        const ce = $('#chat-empty');
        if (ce)
            ce.classList.remove('hidden');
        const meName = $('#me-name');
        if (meName)
            meName.textContent = '';
        const meUser = $('#me-username');
        if (meUser)
            meUser.textContent = '';
        const meAv = document.querySelector('.me .avatar');
        if (meAv) {
            meAv.innerHTML = '';
            meAv.style.background = 'transparent';
        }
        const si = $('#search-input');
        if (si)
            si.value = '';
        const sr = $('#search-results');
        if (sr)
            sr.classList.add('hidden');
    }
    function logout() {
        if (state.socket)
            state.socket.disconnect();
        localStorage.removeItem('pulse_token');
        Object.assign(state, {
            token: null, me: null, socket: null, friends: new Map(),
            conversations: new Map(), requests: { incoming: [], outgoing: [] },
            current: null, messages: [], attachment: null,
        });
        clearAppUI();
        conversationsReady = false;
        pendingOpenConv = null;
        try {
            if ('clearAppBadge' in navigator)
                navigator.clearAppBadge().catch(() => { });
        }
        catch (e) { }
        hideSplash(true);
        appScreen.classList.add('hidden');
        authScreen.classList.remove('hidden');
        setAuthMode('login');
        $('#auth-form').reset();
    }
    // Ask before logging out (no accidental one-tap sign-out).
    function confirmLogout() {
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.innerHTML = `
      <div class="modal-card confirm-card">
        <div class="confirm-ic">${IC.logout}</div>
        <h3>Log out?</h3>
        <p class="confirm-text">Are you sure you want to log out of Tea?</p>
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Cancel</button>
          <button class="btn-danger" id="cl-yes">Log out</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay || e.target.closest('[data-cancel]'))
                return close();
            if (e.target.closest('#cl-yes')) {
                close();
                logout();
            }
        });
    }
    function openChangePassword() {
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.innerHTML = `
      <div class="modal-card">
        <h3>Change password</h3>
        <div class="field"><label>Current password</label><input type="password" id="cp-cur" autocomplete="current-password"></div>
        <div class="field"><label>New password</label><input type="password" id="cp-new" autocomplete="new-password"></div>
        <div class="field"><label>Confirm new password</label><input type="password" id="cp-confirm" autocomplete="new-password"></div>
        <div id="cp-err" class="auth-error"></div>
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Cancel</button>
          <button class="btn-primary" id="cp-save">Update</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-cancel]'))
            close(); });
        const errBox = overlay.querySelector('#cp-err');
        overlay.querySelector('#cp-save').addEventListener('click', async () => {
            const cur = overlay.querySelector('#cp-cur').value;
            const nw = overlay.querySelector('#cp-new').value;
            const cf = overlay.querySelector('#cp-confirm').value;
            const btn = overlay.querySelector('#cp-save');
            const fail = (m) => { errBox.textContent = m; errBox.classList.add('error', 'show'); };
            if (nw.length < 6)
                return fail('New password must be at least 6 characters.');
            if (nw !== cf)
                return fail('New passwords do not match.');
            btn.disabled = true;
            try {
                const r = await api('/api/me/password', { method: 'POST', body: { currentPassword: cur, newPassword: nw } });
                if (r.token) {
                    state.token = r.token;
                    localStorage.setItem('pulse_token', r.token);
                }
                close();
                toast('✅', 'Password changed', 'Other devices were signed out');
            }
            catch (e2) {
                fail(e2.message);
                btn.disabled = false;
            }
        });
    }
    function openInvite() {
        if (!state.me)
            return;
        const link = location.origin + '/?add=' + encodeURIComponent(state.me.username);
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.innerHTML = `
      <div class="modal-card invite-card">
        <h3>Invite a friend</h3>
        <p class="confirm-text">Scan the code or share your link — they can add you on Tea in one tap.</p>
        <div class="invite-qr" id="invite-qr"></div>
        <div class="invite-link" id="invite-link">${escapeHtml(link)}</div>
        <div class="modal-actions">
          <button class="btn-soft" id="invite-copy">Copy link</button>
          <button class="btn-primary" id="invite-share">Share</button>
        </div>
        <button class="mm-act" data-cancel="1" style="margin-top:10px">Close</button>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        try {
            if (window.qrcode) {
                const qr = window.qrcode(0, 'M');
                qr.addData(link);
                qr.make();
                overlay.querySelector('#invite-qr').innerHTML = qr.createImgTag(5, 12);
            }
            else {
                overlay.querySelector('#invite-qr').remove();
            }
        }
        catch (e) {
            const q = overlay.querySelector('#invite-qr');
            if (q)
                q.remove();
        }
        overlay.addEventListener('click', async (e) => {
            if (e.target === overlay || e.target.closest('[data-cancel]'))
                return close();
            if (e.target.closest('#invite-copy')) {
                try {
                    await navigator.clipboard.writeText(link);
                    toast('✅', 'Copied', 'Invite link copied');
                }
                catch (_) {
                    toast('⚠️', 'Copy this link', link);
                }
                return;
            }
            if (e.target.closest('#invite-share')) {
                try {
                    if (navigator.share)
                        await navigator.share({ title: 'Tea 🍵', text: 'Add me on Tea', url: link });
                    else {
                        await navigator.clipboard.writeText(link);
                        toast('✅', 'Copied', 'Invite link copied');
                    }
                }
                catch (_) { }
                return;
            }
        });
    }
    function confirmLogoutOthers() {
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.innerHTML = `
      <div class="modal-card confirm-card">
        <div class="confirm-ic">${IC.devices}</div>
        <h3>Log out other devices?</h3>
        <p class="confirm-text">You'll stay signed in here. Every other phone, tablet and computer will be signed out of Tea.</p>
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Cancel</button>
          <button class="btn-danger" id="lo-yes">Log out others</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', async (e) => {
            if (e.target === overlay || e.target.closest('[data-cancel]'))
                return close();
            if (e.target.closest('#lo-yes')) {
                const btn = overlay.querySelector('#lo-yes');
                btn.disabled = true;
                try {
                    const r = await api('/api/me/logout-others', { method: 'POST' });
                    if (r.token) {
                        state.token = r.token;
                        localStorage.setItem('pulse_token', r.token);
                    }
                    close();
                    toast('✅', 'Done', 'Other devices were signed out');
                }
                catch (e2) {
                    toast('⚠️', 'Error', e2.message);
                    btn.disabled = false;
                }
            }
        });
    }
    $('#logout-btn').addEventListener('click', confirmLogout);
    // Show / hide password on the login & sign-up form
    (function () {
        const tog = document.getElementById('pw-toggle');
        const pw = document.getElementById('f-password');
        if (!tog || !pw)
            return;
        const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
        const EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 4.2A10.9 10.9 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-3 3.9M6.6 6.6A18.6 18.6 0 0 0 2 11s3.5 7 10 7a10.8 10.8 0 0 0 4.4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m2 2 20 20"/></svg>';
        tog.innerHTML = EYE;
        tog.addEventListener('click', () => {
            const show = pw.type === 'password';
            pw.type = show ? 'text' : 'password';
            tog.innerHTML = show ? EYE_OFF : EYE;
            tog.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
            pw.focus();
        });
    })();
    // ============================================================
    // ENTER APP
    // ============================================================
    async function enterApp() {
        clearAppUI();
        authScreen.classList.add('hidden');
        hideSplash();
        appScreen.classList.remove('hidden');
        // header
        renderMeHeader();
        loadOutbox();
        // show a shimmer placeholder immediately so the list feels instant
        showChatsSkeleton();
        connectSocket();
        await Promise.all([loadFriends(), loadConversations(), loadRequests(), loadStatusFeed()]);
        renderAll();
        showActivePanel();
        conversationsReady = true;
        if (pendingOpenConv) {
            openConversationById(pendingOpenConv);
            pendingOpenConv = null;
        }
        if (pendingAdd) {
            const u = pendingAdd;
            pendingAdd = null;
            searchInput.value = u;
            $('#search-clear').classList.remove('hidden');
            doSearch(u);
        }
        // Check for pending call from push notification
        if (pendingCallData) {
            const pd = pendingCallData;
            pendingCallData = null;
            showIncomingCallFromPush(pd);
        }
        else {
            // Also check server for any pending call offer
            api('/api/call/pending').then((r) => {
                if (r && r.call && r.call.fromUserId && !activeCall)
                    showIncomingCallFromPush(r.call);
            }).catch(() => { });
        }
        // Auto-enable push notifications on every load
        setTimeout(async () => {
            const st = await pushState();
            if (st === 'off') {
                await enablePush();
            }
        }, 3000);
        // Pre-fetch reels so they're ready when user opens the view.
        // (The reels module owns its state; hand the data over via its setter.)
        api('/api/reels').then((data) => {
            if (window.__seedReels)
                window.__seedReels(data);
        }).catch(() => { });
        // Which messages have I starred? (drives the ⭐ marker + menu label)
        api('/api/starred/ids').then((r) => {
            state.starredIds = new Set((r && r.ids) || []);
        }).catch(() => { });
        // Birthday greetings 🎂 — celebrate friends whose day is today
        try {
            const bdays = Array.from(state.friends.values()).filter(isBdayToday);
            if (bdays.length)
                toast('🎂', 'Birthday today!', bdays.map(friendName).join(', '));
        }
        catch (e) { }
    }
    function showChatsSkeleton() {
        const box = $('#tab-chats');
        if (!box)
            return;
        box.innerHTML = Array.from({ length: 6 }).map(() => `
      <div class="row sk-row">
        <div class="sk sk-av"></div>
        <div class="row-main">
          <div class="sk sk-line" style="width:42%"></div>
          <div class="sk sk-line" style="width:70%;margin-top:9px"></div>
        </div>
      </div>`).join('');
    }
    function showMessagesSkeleton() {
        const box = $('#messages');
        if (!box)
            return;
        const rows = [['in', 'w1'], ['out', 'w2'], ['in', 'w3'], ['in', 'w1'], ['out', 'w2'], ['in', 'w3'], ['out', 'w1']];
        box.innerHTML = `<div class="sk-msgs">${rows
            .map(([s, w]) => `<div class="sk sk-bubble ${s} ${w}"></div>`)
            .join('')}</div>`;
    }
    // Double-tap any message bubble for a quick heart burst. ✨ (visual only)
    function heartBurstAt(x, y) {
        const layer = document.createElement('div');
        layer.className = 'tap-burst';
        layer.style.left = x + 'px';
        layer.style.top = y + 'px';
        const hearts = ['❤️', '💖', '💕', '💗', '🥰'];
        let h = '';
        for (let i = 0; i < 6; i++) {
            const dx = Math.round(Math.random() * 80 - 40);
            const dy = Math.round(-34 - Math.random() * 56);
            const r = Math.round(Math.random() * 70 - 35);
            const delay = (Math.random() * 0.1).toFixed(2);
            h += `<i style="--dx:${dx}px;--dy:${dy}px;--r:${r}deg;animation-delay:${delay}s">${hearts[i % hearts.length]}</i>`;
        }
        layer.innerHTML = h;
        document.body.appendChild(layer);
        setTimeout(() => layer.remove(), 1150);
    }
    document.addEventListener('dblclick', (e) => {
        if (!(e.target.closest && e.target.closest('#messages .msg')))
            return;
        if (window.getSelection && String(window.getSelection()))
            return; // don't fire mid text-selection
        heartBurstAt(e.clientX, e.clientY);
    });
    let _dtLast = 0, _dtX = 0, _dtY = 0;
    document.addEventListener('touchend', (e) => {
        const tp = e.changedTouches && e.changedTouches[0];
        if (!tp)
            return;
        const now = Date.now();
        const near = Math.abs(tp.clientX - _dtX) < 44 && Math.abs(tp.clientY - _dtY) < 44;
        if (now - _dtLast < 320 && near && e.target.closest && e.target.closest('#messages .msg')) {
            heartBurstAt(tp.clientX, tp.clientY);
            _dtLast = 0;
        }
        else {
            _dtLast = now;
            _dtX = tp.clientX;
            _dtY = tp.clientY;
        }
    }, { passive: true });
    function renderMeHeader() {
        const wrap = $('.me');
        wrap.querySelector('.avatar').outerHTML = avatarHtml(state.me);
        $('#me-name').textContent = state.me.displayName;
        $('#me-username').textContent = '@' + state.me.username;
    }
    // ============================================================
    // SOCKET
    // ============================================================
    function connectSocket() {
        const opts = { auth: { token: state.token }, transports: ['websocket', 'polling'], reconnectionDelay: 1000, reconnectionDelayMax: 10000, reconnectionAttempts: Infinity };
        const socket = API_BASE ? io(API_BASE, opts) : io(opts);
        state.socket = socket;
        socket.on('connect', () => {
            socket.emit('presence:active', { active: document.visibilityState !== 'hidden' });
            flushOutbox(); // send anything composed while offline
        });
        socket.on('connect_error', (err) => {
            if (err && String(err.message || '').toLowerCase().includes('unauthorized'))
                logout();
        });
        socket.on('message:new', onMessageNew);
        socket.on('friend:request', onFriendRequest);
        socket.on('friend:accepted', onFriendAccepted);
        socket.on('presence', onPresence);
        socket.on('typing', onTyping);
        socket.on('message:read', onMessageRead);
        socket.on('message:delivered', onMessageDelivered);
        socket.on('message:reaction', onMessageReaction);
        socket.on('message:unsent', onMessageUnsent);
        socket.on('message:consumed', onMessageConsumed);
        socket.on('poll:update', onPollUpdate);
        socket.on('game:update', onGameUpdate);
        socket.on('message:edited', onMessageEdited);
        socket.on('conversation:cleared', onConversationCleared);
        socket.on('conversation:pin', onConversationPin);
        socket.on('conversation:new', onConversationNew);
        socket.on('group:updated', onGroupUpdated);
        socket.on('group:removed', onGroupRemoved);
        socket.on('friend:removed', onFriendRemoved);
        socket.on('user:blocked', (p) => onPeerBlock(p.userId, true));
        socket.on('user:unblocked', (p) => onPeerBlock(p.userId, false));
        registerCallHandlers(socket);
    }
    // The peer blocked/unblocked me. Track it so my composer reflects reality.
    function onPeerBlock(userId, blocked) {
        const f = state.friends.get(userId);
        if (f)
            f.blockedMe = blocked;
        if (state.current && state.current.peer && state.current.peer.id === userId) {
            state.current.peer.blockedMe = blocked;
        }
    }
    // Tell the server when the app is in the foreground vs backgrounded, so it only
    // pushes notifications when you're NOT actively using it.
    document.addEventListener('visibilitychange', () => {
        if (state.socket && state.socket.connected) {
            state.socket.emit('presence:active', { active: document.visibilityState === 'visible' });
        }
    });
    // ============================================================
    // DATA LOADERS
    // ============================================================
    async function loadFriends() {
        const { friends } = await api('/api/friends');
        state.friends = new Map(friends.map((f) => [f.id, f]));
    }
    async function loadConversations() {
        const { conversations } = await api('/api/conversations');
        state.conversations = new Map(conversations.map((c) => [c.id, c]));
    }
    async function loadRequests() {
        state.requests = await api('/api/friends/requests');
    }
    // ---------- offline send queue ----------
    const outboxKey = () => 'tea_outbox_' + (state.me ? state.me.id : '0');
    function loadOutbox() { try {
        state.outbox = JSON.parse(localStorage.getItem(outboxKey()) || '[]');
    }
    catch (e) {
        state.outbox = [];
    } }
    function saveOutbox() { try {
        localStorage.setItem(outboxKey(), JSON.stringify(state.outbox || []));
    }
    catch (e) { } }
    function queueOutbox(payload) { state.outbox = state.outbox || []; state.outbox.push(payload); saveOutbox(); }
    function flushOutbox() {
        if (!state.socket || !state.socket.connected || !(state.outbox && state.outbox.length))
            return;
        const queued = state.outbox;
        state.outbox = [];
        saveOutbox();
        queued.forEach((p) => state.socket.emit('message:send', p, (resp) => {
            if (resp && resp.error)
                toast('⚠️', 'Not sent', resp.error);
        }));
        toast('✅', 'Sent', queued.length > 1 ? `${queued.length} queued messages sent` : 'Queued message sent');
    }
    // ============================================================
    // RENDERING — sidebar
    // ============================================================
    function renderAll() {
        renderChats();
        renderFriends();
        renderRequests();
        updateReqBadge();
    }
    // A display object usable by avatarHtml for either a friend or a group.
    function convAvatar(c) {
        if (c.isGroup) {
            const gr = c.group || {};
            return { displayName: gr.name || 'Group', avatarColor: gr.avatarColor, avatarUrl: gr.avatarUrl };
        }
        return state.friends.get(c.friend.id) || c.friend;
    }
    function convTitle(c) {
        if (c.isGroup)
            return (c.group && c.group.name) || 'Group';
        const f = state.friends.get(c.friend.id) || c.friend;
        return friendName(f);
    }
    function senderFirstName(conv, senderId) {
        const m = (conv.group && conv.group.members || []).find((u) => u.id === senderId);
        return m ? String(m.displayName || '').split(/\s+/)[0] : 'Someone';
    }
    function previewText(msg, conv) {
        if (!msg)
            return conv && conv.isGroup ? 'No messages yet' : '';
        const isGroup = conv && conv.isGroup;
        let who = msg.senderId === state.me.id ? 'You: ' : (isGroup ? senderFirstName(conv, msg.senderId) + ': ' : '');
        if (msg.unsent)
            return (msg.senderId === state.me.id ? 'You' : (isGroup ? senderFirstName(conv, msg.senderId) : '')) + ' unsent a message';
        if (msg.attachmentType === 'image')
            return who + '📷 Photo';
        if (msg.attachmentType === 'video')
            return who + '🎥 Video';
        if (msg.attachmentType === 'audio')
            return who + '🎤 Voice message';
        if (msg.attachmentType === 'location')
            return who + '📍 Location';
        if (msg.attachmentType === 'file')
            return who + '📎 ' + (msg.attachmentName || 'File');
        if (msg.attachmentType === 'game')
            return who + '🎮 Tic-Tac-Toe';
        return who + (msg.body || '');
    }
    function renderChats() {
        updateAppBadge();
        const box = $('#tab-chats');
        const all = Array.from(state.conversations.values()).sort((a, b) => {
            if (!!a.pinned !== !!b.pinned)
                return a.pinned ? -1 : 1; // pinned first
            return (b.lastMessage?.createdAt || '').localeCompare(a.lastMessage?.createdAt || '');
        });
        if (!all.length) {
            box.innerHTML = `<div class="empty-note">No conversations yet.<br>Add a friend and say hi! 👋</div>`;
            return;
        }
        const convs = all.filter((c) => !c.archived);
        const archived = all.filter((c) => !!c.archived);
        // pop the unread badge only when its count actually changed (not on every re-render)
        const prevUnread = renderChatsMemo._unread || new Map();
        const nextUnread = new Map();
        const rowHtml = (c, i) => {
            const isG = !!c.isGroup;
            const au = convAvatar(c);
            const friend = isG ? null : (state.friends.get(c.friend.id) || c.friend);
            const online = isG ? false : !!friend.online;
            const active = state.current && state.current.conversationId === c.id;
            const dotOpt = isG ? {} : { dot: online };
            nextUnread.set(c.id, c.unread || 0);
            const bump = c.unread && prevUnread.get(c.id) !== c.unread;
            const pet = (!isG && c.streak >= 2) ? streakPet(c.streak) : null;
            const streak = pet ? `<span class="streak-pet ${pet.cl}" title="${pet.name} — ${c.streak}-day streak!">${pet.svg}</span>` : '';
            const streakNum = (!isG && c.streak >= 2) ? `<span class="streak-badge">${IC.flame}${c.streak}</span>` : '';
            const bday = (!isG && isBdayToday(friend)) ? '<span class="bday-badge">' + IC.cake + '</span>' : '';
            return `
        <div class="row ${c.unread ? 'unread' : ''} ${active ? 'active' : ''} ${c.pinned ? 'pinned' : ''}" style="--i:${Math.min(i, 12)}" data-open-conv="${c.id}" data-peer="${isG ? '' : friend.id}" data-group="${isG ? '1' : ''}">
          ${isG ? `<span class="av-wrap">${avatarHtml(au, dotOpt)}<span class="grp-badge">${IC.group}</span></span>` : avatarHtml(au, dotOpt)}
          <div class="row-main">
            <div class="row-top">
              <span class="row-name">${c.pinned ? '<span class="row-pin">' + IC.pin + '</span>' : ''}${escapeHtml(convTitle(c))}${pet ? `<span class="row-pet">${streak}</span>` : ''}${streakNum}${bday}</span>
              <span class="row-time">${c.muted ? '<span class="row-mute">' + IC.muted + '</span>' : ''}${c.lastMessage ? fmtTime(c.lastMessage.createdAt) : ''}</span>
            </div>
            <div class="row-top">
              <span class="row-sub">${escapeHtml(previewText(c.lastMessage, c))}</span>
              ${c.unread ? `<span class="row-badge ${c.muted ? 'muted' : ''} ${bump ? 'bump' : ''}">${c.unread}</span>` : ''}
            </div>
          </div>
        </div>`;
        };
        // staggered entrance only when replacing the loading skeleton (first paint)
        const firstLoad = !!box.querySelector('.sk-row');
        let html = convs.map(rowHtml).join('');
        if (archived.length) {
            html += `<button class="arch-toggle ${state.showArchived ? 'open' : ''}" data-arch-toggle>${IC.archive} Archived <span class="arch-n">${archived.length}</span><span class="arch-chev">›</span></button>`;
            if (state.showArchived)
                html += archived.map(rowHtml).join('');
        }
        if (!convs.length && !archived.length) {
            html = `<div class="empty-note">No conversations yet.<br>Add a friend and say hi! 👋</div>`;
        }
        box.innerHTML = html;
        renderChatsMemo._unread = nextUnread;
        if (firstLoad) {
            box.classList.add('list-anim');
            setTimeout(() => box.classList.remove('list-anim'), 900);
        }
    }
    // Unread counts from the previous render, kept on the function itself so a
    // re-render can tell which badge actually changed.
    const renderChatsMemo = renderChats;
    function renderFriends() {
        const box = $('#tab-friends');
        const friends = Array.from(state.friends.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
        if (!friends.length) {
            box.innerHTML = `<div class="empty-note">No friends yet.<br>Use the search bar above to find people. 🔍</div>`;
            return;
        }
        box.innerHTML = friends
            .map((f) => `
      <div class="row" data-open-conv="${f.conversationId}" data-peer="${f.id}">
        ${avatarHtml(f, { dot: !!f.online })}
        <div class="row-main">
          <div class="row-name">${escapeHtml(friendName(f))}${isBdayToday(f) ? '<span class="bday-badge">' + IC.cake + '</span>' : ''}</div>
          <div class="row-sub">${f.online ? 'Online' : 'Offline'}</div>
        </div>
      </div>`)
            .join('');
    }
    function renderRequests() {
        const box = $('#tab-requests');
        const { incoming, outgoing } = state.requests;
        let html = '';
        if (incoming.length) {
            html += `<div class="section-label">Friend requests</div>`;
            html += incoming
                .map((r) => `
        <div class="row" data-req-row="${r.requestId}">
          ${avatarHtml(r)}
          <div class="row-main">
            <div class="row-name">${escapeHtml(r.displayName)}</div>
            <div class="row-sub">@${escapeHtml(r.username)}</div>
          </div>
          <div class="row-actions">
            <button class="btn-sm btn-accept" data-accept="${r.requestId}">Accept</button>
            <button class="btn-sm btn-soft" data-decline="${r.requestId}">Decline</button>
          </div>
        </div>`)
                .join('');
        }
        if (outgoing.length) {
            html += `<div class="section-label">Sent requests</div>`;
            html += outgoing
                .map((r) => `
        <div class="row">
          ${avatarHtml(r)}
          <div class="row-main">
            <div class="row-name">${escapeHtml(r.displayName)}</div>
            <div class="row-sub">@${escapeHtml(r.username)}</div>
          </div>
          <div class="row-actions"><button class="btn-sm btn-soft" disabled>Requested</button></div>
        </div>`)
                .join('');
        }
        if (!html)
            html = `<div class="empty-note">No pending requests.</div>`;
        box.innerHTML = html;
    }
    function updateReqBadge() {
        const n = state.requests.incoming.length;
        const badge = $('#req-badge');
        badge.textContent = n;
        badge.classList.toggle('hidden', n === 0);
    }
    // ---------- tab switching ----------
    $$('.tab').forEach((t) => t.addEventListener('click', () => {
        state.activeTab = t.dataset.tab;
        $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
        ['chats', 'friends', 'requests'].forEach((name) => $('#tab-' + name).classList.toggle('hidden', name !== state.activeTab));
        $('#search-results').classList.add('hidden');
        $('#search-input').value = '';
        $('#search-clear').classList.add('hidden');
        showActivePanel();
    }));
    function showActivePanel() {
        const searching = !$('#search-results').classList.contains('hidden');
        ['chats', 'friends', 'requests'].forEach((name) => $('#tab-' + name).classList.toggle('hidden', searching || name !== state.activeTab));
        const sb = document.getElementById('status-bar');
        if (sb)
            sb.classList.toggle('hidden', searching || (state.activeTab && state.activeTab !== 'chats'));
    }
    // Swipe left/right across the list to switch tabs.
    (function () {
        const scroller = document.querySelector('.list-scroll');
        if (!scroller)
            return;
        const TABS = ['chats', 'friends', 'requests'];
        let sx = 0, sy = 0, tracking = false;
        scroller.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) {
                tracking = false;
                return;
            }
            sx = e.touches[0].clientX;
            sy = e.touches[0].clientY;
            tracking = true;
        }, { passive: true });
        scroller.addEventListener('touchend', (e) => {
            if (!tracking)
                return;
            tracking = false;
            if (!$('#search-results').classList.contains('hidden'))
                return; // searching
            const t = e.changedTouches[0];
            const dx = t.clientX - sx, dy = t.clientY - sy;
            if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5)
                return;
            const cur = TABS.indexOf(state.activeTab || 'chats');
            const next = Math.max(0, Math.min(TABS.length - 1, cur + (dx < 0 ? 1 : -1)));
            if (next !== cur) {
                haptic(10);
                const btn = document.querySelector(`.tab[data-tab="${TABS[next]}"]`);
                if (btn)
                    btn.click();
            }
        }, { passive: true });
    })();
    // ============================================================
    // SEARCH + ADD FRIEND
    // ============================================================
    const searchInput = $('#search-input');
    let searchTimer = null;
    searchInput.addEventListener('input', () => {
        const q = searchInput.value.trim();
        $('#search-clear').classList.toggle('hidden', !q);
        clearTimeout(searchTimer);
        if (!q) {
            $('#search-results').classList.add('hidden');
            showActivePanel();
            return;
        }
        searchTimer = setTimeout(() => doSearch(q), 250);
    });
    $('#search-clear').addEventListener('click', () => {
        searchInput.value = '';
        $('#search-clear').classList.add('hidden');
        $('#search-results').classList.add('hidden');
        showActivePanel();
    });
    async function doSearch(q) {
        try {
            const { users } = await api('/api/users/search?q=' + encodeURIComponent(q));
            renderSearch(users);
        }
        catch (e) { /* ignore */ }
    }
    function relButton(u) {
        switch (u.relationship) {
            case 'friends':
                return `<button class="btn-sm btn-soft" data-open-conv-peer="${u.id}">Message</button>`;
            case 'outgoing':
                return `<button class="btn-sm btn-soft" disabled>Requested</button>`;
            case 'incoming':
                return `<button class="btn-sm btn-accept" data-add="${u.id}">Accept</button>`;
            default:
                return `<button class="btn-sm btn-accept" data-add="${u.id}">Add</button>`;
        }
    }
    function renderSearch(users) {
        const box = $('#search-results');
        box.classList.remove('hidden');
        showActivePanel();
        if (!users.length) {
            box.innerHTML = `<div class="empty-note">No users found.</div>`;
            return;
        }
        box.innerHTML =
            `<div class="section-label">People</div>` +
                users
                    .map((u) => `
      <div class="row" data-user="${u.id}">
        ${avatarHtml(u, { dot: !!u.online })}
        <div class="row-main">
          <div class="row-name">${escapeHtml(u.displayName)}</div>
          <div class="row-sub">@${escapeHtml(u.username)}</div>
        </div>
        <div class="row-actions">${relButton(u)}</div>
      </div>`)
                    .join('');
    }
    async function sendFriendRequest(userId, btn) {
        btn.disabled = true;
        try {
            const r = await api('/api/friends/request', { method: 'POST', body: { userId } });
            if (r.status === 'accepted') {
                btn.textContent = 'Friends';
                await refreshSocial();
                toast('🎉', 'New friend', 'You are now connected!');
            }
            else {
                btn.textContent = 'Requested';
                await loadRequests();
                updateReqBadge();
                renderRequests();
            }
        }
        catch (e) {
            toast('⚠️', 'Could not add', e.message);
            btn.disabled = false;
        }
    }
    async function respondRequest(requestId, action) {
        try {
            await api('/api/friends/respond', { method: 'POST', body: { requestId, action } });
            await refreshSocial();
        }
        catch (e) {
            toast('⚠️', 'Error', e.message);
        }
    }
    async function refreshSocial() {
        await Promise.all([loadFriends(), loadConversations(), loadRequests()]);
        renderAll();
    }
    // ============================================================
    // EVENT DELEGATION (sidebar clicks)
    // ============================================================
    $('#sidebar').addEventListener('click', (e) => {
        const arch = e.target.closest('[data-arch-toggle]');
        if (arch) {
            state.showArchived = !state.showArchived;
            renderChats();
            return;
        }
        const add = e.target.closest('[data-add]');
        if (add)
            return sendFriendRequest(Number(add.dataset.add), add);
        const accept = e.target.closest('[data-accept]');
        if (accept)
            return respondRequest(Number(accept.dataset.accept), 'accept');
        const decline = e.target.closest('[data-decline]');
        if (decline)
            return respondRequest(Number(decline.dataset.decline), 'decline');
        const openPeer = e.target.closest('[data-open-conv-peer]');
        if (openPeer)
            return openConversationByPeer(Number(openPeer.dataset.openConvPeer));
        const openRow = e.target.closest('[data-open-conv]');
        if (openRow) {
            if (openRow.dataset.group === '1')
                return openGroup(Number(openRow.dataset.openConv));
            return openConversation(Number(openRow.dataset.openConv), Number(openRow.dataset.peer));
        }
    });
    // ============================================================
    // CONVERSATION VIEW
    // ============================================================
    function openConversationByPeer(peerId) {
        const f = state.friends.get(peerId);
        if (f)
            openConversation(f.conversationId, peerId);
    }
    // Deep-link: open a conversation by id (used by notification taps). If the
    // chat list hasn't loaded yet, remember it and open once it has.
    let pendingOpenConv = null;
    let pendingAdd = null;
    let pendingCallData = null;
    let conversationsReady = false;
    function openConversationById(cid) {
        const c = state.conversations.get(cid);
        if (!c)
            return false;
        if (c.isGroup)
            openGroup(cid);
        else if (c.friend)
            openConversation(cid, c.friend.id);
        return true;
    }
    function requestOpenConversation(cid) {
        if (!cid)
            return;
        if (conversationsReady && openConversationById(cid))
            return;
        pendingOpenConv = cid;
    }
    function updateAppBadge() {
        try {
            if (!('setAppBadge' in navigator))
                return;
            let n = 0;
            state.conversations.forEach((c) => { n += (c.unread || 0); });
            if (n > 0)
                navigator.setAppBadge(n).catch(() => { });
            else
                navigator.clearAppBadge().catch(() => { });
            if (navigator.serviceWorker && navigator.serviceWorker.controller) {
                navigator.serviceWorker.controller.postMessage({ type: 'badge', count: n });
            }
        }
        catch (e) { }
    }
    async function openConversation(conversationId, peerId) {
        const peer = state.friends.get(peerId);
        if (!peer)
            return;
        openConversationFx._bdayFx = openConversationFx._bdayFx || new Set();
        saveDraft(); // keep what was typed in the chat we're leaving
        if (state.selecting)
            exitSelect();
        if (recState)
            cancelVoiceRecording();
        state.current = { conversationId, peer };
        $('#typing-row').classList.remove('show');
        clearTimeout(state.peerTypingTimer);
        clearAttachment();
        cancelReply();
        cancelEdit();
        restoreDraft(conversationId);
        renderPinnedBanner(null);
        setComposerBlocked(peer); // reset to cached state; refreshed after messages load
        $('#chat-empty').classList.add('hidden');
        $('#chat-active').classList.remove('hidden');
        appScreen.classList.add('in-chat');
        applyWallpaper(conversationId);
        setCallButtonsVisible(true);
        // header
        $('#peer-avatar').outerHTML = avatarHtml(peer, { dot: !!peer.online }).replace('class="avatar', 'id="peer-avatar" class="avatar');
        const pn = $('#peer-name');
        pn.textContent = friendName(peer);
        pn.classList.remove('name-swap');
        void pn.offsetWidth;
        pn.classList.add('name-swap');
        updatePeerStatus();
        showMessagesSkeleton();
        try {
            const data = await api('/api/conversations/' + conversationId + '/messages');
            state.messages = data.messages;
            state.hasMore = !!data.hasMore;
            state.loadingOlder = false;
            state.partnerLastRead = data.partnerLastRead || 0;
            state.partnerLastDelivered = data.partnerLastDelivered || 0;
            renderPinnedBanner(data.pinnedMessage);
            // refresh peer online + block state from server response
            Object.assign(peer, {
                online: data.friend.online, lastSeen: data.friend.lastSeen,
                iBlocked: !!data.friend.iBlocked, blockedMe: !!data.friend.blockedMe,
            });
            updatePeerStatus();
            setComposerBlocked(peer);
            const conv = state.conversations.get(conversationId);
            state.current.unreadAtOpen = conv ? (conv.unread || 0) : 0;
            renderMessages({ cascade: true });
            // clear unread locally
            if (conv) {
                conv.unread = 0;
                renderChats();
            }
            // birthday celebrant? shower them with confetti (once per session) 🎂
            if (isBdayToday(peer) && !openConversationFx._bdayFx.has(peer.id)) {
                openConversationFx._bdayFx.add(peer.id);
                setTimeout(() => playChatEffect('confetti'), 350);
            }
        }
        catch (e) {
            $('#messages').innerHTML = `<div class="empty-note">Could not load messages.</div>`;
        }
        renderChats();
        renderFriends();
    }
    // Birthday confetti already fired this session, tracked per peer on the
    // function itself (survives re-opens without module-level bookkeeping).
    const openConversationFx = openConversation;
    async function openGroup(cid) {
        const conv = state.conversations.get(cid);
        saveDraft();
        if (state.selecting)
            exitSelect();
        if (recState)
            cancelVoiceRecording();
        state.current = { conversationId: cid, isGroup: true, group: (conv && conv.group) || { id: cid, name: 'Group', members: [] } };
        $('#typing-row').classList.remove('show');
        clearTimeout(state.peerTypingTimer);
        clearAttachment();
        cancelReply();
        cancelEdit();
        restoreDraft(cid);
        renderPinnedBanner(null);
        setComposerBlocked(null); // groups can't be blocked — make sure composer shows
        $('#chat-empty').classList.add('hidden');
        $('#chat-active').classList.remove('hidden');
        appScreen.classList.add('in-chat');
        applyWallpaper(cid);
        setCallButtonsVisible(false);
        renderGroupHeader(state.current.group);
        showMessagesSkeleton();
        try {
            const data = await api('/api/conversations/' + cid + '/messages');
            state.messages = data.messages;
            state.hasMore = !!data.hasMore;
            state.loadingOlder = false;
            state.partnerLastRead = 0;
            state.partnerLastDelivered = 0;
            if (data.group) {
                state.current.group = data.group;
                if (conv)
                    conv.group = data.group;
                renderGroupHeader(data.group);
            }
            renderPinnedBanner(data.pinnedMessage);
            state.current.unreadAtOpen = conv ? (conv.unread || 0) : 0;
            renderMessages({ cascade: true });
            if (conv) {
                conv.unread = 0;
            }
        }
        catch (e) {
            $('#messages').innerHTML = `<div class="empty-note">Could not load messages.</div>`;
        }
        renderChats();
    }
    function renderGroupHeader(group) {
        const au = { displayName: group.name || 'Group', avatarColor: group.avatarColor, avatarUrl: group.avatarUrl };
        $('#peer-avatar').outerHTML = avatarHtml(au).replace('class="avatar', 'id="peer-avatar" class="avatar');
        $('#peer-name').textContent = group.name || 'Group';
        const status = $('#peer-status');
        const n = group.memberCount || (group.members || []).length || 0;
        status.textContent = n + (n === 1 ? ' member' : ' members');
        status.classList.remove('online');
    }
    // The user object behind a message's sender (me, the 1-to-1 peer, or a group member).
    function msgSenderUser(m) {
        if (m.senderId === state.me.id)
            return state.me;
        if (state.current && state.current.isGroup) {
            return (state.current.group.members || []).find((u) => u.id === m.senderId) || { displayName: '?', avatarColor: '#8a8f98' };
        }
        return (state.current && state.current.peer) || { displayName: '?', avatarColor: '#8a8f98' };
    }
    // In a group, label the first message of each incoming run with the sender's name.
    function groupSenderLabel(m, out, grouped) {
        if (!state.current || !state.current.isGroup || out || grouped)
            return '';
        const u = msgSenderUser(m);
        const color = u.avatarColor || '#8a8f98';
        return `<span class="grp-sender" style="color:${color}">${escapeHtml(String(u.displayName || '').split(/\s+/)[0])}</span>`;
    }
    function updatePeerStatus() {
        const peer = state.current && state.current.peer;
        if (!peer)
            return;
        const el = $('#peer-status');
        el.textContent = lastSeenText(peer);
        el.classList.toggle('online', !!peer.online);
        const dot = $('#peer-avatar .dot');
        if (dot)
            dot.classList.toggle('on', !!peer.online);
        updatePeerBadges();
    }
    // Hand-drawn SVG streak pets — clean, professional companion that evolves
    // as the 🔥 streak grows. Drawn on a 24x24 grid with a consistent outline
    // style so every stage reads as part of one family.
    const PET_SVGS = {
        baby: '<svg viewBox="0 0 24 24" width="17" height="17"><g fill="none" stroke="#6b5520" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13.5" r="8.3" fill="#FFD23F"/><path d="M10.1 11.5h.01M13.9 11.5h.01" stroke-width="2.4"/><path d="M12 13.8v2.7l1.8-1.4Z" fill="#FF8A00" stroke="none"/><path d="M8.8 19.6h2M13.2 19.6h2" stroke-width="1.5"/></g></svg>',
        chick: '<svg viewBox="0 0 24 24" width="18" height="18"><g fill="none" stroke="#6b5520" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="14.2" r="7.6" fill="#FFD23F"/><path d="M9.6 7.2c.2-1.8-.3-3-1.2-3.8M12 6.6V2.6M14.4 7.2c-.2-1.8.3-3 1.2-3.8" stroke-width="1.5"/><path d="M6.6 12.6c-2.4-.9-3.7-2.5-3.7-4.5 2.4-.4 3.8 1.1 3.7 4.5ZM17.4 12.6c2.4-.9 3.7-2.5 3.7-4.5-2.4-.4-3.8 1.1-3.7 4.5Z" fill="#FFD23F"/><path d="M10.1 12.6h.01M13.9 12.6h.01" stroke-width="2.4"/><path d="M12 14.8v2.7l1.8-1.4Z" fill="#FF8A00" stroke="none"/><path d="M8.8 20.4h2M13.2 20.4h2" stroke-width="1.5"/></g></svg>',
        bunny: '<svg viewBox="0 0 24 24" width="19" height="19"><g fill="none" stroke="#8f8fa6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8.2 4a1.9 1.9 0 0 1 3.8 0v4H8.2z" fill="#fff"/><path d="M14 4a1.9 1.9 0 0 1 3.8 0v4H14z" fill="#fff"/><path d="M9.4 4.9a.8.8 0 0 1 1.6 0v2.3h-1.6z" fill="#FFD9E2" stroke="none"/><path d="M15.2 4.9a.8.8 0 0 1 1.6 0v2.3h-1.6z" fill="#FFD9E2" stroke="none"/><circle cx="12" cy="14.8" r="6.4" fill="#fff"/><path d="M9.2 12.2h.01M14.8 12.2h.01" stroke-width="2.3"/><path d="M11.3 15.4l.7 1.4.7-1.4Z" fill="#FF9FB0" stroke="none"/></g></svg>',
        fox: '<svg viewBox="0 0 24 24" width="20" height="20"><g fill="none" stroke="#7a4a1d" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21.5 4.5 9 7 3.8l3.6 2.2h2.8L17 3.8l2.5 5.2Z" fill="#FF8A3D"/><path d="M12 21.5l-2.6-6.3a3.2 3.2 0 0 1 5.2 0Z" fill="#fff"/><path d="M10.1 12.4h.01M13.9 12.4h.01" stroke-width="2.3"/><path d="M11.2 15l.8 1.5.8-1.5Z" fill="#2b1a0e" stroke="none"/></g></svg>',
        panda: '<svg viewBox="0 0 24 24" width="20" height="20"><g fill="none" stroke="#5c5c70" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="14.8" r="7" fill="#fff"/><circle cx="7.8" cy="8.6" r="2.3" fill="#26282e"/><circle cx="16.2" cy="8.6" r="2.3" fill="#26282e"/><path d="M12 14.8a2.6 2.6 0 0 0-2.1 2.5 2.6 2.6 0 0 0 4.2 0A2.6 2.6 0 0 0 12 14.8Z" fill="#26282e"/><circle cx="10.2" cy="13" r="1" fill="#26282e"/><path d="M11.6 15.2l.4.8.4-.8Z" fill="#26282e" stroke="none"/></g></svg>',
        unicorn: '<svg viewBox="0 0 24 24" width="21" height="21"><g fill="none" stroke="#8f7ac0" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.6 21v-4.6c0-3.2 2.4-5.6 5.4-5.6 3 0 5.4 2.4 5.4 5.6V21Z" fill="#fff"/><path d="M9.1 8.4c-2.3.2-3.7-1.4-3.9-3.6 2.3.3 3.6 1.5 3.9 3.6ZM14.9 8.4c2.3.2 3.7-1.4 3.9-3.6-2.3.3-3.6 1.5-3.9 3.6Z" fill="#FFD9E2" stroke="none"/><path d="M12 11.4V7" stroke-width="2"/><path d="M12 7 10.1 1.6h3.8Z" fill="#FFD23F" stroke="none"/><path d="M10.1 17.4h.01M13.9 17.4h.01" stroke-width="2.2"/><path d="M11.3 19l.7 1.3.7-1.3Z" fill="#FF9FB0" stroke="none"/></g></svg>',
        dragon: '<svg viewBox="0 0 24 24" width="22" height="22"><g fill="none" stroke="#2e7d32" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8.1 9.6c-.7-2.2.4-4.4 2.5-5.4M15.9 9.6c.7-2.2-.4-4.4-2.5-5.4" stroke-width="1.5"/><circle cx="12" cy="14.8" r="6.3" fill="#56C271"/><path d="M7.6 13c-2.3-.9-3.8-2.5-4.2-4.7 2.2-.6 3.9.6 4.2 2.7-.1.8-.1 1.4 0 2ZM16.4 13c2.3-.9 3.8-2.5 4.2-4.7-2.2-.6-3.9.6-4.2 2.7.1.8.1 1.4 0 2Z" fill="#56C271"/><path d="M10.1 12.6h.01M13.9 12.6h.01" stroke-width="2.2"/><path d="M12 14.8v2.6l1.7-1.4Z" fill="#FF7A00" stroke="none"/><path d="M17.6 12.2c1.8 1 2.8 2.4 3.1 4.1-.5.5-1.1.7-1.6.5-.3-1.3-1-2.3-1.5-3.2Z" fill="#FF9E45"/></g></svg>',
    };
    // Streak landmark days that trigger a confetti celebration (TikTok-style).
    const MILESTONE_DAYS = [7, 14, 30, 60, 100];
    // Full-screen confetti + pet card when a conversation's streak lands on a
    // milestone day. One at a time; auto-dismisses; tap anywhere to close.
    function celebrateStreak(streak) {
        if (document.hidden)
            return;
        const old = document.getElementById('celebration');
        if (old)
            old.remove();
        const pet = streakPet(streak);
        const colors = ['#ff5d5d', '#ffb703', '#4ad295', '#4ea8ff', '#c77dff', '#ff77d0', '#ffd23f'];
        const bits = [];
        for (let i = 0; i < 52; i++) {
            const kind = i % 3 === 0 ? 'cf-circle' : 'cf-rect';
            const size = (6 + Math.random() * 7).toFixed(1);
            bits.push(`<i class="${kind}" style="left:${(Math.random() * 100).toFixed(2)}%;width:${size}px;height:${size}px;background:${colors[i % colors.length]};animation-duration:${(2.6 + Math.random() * 1.6).toFixed(2)}s;animation-delay:${(Math.random() * 0.7).toFixed(2)}s;--r:${(Math.random() * 360).toFixed(0)}deg"></i>`);
        }
        const wrap = document.createElement('div');
        wrap.id = 'celebration';
        wrap.className = 'celebration';
        wrap.innerHTML = `
      <div class="cf-layer">${bits.join('')}</div>
      <div class="celeb-card">
        <span class="celeb-pet ${pet.cl}">${pet.svg}</span>
        <div class="celeb-title">🔥 ${streak}-day streak!</div>
        <div class="celeb-sub">${pet.name} leveled up! Keep the tea hot and chat again tomorrow 🍵</div>
        <button class="btn-primary celeb-btn">Nice!</button>
      </div>`;
        document.body.appendChild(wrap);
        requestAnimationFrame(() => wrap.classList.add('show'));
        const dismiss = () => { wrap.classList.add('leave'); setTimeout(() => wrap.remove(), 400); };
        wrap.querySelector('.celeb-btn').addEventListener('click', dismiss);
        wrap.addEventListener('click', (e) => { if (e.target === wrap)
            dismiss(); });
        setTimeout(dismiss, 3800);
    }
    // Little chips next to the chat-header name: 🔥 streak and 🎂 birthday.
    // Streak pets (TikTok-style): the pet evolves as the 🔥 streak grows.
    function streakPet(n) {
        if (n >= 100)
            return { svg: PET_SVGS.dragon, name: 'Legendary Dragon', cl: 'pet-legend' };
        if (n >= 60)
            return { svg: PET_SVGS.unicorn, name: 'Magical Unicorn', cl: 'pet-epic' };
        if (n >= 30)
            return { svg: PET_SVGS.panda, name: 'Mighty Panda', cl: 'pet-mighty' };
        if (n >= 20)
            return { svg: PET_SVGS.fox, name: 'Clever Fox', cl: 'pet-clever' };
        if (n >= 10)
            return { svg: PET_SVGS.bunny, name: 'Energetic Bunny', cl: 'pet-bunny' };
        if (n >= 5)
            return { svg: PET_SVGS.chick, name: 'Happy Chick', cl: 'pet-chick' };
        return { svg: PET_SVGS.baby, name: 'Baby Chick', cl: 'pet-baby' };
    }
    // Companion streak pet floating on the right side of the chat room.
    function renderChatPet() {
        const el = document.getElementById('chat-pet');
        if (!el)
            return;
        const conv = state.current ? state.conversations.get(state.current.conversationId) : null;
        if (!conv || conv.isGroup || conv.streak < 2) {
            el.classList.add('hidden');
            el.innerHTML = '';
            return;
        }
        const pet = streakPet(conv.streak);
        el.innerHTML = `<span class="chat-pet-svg ${pet.cl}" title="${pet.name} — ${conv.streak}-day streak!">${pet.svg}</span>`;
        el.classList.remove('hidden');
        if (renderChatPetMemo._last !== conv.streak) {
            renderChatPetMemo._last = conv.streak;
            el.classList.remove('pet-pop');
            void el.offsetWidth;
            el.classList.add('pet-pop');
            setTimeout(() => el.classList.remove('pet-pop'), 700);
        }
    }
    // Last rendered streak, kept on the function so the pop animation only
    // replays when the streak actually increases.
    const renderChatPetMemo = renderChatPet;
    // Tap the companion pet → info card with stage, streak & next evolution.
    function openPetInfo() {
        const conv = state.current ? state.conversations.get(state.current.conversationId) : null;
        if (!conv || conv.isGroup || conv.streak < 2)
            return;
        const pet = streakPet(conv.streak);
        const next = (() => {
            for (const t of [5, 10, 20, 30, 60, 100])
                if (conv.streak < t)
                    return { pet: streakPet(t), need: t };
            return null;
        })();
        const nextHtml = next
            ? `<div class="pet-next"><span class="pet-next-svg">${next.pet.svg}</span><span>Next: <b>${next.pet.name}</b> at <b>${next.need}</b> days</span></div>`
            : `<div class="pet-next maxed">Max stage reached — keep it alive daily! 🏆</div>`;
        const overlay = document.createElement('div');
        overlay.className = 'modal pet-info-modal';
        overlay.innerHTML = `
      <div class="modal-card pet-info-card">
        <span class="pet-info-big ${pet.cl}">${pet.svg}</span>
        <h3>${pet.name}</h3>
        <div class="pet-info-streak"><span class="streak-badge">${IC.flame}${conv.streak}</span> <span class="pet-info-days">day streak</span></div>
        <p class="pet-info-text">Message each other every day to keep your pet growing. Skip a day and it resets!</p>
        ${nextHtml}
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Close</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-cancel]'))
            close(); });
    }
    function updatePeerBadges() {
        renderChatPet();
        const nameEl = $('#peer-name');
        if (!nameEl || !state.current)
            return;
        const conv = state.conversations.get(state.current.conversationId);
        const peer = state.current.peer;
        const bits = [];
        if (conv && !conv.isGroup && conv.streak >= 2) {
            const pet = streakPet(conv.streak);
            bits.push(`<span class="streak-pet ${pet.cl}" title="${pet.name} — ${conv.streak}-day streak! Keep chatting daily to grow your pet">${pet.svg}</span>`);
            bits.push(`<span class="streak-badge" title="Chat streak — message each other daily to keep it!">${IC.flame}${conv.streak}</span>`);
        }
        if (peer && isBdayToday(peer))
            bits.push('<span class="bday-badge" title="Birthday today!">' + IC.cake + '</span>');
        let b = document.getElementById('peer-badges');
        if (!bits.length) {
            if (b)
                b.remove();
            return;
        }
        if (!b) {
            b = document.createElement('span');
            b.id = 'peer-badges';
            nameEl.appendChild(b);
        }
        b.innerHTML = bits.join('');
    }
    function renderMessages(opts) {
        opts = opts || {};
        const box = $('#messages');
        if (!state.messages.length) {
            box.innerHTML = `<div class="empty-note">No messages yet. Say hello! 👋</div>`;
            return;
        }
        let html = '';
        let lastDay = '';
        let prevSender = null;
        const unread = (state.current && state.current.unreadAtOpen) || 0;
        const dividerIdx = unread >= 1 && state.messages.length > unread ? state.messages.length - unread : -1;
        state.messages.forEach((m, i) => {
            const d = dayLabel(m.createdAt);
            if (d !== lastDay) {
                html += `<div class="day-sep">${d}</div>`;
                lastDay = d;
                prevSender = null;
            }
            if (i === dividerIdx) {
                html += `<div class="new-divider"><span>New messages</span></div>`;
                prevSender = null;
            }
            const out = m.senderId === state.me.id;
            const grouped = prevSender === m.senderId;
            const avatar = avatarHtml(out ? state.me : msgSenderUser(m), { cls: 'm-avatar' });
            html += `
        <div class="msg ${out ? 'out' : 'in'} ${grouped ? 'grouped' : 'first'}" data-mid="${m.id}">
          ${avatar}
          ${renderBubble(m, groupSenderLabel(m, out, grouped))}
        </div>`;
            prevSender = m.senderId;
        });
        box.innerHTML = html;
        // gentle cascade of the last few bubbles when a chat opens (never on
        // re-renders from reactions/edits/history — those pass no flag)
        if (opts.cascade) {
            const rows = box.querySelectorAll('.msg');
            const n = Math.min(rows.length, 8);
            for (let k = 0; k < n; k++) {
                const el = rows[rows.length - 1 - k];
                el.classList.add('cascade');
                el.style.setProperty('--i', String(n - 1 - k));
            }
        }
        updateSeenRow();
        bindVoicePlayers();
        if (opts.preserveFromHeight != null) {
            // keep the viewport on the same message after prepending older history
            box.scrollTop = box.scrollHeight - opts.preserveFromHeight;
        }
        else {
            box.scrollTop = box.scrollHeight;
            if (state.current)
                state.current.unreadAtOpen = 0;
            newSinceScroll = 0;
        }
        updateScrollBtn();
        loadLinkPreviews();
    }
    async function loadOlderMessages() {
        if (!state.current || !state.hasMore || state.loadingOlder)
            return;
        const oldest = state.messages[0] && state.messages[0].id;
        if (!oldest)
            return;
        state.loadingOlder = true;
        const prevH = messagesEl.scrollHeight;
        try {
            const data = await api('/api/conversations/' + state.current.conversationId + '/messages?before=' + oldest);
            const older = data.messages || [];
            if (older.length) {
                state.messages = older.concat(state.messages);
                state.hasMore = !!data.hasMore;
                renderMessages({ preserveFromHeight: prevH });
            }
            else {
                state.hasMore = false;
            }
        }
        catch (e) { /* ignore */ }
        finally {
            state.loadingOlder = false;
        }
    }
    // ---------- link previews ----------
    const linkPreviewCache = new Map();
    function renderLinkCard(d) {
        const img = d.image ? `<div class="lc-img" style="background-image:url('${escapeHtml(d.image)}')"></div>` : '';
        return `<a class="link-card" href="${escapeHtml(d.url)}" target="_blank" rel="noopener">${img}<div class="lc-body"><div class="lc-title">${escapeHtml(d.title || d.url)}</div>${d.description ? `<div class="lc-desc">${escapeHtml(d.description)}</div>` : ''}${d.siteName ? `<div class="lc-site">${escapeHtml(d.siteName)}</div>` : ''}</div></a>`;
    }
    async function loadLinkPreviews() {
        const bwraps = messagesEl.querySelectorAll('.bwrap:not([data-lp])');
        for (const bwrap of bwraps) {
            bwrap.dataset.lp = '1';
            const a = bwrap.querySelector('.msg-link');
            if (!a)
                continue;
            const url = a.getAttribute('href');
            if (!url)
                continue;
            try {
                let data = linkPreviewCache.get(url);
                if (data === undefined) {
                    data = await api('/api/link-preview?url=' + encodeURIComponent(url));
                    linkPreviewCache.set(url, data || null);
                }
                if (!bwrap.isConnected || bwrap.querySelector('.link-card'))
                    continue;
                if (data && (data.title || data.image)) {
                    const time = bwrap.querySelector('.m-time');
                    if (time)
                        time.insertAdjacentHTML('beforebegin', renderLinkCard(data));
                    else
                        bwrap.insertAdjacentHTML('beforeend', renderLinkCard(data));
                }
            }
            catch (e) {
                linkPreviewCache.set(url, null);
            }
        }
    }
    // Show a plain "Seen" label under the last outgoing message (no avatar).
    function updateSeenRow() {
        const box = $('#messages');
        const old = box.querySelector('.seen-row');
        if (old)
            old.remove();
        if (state.current && state.current.isGroup)
            return; // groups don't show a Seen row
        if (!state.messages.length)
            return;
        const last = state.messages[state.messages.length - 1];
        if (last && last.senderId === state.me.id && (state.partnerLastRead || 0) >= last.id) {
            box.insertAdjacentHTML('beforeend', `<div class="seen-row">Seen</div>`);
        }
    }
    // Delivery state for one of MY messages: sent (✓) · delivered (✓✓) · seen (✓✓ accent)
    function tickState(m) {
        if (state.current && state.current.isGroup)
            return null; // no per-member ticks in groups
        if (m.senderId !== state.me.id || m.unsent)
            return null;
        if ((state.partnerLastRead || 0) >= m.id)
            return 'seen';
        if ((state.partnerLastDelivered || 0) >= m.id)
            return 'delivered';
        return 'sent';
    }
    function tickHtml(m) {
        if (m.pending)
            return `<span class="ticks pending">${IC.clock}</span>`;
        const st = tickState(m);
        if (!st)
            return '';
        return `<span class="ticks ${st}">${st === 'sent' ? IC.tick1 : IC.tick2}</span>`;
    }
    function updateTicks() {
        const box = $('#messages');
        if (!box)
            return;
        state.messages.forEach((m) => {
            const st = tickState(m);
            if (!st)
                return;
            const el = box.querySelector(`.msg[data-mid="${m.id}"] .ticks`);
            if (!el)
                return;
            el.className = 'ticks ' + st;
            el.innerHTML = st === 'sent' ? IC.tick1 : IC.tick2;
        });
    }
    // Append a single new message (with entrance animation) without re-rendering all.
    function appendMessage(m) {
        const box = $('#messages');
        const note = box.querySelector('.empty-note');
        if (note)
            note.remove();
        const seen = box.querySelector('.seen-row');
        if (seen)
            seen.remove();
        const idx = state.messages.indexOf(m);
        const prev = idx > 0 ? state.messages[idx - 1] : null;
        const d = dayLabel(m.createdAt);
        const prevD = prev ? dayLabel(prev.createdAt) : null;
        let html = '';
        if (d !== prevD)
            html += `<div class="day-sep">${d}</div>`;
        const out = m.senderId === state.me.id;
        const grouped = !!prev && prevD === d && prev.senderId === m.senderId;
        const avatar = avatarHtml(out ? state.me : msgSenderUser(m), { cls: 'm-avatar' });
        html += `<div class="msg ${out ? 'out' : 'in'} ${grouped ? 'grouped' : 'first'} is-new${m.pending ? ' pending' : ''}" data-mid="${m.id}">${avatar}${renderBubble(m, groupSenderLabel(m, out, grouped))}</div>`;
        // stick to bottom only if it's my message or I'm already near the bottom
        const stick = out || nearBottom(box);
        box.insertAdjacentHTML('beforeend', html);
        updateSeenRow();
        bindVoicePlayers();
        if (stick) {
            // smooth-glide to the new message when we're already near the bottom,
            // otherwise jump (avoids a long animated scroll from far up)
            const target = box.scrollHeight;
            if (target - box.scrollTop - box.clientHeight < 600) {
                try {
                    box.scrollTo({ top: target, behavior: 'smooth' });
                }
                catch (e) {
                    box.scrollTop = target;
                }
            }
            else {
                box.scrollTop = target;
            }
            newSinceScroll = 0;
        }
        else {
            newSinceScroll += 1;
        }
        updateScrollBtn();
        loadLinkPreviews();
        if (!m.pending || out)
            maybeChatEffect(m.body); // celebrate fun messages
    }
    // ---- chat effects: full-screen confetti / hearts / balloons on fun messages ----
    function detectEffect(text) {
        if (!text)
            return null;
        const t = String(text).toLowerCase();
        if (/🎂|🥳|🎉|🎊|happy\s*birthday|happy\s*bday|happy\s*birthday\s*🎂|congrats|congratulation|congratulations|\bparty\b|\bletsgo\b|\bpablow\b|\bsalim\b|\bhbd\b/.test(t))
            return 'confetti';
        if (/🎈/.test(t))
            return 'balloons';
        if (/❤️|❤|💖|💕|💗|💓|💞|🥰|😍|i\s*love\s*you|love\s*you|\bily\b|\bilysm\b|\bmahal\b|\bha?lg?\b|\bgugma\b|\byanna\b|\blabyu\b|\blabyap\b/.test(t))
            return 'hearts';
        if (/🔥|\bangas\b|\bang galing\b|\bgrabe\b|\bsuper\b|\blegend\b|\biba\b|\bpanalo\b/.test(t))
            return 'fire';
        if (/✨|⭐|\bamazing\b|\bgaling\b|\bproud\b|\bsipag\b|\bsipagan\b|\bbright\b/.test(t))
            return 'sparkles';
        if (/🎆|🎇|💥|\bfirework\b|\bnew\s*year\b/.test(t))
            return 'fireworks';
        if (/🫧|\bbubble\b|\bhaha\b|\bhihi\b|\blol\b|\blmao\b|\bhuehue\b|\bwkwk\b/.test(t))
            return 'bubbles';
        if (/🌸|🌺|🌷|🌻|🌹|\bflower\b|\bpretty\b|\bmaganda\b|\bbird\b|\bprity\b|\bchz\b|\bganda\b|\bgorgeous\b|\bchaka\b/.test(t))
            return 'flowers';
        if (/💰|💸|💵|💎|\bmoney\b|\baman\b|\byaman\b|\brich\b|\bsalary\b|\bsahod\b|\bsweldo\b|\bpera\b/.test(t))
            return 'money';
        if (/🌟|\bstar\b|\bsana\b|\bwow\b|\bosh\b|\bhala\b|\bsalamat\b|\bthank\s*you\b/.test(t))
            return 'stars';
        return null;
    }
    let _fxBusy = false;
    function maybeChatEffect(text) {
        const fx = detectEffect(text);
        if (fx)
            playChatEffect(fx);
        else if (text && Math.random() < 0.04)
            playChatEffect(['sparkles', 'stars', 'bubbles'][Math.floor(Math.random() * 3)]);
    }
    function playChatEffect(type) {
        if (_fxBusy)
            return;
        _fxBusy = true;
        const sets = {
            confetti: ['🎉', '🎊', '✨', '⭐', '🎈', '🥳', '🎶'],
            hearts: ['❤️', '💖', '💕', '💗', '🥰', '💓', '💞', '🩷'],
            balloons: ['🎈', '🎈', '🎉', '✨', '🎊', '💫'],
            fire: ['🔥', '🔥', '🔥', '❤️‍🔥', '💥', '⭐'],
            sparkles: ['✨', '✨', '⭐', '🌟', '💫', '⚡', '🌸'],
            fireworks: ['🎆', '🎇', '💥', '✨', '⭐', '🌟', '🎉'],
            bubbles: ['🫧', '🫧', '✨', '💨', '🫧', '🫧', '💫'],
            flowers: ['🌸', '🌺', '🌷', '🌻', '🌹', '💐', '🌼'],
            money: ['💰', '💸', '💵', '💎', '🪙', '✨', '💫'],
            stars: ['🌟', '⭐', '✨', '💫', '🌈', '🌟', '⭐'],
        };
        const emojis = sets[type] || sets.confetti;
        const rise = type === 'balloons' || type === 'bubbles' || type === 'hearts';
        const layer = document.createElement('div');
        layer.className = 'fx-layer';
        const count = type === 'fireworks' ? 18 : 24;
        let html = '';
        for (let i = 0; i < count; i++) {
            const em = emojis[Math.floor(Math.random() * emojis.length)];
            const left = Math.random() * 100;
            const dur = 2.6 + Math.random() * 2.2;
            const delay = Math.random() * 0.6;
            const size = 16 + Math.random() * 26;
            const rot = Math.floor(Math.random() * 160 - 80);
            html += `<span class="fx ${rise ? 'fx-rise' : 'fx-fall'}" style="left:${left}%;font-size:${size}px;animation-duration:${dur}s;animation-delay:${delay}s;--rot:${rot}deg">${em}</span>`;
        }
        layer.innerHTML = html;
        document.body.appendChild(layer);
        setTimeout(() => { layer.remove(); _fxBusy = false; }, 4400);
    }
    function reactionsHtml(m) {
        const rx = m.reactions || [];
        if (!rx.length)
            return '';
        const counts = {};
        rx.forEach((r) => { counts[r.emoji] = (counts[r.emoji] || 0) + 1; });
        const emojis = Object.keys(counts).join('');
        const mine = rx.some((r) => r.userId === state.me.id);
        return `<div class="reactions ${mine ? 'mine' : ''}">${emojis}${rx.length > 1 ? `<span class="rc">${rx.length}</span>` : ''}</div>`;
    }
    function replyQuoteHtml(m) {
        if (!m.replyTo)
            return '';
        let who = 'You';
        if (m.replyTo.senderId !== state.me.id) {
            if (state.current && state.current.isGroup) {
                const u = (state.current.group.members || []).find((x) => x.id === m.replyTo.senderId);
                who = u ? String(u.displayName || '').split(/\s+/)[0] : '';
            }
            else {
                who = (state.current && state.current.peer && state.current.peer.displayName) || '';
            }
        }
        return `<div class="reply-quote" data-reply-jump="${m.replyTo.id}"><span class="rq-who">${escapeHtml(who)}</span> ${escapeHtml(m.replyTo.preview)}</div>`;
    }
    function renderBubble(m, senderLabel) {
        senderLabel = senderLabel || '';
        if (m.unsent) {
            const name = m.senderId === state.me.id ? 'You' : escapeHtml(String(msgSenderUser(m).displayName || 'They').split(/\s+/)[0]);
            return `<div class="bwrap">${senderLabel}<div class="bubble unsent">🚫 ${name} unsent a message</div></div>`;
        }
        const star = (state.starredIds && state.starredIds.has(m.id)) ? '<span class="m-star" title="Starred">⭐</span>' : '';
        const t = `<span class="m-time">${star}${m.edited ? 'Edited · ' : ''}${fmtTime(m.createdAt)}${tickHtml(m)}</span>`;
        const rx = reactionsHtml(m);
        let inner;
        if (m.attachmentType === 'image' && m.viewOnce) {
            const out = m.senderId === state.me.id;
            if (m.consumed || (!out && !m.attachmentUrl)) {
                inner = `<div class="bubble vonce opened">👁️ Opened</div>`;
            }
            else if (out) {
                inner = `<div class="bubble vonce">👁️ Photo · View once</div>`;
            }
            else {
                inner = `<div class="bubble vonce tap" data-vonce="${m.id}">👁️ View once · Tap to view</div>`;
            }
        }
        else if (m.attachmentType === 'image') {
            const cap = m.body ? `<div class="caption">${formatText(escapeHtml(m.body))}</div>` : '';
            inner = `<div class="bubble media"><img src="${escapeHtml(mediaUrl(m.attachmentUrl))}" data-light="image" alt="image" loading="lazy">${cap}</div>`;
        }
        else if (m.attachmentType === 'video') {
            const cap = m.body ? `<div class="caption">${formatText(escapeHtml(m.body))}</div>` : '';
            inner = `<div class="bubble media"><video src="${escapeHtml(mediaUrl(m.attachmentUrl))}" data-light="video" controls preload="metadata"></video>${cap}</div>`;
        }
        else if (m.attachmentType === 'audio') {
            inner = `<div class="bubble voice">${voicePlayerHtml(m)}</div>`;
        }
        else if (m.attachmentType === 'location') {
            inner = `<div class="bubble loc">${locationCardHtml(m)}</div>`;
        }
        else if (m.attachmentType === 'poll') {
            inner = `<div class="bubble poll">${pollHtml(m)}</div>`;
        }
        else if (m.attachmentType === 'game') {
            inner = `<div class="bubble game">${gameHtml(m)}</div>`;
        }
        else if (m.attachmentType === 'file') {
            const cap = m.body ? `<div class="caption">${formatText(escapeHtml(m.body))}</div>` : '';
            inner = `<div class="bubble"><a class="file-card" href="${escapeHtml(mediaUrl(m.attachmentUrl))}" download="${escapeHtml(m.attachmentName || 'file')}" target="_blank" rel="noopener"><span class="file-ico">📎</span><span class="file-meta"><span class="file-name">${escapeHtml(m.attachmentName || 'File')}</span><span class="file-sub">Download</span></span></a>${cap}</div>`;
        }
        else {
            inner = `<div class="bubble">${formatText(escapeHtml(m.body))}</div>`;
        }
        return `<div class="bwrap">${senderLabel}${replyQuoteHtml(m)}${inner}${rx}${t}</div>`;
    }
    const LOC_PIN_SVG = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg>';
    // A shared-location bubble: a little pinned map tile that opens Google Maps.
    function locationCardHtml(m) {
        const url = mediaUrl(m.attachmentUrl || '');
        const safeUrl = /^https?:\/\//i.test(url) ? url : '#';
        const coords = String(m.attachmentName || '').trim();
        const parts = coords.split(',').map((x) => parseFloat(x));
        const sub = (parts.length === 2 && isFinite(parts[0]) && isFinite(parts[1]))
            ? `${parts[0].toFixed(4)}, ${parts[1].toFixed(4)}` : escapeHtml(coords);
        return `<a class="loc-card" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener">
        <div class="loc-map"><span class="loc-pin">${LOC_PIN_SVG}</span></div>
        <div class="loc-meta"><span class="loc-name">Shared location</span><span class="loc-sub">${sub}</span><span class="loc-open">Open in Maps ›</span></div>
      </a>`;
    }
    // ---------- back button (mobile) ----------
    function backToList() {
        if (recState)
            cancelVoiceRecording();
        appScreen.classList.remove('in-chat');
        state.current = null;
        $('#chat-active').classList.add('hidden');
        $('#chat-empty').classList.remove('hidden');
        renderChats();
    }
    $('#back-btn').addEventListener('click', backToList);
    // ============================================================
    // COMPOSER (send / typing / attachments)
    // ============================================================
    const msgInput = $('#message-input');
    const sendBtn = $('#send-btn');
    const SEND_ICON = sendBtn.innerHTML; // original paper-plane
    const MIC_ICON = '<svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z"/></svg>';
    const voiceSupported = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia &&
        window.MediaRecorder && (window.AudioContext || window.webkitAudioContext));
    function refreshSendState() {
        const hasContent = msgInput.value.trim().length > 0 || !!state.attachment;
        const micMode = !hasContent && voiceSupported && !state.editing && !!state.current && !recState;
        const mode = micMode ? 'mic' : 'send';
        if (sendBtn.dataset.mode !== mode) {
            sendBtn.dataset.mode = mode;
            sendBtn.innerHTML = micMode ? MIC_ICON : SEND_ICON;
            sendBtn.classList.toggle('mic-mode', micMode);
            sendBtn.title = micMode ? 'Record voice message' : 'Send';
            // little pop as it morphs (restart the animation each toggle)
            sendBtn.classList.remove('morph-pop');
            void sendBtn.offsetWidth;
            sendBtn.classList.add('morph-pop');
        }
        sendBtn.disabled = micMode ? false : !hasContent;
    }
    // Per-conversation drafts (in-memory; never persisted — privacy).
    function saveDraft() {
        if (!state.current)
            return;
        state.drafts = state.drafts || {};
        const v = msgInput.value;
        if (v && v.trim())
            state.drafts[state.current.conversationId] = v;
        else
            delete state.drafts[state.current.conversationId];
    }
    // Grow the composer to fit its text — but NEVER shrink below one line when
    // empty (that was clipping the placeholder).
    function autosizeComposer() {
        msgInput.style.height = 'auto';
        if (msgInput.value)
            msgInput.style.height = Math.min(msgInput.scrollHeight, 120) + 'px';
    }
    function restoreDraft(id) {
        state.drafts = state.drafts || {};
        msgInput.value = state.drafts[id] || '';
        autosizeComposer();
        refreshSendState();
    }
    msgInput.addEventListener('input', () => {
        autosizeComposer();
        refreshSendState();
        emitTyping();
        updateMentionPop();
    });
    // ---------- @mention autocomplete (groups) ----------
    const mentionPop = document.getElementById('mention-pop');
    let mentionAnchor = -1;
    function hideMention() { if (mentionPop) {
        mentionPop.classList.add('hidden');
        mentionPop.innerHTML = '';
    } mentionAnchor = -1; }
    function updateMentionPop() {
        if (!mentionPop)
            return;
        if (!state.current || !state.current.isGroup)
            return hideMention();
        const caret = msgInput.selectionStart;
        const m = msgInput.value.slice(0, caret).match(/(^|\s)@(\w*)$/);
        if (!m)
            return hideMention();
        mentionAnchor = m.index + m[1].length; // index of the '@'
        const q = m[2].toLowerCase();
        const members = ((state.current.group && state.current.group.members) || []).filter((u) => u.id !== state.me.id &&
            (u.username.toLowerCase().startsWith(q) || String(u.displayName || '').toLowerCase().includes(q)));
        if (!members.length)
            return hideMention();
        mentionPop.innerHTML = members.slice(0, 6).map((u) => `<button class="mention-row" data-mu="${escapeHtml(u.username)}">${avatarHtml(u, { cls: 'sm' })}<span class="mention-row-main"><span class="mention-row-name">${escapeHtml(u.displayName)}</span><span class="mention-row-user">@${escapeHtml(u.username)}</span></span></button>`).join('');
        mentionPop.classList.remove('hidden');
    }
    if (mentionPop)
        mentionPop.addEventListener('click', (e) => {
            const row = e.target.closest('[data-mu]');
            if (!row || mentionAnchor < 0)
                return;
            const caret = msgInput.selectionStart;
            const before = msgInput.value.slice(0, mentionAnchor);
            const after = msgInput.value.slice(caret);
            const insert = '@' + row.dataset.mu + ' ';
            msgInput.value = before + insert + after;
            const pos = (before + insert).length;
            msgInput.setSelectionRange(pos, pos);
            hideMention();
            msgInput.focus();
            refreshSendState();
        });
    msgInput.addEventListener('keyup', (e) => { if (e.key !== 'Enter')
        updateMentionPop(); });
    msgInput.addEventListener('blur', () => setTimeout(hideMention, 150));
    msgInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });
    sendBtn.addEventListener('click', () => {
        if (sendBtn.dataset.mode === 'mic')
            startVoiceRecording();
        else
            sendMessage();
    });
    // Where a new message/typing event should be routed: a group (conversationId)
    // or a 1-to-1 chat (toUserId).
    function sendTarget() {
        if (!state.current)
            return null;
        return state.current.isGroup
            ? { conversationId: state.current.conversationId }
            : { toUserId: state.current.peer.id };
    }
    function emitTyping() {
        if (!state.current || !state.socket)
            return;
        const t = sendTarget();
        if (!state.isTypingSent) {
            state.socket.emit('typing', { ...t, isTyping: true });
            state.isTypingSent = true;
        }
        clearTimeout(state.sendTypingTimer);
        state.sendTypingTimer = setTimeout(() => {
            state.socket.emit('typing', { ...t, isTyping: false });
            state.isTypingSent = false;
        }, 1500);
    }
    function stopTyping() {
        if (!state.current || !state.socket)
            return;
        clearTimeout(state.sendTypingTimer);
        if (state.isTypingSent) {
            state.socket.emit('typing', { ...sendTarget(), isTyping: false });
            state.isTypingSent = false;
        }
    }
    // Show my message INSTANTLY (before the server confirms) with a "sending" clock.
    function optimisticSend(payload, clientId) {
        if (!state.current)
            return;
        const att = payload.attachment;
        const m = {
            id: clientId, clientId, senderId: state.me.id,
            conversationId: state.current.conversationId,
            body: payload.body || '',
            attachmentUrl: att ? att.url : null,
            attachmentType: att ? att.type : null,
            attachmentName: att ? att.name : null,
            viewOnce: !!(att && att.viewOnce), consumed: false,
            unsent: false, edited: false,
            createdAt: new Date().toISOString(),
            reactions: [],
            replyTo: state.replyTo ? { id: state.replyTo.id, senderId: state.replyTo.senderId, preview: state.replyTo.preview } : null,
            pending: true,
        };
        state.messages.push(m);
        appendMessage(m);
    }
    // When the server echoes my message back, swap the optimistic bubble for the real
    // one (real id + tick) instead of adding a duplicate.
    function reconcileOptimistic(msg) {
        const cid = msg.clientId;
        if (!cid || msg.senderId !== state.me.id)
            return false;
        const i = state.messages.findIndex((x) => x.clientId === cid);
        if (i < 0)
            return false;
        state.messages[i] = msg;
        const el = messagesEl.querySelector(`.msg[data-mid="${cid}"]`);
        if (el) {
            el.dataset.mid = msg.id;
            el.classList.remove('pending');
            const tickEl = el.querySelector('.ticks');
            if (tickEl)
                tickEl.outerHTML = tickHtml(msg);
        }
        updateSeenRow();
        return true;
    }
    function sendMessage() {
        if (!state.current)
            return;
        let body = msgInput.value.trim();
        // private reply: prepend the quoted group message so the context comes along
        // (state.privateQuote is cleared by cancelReply() at the end of a real send)
        if (state.privateQuote && !state.editing && body) {
            body = '↩️ "' + state.privateQuote.text + '"\n' + body;
        }
        if (state.editing) {
            if (!body)
                return;
            const mid = state.editing;
            state.socket.emit('message:edit', { messageId: mid, body }, (resp) => {
                if (resp && resp.error)
                    toast('⚠️', 'Not edited', resp.error);
            });
            cancelEdit();
            stopTyping();
            return;
        }
        if (!body && !state.attachment)
            return;
        const clientId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        const payload = {
            ...sendTarget(),
            body,
            attachment: state.attachment,
            replyToId: state.replyTo ? state.replyTo.id : null,
            clientId,
        };
        haptic();
        optimisticSend(payload, clientId); // appears instantly
        if (!state.socket || !state.socket.connected) {
            queueOutbox(payload);
        }
        else {
            state.socket.emit('message:send', payload, (resp) => {
                if (resp && resp.error)
                    toast('⚠️', 'Not sent', resp.error);
            });
        }
        msgInput.value = '';
        msgInput.style.height = 'auto';
        saveDraft(); // composer is empty now → clears this chat's draft
        clearAttachment();
        cancelReply();
        refreshSendState();
        stopTyping();
    }
    // ---------- attachments ----------
    const fileInput = $('#file-input');
    const cameraInput = document.getElementById('camera-input');
    $('#attach-btn').addEventListener('click', openAttachMenu);
    function openAttachMenu() {
        if (!state.current)
            return;
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="mm-actions">
          <button class="mm-act" data-att="camera">Camera</button>
          <button class="mm-act" data-att="media">Photo &amp; Video</button>
          <button class="mm-act" data-att="location">📍 Location</button>
          <button class="mm-act" data-att="poll">📊 Poll</button>
          <button class="mm-act" data-att="game">🎮 Tic-Tac-Toe</button>
          <button class="mm-act" data-att="file">File</button>
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const openedAt = Date.now();
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', (e) => {
            const a = e.target.closest('[data-att]');
            if (a) {
                const kind = a.dataset.att;
                close();
                if (kind === 'camera') {
                    cameraInput.click();
                }
                else if (kind === 'media') {
                    fileInput.accept = 'image/*,video/*';
                    fileInput.click();
                }
                else if (kind === 'location') {
                    shareLocation();
                }
                else if (kind === 'poll') {
                    openPollComposer();
                }
                else if (kind === 'game') {
                    startGame();
                }
                else {
                    fileInput.accept = 'image/*,video/*,.pdf,.doc,.docx,.txt,.zip';
                    fileInput.click();
                }
                return;
            }
            if (e.target.closest('[data-cancel]'))
                return close();
            if (e.target === overlay && Date.now() - openedAt > 200)
                close();
        });
    }
    // Share my current location as a map message (no upload — just coordinates).
    function shareLocation() {
        if (!state.current)
            return;
        if (!navigator.geolocation) {
            toast('⚠️', 'Not supported', "Location isn't available on this device.");
            return;
        }
        toast('📍', 'Locating…', 'Getting your current location.');
        navigator.geolocation.getCurrentPosition((pos) => {
            if (!state.current)
                return;
            const lat = pos.coords.latitude, lng = pos.coords.longitude;
            const url = `https://www.google.com/maps?q=${lat},${lng}`;
            const clientId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
            const payload = {
                ...sendTarget(), body: '',
                attachment: { type: 'location', url, name: `${lat.toFixed(6)},${lng.toFixed(6)}` },
                replyToId: null, clientId,
            };
            haptic();
            optimisticSend(payload, clientId);
            if (!state.socket || !state.socket.connected)
                queueOutbox(payload);
            else
                state.socket.emit('message:send', payload, (resp) => {
                    if (resp && resp.error)
                        toast('⚠️', 'Not sent', resp.error);
                });
        }, (err) => {
            toast('⚠️', 'Location off', err && err.code === 1
                ? 'Permission denied — enable location access to share.'
                : "Couldn't get your location. Try again.");
        }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    }
    // Create a poll (works in 1-to-1 and group chats).
    function openPollComposer() {
        if (!state.current)
            return;
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu poll-composer';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="settings-title">Create poll</div>
        <div class="pc-box">
          <input id="pc-q" class="pc-q" maxlength="200" placeholder="Ask a question…">
          <div id="pc-opts">
            <input class="pc-opt" maxlength="80" placeholder="Option 1">
            <input class="pc-opt" maxlength="80" placeholder="Option 2">
          </div>
          <button class="pc-add" id="pc-add">+ Add option</button>
        </div>
        <div class="mm-actions">
          <button class="mm-act primary" id="pc-create">Create poll</button>
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', (e) => {
            if (e.target.closest('#pc-add')) {
                const box = overlay.querySelector('#pc-opts');
                const n = box.querySelectorAll('.pc-opt').length;
                if (n >= 4)
                    return;
                const inp = document.createElement('input');
                inp.className = 'pc-opt';
                inp.maxLength = 80;
                inp.placeholder = 'Option ' + (n + 1);
                box.appendChild(inp);
                inp.focus();
                if (n + 1 >= 4) {
                    const ab = overlay.querySelector('#pc-add');
                    if (ab)
                        ab.style.display = 'none';
                }
                return;
            }
            if (e.target.closest('#pc-create')) {
                const q = overlay.querySelector('#pc-q').value.trim();
                const options = Array.from(overlay.querySelectorAll('.pc-opt')).map((i) => i.value.trim()).filter(Boolean);
                if (!q) {
                    toast('⚠️', 'Add a question', 'Your poll needs a question.');
                    return;
                }
                if (options.length < 2) {
                    toast('⚠️', 'Add options', 'A poll needs at least 2 options.');
                    return;
                }
                if (state.socket)
                    state.socket.emit('poll:create', { ...sendTarget(), question: q, options }, (resp) => {
                        if (resp && resp.error)
                            toast('⚠️', 'Not created', resp.error);
                    });
                close();
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
        setTimeout(() => { const q = overlay.querySelector('#pc-q'); if (q)
            q.focus(); }, 260);
    }
    function pollHtml(m) {
        const p = m.poll || { question: '', options: [], votes: [] };
        const votes = p.votes || [];
        const total = votes.length;
        const myV = votes.find((v) => v.userId === state.me.id);
        const myVote = myV ? myV.optionIndex : null;
        const opts = (p.options || []).map((opt, i) => {
            const c = votes.filter((v) => v.optionIndex === i).length;
            const pct = total ? Math.round(c / total * 100) : 0;
            return `<button class="poll-opt ${myVote === i ? 'mine' : ''}" data-pollvote="${m.id}" data-opt="${i}">
          <span class="poll-bar" style="width:${pct}%"></span>
          <span class="poll-opt-label">${escapeHtml(opt)}</span>
          <span class="poll-opt-pct">${total ? pct + '%' : ''}</span>
        </button>`;
        }).join('');
        return `<div class="poll-q">📊 ${escapeHtml(p.question)}</div><div class="poll-opts">${opts}</div>` +
            `<div class="poll-total">${total} vote${total === 1 ? '' : 's'}${myVote === null ? ' · tap to vote' : ''}</div>`;
    }
    // ---- Tic-Tac-Toe bubble 🎮 (game state lives in m.game, like polls) ----
    function gamePlayerName(uid) {
        if (!uid)
            return null;
        if (state.me && uid === state.me.id)
            return 'You';
        const f = state.friends.get(uid);
        if (f)
            return String(friendName(f)).split(/\s+/)[0];
        if (state.current && state.current.group) {
            const mem = (state.current.group.members || []).find((u) => u.id === uid);
            if (mem)
                return String(mem.displayName || '').split(/\s+/)[0];
        }
        return 'Player';
    }
    function gameHtml(m) {
        const g = m.game || { board: [], x: 0, o: null, turn: 'x', winner: null };
        const board = Array.isArray(g.board) && g.board.length === 9 ? g.board : ['', '', '', '', '', '', '', '', ''];
        const meId = state.me ? state.me.id : 0;
        const myRole = meId === g.x ? 'x' : (meId === g.o ? 'o' : (g.o === null && meId !== g.x ? 'o?' : null));
        const live = !g.winner;
        const myTurn = live && ((g.turn === 'x' && myRole === 'x') || (g.turn === 'o' && (myRole === 'o' || myRole === 'o?')));
        const line = Array.isArray(g.line) ? g.line : [];
        const cells = board.map((v, i) => {
            const tappable = live && !v && myTurn;
            return `<button class="ttt-cell ${v} ${line.includes(i) ? 'win' : ''} ${v ? 'filled' : ''}" data-gcell="${i}" data-game="${m.id}" ${tappable ? '' : 'disabled'}>${v === 'x' ? '✕' : v === 'o' ? '◯' : ''}</button>`;
        }).join('');
        const xName = gamePlayerName(g.x) || '?';
        const oName = g.o ? (gamePlayerName(g.o) || '?') : 'Anyone — tap to join!';
        let status;
        if (g.winner === 'draw')
            status = 'Draw! 🤝';
        else if (g.winner) {
            const wid = g.winner === 'x' ? g.x : g.o;
            status = (wid === meId ? 'You won! 🎉' : `${gamePlayerName(wid) || 'They'} won! 🏆`);
        }
        else if (myTurn)
            status = 'Your turn ✨';
        else
            status = `${g.turn === 'x' ? xName : (g.o ? oName : 'Opponent')}'s turn…`;
        const again = g.winner ? `<button class="ttt-again" data-game-again="1">Play again</button>` : '';
        return `<div class="ttt-head">🎮 Tic-Tac-Toe</div>
      <div class="ttt-players"><span class="ttt-x">✕ ${escapeHtml(xName)}</span><span class="ttt-vs">vs</span><span class="ttt-o">◯ ${escapeHtml(oName)}</span></div>
      <div class="ttt-grid">${cells}</div>
      <div class="ttt-status">${escapeHtml(status)}</div>${again}`;
    }
    async function handlePickedFiles(files) {
        files = Array.from(files || []);
        if (!files.length)
            return;
        const tooBig = files.find((f) => f.size > 100 * 1024 * 1024);
        if (tooBig) {
            toast('⚠️', 'Too large', 'Max file size is 100 MB.');
            return;
        }
        if (files.length === 1) {
            await uploadAttachment(files[0]);
            return;
        }
        await sendMultipleFiles(files);
    }
    // Send several files at once (album) — each becomes its own message.
    async function sendMultipleFiles(files) {
        if (!state.current || !state.socket)
            return;
        toast('📨', 'Sending', `Uploading ${files.length} items…`);
        for (const f of files) {
            try {
                let file = f;
                if (f.type.startsWith('image/')) {
                    try {
                        file = await compressImage(f);
                    }
                    catch (e) { }
                }
                const data = await uploadBlob(file, '');
                if (!state.current)
                    return;
                state.socket.emit('message:send', {
                    ...sendTarget(), body: '',
                    attachment: { url: data.url, type: data.type, name: data.name, size: data.size },
                    replyToId: null,
                });
            }
            catch (e) {
                toast('⚠️', 'Upload failed', e.message);
            }
        }
    }
    fileInput.addEventListener('change', async () => {
        // snapshot to an array BEFORE clearing the input — fileInput.files is a live
        // list that resetting value='' empties (breaks video/file picking on iOS).
        const files = Array.from(fileInput.files || []);
        fileInput.value = '';
        await handlePickedFiles(files);
    });
    if (cameraInput)
        cameraInput.addEventListener('change', async () => {
            const file = cameraInput.files[0];
            cameraInput.value = '';
            if (file)
                await uploadAttachment(file);
        });
    // Paste an image straight into the composer
    msgInput.addEventListener('paste', (e) => {
        const items = (e.clipboardData && e.clipboardData.items) || [];
        for (const it of items) {
            if (it.type && it.type.startsWith('image/')) {
                const f = it.getAsFile();
                if (f) {
                    e.preventDefault();
                    uploadAttachment(f);
                    return;
                }
            }
        }
    });
    // Drag & drop files onto the chat
    (function () {
        const drop = document.getElementById('chat-active');
        if (!drop)
            return;
        let depth = 0;
        drop.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; if (state.current)
            drop.classList.add('drag-over'); });
        drop.addEventListener('dragover', (e) => { e.preventDefault(); });
        drop.addEventListener('dragleave', (e) => { e.preventDefault(); if (--depth <= 0)
            drop.classList.remove('drag-over'); });
        drop.addEventListener('drop', (e) => {
            e.preventDefault();
            depth = 0;
            drop.classList.remove('drag-over');
            if (state.current)
                handlePickedFiles(e.dataTransfer && e.dataTransfer.files);
        });
    })();
    // Resize + re-encode photos to JPEG before upload. This shrinks big iPhone
    // photos (lighter storage) AND converts HEIC/HEIF so every device can view it.
    // Square crop/zoom editor for profile & group photos. Resolves to a cropped
    // 600x600 JPEG File (exactly what the user framed), or null if cancelled.
    function openImageCropper(file) {
        return new Promise((resolve) => {
            const url = URL.createObjectURL(file);
            const overlay = document.createElement('div');
            overlay.className = 'modal cropper-modal';
            overlay.innerHTML = `
        <div class="modal-card cropper-card">
          <h3>Adjust photo</h3>
          <div class="crop-stage" id="crop-stage"><img id="crop-img" alt="" draggable="false"><div class="crop-ring"></div></div>
          <div class="crop-hint">Drag to move · pinch or scroll to zoom</div>
          <div class="modal-actions">
            <button class="btn-soft" data-cancel="1">Cancel</button>
            <button class="btn-primary" id="crop-save">Save</button>
          </div>
        </div>`;
            document.body.appendChild(overlay);
            requestAnimationFrame(() => overlay.classList.add('show'));
            const stage = overlay.querySelector('#crop-stage');
            const img = overlay.querySelector('#crop-img');
            let scale = 1, minScale = 1, tx = 0, ty = 0, B = 0, nW = 0, nH = 0;
            let dragging = false, sx = 0, sy = 0, stx = 0, sty = 0, pinchD = 0, pinchS = 1;
            const apply = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`; };
            const clamp = () => {
                const w = nW * scale, h = nH * scale;
                if (tx > 0)
                    tx = 0;
                if (ty > 0)
                    ty = 0;
                if (tx < B - w)
                    tx = B - w;
                if (ty < B - h)
                    ty = B - h;
            };
            const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
            const zoomAt = (ns, cx, cy) => {
                ns = Math.max(minScale, Math.min(minScale * 6, ns));
                const k = ns / scale;
                tx = cx - (cx - tx) * k;
                ty = cy - (cy - ty) * k;
                scale = ns;
                clamp();
                apply();
            };
            const onMove = (e) => { if (!dragging)
                return; tx = stx + (e.clientX - sx); ty = sty + (e.clientY - sy); clamp(); apply(); };
            const onUp = () => { dragging = false; };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
            const cleanup = () => {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                URL.revokeObjectURL(url);
                overlay.classList.remove('show');
                setTimeout(() => overlay.remove(), 200);
            };
            img.onload = () => {
                B = stage.clientWidth;
                nW = img.naturalWidth || 1;
                nH = img.naturalHeight || 1;
                minScale = Math.max(B / nW, B / nH);
                scale = minScale;
                tx = (B - nW * scale) / 2;
                ty = (B - nH * scale) / 2;
                apply();
            };
            img.src = url;
            stage.addEventListener('mousedown', (e) => { dragging = true; sx = e.clientX; sy = e.clientY; stx = tx; sty = ty; e.preventDefault(); });
            stage.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(scale * Math.exp(-e.deltaY * 0.0015), B / 2, B / 2); }, { passive: false });
            stage.addEventListener('touchstart', (e) => {
                if (e.touches.length === 1) {
                    dragging = true;
                    sx = e.touches[0].clientX;
                    sy = e.touches[0].clientY;
                    stx = tx;
                    sty = ty;
                }
                else if (e.touches.length === 2) {
                    dragging = false;
                    pinchD = dist(e.touches) || 1;
                    pinchS = scale;
                }
            }, { passive: true });
            stage.addEventListener('touchmove', (e) => {
                if (e.touches.length === 1 && dragging) {
                    tx = stx + (e.touches[0].clientX - sx);
                    ty = sty + (e.touches[0].clientY - sy);
                    clamp();
                    apply();
                }
                else if (e.touches.length === 2) {
                    e.preventDefault();
                    zoomAt(pinchS * (dist(e.touches) / pinchD), B / 2, B / 2);
                }
            }, { passive: false });
            stage.addEventListener('touchend', () => { dragging = false; });
            overlay.addEventListener('click', (e) => {
                if (e.target.closest('[data-cancel]') || e.target === overlay) {
                    cleanup();
                    resolve(null);
                    return;
                }
                if (e.target.closest('#crop-save')) {
                    const OUT = 600;
                    const canvas = document.createElement('canvas');
                    canvas.width = OUT;
                    canvas.height = OUT;
                    const srcWH = B / scale;
                    try {
                        canvas.getContext('2d').drawImage(img, (0 - tx) / scale, (0 - ty) / scale, srcWH, srcWH, 0, 0, OUT, OUT);
                        canvas.toBlob((blob) => {
                            cleanup();
                            resolve(blob ? new File([blob], 'avatar.jpg', { type: 'image/jpeg' }) : file);
                        }, 'image/jpeg', 0.9);
                    }
                    catch (err) {
                        cleanup();
                        resolve(file);
                    }
                }
            });
        });
    }
    function compressImage(file) {
        return new Promise((resolve) => {
            const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|bmp|tiff?)$/i.test(file.name || '');
            const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name || '');
            if (!isImage || isGif)
                return resolve(file);
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                try {
                    const MAX = 1600;
                    let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
                    const scale = Math.min(1, MAX / Math.max(w, h));
                    w = Math.max(1, Math.round(w * scale));
                    h = Math.max(1, Math.round(h * scale));
                    const canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                    URL.revokeObjectURL(url);
                    canvas.toBlob((blob) => {
                        if (!blob)
                            return resolve(file);
                        const isHeic = /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name || '');
                        // HEIC/HEIF: always use the JPEG. Others: keep it only if it's smaller.
                        if (!isHeic && blob.size >= file.size)
                            return resolve(file);
                        const base = (file.name || 'photo').replace(/\.[^.]+$/, '');
                        resolve(new File([blob], base + '.jpg', { type: 'image/jpeg' }));
                    }, 'image/jpeg', 0.82);
                }
                catch (e) {
                    URL.revokeObjectURL(url);
                    resolve(file);
                }
            };
            img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
            img.src = url;
        });
    }
    function attachTypeFor(file) {
        const t = (file && file.type) || '';
        if (t.startsWith('image/'))
            return 'image';
        if (t.startsWith('video/'))
            return 'video';
        if (t.startsWith('audio/'))
            return 'audio';
        return 'file';
    }
    // Upload a file. Fast path: ask the server for a signed URL and PUT the bytes
    // straight to Supabase (one hop, no Render in the byte path → fast, no cold-start
    // upload errors). Falls back to uploading through our backend if signing fails.
    async function uploadBlob(file, kind) {
        try {
            const sign = await api('/api/upload/sign', { method: 'POST', body: { name: file.name || 'file', kind: kind || '' } });
            if (sign && sign.uploadUrl) {
                const put = await fetch(sign.uploadUrl, {
                    method: 'PUT',
                    headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'true' },
                    body: file,
                });
                if (put.ok)
                    return { url: sign.publicUrl, type: attachTypeFor(file), name: file.name || 'file', size: file.size };
            }
        }
        catch (e) { /* fall back to server upload */ }
        const fd = new FormData();
        fd.append('file', file);
        if (kind)
            fd.append('kind', kind);
        const data = await api('/api/upload', { method: 'POST', body: fd, raw: true });
        return { url: data.url, type: data.type, name: data.name, size: data.size };
    }
    async function uploadAttachment(file) {
        const isImg = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif|bmp|tiff?)$/i.test(file.name || '');
        const isVid = file.type.startsWith('video/');
        if (isImg) {
            try {
                file = await compressImage(file);
            }
            catch (e) { /* keep original */ }
        }
        const localUrl = (isImg || isVid) ? URL.createObjectURL(file) : null;
        showAttachPreview({ name: file.name, size: file.size, localUrl, isImg, isVid, uploading: true });
        try {
            const data = await uploadBlob(file, '');
            state.attachment = { url: data.url, type: data.type, name: data.name, size: data.size };
            showAttachPreview({ name: data.name, size: data.size, localUrl, isImg, isVid, uploading: false });
            refreshSendState();
        }
        catch (e) {
            toast('⚠️', 'Upload failed', e.message);
            clearAttachment();
        }
    }
    function showAttachPreview({ name, size, localUrl, isImg, isVid, uploading }) {
        const box = $('#attach-preview');
        let thumb = '<span class="file-ico">📎</span>';
        if (isImg && localUrl)
            thumb = `<img src="${localUrl}">`;
        else if (isVid && localUrl)
            thumb = `<video src="${localUrl}" muted></video>`;
        box.className = 'attach-preview' + (uploading ? ' uploading' : '');
        box.innerHTML = `
      ${thumb}
      <div class="ap-meta">
        <div class="ap-name">${escapeHtml(name)}</div>
        <div class="ap-sub">${fmtSize(size)}</div>
      </div>
      <button class="ap-remove" id="ap-remove" aria-label="Remove">✕</button>`;
        box.classList.remove('hidden');
        $('#ap-remove').addEventListener('click', clearAttachment);
    }
    function clearAttachment() {
        state.attachment = null;
        state.attachmentViewOnce = false;
        const box = $('#attach-preview');
        box.classList.add('hidden');
        box.innerHTML = '';
        refreshSendState();
    }
    // ============================================================
    // VOICE MESSAGES (recorded in-browser, re-encoded to WAV so they play on
    // every device — Android records webm/opus that iPhone Safari can't play)
    // ============================================================
    let recState = null; // { mr, stream, chunks, startTime, cancelled, timer }
    function fmtDur(sec) {
        sec = Math.max(0, Math.round(sec));
        const m = Math.floor(sec / 60), s = sec % 60;
        return m + ':' + String(s).padStart(2, '0');
    }
    async function startVoiceRecording() {
        if (!state.current || recState)
            return;
        if (state.current.peer && state.current.peer.iBlocked) {
            toast('🚫', 'Blocked', 'Unblock to send');
            return;
        }
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        catch (e) {
            toast('🎤', 'Mic blocked', 'Allow microphone access to record voice');
            return;
        }
        let mr;
        try {
            mr = new MediaRecorder(stream);
        }
        catch (e) {
            stream.getTracks().forEach((t) => t.stop());
            toast('⚠️', 'Cannot record', 'Voice not supported here');
            return;
        }
        const chunks = [];
        mr.ondataavailable = (e) => { if (e.data && e.data.size)
            chunks.push(e.data); };
        mr.onstop = finishVoiceRecording;
        recState = { mr, stream, chunks, startTime: Date.now(), cancelled: false, timer: null };
        mr.start();
        showRecordingBar();
        refreshSendState();
    }
    function stopVoiceRecording() { if (recState) {
        try {
            recState.mr.stop();
        }
        catch (e) { }
    } }
    function cancelVoiceRecording() { if (recState) {
        recState.cancelled = true;
        try {
            recState.mr.stop();
        }
        catch (e) { }
    } }
    async function finishVoiceRecording() {
        const r = recState;
        recState = null;
        hideRecordingBar();
        refreshSendState();
        if (r.timer)
            clearInterval(r.timer);
        if (r.stream)
            r.stream.getTracks().forEach((t) => t.stop());
        const dur = (Date.now() - r.startTime) / 1000;
        if (r.cancelled || !r.chunks.length)
            return;
        if (dur < 1) {
            toast('🎤', 'Too short', 'Hold a little longer');
            return;
        }
        const blob = new Blob(r.chunks, { type: (r.chunks[0] && r.chunks[0].type) || 'audio/webm' });
        let wav;
        try {
            wav = await blobToWav(blob);
        }
        catch (e) {
            toast('⚠️', 'Recording failed', 'Could not process audio');
            return;
        }
        await sendVoiceMessage(wav, dur);
    }
    async function sendVoiceMessage(wavBlob, durationSec) {
        const file = new File([wavBlob], 'voice.wav', { type: 'audio/wav' });
        let data;
        try {
            data = await uploadBlob(file, '');
        }
        catch (e) {
            toast('⚠️', 'Upload failed', e.message);
            return;
        }
        state.socket.emit('message:send', {
            ...sendTarget(),
            body: '',
            attachment: { url: data.url, type: 'audio', name: fmtDur(durationSec), size: data.size },
            replyToId: state.replyTo ? state.replyTo.id : null,
        }, (resp) => { if (resp && resp.error)
            toast('⚠️', 'Not sent', resp.error); });
        cancelReply();
    }
    function showRecordingBar() {
        const composer = document.querySelector('.composer');
        let bar = document.getElementById('rec-bar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'rec-bar';
            bar.className = 'rec-bar';
            composer.parentNode.insertBefore(bar, composer);
        }
        bar.innerHTML = `
      <button class="rec-cancel" id="rec-cancel" aria-label="Cancel recording">
        <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Zm9-3 1 2h4v2H4V6h4l1-2h6Z"/></svg>
      </button>
      <span class="rec-dot"></span>
      <span class="rec-time" id="rec-time">0:00</span>
      <span class="rec-hint">Recording…</span>
      <button class="rec-send" id="rec-send" aria-label="Send voice">${SEND_ICON}</button>`;
        bar.classList.remove('hidden');
        composer.classList.add('hidden');
        bar.querySelector('#rec-cancel').onclick = cancelVoiceRecording;
        bar.querySelector('#rec-send').onclick = stopVoiceRecording;
        const timeEl = bar.querySelector('#rec-time');
        recState.timer = setInterval(() => {
            const s = (Date.now() - recState.startTime) / 1000;
            timeEl.textContent = fmtDur(s);
            if (s >= 300)
                stopVoiceRecording(); // 5-minute cap
        }, 250);
    }
    function hideRecordingBar() {
        const bar = document.getElementById('rec-bar');
        if (bar)
            bar.classList.add('hidden');
        const composer = document.querySelector('.composer');
        const blocked = state.current && state.current.peer && state.current.peer.iBlocked;
        if (composer && !blocked)
            composer.classList.remove('hidden');
    }
    // Decode whatever was recorded and re-encode to 16 kHz mono 16-bit WAV.
    async function blobToWav(blob) {
        const AC = window.AudioContext || window.webkitAudioContext;
        const ctx = new AC();
        try {
            const buf = await blob.arrayBuffer();
            const audio = await new Promise((resolve, reject) => {
                let ret;
                try {
                    ret = ctx.decodeAudioData(buf, resolve, reject);
                }
                catch (e) {
                    reject(e);
                    return;
                }
                if (ret && typeof ret.then === 'function')
                    ret.then(resolve, reject);
            });
            const rate = 16000;
            const mono = downmixMono(audio);
            const res = resampleLinear(mono, audio.sampleRate, rate);
            return encodeWav(res, rate);
        }
        finally {
            try {
                ctx.close();
            }
            catch (e) { }
        }
    }
    function downmixMono(audioBuf) {
        const ch = audioBuf.numberOfChannels;
        if (ch === 1)
            return audioBuf.getChannelData(0).slice();
        const len = audioBuf.length;
        const out = new Float32Array(len);
        for (let c = 0; c < ch; c++) {
            const d = audioBuf.getChannelData(c);
            for (let i = 0; i < len; i++)
                out[i] += d[i] / ch;
        }
        return out;
    }
    function resampleLinear(data, fromRate, toRate) {
        if (fromRate === toRate)
            return data;
        const ratio = fromRate / toRate;
        const outLen = Math.floor(data.length / ratio);
        const out = new Float32Array(outLen);
        for (let i = 0; i < outLen; i++) {
            const idx = i * ratio;
            const i0 = Math.floor(idx), i1 = Math.min(i0 + 1, data.length - 1);
            out[i] = data[i0] + (data[i1] - data[i0]) * (idx - i0);
        }
        return out;
    }
    function encodeWav(samples, rate) {
        const buf = new ArrayBuffer(44 + samples.length * 2);
        const view = new DataView(buf);
        const wstr = (off, s) => { for (let i = 0; i < s.length; i++)
            view.setUint8(off + i, s.charCodeAt(i)); };
        wstr(0, 'RIFF');
        view.setUint32(4, 36 + samples.length * 2, true);
        wstr(8, 'WAVE');
        wstr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, rate, true);
        view.setUint32(28, rate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        wstr(36, 'data');
        view.setUint32(40, samples.length * 2, true);
        let off = 44;
        for (let i = 0; i < samples.length; i++) {
            let s = Math.max(-1, Math.min(1, samples[i]));
            view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
            off += 2;
        }
        return new Blob([view], { type: 'audio/wav' });
    }
    // Custom voice-message player (play/pause + scrubber + duration).
    function voicePlayerHtml(m) {
        const label = (m.attachmentName && /^\d+:\d\d$/.test(m.attachmentName)) ? m.attachmentName : '🎤';
        return `<div class="vp" data-vp>
      <button class="vp-btn" data-vp-toggle aria-label="Play">${IC.play}</button>
      <div class="vp-track" data-vp-track><div class="vp-fill"></div></div>
      <span class="vp-dur">${escapeHtml(label)}</span>
      <button class="vp-speed" data-vp-speed aria-label="Playback speed">1×</button>
      <audio src="${escapeHtml(mediaUrl(m.attachmentUrl))}" preload="metadata"></audio>
    </div>`;
    }
    function bindVoicePlayers() {
        $$('#messages .vp').forEach((vp) => {
            if (vp.dataset.bound)
                return;
            vp.dataset.bound = '1';
            const audio = vp.querySelector('audio');
            const fill = vp.querySelector('.vp-fill');
            const btn = vp.querySelector('[data-vp-toggle]');
            const durEl = vp.querySelector('.vp-dur');
            if (!audio)
                return;
            const setIcon = () => { btn.innerHTML = audio.paused ? IC.play : IC.pause; vp.classList.toggle('playing', !audio.paused); };
            audio.addEventListener('loadedmetadata', () => {
                if (isFinite(audio.duration) && audio.duration > 0 && durEl)
                    durEl.textContent = fmtDur(audio.duration);
            });
            audio.addEventListener('timeupdate', () => { if (audio.duration && fill)
                fill.style.width = (audio.currentTime / audio.duration * 100) + '%'; });
            audio.addEventListener('play', setIcon);
            audio.addEventListener('pause', setIcon);
            audio.addEventListener('ended', () => { if (fill)
                fill.style.width = '0%'; setIcon(); });
            setIcon();
        });
    }
    // ============================================================
    // SOCKET EVENT HANDLERS
    // ============================================================
    function peerFromEnvelope(env) {
        const ids = Object.keys(env.participants).map(Number);
        const peerId = ids.find((id) => id !== state.me.id);
        return env.participants[peerId];
    }
    function onMessageNew(env) {
        if (env.isGroup)
            return onGroupMessageNew(env);
        const msg = env.message;
        const peerInfo = peerFromEnvelope(env);
        const convId = msg.conversationId;
        const isMine = msg.senderId === state.me.id;
        const isOpen = state.current && state.current.conversationId === convId;
        // make sure we know this friend (e.g. brand-new conversation)
        if (!state.friends.has(peerInfo.id)) {
            state.friends.set(peerInfo.id, { ...peerInfo, online: true, conversationId: convId });
        }
        else {
            state.friends.get(peerInfo.id).conversationId = convId;
        }
        const friend = state.friends.get(peerInfo.id);
        // update conversation list entry
        let conv = state.conversations.get(convId);
        if (!conv) {
            conv = { id: convId, friend: friend, lastMessage: msg, unread: 0 };
            state.conversations.set(convId, conv);
        }
        conv.lastMessage = msg;
        conv.friend = friend;
        conv.archived = false; // a new message revives an archived chat
        const prevStreak = conv.streak;
        if (typeof env.streak === 'number')
            conv.streak = env.streak; // 🔥
        // TikTok-style milestone celebration when the streak lands on a landmark day
        if (typeof prevStreak === 'number' && conv.streak > prevStreak && MILESTONE_DAYS.indexOf(conv.streak) !== -1) {
            celebrateStreak(conv.streak);
        }
        // I received it — tell the sender it was delivered (✓✓), even if I'm not
        // looking at this chat right now.
        if (!isMine)
            state.socket.emit('message:delivered', { conversationId: convId });
        if (isOpen) {
            if (!(isMine && reconcileOptimistic(msg))) {
                state.messages.push(msg);
                appendMessage(msg);
            }
            conv.unread = 0;
            if (!isMine) {
                state.socket.emit('message:read', { conversationId: convId });
            }
        }
        else if (!isMine) {
            conv.unread = (conv.unread || 0) + 1;
            if (!conv.muted)
                toast('💬', friendName(friend), previewText(msg, conv), () => openConversation(convId, friend.id));
        }
        renderChats();
        if (isOpen)
            updatePeerBadges();
    }
    function onGroupMessageNew(env) {
        const msg = env.message;
        const convId = env.conversationId || msg.conversationId;
        const isMine = msg.senderId === state.me.id;
        const isOpen = state.current && state.current.isGroup && state.current.conversationId === convId;
        let conv = state.conversations.get(convId);
        if (!conv) {
            // we don't have this group yet — pull the list so it appears correctly
            conv = { id: convId, isGroup: true, group: { id: convId, name: 'Group', members: env.sender ? [env.sender] : [] }, lastMessage: msg, unread: 0 };
            state.conversations.set(convId, conv);
            loadConversations().then(renderChats).catch(() => { });
        }
        conv.lastMessage = msg;
        conv.archived = false; // a new message revives an archived chat
        // learn the sender as a group member if we didn't know them
        if (env.sender && conv.group && !(conv.group.members || []).some((u) => u.id === env.sender.id)) {
            conv.group.members = (conv.group.members || []).concat(env.sender);
        }
        if (isOpen) {
            if (!(isMine && reconcileOptimistic(msg))) {
                state.messages.push(msg);
                appendMessage(msg);
            }
            conv.unread = 0;
            if (!isMine)
                state.socket.emit('message:read', { conversationId: convId });
        }
        else if (!isMine) {
            conv.unread = (conv.unread || 0) + 1;
            if (!conv.muted) {
                const who = env.sender ? String(env.sender.displayName || '').split(/\s+/)[0] : '';
                toast('👥', conv.group.name || 'Group', (who ? who + ': ' : '') + previewText(msg).replace(/^You: /, ''), () => openGroup(convId));
            }
        }
        renderChats();
    }
    function onMessageRead(payload) {
        if (state.current && state.current.conversationId === payload.conversationId) {
            if (payload.byUserId !== state.me.id) {
                state.partnerLastRead = Math.max(state.partnerLastRead || 0, payload.lastReadMessageId);
                updateSeenRow();
                updateTicks();
            }
        }
    }
    function onMessageDelivered(payload) {
        if (state.current && state.current.conversationId === payload.conversationId) {
            if (payload.byUserId !== state.me.id) {
                state.partnerLastDelivered = Math.max(state.partnerLastDelivered || 0, payload.lastDeliveredMessageId);
                updateTicks();
            }
        }
    }
    async function onFriendRequest(payload) {
        await loadRequests();
        updateReqBadge();
        renderRequests();
        toast('👤', 'Friend request', `${payload.from.displayName} wants to connect`, () => {
            $('.tab[data-tab="requests"]').click();
        });
    }
    function onFriendAccepted(payload) {
        const f = payload.friend;
        state.friends.set(f.id, f);
        // remove from any pending request lists
        state.requests.incoming = state.requests.incoming.filter((r) => r.id !== f.id);
        state.requests.outgoing = state.requests.outgoing.filter((r) => r.id !== f.id);
        renderAll();
        toast('🎉', 'New friend', `You and ${f.displayName} are now friends!`);
    }
    function onPresence(payload) {
        const f = state.friends.get(payload.userId);
        if (f) {
            f.online = payload.online;
            f.lastSeen = payload.lastSeen;
        }
        if (state.current && state.current.peer && state.current.peer.id === payload.userId) {
            Object.assign(state.current.peer, { online: payload.online, lastSeen: payload.lastSeen });
            updatePeerStatus();
        }
        renderChats();
        renderFriends();
    }
    function onTyping(payload) {
        if (!state.current || state.current.conversationId !== payload.conversationId)
            return;
        if (payload.fromUserId === state.me.id)
            return;
        const isGroup = state.current.isGroup;
        if (!isGroup && payload.fromUserId !== state.current.peer.id)
            return;
        const row = $('#typing-row');
        clearTimeout(state.peerTypingTimer);
        if (payload.isTyping) {
            const name = isGroup ? (payload.fromName || 'Someone') : state.current.peer.displayName;
            $('#typing-text').textContent = name + ' is typing';
            row.classList.add('show');
            state.peerTypingTimer = setTimeout(() => row.classList.remove('show'), 5000);
        }
        else {
            row.classList.remove('show');
        }
    }
    // ============================================================
    // LIGHTBOX
    // ============================================================
    $('#chat-pet').addEventListener('click', (e) => {
        e.stopPropagation();
        openPetInfo();
    });
    $('#messages').addEventListener('click', (e) => {
        // selection mode: a tap toggles the message
        if (state.selecting) {
            const sel = e.target.closest('.msg[data-mid]');
            if (sel)
                toggleSelect(sel);
            return;
        }
        // tap a reply quote -> jump to the original message
        const jump = e.target.closest('[data-reply-jump]');
        if (jump) {
            jumpToMessage(Number(jump.dataset.replyJump));
            return;
        }
        // tap a poll option -> vote (or un-vote by tapping your choice again)
        const pvote = e.target.closest('[data-pollvote]');
        if (pvote) {
            const mid = Number(pvote.dataset.pollvote);
            const idx = Number(pvote.dataset.opt);
            const mm = state.messages.find((x) => x.id === mid);
            if (mm && mm.poll && state.socket) {
                const mine = (mm.poll.votes || []).find((v) => v.userId === state.me.id);
                let next = (mm.poll.votes || []).filter((v) => v.userId !== state.me.id);
                if (!mine || mine.optionIndex !== idx)
                    next.push({ userId: state.me.id, optionIndex: idx });
                mm.poll.votes = next;
                const wrap = messagesEl.querySelector(`.msg[data-mid="${mid}"] .bwrap`);
                if (wrap)
                    wrap.outerHTML = renderBubble(mm);
                haptic();
                state.socket.emit('poll:vote', { messageId: mid, optionIndex: idx }, (resp) => {
                    if (resp && resp.error)
                        toast('⚠️', 'Vote failed', resp.error);
                });
            }
            return;
        }
        // tap a Tic-Tac-Toe square -> play the move (server validates the turn)
        const gcell = e.target.closest('[data-gcell]');
        if (gcell && !gcell.disabled) {
            const mid = Number(gcell.dataset.game);
            const cell = Number(gcell.dataset.gcell);
            if (state.socket) {
                haptic();
                state.socket.emit('game:move', { messageId: mid, cell }, (resp) => {
                    if (resp && resp.error)
                        toast('🎮', 'Oops', resp.error);
                });
            }
            return;
        }
        // "Play again" under a finished game -> start a fresh match
        if (e.target.closest('[data-game-again]')) {
            startGame();
            return;
        }
        // tap a view-once photo -> open it once, then it's burned for everyone
        const vonce = e.target.closest('[data-vonce]');
        if (vonce) {
            const mid = Number(vonce.dataset.vonce);
            const mm = state.messages.find((x) => x.id === mid);
            if (mm && mm.attachmentUrl && !mm.consumed) {
                openLightbox('image', mediaUrl(mm.attachmentUrl));
                if (state.socket)
                    state.socket.emit('message:view-once', { messageId: mid });
            }
            return;
        }
        // voice player: play/pause + scrub
        const toggle = e.target.closest('[data-vp-toggle]');
        if (toggle) {
            const audio = toggle.closest('.vp').querySelector('audio');
            if (audio) {
                $$('#messages audio').forEach((a) => { if (a !== audio)
                    a.pause(); });
                if (audio.paused)
                    audio.play().catch(() => { });
                else
                    audio.pause();
            }
            return;
        }
        const track = e.target.closest('[data-vp-track]');
        if (track) {
            const audio = track.closest('.vp').querySelector('audio');
            if (audio && audio.duration) {
                const rect = track.getBoundingClientRect();
                audio.currentTime = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * audio.duration;
            }
            return;
        }
        const sp = e.target.closest('[data-vp-speed]');
        if (sp) {
            const audio = sp.closest('.vp').querySelector('audio');
            const speeds = [1, 1.5, 2];
            const next = speeds[(speeds.indexOf(audio.playbackRate || 1) + 1) % speeds.length] || 1;
            audio.playbackRate = next;
            sp.textContent = next + '×';
            return;
        }
        const light = e.target.closest('[data-light]');
        if (!light)
            return;
        const type = light.dataset.light;
        const body = $('#lightbox-body');
        if (type === 'image') {
            body.innerHTML = `<img class="lb-img" src="${light.getAttribute('src')}" alt="">`;
            setupImageZoom(body.querySelector('.lb-img'));
        }
        else {
            body.innerHTML = `<video src="${light.getAttribute('src')}" controls autoplay></video>`;
        }
        $('#lightbox').classList.remove('hidden');
    });
    $('#lightbox-close').addEventListener('click', closeLightbox);
    $('#lightbox').addEventListener('click', (e) => {
        if (e.target.id === 'lightbox' || e.target.id === 'lightbox-body')
            closeLightbox();
    });
    function closeLightbox() {
        $('#lightbox-body').innerHTML = '';
        $('#lightbox').classList.add('hidden');
    }
    // Open the lightbox directly (used by the profile shared-media grid, which
    // lives outside #messages so it can't rely on that delegated handler).
    function openLightbox(type, src) {
        const body = $('#lightbox-body');
        if (type === 'video') {
            body.innerHTML = `<video src="${escapeHtml(src)}" controls autoplay></video>`;
        }
        else {
            body.innerHTML = `<img class="lb-img" src="${escapeHtml(src)}" alt="">`;
            setupImageZoom(body.querySelector('.lb-img'));
        }
        $('#lightbox').classList.remove('hidden');
    }
    // Save the open photo/video to the device (before it auto-expires at 24h).
    const dlBtn = document.getElementById('lightbox-download');
    if (dlBtn)
        dlBtn.addEventListener('click', async () => {
            const el = $('#lightbox-body').querySelector('img, video');
            if (!el)
                return;
            const src = el.getAttribute('src');
            const isVid = el.tagName === 'VIDEO';
            dlBtn.classList.add('busy');
            try {
                const resp = await fetch(src, { mode: 'cors' });
                const blob = await resp.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'tea-' + Date.now() + (isVid ? '.mp4' : '.jpg');
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 5000);
                toast('✅', 'Saved', isVid ? 'Video downloaded' : 'Photo downloaded');
            }
            catch (e) {
                // CORS / iOS fallback: open it so they can long-press → Save
                window.open(src, '_blank');
            }
            finally {
                dlBtn.classList.remove('busy');
            }
        });
    // Pinch / wheel / double-tap zoom + drag-to-pan for the lightbox image.
    function setupImageZoom(img) {
        if (!img)
            return;
        let scale = 1, tx = 0, ty = 0;
        let startDist = 0, startScale = 1;
        let panning = false, sx = 0, sy = 0, stx = 0, sty = 0;
        let lastTap = 0;
        const smooth = (on) => { img.style.transition = on ? 'transform .2s cubic-bezier(.2,.8,.2,1)' : 'none'; };
        const apply = () => {
            img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
            img.style.cursor = scale > 1 ? 'grab' : 'zoom-in';
        };
        const clamp = () => {
            const maxX = (img.clientWidth * (scale - 1)) / 2;
            const maxY = (img.clientHeight * (scale - 1)) / 2;
            tx = Math.max(-maxX, Math.min(maxX, tx));
            ty = Math.max(-maxY, Math.min(maxY, ty));
        };
        const reset = () => { smooth(true); scale = 1; tx = 0; ty = 0; apply(); };
        const zoomTo = (s) => { smooth(true); scale = s; clamp(); apply(); };
        const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
        img.addEventListener('wheel', (e) => {
            e.preventDefault();
            smooth(false);
            scale = Math.min(5, Math.max(1, scale - e.deltaY * 0.002 * scale));
            if (scale === 1) {
                tx = 0;
                ty = 0;
            }
            clamp();
            apply();
        }, { passive: false });
        img.addEventListener('dblclick', (e) => { e.preventDefault(); scale > 1 ? reset() : zoomTo(2.5); });
        img.addEventListener('touchstart', (e) => {
            if (e.touches.length === 2) {
                startDist = dist(e.touches);
                startScale = scale;
                smooth(false);
            }
            else if (e.touches.length === 1) {
                const now = Date.now();
                if (now - lastTap < 300) {
                    scale > 1 ? reset() : zoomTo(2.5);
                }
                lastTap = now;
                if (scale > 1) {
                    panning = true;
                    smooth(false);
                    sx = e.touches[0].clientX;
                    sy = e.touches[0].clientY;
                    stx = tx;
                    sty = ty;
                }
            }
        }, { passive: true });
        img.addEventListener('touchmove', (e) => {
            if (e.touches.length === 2) {
                e.preventDefault();
                scale = Math.min(5, Math.max(1, startScale * (dist(e.touches) / (startDist || 1))));
                if (scale === 1) {
                    tx = 0;
                    ty = 0;
                }
                clamp();
                apply();
            }
            else if (panning && e.touches.length === 1) {
                e.preventDefault();
                tx = stx + (e.touches[0].clientX - sx);
                ty = sty + (e.touches[0].clientY - sy);
                clamp();
                apply();
            }
        }, { passive: false });
        img.addEventListener('touchend', (e) => { if (e.touches.length === 0)
            panning = false; });
        // mouse drag-to-pan (desktop) — listeners added per drag and cleaned up after
        img.addEventListener('mousedown', (e) => {
            if (scale <= 1)
                return;
            e.preventDefault();
            panning = true;
            smooth(false);
            sx = e.clientX;
            sy = e.clientY;
            stx = tx;
            sty = ty;
            img.style.cursor = 'grabbing';
            const move = (ev) => { tx = stx + (ev.clientX - sx); ty = sty + (ev.clientY - sy); clamp(); apply(); };
            const up = () => {
                panning = false;
                apply();
                window.removeEventListener('mousemove', move);
                window.removeEventListener('mouseup', up);
            };
            window.addEventListener('mousemove', move);
            window.addEventListener('mouseup', up);
        });
        apply();
    }
    // If media was auto-deleted (24h privacy clear), show a tidy placeholder
    // instead of a broken-image icon. Error events don't bubble, so capture them.
    const GONE_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M21 15l-5-5M3 5.5A1.5 1.5 0 0 1 4.5 4H17M21 8v9.5a1.5 1.5 0 0 1-1.5 1.5H6"/></svg>';
    document.addEventListener('error', (e) => {
        const t = e.target;
        if (!t || t.tagName !== 'IMG')
            return;
        const wrap = t.closest('.bubble.media');
        if (wrap && !wrap.querySelector('.media-gone')) {
            t.remove();
            wrap.insertAdjacentHTML('afterbegin', `<div class="media-gone">${GONE_IC}<span>Photo expired</span></div>`);
        }
    }, true);
    // ============================================================
    // MESSAGE ACTIONS (react · unsend · copy) — long-press / right-click
    // ============================================================
    const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '😡'];
    const EMOJI_PICKER = ['👍', '👎', '❤️', '🔥', '😂', '🤣', '😊', '😍', '🥰', '😘', '😎', '🤩', '😋', '😅', '😭', '😢', '😡', '🤬', '😱', '😨', '😴', '🤔', '🙄', '😏', '😬', '🤗', '🥺', '🙏', '👏', '🙌', '💪', '👌', '✌️', '🤝', '💯', '✨', '⭐', '🎉', '🎊', '🥳', '💀', '👻', '🤡', '💩', '🤖', '👀', '💔', '💖', '💕', '💜', '💙', '💚', '🧡', '🤍', '🌹', '🌸', '🍀', '☀️', '🌙', '⚡', '🍕', '🍔', '🍓', '☕', '🍵', '🎂', '🍻', '⚽', '🏀', '🎮', '🎵', '📷', '💸', '🚀', '🏆'];
    const messagesEl = $('#messages');
    let pressTimer = null;
    let touchState = null;
    let lastTapTime = 0;
    let lastTapEl = null;
    // Scroll to a message and flash a highlight (used by reply-quote taps).
    function jumpToMessage(id) {
        const el = messagesEl.querySelector(`.msg[data-mid="${id}"]`);
        if (!el) {
            toast('🔎', 'Unavailable', 'That message is no longer here');
            return;
        }
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.remove('jump-hl');
        void el.offsetWidth;
        el.classList.add('jump-hl');
        setTimeout(() => el.classList.remove('jump-hl'), 1600);
    }
    // Double-tap / double-click a bubble to ❤️ it (toggles).
    function quickLike(msgEl, target) {
        if (target && target.closest('img,video,audio,a,.vp,[data-light],[data-reply-jump]'))
            return;
        const m = state.messages.find((x) => x.id === Number(msgEl.dataset.mid));
        if (m && !m.unsent)
            reactToMessage(m.id, '❤️');
    }
    messagesEl.addEventListener('dblclick', (e) => {
        if (state.selecting)
            return;
        const msgEl = e.target.closest('.msg[data-mid]');
        if (msgEl)
            quickLike(msgEl, e.target);
    });
    // Scroll-to-bottom floating button (+ count of new messages while scrolled up).
    let newSinceScroll = 0;
    function nearBottom(box) { return box.scrollHeight - box.scrollTop - box.clientHeight < 140; }
    function updateScrollBtn() {
        const btn = document.getElementById('scroll-bottom');
        if (!btn)
            return;
        const show = !nearBottom(messagesEl);
        btn.classList.toggle('hidden', !show);
        const cnt = document.getElementById('sb-count');
        if (cnt) {
            if (show && newSinceScroll > 0) {
                const label = newSinceScroll > 99 ? '99+' : String(newSinceScroll);
                if (cnt.textContent !== label) { // bump only when the count changes
                    cnt.textContent = label;
                    cnt.classList.remove('bump');
                    void cnt.offsetWidth;
                    cnt.classList.add('bump');
                }
                cnt.classList.remove('hidden');
            }
            else
                cnt.classList.add('hidden');
        }
        if (!show)
            newSinceScroll = 0;
    }
    messagesEl.addEventListener('scroll', () => {
        updateScrollBtn();
        if (messagesEl.scrollTop < 80)
            loadOlderMessages();
    }, { passive: true });
    (function () {
        const btn = document.getElementById('scroll-bottom');
        if (btn)
            btn.addEventListener('click', () => {
                messagesEl.scrollTo({ top: messagesEl.scrollHeight, behavior: 'smooth' });
                newSinceScroll = 0;
                setTimeout(updateScrollBtn, 350);
            });
    })();
    function onTouchStart(e) {
        const msgEl = e.target.closest('.msg[data-mid]');
        if (!msgEl)
            return;
        if (state.selecting)
            return; // tap handled by the click listener (toggle)
        const now = Date.now();
        if (lastTapEl === msgEl && now - lastTapTime < 300) {
            // double tap -> quick like
            clearTimeout(pressTimer);
            pressTimer = null;
            touchState = null;
            lastTapTime = 0;
            lastTapEl = null;
            quickLike(msgEl, e.target);
            return;
        }
        lastTapTime = now;
        lastTapEl = msgEl;
        const t = e.touches[0];
        touchState = { el: msgEl, startX: t.clientX, startY: t.clientY, swiping: false };
        clearTimeout(pressTimer);
        pressTimer = setTimeout(() => {
            pressTimer = null;
            if (touchState && !touchState.swiping) {
                haptic(18);
                openMsgMenu(msgEl);
            }
        }, 480);
    }
    function onTouchMove(e) {
        if (!touchState)
            return;
        const t = e.touches[0];
        const dx = t.clientX - touchState.startX;
        const dy = t.clientY - touchState.startY;
        if (!touchState.swiping && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) + 4) {
            touchState.swiping = true;
            clearTimeout(pressTimer);
            pressTimer = null;
            touchState.el.classList.add('swiping');
        }
        if (touchState.swiping) {
            const out = touchState.el.classList.contains('out');
            const move = out ? Math.max(-90, Math.min(0, dx)) : Math.min(90, Math.max(0, dx));
            touchState.el.style.transform = `translateX(${move}px)`;
            touchState.el.classList.toggle('swipe-armed', Math.abs(move) > 52);
        }
    }
    function onTouchEnd() {
        clearTimeout(pressTimer);
        pressTimer = null;
        if (!touchState)
            return;
        const el = touchState.el;
        const armed = el.classList.contains('swipe-armed');
        el.classList.remove('swiping', 'swipe-armed');
        el.style.transform = '';
        if (armed) {
            const m = state.messages.find((x) => x.id === Number(el.dataset.mid));
            if (m && !m.unsent) {
                haptic(15);
                startReply(m);
            }
        }
        touchState = null;
    }
    messagesEl.addEventListener('touchstart', onTouchStart, { passive: true });
    messagesEl.addEventListener('touchmove', onTouchMove, { passive: true });
    messagesEl.addEventListener('touchend', onTouchEnd);
    messagesEl.addEventListener('touchcancel', onTouchEnd);
    messagesEl.addEventListener('contextmenu', (e) => {
        const msgEl = e.target.closest('.msg[data-mid]');
        if (msgEl) {
            e.preventDefault();
            openMsgMenu(msgEl);
        }
    });
    function startReply(m) {
        state.editing = null;
        state.replyTo = { id: m.id, senderId: m.senderId, preview: msgPreviewShort(m) };
        showReplyBar();
        msgInput.focus();
    }
    function startEdit(m) {
        state.replyTo = null;
        state.editing = m.id;
        $('#reply-bar-label').textContent = 'Editing message';
        $('#reply-bar-text').textContent = msgPreviewShort(m);
        $('#reply-bar').classList.remove('hidden');
        msgInput.value = m.body || '';
        autosizeComposer();
        refreshSendState();
        msgInput.focus();
    }
    function cancelEdit() {
        state.editing = null;
        $('#reply-bar').classList.add('hidden');
        msgInput.value = '';
        msgInput.style.height = 'auto';
        refreshSendState();
    }
    function msgPreviewShort(m) {
        if (m.unsent)
            return 'unsent a message';
        if (m.attachmentType === 'image')
            return '📷 Photo';
        if (m.attachmentType === 'video')
            return '🎥 Video';
        if (m.attachmentType === 'audio')
            return '🎤 Voice message';
        if (m.attachmentType === 'location')
            return '📍 Location';
        if (m.attachmentType === 'file')
            return '📎 ' + (m.attachmentName || 'File');
        return (m.body || '').slice(0, 90);
    }
    function showReplyBar() {
        if (!state.replyTo)
            return;
        const who = state.replyTo.senderId === state.me.id
            ? 'yourself'
            : (state.current && state.current.isGroup
                ? String(msgSenderUser(state.replyTo).displayName || 'them').split(/\s+/)[0]
                : ((state.current && state.current.peer && state.current.peer.displayName) || 'them'));
        $('#reply-bar-label').textContent = 'Replying to ' + who;
        $('#reply-bar-text').textContent = state.replyTo.preview;
        $('#reply-bar').classList.remove('hidden');
    }
    function cancelReply() {
        state.replyTo = null;
        state.privateQuote = null;
        const rb = $('#reply-bar');
        if (rb)
            rb.classList.add('hidden');
    }
    // Reply privately: jump to a DM with the group sender, quoting their message.
    function replyPrivately(m) {
        const sender = msgSenderUser(m);
        if (!sender || sender.id === state.me.id)
            return;
        if (!state.friends.has(sender.id)) {
            toast('⚠️', 'Not a friend', 'You can only reply privately to your friends.');
            return;
        }
        const name = friendName(state.friends.get(sender.id)) || sender.displayName || 'them';
        const quote = (msgPreviewShort(m) || '').slice(0, 80);
        openConversationByPeer(sender.id); // its synchronous setup clears the reply bar first…
        state.replyTo = null;
        state.privateQuote = { name, text: quote }; // …then we set the private-quote context
        $('#reply-bar-label').textContent = 'Private reply';
        $('#reply-bar-text').textContent = quote;
        $('#reply-bar').classList.remove('hidden');
        setTimeout(() => msgInput.focus(), 220);
    }
    const replyCancelBtn = $('#reply-cancel');
    if (replyCancelBtn)
        replyCancelBtn.addEventListener('click', () => { if (state.editing)
            cancelEdit();
        else
            cancelReply(); });
    // Swipe a message to the right to reply to it (WhatsApp-style gesture).
    (function swipeToReply() {
        const container = document.getElementById('messages');
        if (!container)
            return;
        let el = null, m = null, startX = 0, startY = 0, dx = 0, engaged = false, decided = false;
        const THRESH = 56;
        const setX = (x) => {
            const bw = el && el.querySelector('.bwrap');
            if (bw)
                bw.style.transform = x ? `translateX(${x}px)` : '';
            if (el)
                el.style.setProperty('--swipe', Math.min(1, x / THRESH).toFixed(2));
        };
        const reset = () => {
            if (el) {
                const bw = el.querySelector('.bwrap');
                if (bw) {
                    bw.style.transition = 'transform .18s ease';
                    bw.style.transform = '';
                    setTimeout(() => { if (bw)
                        bw.style.transition = ''; }, 200);
                }
                el.classList.remove('swiping');
            }
            el = null;
            m = null;
            engaged = false;
            decided = false;
            dx = 0;
        };
        container.addEventListener('touchstart', (e) => {
            if (state.selecting || e.touches.length !== 1)
                return;
            const msg = e.target.closest('.msg[data-mid]');
            if (!msg)
                return;
            const found = state.messages.find((x) => x.id === Number(msg.dataset.mid));
            if (!found || found.unsent)
                return;
            el = msg;
            m = found;
            engaged = true;
            decided = false;
            dx = 0;
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
        }, { passive: true });
        container.addEventListener('touchmove', (e) => {
            if (!engaged || !el)
                return;
            const mx = e.touches[0].clientX - startX, my = e.touches[0].clientY - startY;
            if (!decided) {
                if (Math.abs(mx) < 8 && Math.abs(my) < 8)
                    return;
                if (Math.abs(mx) > Math.abs(my) && mx > 0) {
                    decided = true;
                    el.classList.add('swiping');
                }
                else {
                    engaged = false;
                    return;
                }
            }
            dx = Math.max(0, Math.min(mx, 90));
            setX(dx);
            if (e.cancelable)
                e.preventDefault(); // lock out vertical scroll while swiping
        }, { passive: false });
        container.addEventListener('touchend', () => {
            const fire = engaged && decided && dx >= THRESH && m;
            const msg = m;
            reset();
            if (fire) {
                haptic();
                startReply(msg);
            }
        });
        container.addEventListener('touchcancel', reset, { passive: true });
    })();
    function openMsgMenu(msgEl) {
        const mid = Number(msgEl.dataset.mid);
        const m = state.messages.find((x) => x.id === mid);
        if (!m || m.unsent)
            return;
        const mine = m.senderId === state.me.id;
        const myReact = (m.reactions || []).find((r) => r.userId === state.me.id);
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="mm-reacts">
          ${REACTIONS.map((em, i) => `<button class="mm-react ${myReact && myReact.emoji === em ? 'on' : ''}" style="--i:${i}" data-react="${em}">${em}</button>`).join('')}
          <button class="mm-react mm-plus" style="--i:${REACTIONS.length}" data-emoji-more="1" aria-label="More emojis">+</button>
        </div>
        <div class="mm-actions">
          <button class="mm-act" data-reply="1">Reply</button>
          <button class="mm-act" data-star="1">${state.starredIds.has(m.id) ? '⭐ Unstar' : '⭐ Star'}</button>
          ${(state.current && state.current.isGroup && !mine) ? `<button class="mm-act" data-reply-private="1">Reply privately</button>` : ''}
          ${(m.body || m.attachmentUrl) ? `<button class="mm-act" data-forward="1">Forward</button>` : ''}
          ${(m.body || m.attachmentUrl) ? `<button class="mm-act" data-pin-msg="1">${state.pinned && state.pinned.id === m.id ? 'Unpin' : 'Pin'}</button>` : ''}
          ${mine && m.body ? `<button class="mm-act" data-edit="1">Edit</button>` : ''}
          ${m.body ? `<button class="mm-act" data-copy="1">Copy text</button>` : ''}
          ${(state.current && state.current.isGroup && mine) ? `<button class="mm-act" data-seen="1">Seen by</button>` : ''}
          <button class="mm-act" data-select="1">Select</button>
          ${mine ? `<button class="mm-act danger" data-unsend="1">Unsend</button>` : ''}
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const openedAt = Date.now();
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => {
            const react = e.target.closest('[data-react]');
            if (react) {
                reactToMessage(mid, react.dataset.react);
                return close();
            }
            if (e.target.closest('[data-emoji-more]')) {
                close();
                openEmojiPicker(mid);
                return;
            }
            if (e.target.closest('[data-reply]')) {
                startReply(m);
                return close();
            }
            if (e.target.closest('[data-star]')) {
                close();
                toggleStar(mid);
                return;
            }
            if (e.target.closest('[data-reply-private]')) {
                close();
                replyPrivately(m);
                return;
            }
            if (e.target.closest('[data-forward]')) {
                close();
                openForward(m);
                return;
            }
            if (e.target.closest('[data-pin-msg]')) {
                const isPinned = state.pinned && state.pinned.id === mid;
                pinMessage(isPinned ? null : mid);
                return close();
            }
            if (e.target.closest('[data-edit]')) {
                startEdit(m);
                return close();
            }
            if (e.target.closest('[data-unsend]')) {
                unsendMessage(mid);
                return close();
            }
            if (e.target.closest('[data-copy]')) {
                try {
                    navigator.clipboard.writeText(m.body || '');
                    toast('📋', 'Copied', 'Message copied');
                }
                catch (_) { }
                return close();
            }
            if (e.target.closest('[data-seen]')) {
                close();
                openSeenBy(mid);
                return;
            }
            if (e.target.closest('[data-select]')) {
                close();
                enterSelect(mid);
                return;
            }
            if (e.target.closest('[data-cancel]'))
                return close();
            // backdrop tap — ignore the trailing tap that opened the sheet
            if (e.target === overlay && Date.now() - openedAt > 220)
                close();
        });
    }
    // ---- starred messages ⭐ (per-user bookmarks, synced to the server) ----
    async function toggleStar(mid) {
        try {
            const r = await api('/api/messages/' + mid + '/star', { method: 'POST' });
            if (r.starred)
                state.starredIds.add(mid);
            else
                state.starredIds.delete(mid);
            // refresh the little ⭐ marker on the bubble if it's on screen
            const m = (state.messages || []).find((x) => x.id === mid);
            if (m) {
                const wrap = messagesEl.querySelector(`.msg[data-mid="${mid}"] .bwrap`);
                if (wrap)
                    wrap.outerHTML = renderBubble(m);
            }
            haptic();
            toast('⭐', r.starred ? 'Starred' : 'Unstarred', r.starred ? 'Saved to your starred messages' : 'Removed');
        }
        catch (e) {
            toast('⚠️', 'Error', e.message);
        }
    }
    async function openStarred() {
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet fwd-sheet">
        <div class="settings-title">⭐ Starred messages</div>
        <div class="fwd-list" id="star-list"><div class="empty-note">Loading…</div></div>
        <div class="mm-actions"><button class="mm-act" data-cancel="1">Close</button></div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        const list = overlay.querySelector('#star-list');
        try {
            const r = await api('/api/starred');
            const msgs = (r && r.messages) || [];
            if (!msgs.length) {
                list.innerHTML = '<div class="empty-note">Nothing starred yet.<br>Long-press a message → ⭐ Star.</div>';
            }
            else {
                list.innerHTML = msgs.map((m) => {
                    const conv = state.conversations.get(m.conversationId);
                    const title = conv ? convTitle(conv) : 'Chat';
                    return `<button class="star-row" data-star-open="${m.conversationId}" data-star-mid="${m.id}">
            <span class="star-prev">${escapeHtml(previewText(m, conv) || '…')}</span>
            <span class="star-meta">${escapeHtml(title)} · ${fmtTime(m.createdAt)}</span>
          </button>`;
                }).join('');
            }
        }
        catch (e) {
            list.innerHTML = '<div class="empty-note">Could not load starred messages.</div>';
        }
        overlay.addEventListener('click', async (e) => {
            const row = e.target.closest('[data-star-open]');
            if (row) {
                const cid = Number(row.dataset.starOpen);
                const mid = Number(row.dataset.starMid);
                const conv = state.conversations.get(cid);
                close();
                if (!conv) {
                    toast('🔎', 'Unavailable', 'That chat is no longer here');
                    return;
                }
                if (conv.isGroup)
                    await openGroup(cid);
                else
                    await openConversation(cid, conv.friend.id);
                jumpToMessage(mid);
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
    }
    function openForward(input) {
        const msgs = (Array.isArray(input) ? input : [input]).filter((m) => m && !m.unsent);
        if (!msgs.length)
            return;
        const friends = Array.from(state.friends.values())
            .sort((a, b) => friendName(a).localeCompare(friendName(b)));
        const selected = new Set();
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet fwd-sheet">
        <div class="settings-title">Forward to…</div>
        ${friends.length ? '' : '<div class="empty-note">No friends to forward to.</div>'}
        <div class="fwd-list">
          ${friends.map((f) => `
            <button class="fwd-row" data-fid="${f.id}">
              ${avatarHtml(f)}
              <span class="fwd-name">${escapeHtml(friendName(f))}</span>
              <span class="fwd-check">${IC.check}</span>
            </button>`).join('')}
        </div>
        <div class="mm-actions">
          <button class="mm-act primary" id="fwd-send" disabled>Send</button>
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const openedAt = Date.now();
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        const sendBtn = overlay.querySelector('#fwd-send');
        overlay.addEventListener('click', (e) => {
            const row = e.target.closest('[data-fid]');
            if (row) {
                const id = Number(row.dataset.fid);
                if (selected.has(id)) {
                    selected.delete(id);
                    row.classList.remove('sel');
                }
                else {
                    selected.add(id);
                    row.classList.add('sel');
                }
                sendBtn.disabled = selected.size === 0;
                sendBtn.textContent = selected.size > 1 ? `Send (${selected.size})` : 'Send';
                return;
            }
            if (e.target.closest('#fwd-send')) {
                if (!selected.size || !state.socket)
                    return;
                selected.forEach((toUserId) => {
                    msgs.forEach((mm) => {
                        const attachment = mm.attachmentUrl
                            ? { url: mm.attachmentUrl, type: mm.attachmentType, name: mm.attachmentName } : null;
                        state.socket.emit('message:send', { toUserId, body: mm.body || '', attachment, replyToId: null }, (resp) => {
                            if (resp && resp.error)
                                toast('⚠️', 'Not forwarded', resp.error);
                        });
                    });
                });
                close();
                if (state.selecting)
                    exitSelect();
                toast('↪️', 'Forwarded', selected.size > 1 ? `Sent to ${selected.size} chats` : 'Forwarded');
                return;
            }
            if (e.target.closest('[data-cancel]'))
                return close();
            if (e.target === overlay && Date.now() - openedAt > 220)
                close();
        });
    }
    function openEmojiPicker(mid) {
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet emoji-sheet">
        <div class="settings-title">React</div>
        <div class="emoji-grid">
          ${EMOJI_PICKER.map((e) => `<button class="emoji-pick" data-emoji="${e}">${e}</button>`).join('')}
        </div>
        <button class="mm-act" data-cancel="1">Cancel</button>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const openedAt = Date.now();
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', (e) => {
            const pick = e.target.closest('[data-emoji]');
            if (pick) {
                reactToMessage(mid, pick.dataset.emoji);
                return close();
            }
            if (e.target.closest('[data-cancel]'))
                return close();
            if (e.target === overlay && Date.now() - openedAt > 220)
                close();
        });
    }
    function reactToMessage(mid, emoji) {
        if (!state.socket)
            return;
        haptic();
        state.socket.emit('message:react', { messageId: mid, emoji }, (resp) => {
            if (resp && resp.error)
                toast('⚠️', 'Could not react', resp.error);
        });
    }
    function unsendMessage(mid) {
        if (!state.socket)
            return;
        state.socket.emit('message:delete', { messageId: mid }, (resp) => {
            if (resp && resp.error)
                toast('⚠️', 'Could not unsend', resp.error);
        });
    }
    // ---------- pinned message ----------
    function renderPinnedBanner(msg) {
        const bar = document.getElementById('pin-bar');
        if (!bar)
            return;
        state.pinned = msg || null;
        if (!msg) {
            bar.classList.add('hidden');
            bar.innerHTML = '';
            return;
        }
        bar.classList.remove('hidden');
        bar.classList.remove('pin-in');
        void bar.offsetWidth;
        bar.classList.add('pin-in');
        bar.innerHTML = `
      <span class="pin-ic">${IC.pin}</span>
      <div class="pin-main" data-pin-jump="${msg.id}">
        <div class="pin-label">Pinned message</div>
        <div class="pin-prev">${escapeHtml(msgPreviewShort(msg))}</div>
      </div>
      <button class="icon-btn pin-x" data-unpin aria-label="Unpin">✕</button>`;
    }
    function pinMessage(mid) {
        if (!state.socket || !state.current)
            return;
        haptic();
        state.socket.emit('message:pin', { conversationId: state.current.conversationId, messageId: mid }, (r) => {
            if (r && r.error)
                toast('⚠️', 'Could not pin', r.error);
        });
    }
    (function () {
        const bar = document.getElementById('pin-bar');
        if (!bar)
            return;
        bar.addEventListener('click', (e) => {
            if (e.target.closest('[data-unpin]')) {
                pinMessage(null);
                return;
            }
            const j = e.target.closest('[data-pin-jump]');
            if (j)
                jumpToMessage(Number(j.dataset.pinJump));
        });
    })();
    function onConversationPin(payload) {
        if (state.current && state.current.conversationId === payload.conversationId) {
            renderPinnedBanner(payload.message);
        }
    }
    // ---------- multi-select ----------
    function enterSelect(firstId) {
        state.selecting = true;
        state.selected = new Set();
        if (firstId)
            state.selected.add(firstId);
        messagesEl.classList.add('selecting');
        document.getElementById('chat-active').classList.add('selecting');
        document.getElementById('select-bar').classList.remove('hidden');
        messagesEl.querySelectorAll('.msg[data-mid]').forEach((el) => el.classList.toggle('selected', state.selected.has(Number(el.dataset.mid))));
        updateSelectBar();
    }
    function exitSelect() {
        state.selecting = false;
        state.selected = new Set();
        messagesEl.classList.remove('selecting');
        const ca = document.getElementById('chat-active');
        if (ca)
            ca.classList.remove('selecting');
        const bar = document.getElementById('select-bar');
        if (bar)
            bar.classList.add('hidden');
        messagesEl.querySelectorAll('.msg.selected').forEach((el) => el.classList.remove('selected'));
    }
    function toggleSelect(msgEl) {
        const id = Number(msgEl.dataset.mid);
        const m = state.messages.find((x) => x.id === id);
        if (!m || m.unsent)
            return;
        if (state.selected.has(id)) {
            state.selected.delete(id);
            msgEl.classList.remove('selected');
        }
        else {
            state.selected.add(id);
            msgEl.classList.add('selected');
        }
        if (state.selected.size === 0)
            return exitSelect();
        updateSelectBar();
    }
    function updateSelectBar() {
        const n = state.selected ? state.selected.size : 0;
        const cnt = document.getElementById('sel-count');
        if (cnt)
            cnt.textContent = n + ' selected';
        const allMine = [...state.selected].every((id) => {
            const m = state.messages.find((x) => x.id === id);
            return m && m.senderId === state.me.id;
        });
        const del = document.getElementById('sel-delete');
        if (del)
            del.classList.toggle('hidden', !allMine || n === 0);
    }
    function selectedMessages() {
        return [...(state.selected || [])].map((id) => state.messages.find((x) => x.id === id)).filter(Boolean);
    }
    (function () {
        const cancel = document.getElementById('sel-cancel');
        const fwd = document.getElementById('sel-forward');
        const del = document.getElementById('sel-delete');
        if (cancel)
            cancel.addEventListener('click', exitSelect);
        if (fwd)
            fwd.addEventListener('click', () => { const msgs = selectedMessages(); if (msgs.length)
                openForward(msgs); });
        if (del)
            del.addEventListener('click', () => {
                [...state.selected].forEach((id) => {
                    const m = state.messages.find((x) => x.id === id);
                    if (m && m.senderId === state.me.id)
                        unsendMessage(id);
                });
                exitSelect();
            });
    })();
    function onMessageReaction(payload) {
        const m = state.messages.find((x) => x.id === payload.messageId);
        if (m && state.current && state.current.conversationId === payload.conversationId) {
            m.reactions = payload.reactions || [];
            updateMessageReactions(payload.messageId);
        }
    }
    function updateMessageReactions(messageId) {
        const m = state.messages.find((x) => x.id === messageId);
        const wrap = messagesEl.querySelector(`.msg[data-mid="${messageId}"] .bwrap`);
        if (!m || !wrap)
            return;
        const old = wrap.querySelector('.reactions');
        if (old)
            old.remove();
        const html = reactionsHtml(m);
        if (!html)
            return;
        const time = wrap.querySelector('.m-time');
        if (time)
            time.insertAdjacentHTML('beforebegin', html);
        else
            wrap.insertAdjacentHTML('beforeend', html);
    }
    function onMessageEdited(payload) {
        const m = state.messages.find((x) => x.id === payload.messageId);
        if (m) {
            m.body = payload.body;
            m.edited = true;
            if (state.current && state.current.conversationId === payload.conversationId) {
                const bwrap = messagesEl.querySelector(`.msg[data-mid="${payload.messageId}"] .bwrap`);
                if (bwrap)
                    bwrap.outerHTML = renderBubble(m);
            }
        }
        const conv = state.conversations.get(payload.conversationId);
        if (conv && conv.lastMessage && conv.lastMessage.id === payload.messageId) {
            conv.lastMessage = m || conv.lastMessage;
            renderChats();
        }
    }
    // Live poll results: someone voted → refresh that poll for everyone.
    function onPollUpdate(payload) {
        if (!payload || !payload.poll)
            return;
        const m = (state.messages || []).find((x) => x.id === payload.messageId);
        if (!m)
            return;
        m.poll = payload.poll;
        if (state.current && state.current.conversationId === payload.conversationId) {
            const wrap = messagesEl.querySelector(`.msg[data-mid="${payload.messageId}"] .bwrap`);
            if (wrap)
                wrap.outerHTML = renderBubble(m);
        }
    }
    function onGameUpdate(payload) {
        if (!payload || !payload.game)
            return;
        const m = (state.messages || []).find((x) => x.id === payload.messageId);
        if (!m)
            return;
        m.game = payload.game;
        if (state.current && state.current.conversationId === payload.conversationId) {
            const wrap = messagesEl.querySelector(`.msg[data-mid="${payload.messageId}"] .bwrap`);
            if (wrap)
                wrap.outerHTML = renderBubble(m);
        }
        // confetti when I win 🎉
        const g = payload.game;
        if (g.winner && g.winner !== 'draw' && state.me && (g.winner === 'x' ? g.x : g.o) === state.me.id) {
            playChatEffect('confetti');
        }
    }
    // Start a fresh Tic-Tac-Toe match in the open chat.
    function startGame() {
        if (!state.current || !state.socket)
            return;
        state.socket.emit('game:create', { ...sendTarget() }, (resp) => {
            if (resp && resp.error)
                toast('🎮', 'Could not start', resp.error);
        });
    }
    // A view-once photo was opened by its recipient → burn it on both sides.
    function onMessageConsumed(payload) {
        if (!payload)
            return;
        const m = (state.messages || []).find((x) => x.id === payload.messageId);
        if (m) {
            m.consumed = true;
            m.attachmentUrl = null;
            if (state.current && state.current.conversationId === payload.conversationId) {
                const bwrap = messagesEl.querySelector(`.msg[data-mid="${payload.messageId}"] .bwrap`);
                if (bwrap)
                    bwrap.outerHTML = renderBubble(m);
            }
        }
    }
    function onMessageUnsent(payload) {
        if (state.pinned && state.pinned.id === payload.messageId &&
            state.current && state.current.conversationId === payload.conversationId) {
            renderPinnedBanner(null);
        }
        const m = state.messages.find((x) => x.id === payload.messageId);
        if (m) {
            m.unsent = true;
            m.body = null;
            m.attachmentUrl = null;
            m.attachmentType = null;
            m.attachmentName = null;
            m.reactions = [];
            if (state.current && state.current.conversationId === payload.conversationId) {
                const bwrap = messagesEl.querySelector(`.msg[data-mid="${payload.messageId}"] .bwrap`);
                if (bwrap)
                    bwrap.outerHTML = renderBubble(m);
                updateSeenRow();
            }
        }
        const conv = state.conversations.get(payload.conversationId);
        if (conv && conv.lastMessage && conv.lastMessage.id === payload.messageId) {
            conv.lastMessage = m || conv.lastMessage;
            renderChats();
        }
    }
    function onConversationCleared(payload) {
        const conv = state.conversations.get(payload.conversationId);
        if (conv && conv.isGroup) {
            conv.lastMessage = null;
            conv.unread = 0;
        }
        else {
            state.conversations.delete(payload.conversationId);
        }
        if (state.current && state.current.conversationId === payload.conversationId) {
            state.messages = [];
            if (state.current.isGroup)
                renderMessages(); // stay in the now-empty group
            else
                backToList();
        }
        renderChats();
    }
    function removeFriendLocal(userId) {
        state.friends.delete(userId);
        for (const [cid, c] of state.conversations) {
            if (c.friend && c.friend.id === userId)
                state.conversations.delete(cid);
        }
        if (state.current && state.current.peer && state.current.peer.id === userId)
            backToList();
        renderAll();
    }
    function onFriendRemoved(payload) { removeFriendLocal(payload.userId); }
    // ---- group real-time events ----
    function onConversationNew(payload) {
        const c = payload && payload.conversation;
        if (!c)
            return;
        const existed = state.conversations.has(c.id);
        state.conversations.set(c.id, { ...state.conversations.get(c.id), ...c });
        renderChats();
        // only toast people who were just added (not the creator, who already has it)
        if (c.isGroup && !existed)
            toast('👥', 'New group', (c.group && c.group.name) || 'You were added to a group', () => openGroup(c.id));
    }
    function onGroupUpdated(payload) {
        const g = payload && payload.group;
        if (!g)
            return;
        const conv = state.conversations.get(g.id);
        if (conv) {
            conv.isGroup = true;
            conv.group = g;
        }
        if (state.current && state.current.isGroup && state.current.conversationId === g.id) {
            state.current.group = g;
            renderGroupHeader(g);
            renderMessages();
        }
        renderChats();
    }
    function onGroupRemoved(payload) {
        const cid = payload && payload.conversationId;
        if (!cid)
            return;
        state.conversations.delete(cid);
        if (state.current && state.current.conversationId === cid)
            backToList();
        renderChats();
    }
    // ---- chat header menu: delete conversation / unfriend ----
    const chatMoreBtn = document.getElementById('chat-more-btn');
    if (chatMoreBtn)
        chatMoreBtn.addEventListener('click', openChatMenu);
    // Tap the header avatar/name → open profile (1-to-1) or member list (group).
    const chatHeadEl = document.querySelector('.chat-head');
    if (chatHeadEl)
        chatHeadEl.addEventListener('click', (e) => {
            if (!e.target.closest('#peer-avatar') && !e.target.closest('.chat-peer'))
                return;
            if (!state.current)
                return;
            if (state.current.isGroup)
                openGroupMembers(state.current.group || {});
            else
                openProfile(state.current.peer, state.current.conversationId);
        });
    function openChatMenu() {
        if (!state.current)
            return;
        if (state.current.isGroup)
            return openGroupMenu();
        const peer = state.current.peer;
        const cid = state.current.conversationId;
        const conv = state.conversations.get(cid) || {};
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="mm-actions">
          <button class="mm-act" data-pin="1">${conv.pinned ? 'Unpin' : 'Pin'} conversation</button>
          <button class="mm-act" data-mute="1">${conv.muted ? 'Unmute' : 'Mute'} notifications</button>
          <button class="mm-act" data-archive="1">${conv.archived ? 'Unarchive' : '📦 Archive'}</button>
          <button class="mm-act" data-profile="1">View profile</button>
          <button class="mm-act" data-wallpaper="1">Chat wallpaper</button>
          <button class="mm-act" data-hideread="1"><span class="mm-tick">✓</span>Hide read receipts</button>
          <button class="mm-act" data-rename="1">Rename</button>
          <button class="mm-act" data-delconv="1">Delete conversation</button>
          <button class="mm-act ${peer.iBlocked ? '' : 'danger'}" data-block="1">${peer.iBlocked ? 'Unblock' : 'Block'} ${escapeHtml(friendName(peer))}</button>
          <button class="mm-act danger" data-unfriend="1">Unfriend ${escapeHtml(friendName(peer))}</button>
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        // reflect the server-side read-receipt preference on the toggle
        api('/api/conversations/' + cid + '/read-settings').then((r) => {
            if (!r || typeof r.hideRead !== 'boolean')
                return;
            const b = overlay.querySelector('[data-hideread]');
            if (b)
                b.classList.toggle('on', r.hideRead);
        }).catch(() => { });
        overlay.addEventListener('click', (e) => {
            if (e.target.closest('[data-pin]')) {
                close();
                toggleConvPref(cid, 'pinned', !conv.pinned);
                return;
            }
            if (e.target.closest('[data-mute]')) {
                close();
                toggleConvPref(cid, 'muted', !conv.muted);
                return;
            }
            if (e.target.closest('[data-archive]')) {
                close();
                toggleConvPref(cid, 'archived', !conv.archived);
                return;
            }
            if (e.target.closest('[data-profile]')) {
                close();
                openProfile(peer, cid);
                return;
            }
            if (e.target.closest('[data-wallpaper]')) {
                close();
                openWallpaperPicker(cid);
                return;
            }
            if (e.target.closest('[data-hideread]')) {
                const btn = e.target.closest('[data-hideread]');
                const want = !btn.classList.contains('on');
                btn.classList.toggle('on', want);
                haptic();
                api('/api/conversations/' + cid + '/read-settings', { method: 'POST', body: { hideRead: want } })
                    .catch(() => btn.classList.toggle('on', !want));
                return;
            }
            if (e.target.closest('[data-rename]')) {
                close();
                openRenameFriend(peer);
                return;
            }
            if (e.target.closest('[data-delconv]')) {
                close();
                if (confirm('Delete this conversation for both of you?'))
                    deleteConversation(cid);
                return;
            }
            if (e.target.closest('[data-block]')) {
                close();
                toggleBlock(peer, !peer.iBlocked);
                return;
            }
            if (e.target.closest('[data-unfriend]')) {
                close();
                if (confirm('Unfriend ' + friendName(peer) + '?'))
                    unfriend(peer.id);
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
    }
    function openGroupMenu() {
        const cid = state.current.conversationId;
        const conv = state.conversations.get(cid) || {};
        const group = state.current.group || {};
        const n = group.memberCount || (group.members || []).length || 0;
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="mm-actions">
          <button class="mm-act" data-pin="1">${conv.pinned ? 'Unpin' : 'Pin'} conversation</button>
          <button class="mm-act" data-mute="1">${conv.muted ? 'Unmute' : 'Mute'} notifications</button>
          <button class="mm-act" data-archive="1">${conv.archived ? 'Unarchive' : '📦 Archive'}</button>
          <button class="mm-act" data-members="1">View members (${n})</button>
          <button class="mm-act" data-wallpaper="1">Chat wallpaper</button>
          <button class="mm-act" data-rename="1">Rename group</button>
          <button class="mm-act" data-photo="1">Change group photo</button>
          <button class="mm-act" data-add="1">Add people</button>
          <button class="mm-act" data-delconv="1">Clear messages</button>
          <button class="mm-act danger" data-leave="1">Leave group</button>
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => {
            if (e.target.closest('[data-pin]')) {
                close();
                toggleConvPref(cid, 'pinned', !conv.pinned);
                return;
            }
            if (e.target.closest('[data-mute]')) {
                close();
                toggleConvPref(cid, 'muted', !conv.muted);
                return;
            }
            if (e.target.closest('[data-archive]')) {
                close();
                toggleConvPref(cid, 'archived', !conv.archived);
                return;
            }
            if (e.target.closest('[data-members]')) {
                close();
                openGroupMembers(group);
                return;
            }
            if (e.target.closest('[data-wallpaper]')) {
                close();
                openWallpaperPicker(cid);
                return;
            }
            if (e.target.closest('[data-rename]')) {
                close();
                openRenameGroup(cid, group);
                return;
            }
            if (e.target.closest('[data-photo]')) {
                close();
                changeGroupPhoto(cid);
                return;
            }
            if (e.target.closest('[data-add]')) {
                close();
                openAddMembers(cid, group);
                return;
            }
            if (e.target.closest('[data-delconv]')) {
                close();
                if (confirm('Clear all messages in this group?'))
                    deleteConversation(cid);
                return;
            }
            if (e.target.closest('[data-leave]')) {
                close();
                if (confirm('Leave “' + (group.name || 'this group') + '”?'))
                    leaveGroup(cid);
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
    }
    // ---------- chat wallpapers (per-conversation, stored locally) ----------
    const WALLPAPERS = [
        { id: '', label: 'Default', css: '' },
        { id: 'aurora', label: 'Aurora', css: 'linear-gradient(160deg,#0f2027,#203a43 55%,#2c5364)' },
        { id: 'ocean', label: 'Ocean', css: 'linear-gradient(160deg,#0c4a6e,#0e7490 60%,#155e75)' },
        { id: 'dusk', label: 'Dusk', css: 'linear-gradient(160deg,#2b1055,#7597de)' },
        { id: 'rose', label: 'Rose', css: 'linear-gradient(160deg,#4a044e,#9d174d 60%,#be123c)' },
        { id: 'forest', label: 'Forest', css: 'linear-gradient(160deg,#052e16,#166534 60%,#3f6212)' },
        { id: 'charcoal', label: 'Charcoal', css: 'linear-gradient(160deg,#111827,#1f2937 60%,#374151)' },
        { id: 'sky', label: 'Sky', css: 'linear-gradient(160deg,#e0f2fe,#bae6fd 60%,#7dd3fc)' },
        { id: 'sand', label: 'Sand', css: 'linear-gradient(160deg,#fef3c7,#fde68a 60%,#fcd34d)' },
    ];
    function wpFor(cid) { try {
        return localStorage.getItem('tea_wp_' + cid) || '';
    }
    catch (e) {
        return '';
    } }
    function applyWallpaper(cid) {
        if (!messagesEl)
            return;
        const wp = WALLPAPERS.find((w) => w.id === wpFor(cid));
        // crossfade only when the wallpaper actually changes (not on re-open)
        const wpId = wp ? wp.id : '';
        if (messagesEl.dataset.wp !== wpId) {
            messagesEl.dataset.wp = wpId;
            messagesEl.classList.remove('wp-fade');
            void messagesEl.offsetWidth;
            messagesEl.classList.add('wp-fade');
        }
        if (wp && wp.css) {
            messagesEl.style.backgroundImage = wp.css;
            messagesEl.style.backgroundSize = 'cover';
            messagesEl.style.backgroundPosition = 'center';
            messagesEl.classList.add('has-wp');
        }
        else {
            messagesEl.style.backgroundImage = '';
            messagesEl.style.backgroundSize = '';
            messagesEl.style.backgroundPosition = '';
            messagesEl.classList.remove('has-wp');
        }
    }
    function openWallpaperPicker(cid) {
        const cur = wpFor(cid);
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu wp-menu';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="mm-title">Chat wallpaper</div>
        <div class="wp-grid">
          ${WALLPAPERS.map((w) => `
            <button class="wp-tile ${w.id === cur ? 'sel' : ''}" data-wp="${w.id}">
              <span class="wp-swatch" style="background:${w.css || 'var(--surface)'}">${w.id ? '' : 'Aa'}</span>
              <span class="wp-label">${escapeHtml(w.label)}</span>
            </button>`).join('')}
        </div>
        <div class="mm-actions"><button class="mm-act" data-cancel="1">Close</button></div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => {
            const tile = e.target.closest('[data-wp]');
            if (tile) {
                const id = tile.dataset.wp || '';
                try {
                    if (id)
                        localStorage.setItem('tea_wp_' + cid, id);
                    else
                        localStorage.removeItem('tea_wp_' + cid);
                }
                catch (er) { }
                if (state.current && state.current.conversationId === cid)
                    applyWallpaper(cid);
                haptic();
                close();
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
    }
    // ---------- profile view (tap avatar → profile + shared media) ----------
    async function openProfile(user, cid) {
        if (!user)
            return;
        const overlay = document.createElement('div');
        overlay.className = 'profile-modal';
        overlay.innerHTML = `
      <div class="pm-card">
        <button class="pm-close" aria-label="Close">✕</button>
        <div class="pm-head">
          ${avatarHtml(user, { cls: 'pm-av', dot: !!user.online })}
          <div class="pm-name">${escapeHtml(friendName(user) || user.displayName || 'User')}</div>
          <div class="pm-user">@${escapeHtml(user.username || '')}</div>
          <div class="pm-status">${escapeHtml(lastSeenText(user))}</div>
        </div>
        <div class="pm-media-title">Shared media</div>
        <div class="pm-media" id="pm-media"><div class="pm-empty">Loading…</div></div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => {
            if (e.target.closest('.pm-close') || e.target === overlay) {
                close();
                return;
            }
            const cell = e.target.closest('[data-media]');
            if (cell) {
                openLightbox(cell.dataset.mtype, cell.dataset.src);
            }
        });
        const grid = overlay.querySelector('#pm-media');
        if (!cid) {
            grid.innerHTML = `<div class="pm-empty">No shared chat yet.</div>`;
            return;
        }
        try {
            const data = await api('/api/conversations/' + cid + '/media');
            const items = data.media || [];
            if (!items.length) {
                grid.innerHTML = `<div class="pm-empty">No photos or videos yet.</div>`;
                return;
            }
            grid.innerHTML = items.map((it) => {
                const src = mediaUrl(it.attachmentUrl);
                if (it.attachmentType === 'video') {
                    return `<button class="pm-cell" data-media="1" data-mtype="video" data-src="${escapeHtml(src)}"><video src="${escapeHtml(src)}#t=0.1" preload="metadata" muted playsinline></video><span class="pm-play">▶</span></button>`;
                }
                return `<button class="pm-cell" data-media="1" data-mtype="image" data-src="${escapeHtml(src)}"><img src="${escapeHtml(src)}" loading="lazy" alt=""></button>`;
            }).join('');
        }
        catch (er) {
            grid.innerHTML = `<div class="pm-empty">Couldn't load media.</div>`;
        }
    }
    // ============================================================
    // VOICE & VIDEO CALLS (WebRTC peer-to-peer, 1-to-1)
    // The server only relays signaling; audio/video flow directly peer-to-peer.
    // ============================================================
    const RTC_CONFIG = {
        iceServers: [
            { urls: [
                    'stun:stun.l.google.com:19302',
                    'stun:stun1.l.google.com:19302',
                    'stun:stun2.l.google.com:19302',
                    'stun:stun3.l.google.com:19302',
                    'stun:stun4.l.google.com:19302',
                    'stun:stun.1und1.de:3478',
                    'stun:stun.voiparound.com',
                    'stun:stun.voipstunt.com',
                ] },
            // Best-effort relay used only until the server hands us its real ICE
            // list (loadIceServers → /api/ice-servers, which uses Metered when set).
            { urls: [
                    'turn:openrelay.metered.ca:80',
                    'turn:openrelay.metered.ca:443',
                    'turn:openrelay.metered.ca:443?transport=tcp',
                ], username: 'openrelayproject', credential: 'openrelayproject' },
        ],
        iceCandidatePoolSize: 8,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
        iceTransportPolicy: 'all',
    };
    // Ask the server for its ICE/TURN list (lets a dedicated TURN be configured
    // server-side later — via env vars — without shipping new frontend code).
    // Falls back silently to the built-in public relay above on any failure.
    let _iceLoaded = false;
    function loadIceServers(force) {
        if (_iceLoaded && !force)
            return;
        _iceLoaded = true;
        api('/api/ice-servers').then((d) => {
            if (d && Array.isArray(d.iceServers) && d.iceServers.length) {
                RTC_CONFIG.iceServers = d.iceServers;
            }
        }).catch(() => { _iceLoaded = false; });
    }
    const CALL_IC = {
        phone: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.24c1.1.37 2.3.57 3.5.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.2.2 2.4.57 3.5a1 1 0 0 1-.24 1l-2.23 2.3Z"/></svg>',
        video: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4Z"/></svg>',
        hangup: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M12 9c-1.6 0-3.15.25-4.6.7v3.1a1 1 0 0 1-.6.92c-.9.39-1.7.9-2.43 1.5a1 1 0 0 1-1.32-.05L.3 13.4a1 1 0 0 1 0-1.42A16.94 16.94 0 0 1 12 7c4.6 0 8.77 1.83 11.83 4.98a1 1 0 0 1 0 1.42l-2.43 2.43a1 1 0 0 1-1.32.05 12.95 12.95 0 0 0-2.44-1.5 1 1 0 0 1-.59-.92v-3.1A15.7 15.7 0 0 0 12 9Z"/></svg>',
        mic: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z"/></svg>',
        micOff: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9v2a3 3 0 0 0 5.12 2.12M15 9.34V5a3 3 0 0 0-5.94-.6"/><path d="M17 11a5 5 0 0 1-.54 2.27M5 11a7 7 0 0 0 11 5.66M12 18v3"/><path d="m2 2 20 20"/></svg>',
        cam: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4Z"/></svg>',
        camOff: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 16H4a1 1 0 0 1-1-1V7M9.5 6H16a1 1 0 0 1 1 1v6l4-4v8M2 2l20 20"/></svg>',
        flip: '<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 19H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2l1.5-2h2"/><path d="M20 9v8a2 2 0 0 1-2 2h-2"/><path d="M12 11a3 3 0 1 0 4 2.5"/><path d="m18 4 2 2-2 2"/></svg>',
    };
    let activeCall = null;
    let ringVibTimer = null;
    // ---- call tones (Web Audio — unlocking is SILENT, so no stray sound on open)
    let callAudioCtx = null, ringStop = null, ringAudioTimer = null;
    function ensureAudioCtx() {
        try {
            if (!callAudioCtx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (!AC)
                    return null;
                callAudioCtx = new AC();
            }
            if (callAudioCtx.state === 'suspended')
                callAudioCtx.resume().catch(() => { });
            return callAudioCtx;
        }
        catch (e) {
            return null;
        }
    }
    ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, ensureAudioCtx, { once: true, passive: true }));
    function chime(ctx, freqs, t0, dur, vol) {
        const g = ctx.createGain();
        g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol, t0 + 0.03);
        g.gain.setValueAtTime(vol, t0 + Math.max(0.05, dur - 0.06));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        freqs.forEach((f) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(g); o.start(t0); o.stop(t0 + dur + 0.03); });
    }
    function stopRingAudio() {
        if (ringStop) {
            try {
                ringStop();
            }
            catch (e) { }
            ringStop = null;
        }
        clearTimeout(ringAudioTimer);
        ringAudioTimer = null;
    }
    function startRingback() {
        const ctx = ensureAudioCtx();
        if (!ctx)
            return;
        stopRingAudio();
        let stopped = false;
        const loop = () => { if (stopped)
            return; chime(ctx, [440, 480], ctx.currentTime + 0.04, 1.1, 0.06); ringAudioTimer = setTimeout(loop, 3200); };
        loop();
        ringStop = () => { stopped = true; };
    }
    function startRingtoneAudio() {
        const ctx = ensureAudioCtx();
        if (!ctx)
            return;
        stopRingAudio();
        let stopped = false;
        const loop = () => {
            if (stopped)
                return;
            const t = ctx.currentTime + 0.04;
            chime(ctx, [660, 524], t, 0.4, 0.26);
            chime(ctx, [660, 524], t + 0.6, 0.4, 0.26);
            ringAudioTimer = setTimeout(loop, 2000);
        };
        loop();
        ringStop = () => { stopped = true; };
    }
    function playConnectTone() { const ctx = ensureAudioCtx(); if (!ctx)
        return; const t = ctx.currentTime + 0.02; chime(ctx, [660], t, 0.12, 0.09); chime(ctx, [880], t + 0.13, 0.18, 0.09); }
    function playEndTone() { const ctx = ensureAudioCtx(); if (!ctx)
        return; const t = ctx.currentTime + 0.02; chime(ctx, [520], t, 0.12, 0.08); chime(ctx, [392], t + 0.13, 0.22, 0.08); }
    function callSupported() {
        return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.RTCPeerConnection);
    }
    function callView() { return document.getElementById('call-view'); }
    function registerCallHandlers(socket) {
        loadIceServers();
        socket.on('call:incoming', onCallIncoming);
        socket.on('call:answered', onCallAnswered);
        socket.on('call:ice', onCallRemoteIce);
        socket.on('call:rejected', (p) => { if (callMatch(p))
            hangUp('Call declined', false); });
        socket.on('call:canceled', (p) => { if (callMatch(p))
            hangUp('Missed call', false); });
        socket.on('call:ended', (p) => { if (callMatch(p))
            hangUp('Call ended', false); });
        socket.on('call:busy', (p) => { if (callMatch(p))
            hangUp(friendName(activeCall.peer) + ' is busy', false); });
        socket.on('call:dismiss', (p) => {
            if (activeCall && activeCall.role === 'callee' && activeCall.status === 'ringing' && callMatch(p)) {
                endCallCleanup();
                closeCallUI(null);
            }
        });
    }
    function callMatch(p) { return !!activeCall && (!p || !p.callId || p.callId === activeCall.callId); }
    function newPeerConnection() {
        const pc = new RTCPeerConnection(RTC_CONFIG);
        activeCall.pc = pc;
        pc.onicecandidate = (e) => {
            if (e.candidate && activeCall && state.socket) {
                const c = e.candidate.toJSON ? e.candidate.toJSON() : e.candidate;
                state.socket.emit('call:ice', { toUserId: activeCall.peer.id, callId: activeCall.callId, candidate: c });
            }
        };
        pc.onicecandidateerror = (e) => {
            console.warn('ICE candidate error:', e.errorCode, e.errorText, e.url);
        };
        pc.ontrack = (e) => {
            const rv = document.getElementById('call-remote');
            if (rv && e.streams && e.streams[0]) {
                activeCall.remote = e.streams[0];
                rv.srcObject = e.streams[0];
                if (rv.play)
                    rv.play().catch(() => { });
            }
        };
        pc.onnegotiationneeded = async () => {
            if (!activeCall || activeCall.pc !== pc || !state.socket)
                return;
            try {
                await pc.setLocalDescription(await pc.createOffer({ iceRestart: true }));
                state.socket.emit('call:ice', { toUserId: activeCall.peer.id, callId: activeCall.callId, sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
            }
            catch (e) { }
        };
        pc.onconnectionstatechange = () => {
            if (!activeCall || activeCall.pc !== pc)
                return;
            const st = pc.connectionState;
            if (st === 'connected') {
                clearTimeout(activeCall.dropTimer);
                clearTimeout(activeCall.giveUpTimer);
                onCallConnected();
            }
            else if (st === 'failed') {
                clearTimeout(activeCall.dropTimer);
                activeCall.dropTimer = setTimeout(() => {
                    if (activeCall && activeCall.pc) {
                        if (activeCall.pc.connectionState === 'failed' || activeCall.pc.connectionState === 'disconnected') {
                            try {
                                pc.restartIce();
                            }
                            catch (e) { }
                        }
                        setTimeout(() => {
                            if (activeCall && activeCall.pc && activeCall.pc.connectionState !== 'connected')
                                hangUp('Connection lost', true);
                        }, 15000);
                    }
                }, 2000);
            }
            else if (st === 'disconnected') {
                clearTimeout(activeCall.dropTimer);
                activeCall.dropTimer = setTimeout(() => {
                    // Long calls ride out network blips (wifi↔mobile switch, tunnel): try
                    // an ICE restart quickly, and only give up after a full minute.
                    if (activeCall && activeCall.pc && activeCall.pc.connectionState !== 'connected') {
                        try {
                            pc.restartIce();
                        }
                        catch (e) { }
                    }
                }, 4000);
                clearTimeout(activeCall.giveUpTimer);
                activeCall.giveUpTimer = setTimeout(() => {
                    if (activeCall && activeCall.pc && activeCall.pc.connectionState !== 'connected')
                        hangUp('Connection lost', true);
                }, 60000);
            }
        };
        return pc;
    }
    async function startCall(peer, media) {
        if (!peer)
            return;
        if (!callSupported()) {
            toast('⚠️', 'Not supported', 'Calls need a newer browser.');
            return;
        }
        if (activeCall) {
            toast('📞', 'In a call', 'Finish your current call first.');
            return;
        }
        if (!state.socket || !state.socket.connected) {
            toast('⚠️', 'Offline', "You're not connected right now.");
            return;
        }
        // Show the call UI + ringback INSTANTLY (don't wait for the camera/mic to
        // warm up first) so it feels responsive.
        activeCall = {
            callId: 'call_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9),
            peer, media: media === 'video' ? 'video' : 'audio', role: 'caller', status: 'calling',
            local: null, remote: null, pc: null, offer: null, remoteDescSet: false, pendingIce: [],
            timer: null, dropTimer: null, noAnswerTimer: null, offlineRing: false,
            secs: 0, muted: false, camOff: false,
        };
        openCallUI();
        startRingback();
        loadIceServers(true); // fresh TURN credentials for this call
        let local;
        try {
            local = await navigator.mediaDevices.getUserMedia({ audio: true, video: media === 'video' });
        }
        catch (e) {
            toast('⚠️', 'No access', 'Allow microphone' + (media === 'video' ? ' & camera' : '') + ' to call.');
            endCallCleanup();
            closeCallUI(null);
            return;
        }
        if (!activeCall) {
            local.getTracks().forEach((t) => t.stop());
            return;
        } // hung up during the prompt
        activeCall.local = local;
        attachLocalVideo();
        try {
            const pc = newPeerConnection();
            local.getTracks().forEach((t) => pc.addTrack(t, local));
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            if (!activeCall)
                return;
            state.socket.emit('call:invite', { toUserId: peer.id, callId: activeCall.callId, media: activeCall.media, sdp: { type: offer.type, sdp: offer.sdp } }, (resp) => {
                if (!activeCall || activeCall.status !== 'calling')
                    return;
                if (resp && resp.error) {
                    hangUp('Could not start the call', false);
                }
                else if (resp && resp.awaitingPeer) {
                    // Callee was offline — we've rung their phone with a push. Keep
                    // ringing a while in case they open the app to answer.
                    activeCall.offlineRing = true;
                    updateCallStatus();
                    clearTimeout(activeCall.noAnswerTimer);
                    activeCall.noAnswerTimer = setTimeout(() => hangUp('No answer', true), 60000);
                }
            });
        }
        catch (e) {
            hangUp('Call failed', false);
        }
    }
    function onCallIncoming(data) {
        if (!data)
            return;
        if (activeCall) { // already busy — let the caller know
            if (state.socket)
                state.socket.emit('call:busy', { toUserId: data.fromUserId, callId: data.callId });
            return;
        }
        const peer = state.friends.get(data.fromUserId) || data.fromUser || { id: data.fromUserId, displayName: 'Caller' };
        activeCall = {
            callId: data.callId, peer, media: data.media === 'video' ? 'video' : 'audio', role: 'callee',
            status: 'ringing', local: null, remote: null, pc: null, offer: data.sdp, remoteDescSet: false,
            pendingIce: [], timer: null, dropTimer: null, secs: 0, muted: false, camOff: false,
        };
        openCallUI();
        startRinging();
    }
    async function acceptCall() {
        if (!activeCall || activeCall.role !== 'callee')
            return;
        stopRinging();
        activeCall.status = 'connecting'; // update the UI instantly on tap
        renderCallUI();
        let local;
        try {
            local = await navigator.mediaDevices.getUserMedia({ audio: true, video: activeCall.media === 'video' });
        }
        catch (e) {
            toast('⚠️', 'No access', 'Allow microphone' + (activeCall.media === 'video' ? ' & camera' : '') + ' to answer.');
            declineCall();
            return;
        }
        if (!activeCall) {
            local.getTracks().forEach((t) => t.stop());
            return;
        }
        activeCall.local = local;
        attachLocalVideo();
        try {
            const pc = newPeerConnection();
            local.getTracks().forEach((t) => pc.addTrack(t, local));
            await pc.setRemoteDescription(activeCall.offer);
            activeCall.remoteDescSet = true;
            await flushPendingIce();
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            state.socket.emit('call:answer', { toUserId: activeCall.peer.id, callId: activeCall.callId, sdp: { type: answer.type, sdp: answer.sdp } });
        }
        catch (e) {
            hangUp('Call failed', true);
        }
    }
    function declineCall() {
        if (!activeCall)
            return;
        if (state.socket)
            state.socket.emit('call:reject', { toUserId: activeCall.peer.id, callId: activeCall.callId });
        endCallCleanup();
        closeCallUI(null);
    }
    async function onCallAnswered(data) {
        if (!activeCall || activeCall.role !== 'caller' || !activeCall.pc)
            return;
        if (data && data.callId && data.callId !== activeCall.callId)
            return;
        clearTimeout(activeCall.noAnswerTimer);
        stopRinging(); // they picked up — stop the ringback
        try {
            await activeCall.pc.setRemoteDescription(data.sdp);
            activeCall.remoteDescSet = true;
            await flushPendingIce();
            activeCall.status = 'connecting';
            renderCallUI();
        }
        catch (e) {
            hangUp('Call failed', true);
        }
    }
    async function onCallRemoteIce(data) {
        if (!activeCall || !data || (data.callId && data.callId !== activeCall.callId))
            return;
        const sdp = data.sdp;
        if (sdp) {
            try {
                await activeCall.pc.setRemoteDescription(sdp);
                activeCall.remoteDescSet = true;
                await flushPendingIce();
                if (sdp.type === 'offer') {
                    const answer = await activeCall.pc.createAnswer();
                    await activeCall.pc.setLocalDescription(answer);
                    state.socket.emit('call:ice', { toUserId: activeCall.peer.id, callId: activeCall.callId, sdp: { type: answer.type, sdp: answer.sdp } });
                }
            }
            catch (e) { }
            return;
        }
        const cand = data.candidate;
        if (!cand)
            return;
        if (!activeCall.pc || !activeCall.remoteDescSet) {
            activeCall.pendingIce.push(cand);
            return;
        }
        try {
            await activeCall.pc.addIceCandidate(cand);
        }
        catch (e) { }
    }
    async function flushPendingIce() {
        if (!activeCall || !activeCall.pc)
            return;
        const q = activeCall.pendingIce.splice(0);
        for (const c of q) {
            try {
                await activeCall.pc.addIceCandidate(c);
            }
            catch (e) { }
        }
    }
    function onCallConnected() {
        if (!activeCall || activeCall.status === 'connected')
            return;
        clearTimeout(activeCall.noAnswerTimer);
        stopRinging(); // make sure no ringback/ringtone lingers once connected
        playConnectTone();
        activeCall.status = 'connected';
        activeCall.secs = 0;
        // Derive elapsed time from the wall clock (setInterval is throttled in
        // background tabs, which made long calls drift).
        activeCall.startedAt = Date.now();
        clearInterval(activeCall.timer);
        activeCall.timer = setInterval(() => {
            if (activeCall) {
                activeCall.secs = Math.floor((Date.now() - activeCall.startedAt) / 1000);
                updateCallStatus();
            }
        }, 1000);
        acquireCallWakeLock();
        haptic();
        renderCallUI();
    }
    // Local hang-up / teardown. notifyPeer=true tells the other side we left.
    function hangUp(reason, notifyPeer) {
        if (!activeCall)
            return;
        if (notifyPeer && state.socket) {
            const ev = activeCall.status === 'calling' ? 'call:cancel' : 'call:end';
            state.socket.emit(ev, { toUserId: activeCall.peer.id, callId: activeCall.callId });
        }
        if (activeCall.status === 'connected')
            playEndTone(); // soft "call ended" blip
        endCallCleanup();
        closeCallUI(reason);
    }
    // Keep the screen awake so hours-long calls aren't cut by the device sleeping.
    let _callWakeLock = null;
    async function acquireCallWakeLock() {
        try {
            if (!activeCall || !navigator.wakeLock || _callWakeLock)
                return;
            _callWakeLock = await navigator.wakeLock.request('screen');
            _callWakeLock.addEventListener('release', () => { _callWakeLock = null; });
        }
        catch (e) {
            _callWakeLock = null;
        }
    }
    function releaseCallWakeLock() {
        try {
            if (_callWakeLock)
                _callWakeLock.release();
        }
        catch (e) { }
        _callWakeLock = null;
    }
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && activeCall && activeCall.status === 'connected')
            acquireCallWakeLock();
    });
    function endCallCleanup() {
        stopRinging();
        releaseCallWakeLock();
        if (!activeCall)
            return;
        try {
            clearInterval(activeCall.timer);
        }
        catch (e) { }
        try {
            clearTimeout(activeCall.dropTimer);
            clearTimeout(activeCall.giveUpTimer);
        }
        catch (e) { }
        try {
            clearTimeout(activeCall.noAnswerTimer);
        }
        catch (e) { }
        try {
            if (activeCall.local)
                activeCall.local.getTracks().forEach((t) => t.stop());
        }
        catch (e) { }
        try {
            if (activeCall.pc) {
                activeCall.pc.onicecandidate = null;
                activeCall.pc.ontrack = null;
                activeCall.pc.onconnectionstatechange = null;
                activeCall.pc.close();
            }
        }
        catch (e) { }
        activeCall = null;
        const rv = document.getElementById('call-remote');
        if (rv)
            rv.srcObject = null;
        const lv = document.getElementById('call-local');
        if (lv) {
            lv.srcObject = null;
            lv.classList.add('hidden');
        }
    }
    function openCallUI() {
        const v = callView();
        if (!v || !activeCall)
            return;
        v.classList.remove('hidden');
        requestAnimationFrame(() => v.classList.add('show'));
        const av = document.getElementById('call-avatar');
        if (av)
            av.innerHTML = avatarHtml(activeCall.peer, { cls: 'call-av' });
        const nm = document.getElementById('call-name');
        if (nm)
            nm.textContent = friendName(activeCall.peer) || activeCall.peer.displayName || 'Call';
        renderCallUI();
    }
    function renderCallUI() {
        if (!activeCall)
            return;
        const isVideo = activeCall.media === 'video';
        const showVideo = isVideo && activeCall.status === 'connected';
        const stage = document.getElementById('call-stage');
        const remoteV = document.getElementById('call-remote');
        if (stage)
            stage.style.display = showVideo ? 'none' : 'flex';
        if (remoteV)
            remoteV.style.display = showVideo ? 'block' : 'none';
        const v = callView();
        if (v)
            v.classList.toggle('video-call', isVideo);
        updateCallStatus();
        renderCallActions();
    }
    function updateCallStatus() {
        const el = document.getElementById('call-status');
        if (!el || !activeCall)
            return;
        let t = '';
        if (activeCall.status === 'calling')
            t = activeCall.offlineRing ? 'Ringing… (notifying their phone)' : 'Calling…';
        else if (activeCall.status === 'ringing')
            t = activeCall.media === 'video' ? 'Incoming video call' : 'Incoming voice call';
        else if (activeCall.status === 'connecting')
            t = 'Connecting…';
        else if (activeCall.status === 'connected')
            t = fmtCallTime(activeCall.secs);
        el.textContent = t;
    }
    function fmtCallTime(s) {
        // No call-length limit: past an hour show h:mm:ss instead of 75:30.
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
        const two = (n) => (n < 10 ? '0' : '') + n;
        return h ? h + ':' + two(m) + ':' + two(ss) : two(m) + ':' + two(ss);
    }
    function renderCallActions() {
        const bar = document.getElementById('call-actions');
        if (!bar || !activeCall)
            return;
        if (activeCall.role === 'callee' && activeCall.status === 'ringing') {
            bar.innerHTML =
                `<button class="call-btn decline" id="call-decline" aria-label="Decline">${CALL_IC.hangup}</button>` +
                    `<button class="call-btn accept" id="call-accept" aria-label="Accept">${activeCall.media === 'video' ? CALL_IC.video : CALL_IC.phone}</button>`;
        }
        else {
            const camBtn = activeCall.media === 'video'
                ? `<button class="call-btn ${activeCall.camOff ? 'off' : ''}" id="call-camera" aria-label="Camera">${activeCall.camOff ? CALL_IC.camOff : CALL_IC.cam}</button>`
                : '';
            const flipBtn = activeCall.media === 'video'
                ? `<button class="call-btn" id="call-flip" aria-label="Flip camera">${CALL_IC.flip}</button>` : '';
            bar.innerHTML =
                `<button class="call-btn ${activeCall.muted ? 'off' : ''}" id="call-mute" aria-label="Mute">${activeCall.muted ? CALL_IC.micOff : CALL_IC.mic}</button>` +
                    camBtn + flipBtn +
                    `<button class="call-btn hangup" id="call-end" aria-label="End call">${CALL_IC.hangup}</button>`;
        }
    }
    function attachLocalVideo() {
        if (!activeCall || activeCall.media !== 'video' || !activeCall.local)
            return;
        const lv = document.getElementById('call-local');
        if (lv) {
            lv.srcObject = activeCall.local;
            lv.classList.remove('hidden');
            if (lv.play)
                lv.play().catch(() => { });
        }
    }
    function toggleMute() {
        if (!activeCall || !activeCall.local)
            return;
        activeCall.muted = !activeCall.muted;
        activeCall.local.getAudioTracks().forEach((t) => { t.enabled = !activeCall.muted; });
        haptic();
        renderCallActions();
    }
    function toggleCamera() {
        if (!activeCall || !activeCall.local)
            return;
        activeCall.camOff = !activeCall.camOff;
        activeCall.local.getVideoTracks().forEach((t) => { t.enabled = !activeCall.camOff; });
        haptic();
        renderCallActions();
    }
    // Switch front/back camera mid-call (mobile) without dropping the call.
    async function flipCamera() {
        if (!activeCall || activeCall.media !== 'video' || !activeCall.local || !activeCall.pc)
            return;
        const next = activeCall.facing === 'environment' ? 'user' : 'environment';
        try {
            const ns = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: next } });
            const newTrack = ns.getVideoTracks()[0];
            if (!newTrack)
                return;
            const sender = activeCall.pc.getSenders().find((s) => s.track && s.track.kind === 'video');
            if (sender)
                await sender.replaceTrack(newTrack);
            const old = activeCall.local.getVideoTracks()[0];
            if (old) {
                activeCall.local.removeTrack(old);
                old.stop();
            }
            activeCall.local.addTrack(newTrack);
            newTrack.enabled = !activeCall.camOff;
            activeCall.facing = next;
            attachLocalVideo();
            haptic();
        }
        catch (e) {
            toast('⚠️', 'Camera', "Couldn't switch camera.");
        }
    }
    function closeCallUI(reason) {
        const v = callView();
        if (v) {
            v.classList.remove('show', 'video-call');
            setTimeout(() => v.classList.add('hidden'), 250);
        }
        const lv = document.getElementById('call-local');
        if (lv)
            lv.classList.add('hidden');
        const stage = document.getElementById('call-stage');
        if (stage)
            stage.style.display = 'flex';
        const remoteV = document.getElementById('call-remote');
        if (remoteV)
            remoteV.style.display = 'none';
        if (reason)
            toast('📞', 'Call', reason);
    }
    function startRinging() {
        haptic(60);
        startRingtoneAudio();
        try {
            if (navigator.vibrate)
                ringVibTimer = setInterval(() => navigator.vibrate([400, 220, 400]), 1500);
        }
        catch (e) { }
    }
    function stopRinging() {
        stopRingAudio();
        if (ringVibTimer) {
            clearInterval(ringVibTimer);
            ringVibTimer = null;
        }
        try {
            if (navigator.vibrate)
                navigator.vibrate(0);
        }
        catch (e) { }
    }
    function setCallButtonsVisible(show) {
        ['call-audio-btn', 'call-video-btn'].forEach((id) => {
            const b = document.getElementById(id);
            if (b)
                b.classList.toggle('hidden', !show);
        });
    }
    // Called when the app opens from a call push notification and the callee needs to
    // accept/reject. The backend has stored the pending offer so we can answer it.
    async function showIncomingCallFromPush(data) {
        if (!data || !data.fromUserId)
            return;
        if (activeCall)
            return;
        const peer = state.friends.get(data.fromUserId) || { id: data.fromUserId, displayName: 'Caller' };
        activeCall = {
            callId: data.callId || 'push_' + Date.now().toString(36),
            peer, media: data.media === 'video' ? 'video' : 'audio', role: 'callee',
            status: 'ringing', local: null, remote: null, pc: null, offer: null, remoteDescSet: false,
            pendingIce: [], timer: null, dropTimer: null, secs: 0, muted: false, camOff: false,
        };
        // Fetch the stored offer from the backend
        try {
            const resp = await api('/api/call/pending');
            if (resp && resp.call && resp.call.sdp)
                activeCall.offer = resp.call.sdp;
        }
        catch (e) { }
        if (!activeCall.offer) {
            endCallCleanup();
            closeCallUI(null);
            return;
        }
        openCallUI();
        startRinging();
    }
    // Wire header call buttons + the in-call action bar (delegated, bound once).
    (function wireCallControls() {
        const ab = document.getElementById('call-audio-btn');
        const vb = document.getElementById('call-video-btn');
        if (ab)
            ab.addEventListener('click', () => { if (state.current && !state.current.isGroup)
                startCall(state.current.peer, 'audio'); });
        if (vb)
            vb.addEventListener('click', () => { if (state.current && !state.current.isGroup)
                startCall(state.current.peer, 'video'); });
        const bar = document.getElementById('call-actions');
        if (bar)
            bar.addEventListener('click', (e) => {
                if (e.target.closest('#call-accept'))
                    return acceptCall();
                if (e.target.closest('#call-decline'))
                    return declineCall();
                if (e.target.closest('#call-end'))
                    return hangUp(null, true);
                if (e.target.closest('#call-mute'))
                    return toggleMute();
                if (e.target.closest('#call-camera'))
                    return toggleCamera();
                if (e.target.closest('#call-flip'))
                    return flipCamera();
            });
    })();
    function openGroupMembers(group) {
        const members = group.members || [];
        const cid = group.id;
        const iAmOwner = group.ownerId === state.me.id;
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="settings-title">Group info</div>
        ${(group.description || iAmOwner) ? `<div class="gi-desc">${group.description ? escapeHtml(group.description) : '<span class="gi-desc-empty">No description yet</span>'}${iAmOwner ? `<button class="gi-edit" data-desc-edit>Edit</button>` : ''}</div>` : ''}
        <div class="fwd-list">
          ${members.map((u) => `
            <div class="fwd-row">
              ${avatarHtml(u)}
              <span class="fwd-name">${escapeHtml(u.displayName)}${u.id === state.me.id ? ' (you)' : ''}${u.id === group.ownerId ? ' · admin' : ''}</span>
              ${(iAmOwner && u.id !== state.me.id && u.id !== group.ownerId) ? `<button class="gi-mact" data-make-admin="${u.id}" title="Make admin" aria-label="Make admin">★</button><button class="gi-mact danger" data-remove="${u.id}" title="Remove" aria-label="Remove">✕</button>` : ''}
            </div>`).join('')}
        </div>
        <div class="mm-actions"><button class="mm-act" data-cancel="1">Close</button></div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', async (e) => {
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                return close();
            if (e.target.closest('[data-desc-edit]')) {
                close();
                openGroupDescription(cid, group);
                return;
            }
            const rm = e.target.closest('[data-remove]');
            if (rm) {
                const uid = Number(rm.dataset.remove);
                const u = members.find((x) => x.id === uid);
                if (!confirm('Remove ' + (u ? u.displayName : 'this member') + ' from the group?'))
                    return;
                try {
                    const r = await api('/api/groups/' + cid + '/members/' + uid + '/remove', { method: 'POST' });
                    if (r.group)
                        Object.assign(group, r.group);
                    close();
                    toast('✅', 'Removed', (u ? u.displayName : 'Member') + ' removed');
                }
                catch (er) {
                    toast('⚠️', 'Error', er.message);
                }
                return;
            }
            const ma = e.target.closest('[data-make-admin]');
            if (ma) {
                const uid = Number(ma.dataset.makeAdmin);
                const u = members.find((x) => x.id === uid);
                if (!confirm('Make ' + (u ? u.displayName : 'this member') + ' the admin? You will no longer be admin.'))
                    return;
                try {
                    const r = await api('/api/groups/' + cid + '/transfer', { method: 'POST', body: { userId: uid } });
                    if (r.group)
                        Object.assign(group, r.group);
                    close();
                    toast('✅', 'Admin changed', (u ? u.displayName : 'They') + ' is now the admin');
                }
                catch (er) {
                    toast('⚠️', 'Error', er.message);
                }
                return;
            }
        });
    }
    function openGroupDescription(cid, group) {
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.innerHTML = `
      <div class="modal-card">
        <h3>Group description</h3>
        <div class="field"><textarea id="gd-text" maxlength="300" rows="4" placeholder="What's this group about?">${escapeHtml(group.description || '')}</textarea></div>
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Cancel</button>
          <button class="btn-primary" id="gd-save">Save</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-cancel]'))
            close(); });
        overlay.querySelector('#gd-save').addEventListener('click', async () => {
            const description = overlay.querySelector('#gd-text').value.trim();
            try {
                await api('/api/groups/' + cid + '/description', { method: 'POST', body: { description } });
                group.description = description;
                close();
                toast('✅', 'Saved', 'Group description updated');
            }
            catch (er) {
                toast('⚠️', 'Error', er.message);
            }
        });
    }
    async function openSeenBy(mid) {
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `<div class="mm-sheet"><div class="settings-title">Seen by</div><div class="fwd-list" id="seen-list"><div class="empty-note">Loading…</div></div><div class="mm-actions"><button class="mm-act" data-cancel="1">Close</button></div></div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', (e) => { if (e.target.closest('[data-cancel]') || e.target === overlay)
            close(); });
        try {
            const d = await api('/api/messages/' + mid + '/seen');
            const list = d.seenBy || [];
            const el = overlay.querySelector('#seen-list');
            el.innerHTML = list.length
                ? list.map((u) => `<div class="fwd-row">${avatarHtml(u)}<span class="fwd-name">${escapeHtml(u.displayName)}</span></div>`).join('')
                : '<div class="empty-note">No one has seen this yet.</div>';
        }
        catch (e) {
            const el = overlay.querySelector('#seen-list');
            if (el)
                el.innerHTML = '<div class="empty-note">Couldn\'t load.</div>';
        }
    }
    function openRenameGroup(cid, group) {
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.innerHTML = `
      <div class="modal-card">
        <h3>Rename group</h3>
        <div class="field"><label>Group name</label><input id="gr-name" maxlength="60" value="${escapeHtml(group.name || '')}"></div>
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Cancel</button>
          <button class="btn-primary" id="gr-save">Save</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-cancel]'))
            close(); });
        overlay.querySelector('#gr-save').addEventListener('click', async () => {
            const name = overlay.querySelector('#gr-name').value.trim();
            if (!name)
                return;
            try {
                const r = await api('/api/groups/' + cid + '/rename', { method: 'POST', body: { name } });
                applyGroupMeta(cid, r.group);
                close();
                toast('✏️', 'Renamed', 'Group is now “' + name + '”');
            }
            catch (e2) {
                toast('⚠️', 'Error', e2.message);
            }
        });
    }
    function changeGroupPhoto(cid) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = async () => {
            const file = input.files && input.files[0];
            if (!file)
                return;
            const cropped = await openImageCropper(file);
            if (!cropped)
                return;
            try {
                const data = await uploadBlob(cropped, 'avatar');
                const r = await api('/api/groups/' + cid + '/photo', { method: 'POST', body: { avatarUrl: data.url } });
                applyGroupMeta(cid, r.group);
                toast('✅', 'Updated', 'Group photo changed');
            }
            catch (e2) {
                toast('⚠️', 'Error', e2.message || 'Upload failed');
            }
        };
        input.click();
    }
    function openAddMembers(cid, group) {
        const memberIds = new Set((group.members || []).map((u) => u.id));
        const candidates = Array.from(state.friends.values()).filter((f) => !memberIds.has(f.id))
            .sort((a, b) => a.displayName.localeCompare(b.displayName));
        const selected = new Set();
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet fwd-sheet">
        <div class="settings-title">Add people</div>
        ${candidates.length ? '' : '<div class="empty-note">All your friends are already in.</div>'}
        <div class="fwd-list">
          ${candidates.map((f) => `
            <button class="fwd-row" data-fid="${f.id}">
              ${avatarHtml(f)}
              <span class="fwd-name">${escapeHtml(friendName(f))}</span>
              <span class="fwd-check">${IC.check}</span>
            </button>`).join('')}
        </div>
        <div class="mm-actions">
          <button class="mm-act primary" id="add-go" disabled>Add</button>
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        const goBtn = overlay.querySelector('#add-go');
        overlay.addEventListener('click', async (e) => {
            const row = e.target.closest('[data-fid]');
            if (row) {
                const id = Number(row.dataset.fid);
                if (selected.has(id)) {
                    selected.delete(id);
                    row.classList.remove('sel');
                }
                else {
                    selected.add(id);
                    row.classList.add('sel');
                }
                goBtn.disabled = selected.size === 0;
                goBtn.textContent = selected.size ? `Add (${selected.size})` : 'Add';
                return;
            }
            if (e.target.closest('#add-go')) {
                if (!selected.size)
                    return;
                try {
                    const r = await api('/api/groups/' + cid + '/members', { method: 'POST', body: { memberIds: Array.from(selected) } });
                    applyGroupMeta(cid, r.group);
                    close();
                    toast('✅', 'Added', selected.size > 1 ? `${selected.size} people added` : 'Member added');
                }
                catch (e2) {
                    toast('⚠️', 'Error', e2.message);
                }
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
    }
    async function leaveGroup(cid) {
        try {
            await api('/api/groups/' + cid + '/leave', { method: 'POST', body: {} });
            state.conversations.delete(cid);
            if (state.current && state.current.conversationId === cid)
                backToList();
            renderChats();
            toast('👋', 'Left group', 'You left the group');
        }
        catch (e) {
            toast('⚠️', 'Error', e.message);
        }
    }
    // Apply fresh group meta to local state + header after a change.
    function applyGroupMeta(cid, meta) {
        if (!meta)
            return;
        const conv = state.conversations.get(cid);
        if (conv) {
            conv.isGroup = true;
            conv.group = meta;
        }
        if (state.current && state.current.isGroup && state.current.conversationId === cid) {
            state.current.group = meta;
            renderGroupHeader(meta);
            renderMessages();
        }
        renderChats();
    }
    async function toggleConvPref(cid, key, value) {
        const conv = state.conversations.get(cid);
        try {
            const r = await api('/api/conversations/' + cid + '/prefs', { method: 'POST', body: { [key]: value } });
            if (conv) {
                conv.pinned = r.pinned;
                conv.muted = r.muted;
                conv.archived = r.archived;
            }
            renderChats();
            if (key === 'pinned')
                toast(r.pinned ? '📌' : '📍', r.pinned ? 'Pinned' : 'Unpinned', r.pinned ? 'Kept at the top' : 'Removed from top');
            else if (key === 'archived')
                toast('📦', r.archived ? 'Archived' : 'Unarchived', r.archived ? 'Hidden below the chat list' : 'Back in your chats');
            else
                toast(r.muted ? '🔕' : '🔔', r.muted ? 'Muted' : 'Unmuted', r.muted ? "You won't be notified" : 'Notifications on');
        }
        catch (e) {
            toast('⚠️', 'Error', e.message);
        }
    }
    async function toggleBlock(peer, shouldBlock) {
        if (shouldBlock && !confirm('Block ' + friendName(peer) + '? They will not be able to message you.'))
            return;
        try {
            await api(shouldBlock ? '/api/friends/block' : '/api/friends/unblock', { method: 'POST', body: { userId: peer.id } });
            peer.iBlocked = shouldBlock;
            const f = state.friends.get(peer.id);
            if (f)
                f.iBlocked = shouldBlock;
            setComposerBlocked(peer);
            toast(shouldBlock ? '🚫' : '✅', shouldBlock ? 'Blocked' : 'Unblocked', shouldBlock ? 'They can no longer message you' : 'You can message each other again');
        }
        catch (e) {
            toast('⚠️', 'Error', e.message);
        }
    }
    function setComposerBlocked(peer) {
        const composer = document.querySelector('.composer');
        if (!composer)
            return;
        let bar = document.getElementById('block-bar');
        const blocked = peer && peer.iBlocked;
        if (blocked) {
            if (!bar) {
                bar = document.createElement('div');
                bar.id = 'block-bar';
                bar.className = 'block-bar';
                composer.parentNode.insertBefore(bar, composer);
            }
            bar.innerHTML = `<span>🚫 You blocked this person.</span><button class="block-unbtn">Unblock</button>`;
            bar.classList.remove('hidden');
            composer.classList.add('hidden');
            bar.querySelector('.block-unbtn').onclick = () => toggleBlock(peer, false);
        }
        else {
            if (bar)
                bar.classList.add('hidden');
            composer.classList.remove('hidden');
        }
    }
    // ---------- in-chat message search ----------
    const chatSearchBtn = document.getElementById('chat-search-btn');
    if (chatSearchBtn)
        chatSearchBtn.addEventListener('click', openChatSearch);
    function searchSnippet(body, q) {
        const text = body || '';
        const idx = text.toLowerCase().indexOf(q.toLowerCase());
        if (idx < 0)
            return escapeHtml(text.slice(0, 64));
        const start = Math.max(0, idx - 24);
        const pre = (start > 0 ? '…' : '') + text.slice(start, idx);
        const match = text.slice(idx, idx + q.length);
        const tail = text.slice(idx + q.length, idx + q.length + 36);
        const post = tail + (text.length > idx + q.length + 36 ? '…' : '');
        return escapeHtml(pre) + '<mark>' + escapeHtml(match) + '</mark>' + escapeHtml(post);
    }
    function flashMessage(mid) {
        const el = $(`.msg[data-mid="${mid}"]`);
        if (!el)
            return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.remove('flash');
        void el.offsetWidth; // restart the animation
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 1700);
    }
    function openChatSearch() {
        if (!state.current)
            return;
        const overlay = document.createElement('div');
        overlay.className = 'chat-search-overlay';
        overlay.innerHTML = `
      <div class="cs-bar">
        <svg class="cs-icon" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M9.5 3A6.5 6.5 0 0 1 16 9.5c0 1.61-.59 3.09-1.56 4.23l.27.27h.79l5 5-1.5 1.5-5-5v-.79l-.27-.27A6.52 6.52 0 0 1 9.5 16 6.5 6.5 0 0 1 3 9.5 6.5 6.5 0 0 1 9.5 3m0 2C7 5 5 7 5 9.5S7 14 9.5 14 14 12 14 9.5 12 5 9.5 5Z"/></svg>
        <input id="cs-input" placeholder="Search this chat…" autocomplete="off" />
        <button class="icon-btn" id="cs-close" aria-label="Close">✕</button>
      </div>
      <div class="cs-results" id="cs-results"><div class="cs-hint">Type to search your messages</div></div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const input = overlay.querySelector('#cs-input');
        const results = overlay.querySelector('#cs-results');
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.querySelector('#cs-close').addEventListener('click', close);
        overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape')
            close(); });
        setTimeout(() => input.focus(), 90);
        const run = () => {
            const q = input.value.trim();
            if (!q) {
                results.innerHTML = `<div class="cs-hint">Type to search your messages</div>`;
                return;
            }
            const ql = q.toLowerCase();
            const matches = state.messages.filter((m) => !m.unsent && m.body && m.body.toLowerCase().includes(ql));
            if (!matches.length) {
                results.innerHTML = `<div class="cs-hint">No messages found</div>`;
                return;
            }
            results.innerHTML = matches.slice().reverse().map((m) => {
                const who = m.senderId === state.me.id ? 'You'
                    : (state.current.isGroup ? String(msgSenderUser(m).displayName || '').split(/\s+/)[0] : friendName(state.current.peer));
                return `<button class="cs-row" data-mid="${m.id}">
          <div class="cs-row-top"><span class="cs-who">${escapeHtml(who)}</span><span class="cs-time">${fmtTime(m.createdAt)}</span></div>
          <div class="cs-snip">${searchSnippet(m.body, q)}</div>
        </button>`;
            }).join('');
        };
        input.addEventListener('input', run);
        results.addEventListener('click', (e) => {
            const row = e.target.closest('[data-mid]');
            if (!row)
                return;
            close();
            setTimeout(() => flashMessage(Number(row.dataset.mid)), 230);
        });
    }
    function openRenameFriend(peer) {
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.innerHTML = `
      <div class="modal-card">
        <h3>Rename contact</h3>
        <div class="field"><label>Nickname (only you see this)</label>
          <input id="rn-name" maxlength="40" value="${escapeHtml(peer.nickname || '')}" placeholder="${escapeHtml(peer.displayName)}"></div>
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Cancel</button>
          <button class="btn-primary" id="rn-save">Save</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-cancel]'))
            close(); });
        overlay.querySelector('#rn-save').addEventListener('click', async () => {
            const nickname = overlay.querySelector('#rn-name').value.trim();
            try {
                await api('/api/friends/nickname', { method: 'POST', body: { userId: peer.id, nickname } });
                const f = state.friends.get(peer.id);
                if (f)
                    f.nickname = nickname || null;
                if (state.current && state.current.peer && state.current.peer.id === peer.id) {
                    state.current.peer.nickname = nickname || null;
                    $('#peer-name').textContent = friendName(state.current.peer);
                }
                renderAll();
                close();
                toast('✏️', 'Renamed', nickname ? ('Now “' + nickname + '”') : 'Reset to original');
            }
            catch (e2) {
                toast('⚠️', 'Error', e2.message);
            }
        });
    }
    function deleteConversation(cid) {
        if (!state.socket)
            return;
        state.socket.emit('conversation:delete', { conversationId: cid }, (resp) => {
            if (resp && resp.error)
                toast('⚠️', 'Error', resp.error);
        });
    }
    async function unfriend(userId) {
        try {
            await api('/api/friends/remove', { method: 'POST', body: { userId } });
            removeFriendLocal(userId);
            toast('👋', 'Unfriended', 'Removed from your friends');
        }
        catch (e) {
            toast('⚠️', 'Error', e.message);
        }
    }
    // ---- edit own profile (display name + username) ----
    const meHeaderEl = $('.me');
    if (meHeaderEl)
        meHeaderEl.addEventListener('click', openProfileEditor);
    function openProfileEditor() {
        if (!state.me)
            return;
        // local working copy of the photo: starts at the current one
        let avatarUrl = state.me.avatarUrl || null;
        const overlay = document.createElement('div');
        overlay.className = 'modal';
        overlay.innerHTML = `
      <div class="modal-card">
        <h3>Edit profile</h3>
        <div class="pe-photo">
          <div class="pe-avatar-wrap" id="pe-avatar-wrap">
            ${avatarHtml(state.me, { cls: 'pe-avatar' })}
            <span class="pe-cam">${IC.camera}</span>
          </div>
          <button class="pe-photo-btn" id="pe-change">Change photo</button>
          <button class="pe-photo-btn pe-photo-remove ${avatarUrl ? '' : 'hidden'}" id="pe-remove">Remove</button>
          <input type="file" id="pe-file" accept="image/*" hidden />
        </div>
        <div class="field"><label>Display name</label><input id="pe-name" maxlength="40" value="${escapeHtml(state.me.displayName)}"></div>
        <div class="field"><label>Username</label><input id="pe-username" maxlength="20" value="${escapeHtml(state.me.username)}"></div>
        <div id="pe-err" class="auth-error"></div>
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Cancel</button>
          <button class="btn-primary" id="pe-save">Save</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-cancel]'))
            close(); });
        const wrap = overlay.querySelector('#pe-avatar-wrap');
        const fileInput = overlay.querySelector('#pe-file');
        const removeBtn = overlay.querySelector('#pe-remove');
        const errBox = overlay.querySelector('#pe-err');
        const saveBtn = overlay.querySelector('#pe-save');
        const repaint = () => {
            wrap.innerHTML = `${avatarHtml({ ...state.me, avatarUrl }, { cls: 'pe-avatar' })}<span class="pe-cam">${IC.camera}</span>`;
            removeBtn.classList.toggle('hidden', !avatarUrl);
        };
        const pick = () => fileInput.click();
        overlay.querySelector('#pe-change').addEventListener('click', pick);
        wrap.addEventListener('click', pick);
        removeBtn.addEventListener('click', () => { avatarUrl = null; repaint(); });
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            fileInput.value = '';
            if (!file)
                return;
            errBox.classList.remove('show');
            const cropped = await openImageCropper(file);
            if (!cropped)
                return;
            wrap.classList.add('uploading');
            saveBtn.disabled = true;
            try {
                const data = await uploadBlob(cropped, 'avatar');
                avatarUrl = data.url;
                repaint();
            }
            catch (e2) {
                errBox.textContent = e2.message || 'Upload failed';
                errBox.classList.add('error', 'show');
            }
            finally {
                wrap.classList.remove('uploading');
                saveBtn.disabled = false;
            }
        });
        saveBtn.addEventListener('click', async () => {
            const displayName = overlay.querySelector('#pe-name').value.trim();
            const username = overlay.querySelector('#pe-username').value.trim();
            saveBtn.disabled = true;
            try {
                const { user } = await api('/api/me/update', {
                    method: 'POST',
                    body: { displayName, username, avatarUrl },
                });
                state.me = user;
                renderMeHeader();
                renderChats();
                if (state.current)
                    renderMessages();
                close();
                toast('✅', 'Saved', 'Profile updated');
            }
            catch (e2) {
                errBox.textContent = e2.message;
                errBox.classList.add('error', 'show');
                saveBtn.disabled = false;
            }
        });
    }
    // ============================================================
    // TOASTS
    // ============================================================
    // Emoji that signal a problem → red toast. Everything else → green.
    const TOAST_ERR = new Set(['⚠️', '🚫', '🔕', '❌', '⛔', '💔', '🛑']);
    function toast(icon, title, body, onClick) {
        const isErr = TOAST_ERR.has(icon);
        const el = document.createElement('div');
        el.className = 'toast ' + (isErr ? 'toast-error' : 'toast-success');
        el.innerHTML = `
      <span class="toast-ic">${isErr ? IC.error : IC.success}</span>
      <div class="toast-text">
        <div class="t-title">${escapeHtml(title)}</div>
        ${body ? `<div class="t-body">${escapeHtml(body)}</div>` : ''}
      </div>`;
        const dismiss = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 360); };
        el.addEventListener('click', () => { if (onClick)
            onClick(); dismiss(); });
        $('#toasts').appendChild(el);
        void el.offsetWidth; // force reflow so the slide-in transition fires reliably
        el.classList.add('show');
        setTimeout(dismiss, 3000);
    }
    // ============================================================
    // THEME (light / dark)
    // ============================================================
    const THEME_KEY = 'tea_theme';
    function applyTheme(t) {
        const root = document.documentElement;
        // crossfade the colours for the switch, then drop the class so normal
        // hover/press transitions aren't affected afterwards
        root.classList.add('theme-anim');
        clearTimeout(applyThemeMemo._t);
        applyThemeMemo._t = setTimeout(() => root.classList.remove('theme-anim'), 520);
        root.setAttribute('data-theme', t);
        const m = document.getElementById('theme-color-dyn');
        if (m)
            m.setAttribute('content', t === 'light' ? '#edf1ea' : '#070d0a');
        try {
            localStorage.setItem(THEME_KEY, t);
        }
        catch (e) { }
    }
    // Timer handle for the theme crossfade, kept on the function itself.
    const applyThemeMemo = applyTheme;
    (function initTheme() {
        // collapse the static theme-color metas into one that tracks the chosen theme
        document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
        const meta = document.createElement('meta');
        meta.id = 'theme-color-dyn';
        meta.name = 'theme-color';
        const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        meta.setAttribute('content', cur === 'light' ? '#edf1ea' : '#070d0a');
        document.head.appendChild(meta);
        try {
            matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
                if (!localStorage.getItem(THEME_KEY))
                    applyTheme(e.matches ? 'dark' : 'light');
            });
        }
        catch (e) { }
    })();
    // ============================================================
    // SETTINGS · accent color · push notifications
    // ============================================================
    const ACCENTS = [
        { id: 'jade', c1: '#12a37c', c2: '#0b7f8c' },
        { id: 'blue', c1: '#0a7cff', c2: '#6c46ff' },
        { id: 'violet', c1: '#7c3aed', c2: '#c026d3' },
        { id: 'ocean', c1: '#0ea5e9', c2: '#2563eb' },
        { id: 'teal', c1: '#06b6d4', c2: '#0d9488' },
        { id: 'green', c1: '#10b981', c2: '#22c55e' },
        { id: 'lime', c1: '#84cc16', c2: '#10b981' },
        { id: 'sunset', c1: '#ff8a3d', c2: '#ff3d77' },
        { id: 'pink', c1: '#ff4f8b', c2: '#ff7a45' },
        { id: 'rose', c1: '#f43f5e', c2: '#ec4899' },
        { id: 'gold', c1: '#f59e0b', c2: '#ef4444' },
        { id: 'crimson', c1: '#ef4444', c2: '#b91c1c' },
        { id: 'mono', c1: '#64748b', c2: '#334155' },
    ];
    const IC = {
        bell: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
        send: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
        user: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
        logout: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>',
        camera: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L8 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-4l-1.5-2Z"/><circle cx="12" cy="13" r="3.5"/></svg>',
        check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m20 6-11 11-5-5"/></svg>',
        tick1: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m20 6-11 11-5-5"/></svg>',
        tick2: '<svg viewBox="0 0 24 24" width="17" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 6-7.5 11L11 13"/><path d="m15 6-7.5 11L4 13"/></svg>',
        play: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>',
        pause: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>',
        sun: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
        moon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>',
        clock: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
        eye: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
        eyeOff: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 4.2A10.9 10.9 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-3 3.9M6.6 6.6A18.6 18.6 0 0 0 2 11s3.5 7 10 7a10.8 10.8 0 0 0 4.4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m2 2 20 20"/></svg>',
        success: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>',
        error: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h.01"/></svg>',
        lock: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
        devices: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="13" height="10" rx="2"/><path d="M2 18h13"/><rect x="17" y="8" width="5" height="12" rx="1.5"/></svg>',
        share: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5 8.6 10.5"/></svg>',
        pin: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5M9 3h6l-1 7 3 2.5V14H7v-1.5L10 10 9 3Z"/></svg>',
        heart: '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M12 21s-7.5-4.6-10-9.3C.4 8.3 2 4.5 5.6 4.5c2 0 3.4 1.1 4.4 2.5 1-1.4 2.4-2.5 4.4-2.5 3.6 0 5.2 3.8 3.6 7.2C19.5 16.4 12 21 12 21Z"/></svg>',
        comment: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.9-.9L3 20l1.1-4A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z"/></svg>',
        shareArrow: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z"/></svg>',
        trash: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/></svg>',
        muted: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m23 9-6 6M17 9l6 6"/></svg>',
        speaker: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M18 8a5 5 0 0 1 0 8M21 5a9 9 0 0 1 0 14"/></svg>',
        flame: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4.5 0 7.5-3 7.5-7 0-3.1-2-5.2-3.7-7-.8-.8-1.5-2.2-1.5-4-2.3 1.2-3.8 3.2-4.2 5.7-.7-.9-1.4-1.6-2.1-2.2.1 2.6-1 5-3 6.9C4.6 15.9 6 22 12 22Z"/><path d="M12 22c-2 0-3.4-1.4-3.4-3.2 0-2 2-3.2 3.4-4.8 1.4 1.6 3.4 2.8 3.4 4.8 0 1.8-1.4 3.2-3.4 3.2Z"/></svg>',
        cake: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18v-5H3v5ZM3 16h18v-4H3v4Z"/><path d="M5 12V9M8 12V7M11 12V8M14 12V9M17 12V8M20 12V10" stroke-width="1.3"/><circle cx="5" cy="19.2" r=".7" fill="currentColor" stroke="none"/><circle cx="12" cy="19.2" r=".7" fill="currentColor" stroke="none"/><circle cx="19" cy="19.2" r=".7" fill="currentColor" stroke="none"/></svg>',
        group: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><circle cx="9" cy="8" r="3.6"/><path d="M2.7 20a6.3 6.3 0 0 1 12.6 0"/><path d="M16.5 4.9a3.6 3.6 0 0 1 0 6.2"/><path d="M17.6 14.6a6.3 6.3 0 0 1 3.7 5.4"/></svg>',
        archive: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h18v4H3zM4 11v9h16v-9M9.5 15h5"/></svg>',
    };
    function applyAccent(id) {
        const a = ACCENTS.find((x) => x.id === id) || ACCENTS[0];
        const s = document.documentElement.style;
        s.setProperty('--accent', a.c1);
        s.setProperty('--accent-2', a.c2);
        s.setProperty('--accent-grad', `linear-gradient(135deg, ${a.c1} 0%, ${a.c2} 100%)`);
        try {
            localStorage.setItem('tea_accent', a.id);
            localStorage.setItem('tea_accent_v2', a.id);
        }
        catch (e) { }
    }
    // The old default was auto-saved as "blue" for everyone, so migrate that
    // once to the new jade default while keeping any deliberate choice intact.
    function storedAccent() {
        try {
            const v2 = localStorage.getItem('tea_accent_v2');
            if (v2)
                return v2;
            const legacy = localStorage.getItem('tea_accent');
            const next = legacy && legacy !== 'blue' ? legacy : 'jade';
            localStorage.setItem('tea_accent_v2', next);
            return next;
        }
        catch (e) {
            return 'jade';
        }
    }
    applyAccent(storedAccent());
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js').catch(() => { });
        navigator.serviceWorker.addEventListener('message', (e) => {
            const d = e.data || {};
            if (d.type === 'tea:open' && d.conversationId)
                requestOpenConversation(Number(d.conversationId));
            if (d.type === 'tea:call' && d.fromUserId)
                pendingCallData = { fromUserId: Number(d.fromUserId), callId: d.callId, media: d.media || 'audio' };
        });
    }
    function urlB64ToUint8Array(b64) {
        const padding = '='.repeat((4 - (b64.length % 4)) % 4);
        const base64 = (b64 + padding).replace(/-/g, '+').replace(/_/g, '/');
        const raw = atob(base64);
        const arr = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++)
            arr[i] = raw.charCodeAt(i);
        return arr;
    }
    async function pushState() {
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
            return 'unsupported';
        if (Notification.permission === 'denied')
            return 'denied';
        try {
            const reg = await navigator.serviceWorker.ready;
            const sub = await reg.pushManager.getSubscription();
            return sub ? 'on' : 'off';
        }
        catch (e) {
            return 'off';
        }
    }
    async function enablePush() {
        try {
            const perm = await Notification.requestPermission();
            if (perm !== 'granted')
                return false;
            const { key } = await api('/api/push/key');
            if (!key) {
                toast('⚠️', 'Unavailable', 'Notifications not ready on the server yet');
                return false;
            }
            const reg = await navigator.serviceWorker.ready;
            const sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlB64ToUint8Array(key),
            });
            const j = sub.toJSON();
            await api('/api/push/subscribe', { method: 'POST', body: { endpoint: j.endpoint, keys: j.keys } });
            toast('🔔', 'Notifications on', "You'll be alerted of new messages");
            return true;
        }
        catch (e) {
            toast('⚠️', 'Could not enable', e.message || 'Try installing Tea to your home screen first');
            return false;
        }
    }
    async function disablePush() {
        try {
            const reg = await navigator.serviceWorker.ready;
            const sub = await reg.pushManager.getSubscription();
            if (sub) {
                await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => { });
                await sub.unsubscribe();
            }
        }
        catch (e) { /* ignore */ }
    }
    const settingsBtn = document.getElementById('settings-btn');
    if (settingsBtn)
        settingsBtn.addEventListener('click', openSettings);
    const newGroupBtn = document.getElementById('new-group-btn');
    if (newGroupBtn)
        newGroupBtn.addEventListener('click', openCreateGroup);
    function openCreateGroup() {
        const friends = Array.from(state.friends.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
        const selected = new Set();
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet fwd-sheet">
        <div class="settings-title">New group</div>
        <div class="field" style="padding:0 4px 6px"><input id="cg-name" maxlength="60" placeholder="Group name"></div>
        ${friends.length >= 2 ? '' : '<div class="empty-note">You need at least 2 friends to start a group.</div>'}
        <div class="fwd-list">
          ${friends.map((f) => `
            <button class="fwd-row" data-fid="${f.id}">
              ${avatarHtml(f)}
              <span class="fwd-name">${escapeHtml(friendName(f))}</span>
              <span class="fwd-check">${IC.check}</span>
            </button>`).join('')}
        </div>
        <div class="mm-actions">
          <button class="mm-act primary" id="cg-go" disabled>Create</button>
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        const goBtn = overlay.querySelector('#cg-go');
        const updateGo = () => { goBtn.disabled = selected.size < 2; goBtn.textContent = selected.size ? `Create (${selected.size})` : 'Create'; };
        overlay.addEventListener('click', async (e) => {
            const row = e.target.closest('[data-fid]');
            if (row) {
                const id = Number(row.dataset.fid);
                if (selected.has(id)) {
                    selected.delete(id);
                    row.classList.remove('sel');
                }
                else {
                    selected.add(id);
                    row.classList.add('sel');
                }
                updateGo();
                return;
            }
            if (e.target.closest('#cg-go')) {
                if (selected.size < 2) {
                    toast('👥', 'Pick friends', 'Choose at least 2 friends');
                    return;
                }
                const name = overlay.querySelector('#cg-name').value.trim();
                try {
                    const { conversation } = await api('/api/groups', { method: 'POST', body: { name, memberIds: Array.from(selected) } });
                    state.conversations.set(conversation.id, conversation);
                    renderChats();
                    close();
                    openGroup(conversation.id);
                }
                catch (e2) {
                    toast('⚠️', 'Could not create', e2.message);
                }
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
    }
    function applyMyStyle() {
        const me = document.getElementById('me-avatar');
        if (me && state.me)
            me.outerHTML = avatarHtml(state.me).replace('class="avatar', 'id="me-avatar" class="avatar');
        try {
            renderStatusBar();
        }
        catch (e) { }
    }
    function saveMyStyle(body) {
        applyMyStyle();
        api('/api/me/style', { method: 'POST', body })
            .then((r) => { if (r && r.me) {
            Object.assign(state.me, r.me);
            applyMyStyle();
        } })
            .catch(() => toast('⚠️', 'Error', 'Could not save style'));
    }
    function openSettings() {
        const curTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        const curAccent = (function () { try {
            return localStorage.getItem('tea_accent_v2') || 'jade';
        }
        catch (e) {
            return 'jade';
        } })();
        const FRAMES = ['', 'gold', 'cyan', 'pink', 'green', 'violet', 'fire', 'rainbow'];
        const MOODS = ['', '😀', '😎', '😍', '🥳', '😴', '😢', '🔥', '💯', '🎮', '❤️', '🍵', '✨', '😭'];
        const curFrame = (state.me && state.me.frame) || '';
        const curMood = (state.me && state.me.mood) || '';
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu settings-menu';
        overlay.innerHTML = `
      <div class="mm-sheet settings-sheet">
        <div class="settings-title">Settings</div>
        <div class="set-section">
          <div class="set-label">Appearance</div>
          <div class="seg">
            <button data-theme-set="light" class="${curTheme === 'light' ? 'on' : ''}">${IC.sun} Light</button>
            <button data-theme-set="dark" class="${curTheme === 'dark' ? 'on' : ''}">${IC.moon} Dark</button>
          </div>
        </div>
        <div class="set-section">
          <div class="set-label">Accent color</div>
          <div class="swatches">
            ${ACCENTS.map((a) => `<button class="swatch ${curAccent === a.id ? 'on' : ''}" data-accent="${a.id}" style="background:linear-gradient(135deg,${a.c1},${a.c2})" aria-label="${a.id}"></button>`).join('')}
          </div>
        </div>
        <div class="set-section">
          <div class="set-label">Avatar frame</div>
          <div class="swatches frame-row">
            ${FRAMES.map((f) => `<button class="frame-swatch af-${f} ${curFrame === f ? 'on' : ''}" data-frame="${f}" aria-label="${f || 'none'}">${f ? '' : '∅'}</button>`).join('')}
          </div>
        </div>
        <div class="set-section">
          <div class="set-label">Mood</div>
          <div class="moods">
            ${MOODS.map((m) => `<button class="mood-pick ${curMood === m ? 'on' : ''}" data-mood="${m}">${m || '∅'}</button>`).join('')}
          </div>
        </div>
        <div class="set-section">
          <div class="set-label">Privacy</div>
          <div class="set-list">
            <button class="set-row" data-priv="hideLastSeen"><span class="set-main">${IC.eyeOff}<span>Hide last seen &amp; online</span></span><span class="set-toggle ${state.me && state.me.hideLastSeen ? 'on' : ''}"></span></button>
            <button class="set-row" data-priv="hideReadReceipts"><span class="set-main">${IC.tick2}<span>Hide read receipts</span></span><span class="set-toggle ${state.me && state.me.hideReadReceipts ? 'on' : ''}"></span></button>
          </div>
        </div>
        <div class="set-section set-list">
          <button class="set-row" data-starred="1"><span class="set-main">⭐<span>Starred messages</span></span><span class="set-state">›</span></button>
          <button class="set-row" data-editprofile="1"><span class="set-main">${IC.user}<span>Edit profile</span></span><span class="set-state">›</span></button>
          <button class="set-row" data-invite="1"><span class="set-main">${IC.share}<span>Invite a friend</span></span><span class="set-state">›</span></button>
          <button class="set-row" data-password="1"><span class="set-main">${IC.lock}<span>Change password</span></span><span class="set-state">›</span></button>
          <button class="set-row" data-logout-others="1"><span class="set-main">${IC.devices}<span>Log out other devices</span></span><span class="set-state">›</span></button>
          <button class="set-row danger" data-logout="1"><span class="set-main">${IC.logout}<span>Log out</span></span></button>
        </div>
        <button class="mm-act" data-cancel="1">Close</button>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => { overlay.classList.add('show'); overlay.querySelector('.settings-sheet').scrollTop = 0; });
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 220); };
        overlay.addEventListener('click', async (e) => {
            if (e.target.closest('[data-starred]')) {
                close();
                openStarred();
                return;
            }
            const ts = e.target.closest('[data-theme-set]');
            if (ts) {
                applyTheme(ts.dataset.themeSet);
                overlay.querySelectorAll('[data-theme-set]').forEach((b) => b.classList.toggle('on', b === ts));
                return;
            }
            const sw = e.target.closest('[data-accent]');
            if (sw) {
                applyAccent(sw.dataset.accent);
                overlay.querySelectorAll('.swatch:not(.frame-swatch)').forEach((b) => b.classList.toggle('on', b === sw));
                return;
            }
            const fr = e.target.closest('[data-frame]');
            if (fr) {
                const id = fr.dataset.frame;
                if (state.me)
                    state.me.frame = id;
                overlay.querySelectorAll('[data-frame]').forEach((b) => b.classList.toggle('on', b === fr));
                saveMyStyle({ frame: id });
                haptic();
                return;
            }
            const md = e.target.closest('[data-mood]');
            if (md) {
                const m = md.dataset.mood;
                if (state.me)
                    state.me.mood = m;
                overlay.querySelectorAll('[data-mood]').forEach((b) => b.classList.toggle('on', b === md));
                saveMyStyle({ mood: m });
                haptic();
                return;
            }
            const pv = e.target.closest('[data-priv]');
            if (pv) {
                const key = pv.dataset.priv;
                const next = !(state.me && state.me[key]);
                if (state.me)
                    state.me[key] = next;
                pv.querySelector('.set-toggle').classList.toggle('on', next);
                try {
                    const r = await api('/api/me/privacy', { method: 'POST', body: { [key]: next } });
                    if (r && r.me)
                        Object.assign(state.me, r.me);
                }
                catch (err) {
                    if (state.me)
                        state.me[key] = !next;
                    pv.querySelector('.set-toggle').classList.toggle('on', !next);
                    toast('⚠️', 'Error', 'Could not save setting');
                }
                return;
            }
            if (e.target.closest('[data-editprofile]')) {
                close();
                openProfileEditor();
                return;
            }
            if (e.target.closest('[data-invite]')) {
                close();
                openInvite();
                return;
            }
            if (e.target.closest('[data-password]')) {
                close();
                openChangePassword();
                return;
            }
            if (e.target.closest('[data-logout-others]')) {
                close();
                confirmLogoutOthers();
                return;
            }
            if (e.target.closest('[data-logout]')) {
                close();
                confirmLogout();
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
    }
    // ============================================================
    // BOOT
    // ============================================================
    // Show/clear a small caption under the splash ring (e.g. while the free-tier
    // backend is waking up) so a slow start doesn't look frozen.
    function setSplashNote(text) {
        const splash = $('#splash');
        if (!splash)
            return;
        let note = splash.querySelector('.splash-note');
        if (!text) {
            if (note)
                note.remove();
            return;
        }
        if (!note) {
            note = document.createElement('div');
            note.className = 'splash-note';
            splash.appendChild(note);
        }
        note.textContent = text;
    }
    async function boot() {
        setAuthMode('login');
        // Wake the backend early (Render free tier sleeps) so login feels instant.
        try {
            fetch(API_BASE + '/api/health', { cache: 'no-store' }).catch(() => { });
        }
        catch (e) { }
        if (!state.token)
            return hideSplash(); // fresh visitor: intro plays, then login
        // Returning user: wait out a possible cold start rather than giving up
        // after a few seconds. Keep the splash up and auto-enter once /api/me
        // succeeds; only reveal the login screen if the server never comes back.
        for (let attempt = 0; attempt < 45; attempt++) {
            try {
                const { user } = await api('/api/me');
                state.me = user;
                await enterApp();
                return;
            }
            catch (err) {
                // Only sign out if the token is genuinely invalid — never on a network
                // or cold-start error, so the user stays logged in across restarts.
                if (/not authenticated/i.test(String((err && err.message) || ''))) {
                    logout();
                    return;
                }
                setSplashNote(attempt >= 1 ? 'Waking the server…' : '');
                await new Promise((r) => setTimeout(r, 2000));
            }
        }
        showAuthMsg('Server is taking longer than usual — please try again in a moment.', 'error');
        setSplashNote('');
        hideSplash(true);
    }
    // Deep-links: /?open=<conversationId> (notification tap) · /?add=<username> (invite) · /?call=<callId>&from=<userId>&media=<audio|video>
    try {
        const params = new URLSearchParams(location.search);
        const oc = params.get('open');
        const ad = params.get('add');
        const cl = params.get('call');
        const fr = params.get('from');
        const md = params.get('media');
        if (oc)
            pendingOpenConv = Number(oc);
        if (ad)
            pendingAdd = String(ad).slice(0, 32);
        if (cl && fr)
            pendingCallData = { fromUserId: Number(fr), callId: cl, media: md || 'audio' };
        if (oc || ad || cl)
            history.replaceState({}, '', location.pathname);
    }
    catch (e) { }
    // ============================================================
    // REELS (short videos — TikTok-style vertical feed)
    // ============================================================
    (function reelsModule() {
        const view = document.getElementById('reels-view');
        const feed = document.getElementById('reels-feed');
        const reelInput = document.getElementById('reel-input');
        if (!view || !feed)
            return;
        let reels = [];
        let hasMore = true;
        let loading = false;
        let unmuted = false;
        let io = null;
        let feedMode = 'foryou';
        const viewed = new Set();
        function openReelComments(reelId, reelEl) {
            const overlay = document.createElement('div');
            overlay.className = 'msg-menu reel-comments';
            overlay.innerHTML = `
        <div class="mm-sheet rc-sheet">
          <div class="settings-title">Comments</div>
          <div class="rc-list" id="rc-list"><div class="empty-note">Loading…</div></div>
          <div class="rc-input"><input id="rc-text" maxlength="500" placeholder="Add a comment…"><button id="rc-send">${IC.send}</button></div>
        </div>`;
            document.body.appendChild(overlay);
            requestAnimationFrame(() => overlay.classList.add('show'));
            const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
            const list = overlay.querySelector('#rc-list');
            const draw = (comments) => {
                if (!comments.length) {
                    list.innerHTML = '<div class="empty-note">No comments yet. Be the first! 💬</div>';
                    return;
                }
                list.innerHTML = comments.map((c) => `
          <div class="rc-item" data-cid="${c.id}">
            ${avatarHtml(c.author || { displayName: '?' }, { cls: 'sm' })}
            <div class="rc-body"><div class="rc-name">${escapeHtml((c.author && c.author.displayName) || 'Someone')}</div><div class="rc-text">${escapeHtml(c.text)}</div></div>
            ${c.author && state.me && c.author.id === state.me.id ? `<button class="rc-del" data-rcdel="${c.id}" aria-label="Delete">✕</button>` : ''}
          </div>`).join('');
            };
            api('/api/reels/' + reelId + '/comments').then((d) => draw(d.comments || [])).catch(() => { list.innerHTML = '<div class="empty-note">Could not load.</div>'; });
            const send = async () => {
                const inp = overlay.querySelector('#rc-text');
                const text = inp.value.trim();
                if (!text)
                    return;
                inp.value = '';
                try {
                    await api('/api/reels/' + reelId + '/comments', { method: 'POST', body: { text } });
                    const d = await api('/api/reels/' + reelId + '/comments');
                    draw(d.comments || []);
                    list.scrollTop = list.scrollHeight;
                    const n = reelEl && reelEl.querySelector('.reel-cmt-n');
                    if (n)
                        n.textContent = (d.comments || []).length;
                    const rr = reels.find((x) => x.id === reelId);
                    if (rr)
                        rr.commentCount = (d.comments || []).length;
                }
                catch (e) {
                    toast('⚠️', 'Error', e.message);
                }
            };
            overlay.querySelector('#rc-send').addEventListener('click', send);
            overlay.querySelector('#rc-text').addEventListener('keydown', (e) => { if (e.key === 'Enter') {
                e.preventDefault();
                send();
            } });
            overlay.addEventListener('click', async (e) => {
                const del = e.target.closest('[data-rcdel]');
                if (del) {
                    try {
                        await api('/api/reels/comments/' + del.dataset.rcdel, { method: 'DELETE' });
                        del.closest('.rc-item').remove();
                    }
                    catch (_) { }
                    return;
                }
                if (e.target === overlay)
                    close();
            });
        }
        function shareReel(r) {
            const friends = Array.from(state.friends.values())
                .sort((a, b) => friendName(a).localeCompare(friendName(b)));
            const selected = new Set();
            const overlay = document.createElement('div');
            overlay.className = 'msg-menu';
            overlay.innerHTML = `
        <div class="mm-sheet fwd-sheet">
          <div class="settings-title">Share reel to…</div>
          ${friends.length ? '' : '<div class="empty-note">No friends to share with.</div>'}
          <div class="fwd-list">
            ${friends.map((f) => `<button class="fwd-row" data-fid="${f.id}">${avatarHtml(f)}<span class="fwd-name">${escapeHtml(friendName(f))}</span><span class="fwd-check">${IC.check}</span></button>`).join('')}
          </div>
          <div class="mm-actions"><button class="mm-act primary" id="sr-send" disabled>Send</button><button class="mm-act" data-cancel="1">Cancel</button></div>
        </div>`;
            document.body.appendChild(overlay);
            requestAnimationFrame(() => overlay.classList.add('show'));
            const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
            const sendBtn = overlay.querySelector('#sr-send');
            overlay.addEventListener('click', (e) => {
                const row = e.target.closest('[data-fid]');
                if (row) {
                    const id = Number(row.dataset.fid);
                    if (selected.has(id)) {
                        selected.delete(id);
                        row.classList.remove('sel');
                    }
                    else {
                        selected.add(id);
                        row.classList.add('sel');
                    }
                    sendBtn.disabled = selected.size === 0;
                    return;
                }
                if (e.target.closest('#sr-send')) {
                    if (!selected.size || !state.socket)
                        return;
                    // Embeds aren't playable video files — share those as a watch link.
                    const isEmbed = r.source === 'youtube' || r.source === 'tiktok';
                    let payloadFor;
                    if (isEmbed) {
                        let link = r.videoUrl;
                        const em = /\/embed\/([\w-]{11})/.exec(link || '');
                        if (r.source === 'youtube' && em)
                            link = 'https://youtu.be/' + em[1];
                        payloadFor = (toUserId) => ({ toUserId, body: '🎬 ' + link, attachment: null, replyToId: null });
                    }
                    else {
                        payloadFor = (toUserId) => ({ toUserId, body: '', attachment: { url: r.videoUrl, type: 'video', name: 'reel.mp4' }, replyToId: null });
                    }
                    selected.forEach((toUserId) => state.socket.emit('message:send', payloadFor(toUserId)));
                    close();
                    toast('↪️', 'Shared', selected.size > 1 ? `Sent to ${selected.size} chats` : 'Reel shared');
                    return;
                }
                if (e.target.closest('[data-cancel]') || e.target === overlay)
                    close();
            });
        }
        function openReels() {
            view.classList.remove('hidden');
            document.body.classList.add('reels-open');
            // restore iframes AND videos that were cleared on close
            feed.querySelectorAll('.reel-embed iframe[data-src]').forEach((ifr) => { ifr.src = ifr.dataset.src; delete ifr.dataset.src; });
            feed.querySelectorAll('video[data-src]').forEach((v) => { v.src = v.dataset.src; v.load(); delete v.dataset.src; });
            if (!reels.length) {
                loadReels(true);
                return;
            }
            // render cached reels synchronously (inside user gesture -> allows autoplay with sound)
            if (!feed.children.length || feed.querySelector('.reels-empty')) {
                feed.innerHTML = '';
                reels.forEach((r) => feed.appendChild(renderReel(r)));
            }
            observeReels();
            // try to play the first visible reel with sound right away
            const first = feed.querySelector('.reel');
            if (first) {
                const v = first.querySelector('video');
                if (v) {
                    v.muted = false;
                    v.play().catch(() => { v.muted = true; v.play().catch(() => { }); });
                }
            }
        }
        function closeReels() {
            view.classList.add('hidden');
            document.body.classList.remove('reels-open');
            // remember every source so reopening restores them (attribute, not
            // property — the property reflects the page URL once cleared)
            feed.querySelectorAll('video').forEach((v) => {
                const cur = v.getAttribute('src');
                if (cur)
                    v.dataset.src = cur;
                v.pause();
                v.removeAttribute('src');
                v.load();
            });
            feed.querySelectorAll('.reel-embed iframe').forEach((ifr) => {
                const cur = ifr.getAttribute('src');
                if (cur)
                    ifr.dataset.src = cur;
                ifr.removeAttribute('src');
            });
            if (io)
                io.disconnect();
        }
        let loadSeq = 0; // invalidates in-flight loads when the tab switches
        async function loadReels(first) {
            if (loading || (!hasMore && !first))
                return;
            loading = true;
            const seq = ++loadSeq;
            try {
                const params = [];
                if (feedMode === 'following')
                    params.push('following=1');
                if (!first && reels.length)
                    params.push('before=' + reels[reels.length - 1].id);
                const data = await api('/api/reels' + (params.length ? '?' + params.join('&') : ''));
                if (seq !== loadSeq)
                    return; // a tab switch superseded this request
                hasMore = !!data.hasMore;
                const fresh = data.reels || [];
                if (first) {
                    reels = fresh;
                    feed.innerHTML = '';
                }
                else {
                    reels = reels.concat(fresh);
                }
                fresh.forEach((r) => feed.appendChild(renderReel(r)));
                if (first && !reels.length) {
                    feed.innerHTML = '<div class="reels-empty">No reels yet.<br>Tap ＋ to post the first one! 🎬</div>';
                }
                observeReels();
            }
            catch (e) { /* ignore */ }
            finally {
                if (seq === loadSeq)
                    loading = false;
            }
        }
        function renderReel(r) {
            const el = document.createElement('div');
            el.className = 'reel';
            el.dataset.id = r.id;
            el.dataset.source = r.source || 'upload';
            const mine = state.me && r.author && r.author.id === state.me.id;
            if (r.author)
                el.dataset.uid = r.author.id;
            const isEmbed = r.source === 'youtube' || r.source === 'tiktok';
            // YouTube's IFrame API only obeys postMessage commands when the embed
            // knows our origin — append it here (the stored URL is origin-agnostic).
            let src = r.videoUrl;
            if (r.source === 'youtube') {
                src += (src.includes('?') ? '&' : '?') + 'origin=' + encodeURIComponent(location.origin) + '&widgetid=' + r.id;
            }
            // .reel-tap sits over the iframe so taps reach OUR click handler instead
            // of disappearing into the cross-origin embed (tap = toggle sound).
            const mediaHtml = isEmbed
                ? `<div class="reel-embed"><iframe src="${escapeHtml(src)}" frameborder="0" allow="autoplay; encrypted-media; accelerometer; gyroscope" allowfullscreen></iframe><div class="reel-tap"></div></div>`
                : `<video class="reel-video" src="${escapeHtml(mediaUrl(r.videoUrl))}" loop playsinline preload="metadata"></video>`;
            el.innerHTML =
                mediaHtml +
                    `<div class="reel-sound" aria-hidden="true">🔇</div>` +
                    `<div class="reel-side">
          <button class="reel-act reel-like ${r.likedByMe ? 'on' : ''}" data-like aria-label="Like">${IC.heart}<span class="reel-like-n">${r.likeCount || 0}</span></button>
          <button class="reel-act" data-comment aria-label="Comments">${IC.comment}<span class="reel-cmt-n">${r.commentCount || 0}</span></button>
          <button class="reel-act" data-share aria-label="Share">${IC.shareArrow}</button>
          ${mine ? `<button class="reel-act reel-del" data-del aria-label="Delete">${IC.trash}</button>` : ''}
        </div>
        <div class="reel-meta">
          <div class="reel-author">${avatarHtml(r.author || { displayName: '?' }, { cls: 'sm' })}<span class="reel-author-name">${escapeHtml((r.author && r.author.displayName) || 'Someone')}</span>${mine ? '' : `<button class="reel-follow ${r.followed ? 'on' : ''}" data-follow>${r.followed ? 'Following' : 'Follow'}</button>`}</div>
          ${r.caption ? `<div class="reel-caption">${escapeHtml(r.caption)}</div>` : ''}
          <div class="reel-views"><span class="reel-views-n">${r.views || 0}</span> views${isEmbed ? ' · <span class="reel-source">' + (r.source === 'youtube' ? 'YouTube' : 'TikTok') + '</span>' : ''}</div>
        </div>`;
            const ifr = el.querySelector('.reel-embed iframe');
            if (ifr) {
                ifr.dataset.wid = r.id;
                // register with the player as soon as it loads, so commands work
                ifr.addEventListener('load', () => ytListen(ifr));
            }
            return el;
        }
        // YouTube's widget API DROPS every command until the parent window has
        // introduced itself with a "listening" handshake — send it before anything.
        function ytListen(ifr) {
            try {
                if (ifr && ifr.contentWindow) {
                    ifr.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: String(ifr.dataset.wid || '1'), channel: 'widget' }), '*');
                }
            }
            catch (e) { }
        }
        // Control a YouTube embed (mute/unMute/play) via the IFrame API postMessage.
        function ytCmd(ifr, func, args) {
            try {
                if (ifr && ifr.contentWindow) {
                    ytListen(ifr); // harmless if already registered
                    ifr.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), '*');
                }
            }
            catch (e) { }
        }
        function observeReels() {
            if (io)
                io.disconnect();
            io = new IntersectionObserver((entries) => {
                entries.forEach((e) => {
                    const v = e.target.querySelector('video');
                    const ifr = e.target.querySelector('.reel-embed iframe');
                    // restore iframe as soon as it enters the viewport (not just at 60%)
                    if (e.isIntersecting) {
                        if (ifr && !ifr.getAttribute('src') && ifr.dataset.src) {
                            ifr.src = ifr.dataset.src;
                            delete ifr.dataset.src;
                        }
                    }
                    if (e.isIntersecting && e.intersectionRatio >= 0.6) {
                        // restore & play video
                        if (v) {
                            if (!v.getAttribute('src') && v.dataset.src) {
                                v.src = v.dataset.src;
                                v.load();
                                delete v.dataset.src;
                            }
                            v.muted = !unmuted;
                            v.play().catch(() => { v.muted = true; v.play().catch(() => { }); });
                        }
                        // carry the sound setting onto the now-centred YouTube embed
                        if (ifr && unmuted) {
                            setTimeout(() => { ytCmd(ifr, 'unMute'); ytCmd(ifr, 'setVolume', [100]); ytCmd(ifr, 'playVideo'); }, 600);
                        }
                        // count the view only once it's actually watched (>=60% visible)
                        const id = Number(e.target.dataset.id);
                        if (id && !viewed.has(id)) {
                            viewed.add(id);
                            api('/api/reels/' + id + '/view', { method: 'POST' }).then((res) => {
                                const n = e.target.querySelector('.reel-views-n');
                                if (n && res && typeof res.views === 'number')
                                    n.textContent = res.views;
                            }).catch(() => { });
                        }
                    }
                    else {
                        if (v)
                            v.pause();
                        if (ifr)
                            ytCmd(ifr, 'mute'); // keep off-screen embeds quiet
                    }
                });
            }, { root: feed, threshold: [0, 0.6, 1] });
            feed.querySelectorAll('.reel').forEach((el) => io.observe(el));
        }
        // After the file picker / caption prompt steals focus the current video
        // pauses and the IntersectionObserver won't re-fire — so play the centred
        // reel again when we come back. (No-op when reels are closed.)
        function resumeCurrentReel() {
            if (!view || view.classList.contains('hidden'))
                return;
            if (document.querySelector('.msg-menu'))
                return; // a sheet (comments/share/compose) is open on top
            const fr = feed.getBoundingClientRect();
            const midY = fr.top + fr.height / 2;
            let best = null, bestDist = Infinity;
            feed.querySelectorAll('.reel').forEach((el) => {
                const r = el.getBoundingClientRect();
                const d = Math.abs((r.top + r.height / 2) - midY);
                if (d < bestDist) {
                    bestDist = d;
                    best = el;
                }
            });
            const v = best && best.querySelector('video');
            if (v && v.paused) {
                v.muted = !unmuted;
                v.play().catch(() => { });
            }
            const bifr = best && best.querySelector('.reel-embed iframe');
            if (bifr) {
                ytCmd(bifr, 'playVideo');
                if (unmuted) {
                    ytCmd(bifr, 'unMute');
                    ytCmd(bifr, 'setVolume', [100]);
                }
            }
        }
        window.addEventListener('focus', resumeCurrentReel);
        document.addEventListener('visibilitychange', () => { if (!document.hidden)
            resumeCurrentReel(); });
        feed.addEventListener('click', async (e) => {
            const reelEl = e.target.closest('.reel');
            if (!reelEl)
                return;
            const id = Number(reelEl.dataset.id);
            const likeBtn = e.target.closest('[data-like]');
            if (likeBtn) {
                try {
                    const r = await api('/api/reels/' + id + '/like', { method: 'POST' });
                    likeBtn.classList.toggle('on', r.liked);
                    likeBtn.querySelector('.reel-like-n').textContent = r.likeCount;
                    haptic();
                }
                catch (_) { }
                return;
            }
            if (e.target.closest('[data-comment]')) {
                openReelComments(id, reelEl);
                return;
            }
            if (e.target.closest('[data-share]')) {
                const r = reels.find((x) => x.id === id);
                if (r)
                    shareReel(r);
                return;
            }
            const followBtn = e.target.closest('[data-follow]');
            if (followBtn) {
                const uid = Number(reelEl.dataset.uid);
                try {
                    const res = await api('/api/users/' + uid + '/follow', { method: 'POST' });
                    feed.querySelectorAll(`.reel[data-uid="${uid}"] [data-follow]`).forEach((b) => {
                        b.classList.toggle('on', res.following);
                        b.textContent = res.following ? 'Following' : 'Follow';
                    });
                    reels.forEach((x) => { if (x.author && x.author.id === uid)
                        x.followed = res.following; });
                    haptic();
                }
                catch (_) { }
                return;
            }
            if (e.target.closest('[data-del]')) {
                if (!confirm('Delete this reel?'))
                    return;
                try {
                    await api('/api/reels/' + id, { method: 'DELETE' });
                    reels = reels.filter((x) => x.id !== id);
                    reelEl.remove();
                }
                catch (_) { }
                return;
            }
            // tap to toggle sound on the YouTube embeds (and own videos).
            const v = reelEl.querySelector('video');
            const ifr = reelEl.querySelector('.reel-embed iframe');
            if (ifr) {
                unmuted = !unmuted;
                if (unmuted) {
                    ytCmd(ifr, 'unMute');
                    ytCmd(ifr, 'setVolume', [100]);
                    ytCmd(ifr, 'playVideo');
                }
                else
                    ytCmd(ifr, 'mute');
                // everything except the tapped reel stays quiet
                feed.querySelectorAll('.reel-embed iframe').forEach((f) => { if (f !== ifr)
                    ytCmd(f, 'mute'); });
                flashSound(reelEl, unmuted);
                haptic();
                return;
            }
            if (!unmuted) {
                unmuted = true;
                feed.querySelectorAll('video').forEach((x) => { x.muted = false; });
                if (v)
                    v.play().catch(() => { });
                flashSound(reelEl, true);
            }
            else if (v && v.paused)
                v.play().catch(() => { });
            else if (v)
                v.pause();
        });
        // Flash a 🔊/🔇 badge in the middle of the reel so the tap has feedback.
        function flashSound(reelEl, on) {
            const badge = reelEl.querySelector('.reel-sound');
            if (!badge)
                return;
            badge.textContent = on ? '🔊' : '🔇';
            badge.classList.remove('show');
            void badge.offsetWidth;
            badge.classList.add('show');
            clearTimeout(badge._t);
            badge._t = setTimeout(() => badge.classList.remove('show'), 900);
        }
        feed.addEventListener('scroll', () => {
            if (feed.scrollTop + feed.clientHeight * 2.5 > feed.scrollHeight)
                loadReels(false);
            trimReels();
        }, { passive: true });
        // Unload far-off-screen reels to free memory. Keep ±1 viewport loaded so
        // scrolling up/down feels instant — no white flashes from iframe reload.
        let _trimTimer = null;
        function trimReels() {
            clearTimeout(_trimTimer);
            _trimTimer = setTimeout(() => {
                const fr = feed.getBoundingClientRect();
                const viewports = 3;
                const h = (fr.height || 800) * viewports;
                const top = fr.top - h;
                const bot = fr.bottom + h;
                feed.querySelectorAll('.reel').forEach((el) => {
                    const r = el.getBoundingClientRect();
                    const offScreen = r.bottom < top || r.top > bot;
                    // Use the src ATTRIBUTE, not the property: after removal the property
                    // reflects the page URL (truthy!) and would clobber the saved link.
                    const ifr = el.querySelector('iframe');
                    if (ifr) {
                        const cur = ifr.getAttribute('src');
                        if (offScreen && cur) {
                            ifr.dataset.src = cur;
                            ifr.removeAttribute('src');
                        }
                        else if (!offScreen && !cur && ifr.dataset.src) {
                            ifr.src = ifr.dataset.src;
                            delete ifr.dataset.src;
                        }
                    }
                    const v = el.querySelector('video');
                    if (v) {
                        const cur = v.getAttribute('src');
                        if (offScreen && cur) {
                            v.dataset.src = cur;
                            v.pause();
                            v.removeAttribute('src');
                            v.load();
                        }
                        else if (!offScreen && !cur && v.dataset.src) {
                            v.src = v.dataset.src;
                            v.load();
                            delete v.dataset.src;
                        }
                    }
                });
            }, 400);
        }
        if (reelInput)
            reelInput.addEventListener('change', () => {
                const file = reelInput.files && reelInput.files[0];
                reelInput.value = '';
                if (!file)
                    return;
                if (!file.type.startsWith('video/')) {
                    toast('⚠️', 'Video only', 'Pick a video for your reel');
                    return;
                }
                if (file.size > 100 * 1024 * 1024) {
                    toast('⚠️', 'Too large', 'Max 100 MB');
                    return;
                }
                openReelCompose(file);
            });
        // A proper in-app "New reel" sheet with a preview + caption — replaces the
        // blocking prompt() (which is disabled inside an installed iOS PWA).
        function openReelCompose(file) {
            feed.querySelectorAll('video').forEach((v) => v.pause());
            const overlay = document.createElement('div');
            overlay.className = 'msg-menu reel-compose';
            overlay.innerHTML = `
        <div class="mm-sheet">
          <div class="settings-title">New reel</div>
          <div class="rc-compose">
            <video class="rc-preview" playsinline muted loop></video>
            <input id="rc-cap" maxlength="500" placeholder="Add a caption… (optional)">
          </div>
          <div class="mm-actions">
            <button class="mm-act primary" id="rc-post">Post reel</button>
            <button class="mm-act" data-cancel="1">Cancel</button>
          </div>
        </div>`;
            document.body.appendChild(overlay);
            const prev = overlay.querySelector('.rc-preview');
            let objUrl = '';
            try {
                objUrl = URL.createObjectURL(file);
                prev.src = objUrl;
                prev.play().catch(() => { });
            }
            catch (e) { }
            requestAnimationFrame(() => overlay.classList.add('show'));
            let posting = false;
            const close = () => {
                overlay.classList.remove('show');
                setTimeout(() => {
                    try {
                        if (objUrl)
                            URL.revokeObjectURL(objUrl);
                    }
                    catch (e) { }
                    overlay.remove();
                    resumeCurrentReel(); // resume the feed only after this sheet is gone
                }, 200);
            };
            overlay.addEventListener('click', async (e) => {
                if (e.target.closest('[data-cancel]') || e.target === overlay) {
                    if (!posting)
                        close();
                    return;
                }
                if (e.target.closest('#rc-post')) {
                    if (posting)
                        return;
                    posting = true;
                    const caption = (overlay.querySelector('#rc-cap').value || '').slice(0, 500);
                    close();
                    await postReel(file, caption);
                }
            });
        }
        async function postReel(file, caption) {
            toast('📤', 'Posting', 'Uploading your reel…');
            try {
                const up = await uploadBlob(file, 'reel');
                const { reel } = await api('/api/reels', { method: 'POST', body: { videoUrl: up.url, caption } });
                reels.unshift(reel);
                if (feed.querySelector('.reels-empty'))
                    feed.innerHTML = '';
                feed.insertBefore(renderReel(reel), feed.firstChild);
                feed.scrollTo({ top: 0 });
                observeReels();
                toast('✅', 'Posted', 'Your reel is live!');
            }
            catch (e2) {
                toast('⚠️', 'Failed', e2.message || 'Could not post');
            }
        }
        function openReelLinkCompose() {
            feed.querySelectorAll('video').forEach((v) => v.pause());
            const overlay = document.createElement('div');
            overlay.className = 'msg-menu reel-compose';
            overlay.innerHTML = `
        <div class="mm-sheet">
          <div class="settings-title">Share a link</div>
          <div class="rc-compose">
            <input id="rc-link-input" placeholder="Paste YouTube Shorts or TikTok link…" style="border:1.5px solid var(--line);border-radius:12px;padding:12px 14px;background:var(--field);color:var(--text);font-size:15px;outline:none">
            <input id="rc-cap-link" maxlength="500" placeholder="Add a caption… (optional)">
          </div>
          <div class="mm-actions">
            <button class="mm-act primary" id="rc-post-link">Post reel</button>
            <button class="mm-act" data-cancel="1">Cancel</button>
          </div>
        </div>`;
            document.body.appendChild(overlay);
            requestAnimationFrame(() => overlay.classList.add('show'));
            overlay.addEventListener('click', async (e) => {
                if (e.target.closest('[data-cancel]') || e.target === overlay) {
                    overlay.remove();
                    resumeCurrentReel();
                    return;
                }
                if (e.target.closest('#rc-post-link')) {
                    const url = (overlay.querySelector('#rc-link-input').value || '').trim();
                    const caption = (overlay.querySelector('#rc-cap-link').value || '').slice(0, 500);
                    if (!url) {
                        toast('⚠️', 'No link', 'Paste a YouTube Shorts or TikTok link');
                        return;
                    }
                    overlay.remove();
                    await postReelFromLink(url, caption);
                }
            });
        }
        async function postReelFromLink(url, caption) {
            toast('🔗', 'Creating', 'Adding to your reels…');
            try {
                const { reel } = await api('/api/reels/link', { method: 'POST', body: { url, caption } });
                reels.unshift(reel);
                if (feed.querySelector('.reels-empty'))
                    feed.innerHTML = '';
                feed.insertBefore(renderReel(reel), feed.firstChild);
                feed.scrollTo({ top: 0 });
                observeReels();
                toast('✅', 'Posted', 'Reel from link is live!');
            }
            catch (e2) {
                toast('⚠️', 'Failed', e2.message || 'Unsupported link');
            }
        }
        const reelsBtn = document.getElementById('reels-btn');
        if (reelsBtn)
            reelsBtn.addEventListener('click', openReels);
        const closeBtn = document.getElementById('reels-close');
        if (closeBtn)
            closeBtn.addEventListener('click', closeReels);
        const addBtn = document.getElementById('reels-add');
        if (addBtn)
            addBtn.addEventListener('click', () => {
                // Show options: Upload video or Paste YouTube/TikTok link
                const overlay = document.createElement('div');
                overlay.className = 'msg-menu reel-compose';
                overlay.innerHTML = `
        <div class="mm-sheet" style="max-width:340px">
          <div class="settings-title">New reel</div>
          <div style="display:flex;flex-direction:column;gap:10px;padding:8px 0">
            <button class="mm-act primary" id="rc-upload" style="justify-content:center">Upload video</button>
            <button class="mm-act" id="rc-link" style="justify-content:center">Paste YouTube / TikTok link</button>
            <button class="mm-act" data-cancel="1" style="justify-content:center">Cancel</button>
          </div>
        </div>`;
                document.body.appendChild(overlay);
                requestAnimationFrame(() => overlay.classList.add('show'));
                overlay.addEventListener('click', (e) => {
                    if (e.target.closest('[data-cancel]') || e.target === overlay) {
                        overlay.remove();
                        return;
                    }
                    if (e.target.closest('#rc-upload')) {
                        overlay.remove();
                        reelInput.click();
                    }
                    if (e.target.closest('#rc-link')) {
                        overlay.remove();
                        openReelLinkCompose();
                    }
                });
            });
        document.querySelectorAll('.reels-tab').forEach((t) => t.addEventListener('click', () => {
            const mode = t.dataset.feed;
            if (mode === feedMode)
                return;
            feedMode = mode;
            document.querySelectorAll('.reels-tab').forEach((x) => x.classList.toggle('on', x === t));
            reels = [];
            hasMore = true;
            loading = false;
            loadSeq++; // cancel any in-flight page from the old tab
            feed.innerHTML = '';
            loadReels(true);
        }));
        // Boot-time pre-fetch hands its data in here (module state is private).
        window.__seedReels = (data) => {
            if (!reels.length && data && Array.isArray(data.reels)) {
                reels = data.reels;
                hasMore = !!data.hasMore;
            }
        };
    })();
    // ============================================================
    // STATUS / STORY (24h)
    // ============================================================
    const STORY_BGS = [
        'linear-gradient(135deg,#12a37c,#0b7f8c)', 'linear-gradient(135deg,#ff5b73,#e4344f)',
        'linear-gradient(135deg,#11998e,#38ef7d)', 'linear-gradient(135deg,#f7971e,#ffd200)',
        'linear-gradient(135deg,#c026d3,#7c3aed)', 'linear-gradient(135deg,#2c3e50,#4ca1af)',
    ];
    function timeAgo(iso) {
        const diff = Date.now() - new Date(iso).getTime();
        const m = Math.floor(diff / 60000);
        if (m < 1)
            return 'just now';
        if (m < 60)
            return m + 'm ago';
        const h = Math.floor(m / 60);
        return h + 'h ago';
    }
    async function loadStatusFeed() {
        try {
            const data = await api('/api/status');
            state.statusFeed = data.feed || [];
        }
        catch (e) {
            state.statusFeed = state.statusFeed || [];
        }
        renderStatusBar();
    }
    function renderStatusBar() {
        const bar = document.getElementById('status-bar');
        if (!bar || !state.me)
            return;
        const feed = state.statusFeed || [];
        const meGroup = feed.find((g) => g.user && g.user.id === state.me.id);
        const others = feed.filter((g) => g.user && g.user.id !== state.me.id);
        const note = (g) => {
            if (!g || !g.note)
                return '';
            const n = g.note;
            if (n.music && n.music.url) {
                const label = n.text || n.music.title || 'Music';
                return `<span class="st-note st-note-music" data-note-music="${encodeURIComponent(n.music.url)}">${EQ}${escapeHtml(label)}</span>`;
            }
            return n.text ? `<span class="st-note">${escapeHtml(n.text)}</span>` : '';
        };
        const hasStory = (g) => !!(g && g.statuses && g.statuses.length);
        let html = `<button class="st-item" data-st-mine>
        ${note(meGroup) || '<span class="st-note st-note-add">Note</span>'}
        <span class="st-ring ${hasStory(meGroup) ? (meGroup.hasUnseen ? '' : 'seen') : 'add'}">${avatarHtml(state.me, { cls: 'sm' })}<span class="st-plus">+</span></span>
        <span class="st-name">Your story</span>
      </button>`;
        others.forEach((g) => {
            html += `<button class="st-item" data-st-open="${g.user.id}">
        ${note(g)}
        <span class="st-ring ${hasStory(g) && g.hasUnseen ? '' : 'seen'}">${avatarHtml(g.user, { cls: 'sm' })}</span>
        <span class="st-name">${escapeHtml(String(g.user.displayName || '').split(/\s+/)[0])}</span>
      </button>`;
        });
        bar.innerHTML = html;
    }
    // story viewer
    const storyView = document.getElementById('story-view');
    const statusInput = document.getElementById('status-input');
    let storyState = null;
    function openStory(group) {
        if (!group || !group.statuses || !group.statuses.length)
            return;
        storyState = { group, idx: 0 };
        storyView.classList.remove('hidden');
        document.body.classList.add('reels-open');
        showStorySlide(0);
    }
    function closeStory() {
        if (storyState)
            clearTimeout(storyState.timer);
        storyState = null;
        storyView.classList.add('hidden');
        document.body.classList.remove('reels-open');
        const v = document.querySelector('#story-stage video');
        if (v)
            v.pause();
        document.getElementById('story-stage').innerHTML = '';
        loadStatusFeed(); // refresh seen rings
    }
    function showStorySlide(i) {
        if (!storyState)
            return;
        const g = storyState.group;
        if (i >= g.statuses.length)
            return closeStory();
        if (i < 0)
            i = 0;
        storyState.idx = i;
        const st = g.statuses[i];
        clearTimeout(storyState.timer);
        // progress bars
        document.getElementById('story-bars').innerHTML = g.statuses.map((s, k) => `<div class="story-bar"><div class="story-bar-fill ${k < i ? 'done' : ''}" ${k === i ? 'data-active' : ''}></div></div>`).join('');
        // stage
        const stage = document.getElementById('story-stage');
        const cap = st.text && st.mediaType ? `<div class="story-cap">${escapeHtml(st.text)}</div>` : '';
        if (st.mediaType === 'image') {
            stage.innerHTML = `<img class="story-media" src="${escapeHtml(mediaUrl(st.mediaUrl))}" alt="">${cap}`;
        }
        else if (st.mediaType === 'video') {
            stage.innerHTML = `<video class="story-media" src="${escapeHtml(mediaUrl(st.mediaUrl))}" autoplay playsinline></video>${cap}`;
        }
        else {
            stage.innerHTML = `<div class="story-text" style="background:${st.bgColor || STORY_BGS[0]}">${escapeHtml(st.text || '')}</div>`;
        }
        // who + delete
        document.getElementById('story-who').innerHTML = `${avatarHtml(g.user, { cls: 'sm' })}<span class="story-who-txt">${escapeHtml(g.user.displayName || '')} · ${timeAgo(st.createdAt)}</span>`;
        const isMine = g.user.id === state.me.id;
        document.getElementById('story-del').classList.toggle('hidden', !isMine);
        document.getElementById('story-react').classList.toggle('hidden', isMine);
        const viewersBtn = document.getElementById('story-viewers');
        viewersBtn.classList.toggle('hidden', !isMine);
        if (isMine) {
            storyState.viewers = [];
            document.getElementById('story-viewers-n').textContent = '0';
            api('/api/status/' + st.id + '/viewers').then((d) => {
                if (!storyState || storyState.group.statuses[storyState.idx] !== st)
                    return;
                storyState.viewers = d.viewers || [];
                document.getElementById('story-viewers-n').textContent = storyState.viewers.length;
            }).catch(() => { });
        }
        // mark viewed
        if (g.user.id !== state.me.id && !st.seen) {
            st.seen = true;
            api('/api/status/' + st.id + '/view', { method: 'POST' }).catch(() => { });
        }
        // advance + progress animation
        const fill = document.querySelector('#story-bars [data-active]');
        if (st.mediaType === 'video') {
            const v = stage.querySelector('video');
            const startBar = (dur) => { if (fill) {
                fill.style.animationDuration = (dur || 8) + 's';
                fill.classList.add('run');
            } };
            if (v) {
                v.onloadedmetadata = () => startBar(isFinite(v.duration) ? v.duration : 8);
                v.onended = () => showStorySlide(i + 1);
                v.play().catch(() => { });
                if (v.readyState >= 1)
                    startBar(isFinite(v.duration) ? v.duration : 8);
            }
        }
        else {
            if (fill) {
                fill.style.animationDuration = '5s';
                fill.classList.add('run');
            }
            storyState.timer = setTimeout(() => showStorySlide(i + 1), 5000);
        }
    }
    if (storyView) {
        document.getElementById('story-close').addEventListener('click', closeStory);
        document.getElementById('story-prev').addEventListener('click', () => showStorySlide(storyState ? storyState.idx - 1 : 0));
        document.getElementById('story-next').addEventListener('click', () => showStorySlide(storyState ? storyState.idx + 1 : 0));
        document.getElementById('story-del').addEventListener('click', async () => {
            if (!storyState)
                return;
            const st = storyState.group.statuses[storyState.idx];
            if (!confirm('Delete this status?'))
                return;
            try {
                await api('/api/status/' + st.id, { method: 'DELETE' });
                storyState.group.statuses.splice(storyState.idx, 1);
                if (!storyState.group.statuses.length)
                    return closeStory();
                showStorySlide(Math.min(storyState.idx, storyState.group.statuses.length - 1));
            }
            catch (e) {
                toast('⚠️', 'Error', e.message);
            }
        });
        document.getElementById('story-viewers').addEventListener('click', () => {
            const viewers = (storyState && storyState.viewers) || [];
            const sheet = document.createElement('div');
            sheet.className = 'msg-menu';
            sheet.innerHTML = `
        <div class="mm-sheet">
          <div class="settings-title">Viewed by ${viewers.length}</div>
          <div class="fwd-list">
            ${viewers.length ? viewers.map((u) => `<div class="fwd-row">${avatarHtml(u)}<span class="fwd-name">${escapeHtml(u.displayName || '')}</span></div>`).join('') : '<div class="empty-note">No views yet.</div>'}
          </div>
          <div class="mm-actions"><button class="mm-act" data-cancel="1">Close</button></div>
        </div>`;
            document.body.appendChild(sheet);
            requestAnimationFrame(() => sheet.classList.add('show'));
            const closeSheet = () => { sheet.classList.remove('show'); setTimeout(() => sheet.remove(), 200); };
            sheet.addEventListener('click', (e) => { if (e.target.closest('[data-cancel]') || e.target === sheet)
                closeSheet(); });
        });
        document.getElementById('story-react').addEventListener('click', (e) => {
            if (!storyState)
                return;
            const ownerId = storyState.group.user.id;
            const r = e.target.closest('[data-react]');
            if (r) {
                if (state.socket)
                    state.socket.emit('message:send', {
                        toUserId: ownerId,
                        body: 'Reacted ' + r.dataset.react + ' to your story',
                        clientId: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
                    }, (resp) => { if (resp && resp.error)
                        toast('⚠️', 'Not sent', resp.error); });
                haptic();
                toast('💌', 'Sent', 'Reacted ' + r.dataset.react);
                return;
            }
            if (e.target.closest('#story-reply')) {
                closeStory();
                openConversationByPeer(ownerId);
            }
        });
    }
    // status bar interactions
    (function () {
        const bar = document.getElementById('status-bar');
        if (!bar)
            return;
        bar.addEventListener('click', (e) => {
            // tap a note bubble (yours OR a friend's) → open the full note (reads long
            // text + auto-plays the song if it has music)
            const noteEl = e.target.closest('.st-note');
            if (noteEl && !noteEl.classList.contains('st-note-add')) {
                const openItem = e.target.closest('[data-st-open]');
                const uid = openItem ? Number(openItem.dataset.stOpen) : (e.target.closest('[data-st-mine]') ? state.me.id : 0);
                const g = uid ? (state.statusFeed || []).find((x) => x.user && x.user.id === uid) : null;
                if (g && g.note) {
                    e.stopPropagation();
                    openNoteView(g);
                    return;
                }
            }
            if (e.target.closest('[data-st-mine]')) {
                openAddStatusMenu();
                return;
            }
            const open = e.target.closest('[data-st-open]');
            if (open) {
                const uid = Number(open.dataset.stOpen);
                const g = (state.statusFeed || []).find((x) => x.user && x.user.id === uid);
                if (!g)
                    return;
                if (g.statuses && g.statuses.length)
                    openStory(g);
                else if (g.note)
                    openNoteView(g); // note-only → show the full note
            }
        });
    })();
    // Full-note viewer — shows the complete note text (long words and all) + song.
    function openNoteView(group) {
        if (!group || !group.note || !group.user)
            return;
        const n = group.note;
        const mine = group.user.id === state.me.id;
        const overlay = document.createElement('div');
        overlay.className = 'modal note-view-modal';
        overlay.innerHTML = `
      <div class="modal-card note-view-card">
        <div class="nv-head">${avatarHtml(group.user, { cls: 'nv-av' })}<div class="nv-who"><div class="nv-name">${escapeHtml(friendName(group.user) || group.user.displayName || '')}</div><div class="nv-time">${timeAgo(n.createdAt)}</div></div></div>
        ${(n.text || !n.music) ? `<div class="nv-bubble">${n.music ? EQ : ''}${escapeHtml(n.text || '')}</div>` : ''}
        ${n.music ? `<button class="nv-song" data-nv-play><div class="nv-song-art-wrap">${n.music.art ? `<img src="${escapeHtml(n.music.art)}" alt="">` : '<span class="nv-song-art">🎵</span>'}</div><span class="nv-song-meta"><b>${escapeHtml(n.music.title)}</b><span>${escapeHtml(n.music.artist)}</span></span><span class="nv-play-ic">${IC.play}</span></button>` : ''}
        <div class="modal-actions">
          <button class="btn-soft" data-cancel="1">Close</button>
          ${mine ? `<button class="btn-primary" data-nv-edit>Edit note</button>` : `<button class="btn-primary" data-nv-msg>Message</button>`}
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { stopNotePreview(); overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay || e.target.closest('[data-cancel]'))
                return close();
            if (e.target.closest('[data-nv-play]')) {
                playNotePreview(n.music && n.music.url, e.target.closest('.nv-song'));
                return;
            }
            if (e.target.closest('[data-nv-edit]')) {
                close();
                openNoteComposer();
                return;
            }
            if (e.target.closest('[data-nv-msg]')) {
                close();
                openConversationByPeer(group.user.id);
                return;
            }
        });
        // tapping a music note should start playing the song right away
        if (n.music && n.music.url)
            playNotePreview(n.music.url, overlay.querySelector('.nv-song'));
    }
    function openAddStatusMenu() {
        const myGroup = (state.statusFeed || []).find((g) => g.user && g.user.id === state.me.id);
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="mm-actions">
          <button class="mm-act" data-add="media">Photo / Video</button>
          <button class="mm-act" data-add="text">Text status</button>
          <button class="mm-act" data-add="note">${myGroup && myGroup.note ? 'Edit note' : 'Add a note'}</button>
          ${myGroup && myGroup.statuses && myGroup.statuses.length ? `<button class="mm-act" data-add="view">View my story</button>` : ''}
          <button class="mm-act" data-cancel="1">Cancel</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', (e) => {
            const a = e.target.closest('[data-add]');
            if (a) {
                close();
                if (a.dataset.add === 'media')
                    statusInput && statusInput.click();
                else if (a.dataset.add === 'text')
                    openTextStatusComposer();
                else if (a.dataset.add === 'note')
                    openNoteComposer();
                else if (a.dataset.add === 'view' && myGroup)
                    openStory(myGroup);
                return;
            }
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                close();
        });
    }
    // ---- note song preview (30s clips from the iTunes proxy) ----
    let _notePreview = null;
    function ensureNotePreview() {
        if (!_notePreview) {
            _notePreview = new Audio();
            const clr = () => document.querySelectorAll('.st-note-music.playing,.ms-row.playing').forEach((x) => x.classList.remove('playing'));
            _notePreview.addEventListener('ended', clr);
            _notePreview.addEventListener('pause', clr);
        }
        return _notePreview;
    }
    function playNotePreview(url, el) {
        if (!url)
            return;
        const a = ensureNotePreview();
        if (a._url === url && !a.paused) {
            a.pause();
            return;
        }
        document.querySelectorAll('.st-note-music.playing,.ms-row.playing').forEach((x) => x.classList.remove('playing'));
        a._url = url;
        a.src = url;
        a.play().then(() => { if (el)
            el.classList.add('playing'); }).catch(() => { });
    }
    function stopNotePreview() { if (_notePreview) {
        _notePreview.pause();
        _notePreview._url = null;
    } }
    // animated equalizer bars — shown on notes that have a song (Messenger-style)
    const EQ = '<span class="eq"><i></i><i></i><i></i><i></i></span>';
    function openMusicSearch(onPick) {
        const overlay = document.createElement('div');
        overlay.className = 'msg-menu music-search';
        overlay.innerHTML = `
      <div class="mm-sheet">
        <div class="settings-title">Add music</div>
        <div class="ms-search"><input id="ms-q" placeholder="Search songs or artists…" autocomplete="off"></div>
        <div class="ms-results" id="ms-results"><div class="ms-loading"><span></span><span></span><span></span></div></div>
        <div class="mm-actions"><button class="mm-act" data-cancel="1">Cancel</button></div>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        const close = () => { stopNotePreview(); overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        const results = overlay.querySelector('#ms-results');
        const input = overlay.querySelector('#ms-q');
        const renderList = (list, keepScroll) => {
            results._list = list;
            const rows = list.map((s, i) => `
        <div class="ms-row" data-ms="${i}">
          ${s.art ? `<img class="ms-art" src="${escapeHtml(s.art)}" alt="" loading="lazy">` : '<span class="ms-art">🎵</span>'}
          <span class="ms-meta"><span class="ms-title">${escapeHtml(s.title)}</span><span class="ms-artist">${escapeHtml(s.artist)}</span></span>
          <button class="ms-play" data-ms-play="${i}" aria-label="Preview">${IC.play}</button>
        </div>`).join('');
            results.innerHTML = list.length ? rows : '<div class="empty-note">No songs found.</div>';
        };
        let recs = null;
        const showRecs = () => {
            if (recs && recs.length)
                renderList(recs, true);
            else
                results.innerHTML = '<div class="ms-loading"><span></span><span></span><span></span></div>';
        };
        (async () => {
            try {
                const d = await api('/api/music/search');
                recs = d.results || [];
                if (!input.value.trim())
                    showRecs();
            }
            catch (e) {
                if (!input.value.trim())
                    results.innerHTML = '<div class="empty-note">Search for a song 🎵</div>';
            }
        })();
        let timer = null;
        input.addEventListener('input', () => {
            clearTimeout(timer);
            const q = input.value.trim();
            if (!q) {
                showRecs();
                return;
            }
            timer = setTimeout(async () => {
                results.innerHTML = `<div class="ms-loading"><span></span><span></span><span></span></div>`;
                try {
                    const d = await api('/api/music/search?q=' + encodeURIComponent(q));
                    renderList(d.results || [], false);
                }
                catch (e) {
                    results.innerHTML = `<div class="empty-note">Couldn't search right now.</div>`;
                }
            }, 350);
        });
        overlay.addEventListener('click', (e) => {
            if (e.target.closest('[data-cancel]') || e.target === overlay)
                return close();
            const play = e.target.closest('[data-ms-play]');
            if (play) {
                e.stopPropagation();
                const s = (results._list || [])[Number(play.dataset.msPlay)];
                if (s)
                    playNotePreview(s.url, play.closest('.ms-row'));
                return;
            }
            const row = e.target.closest('[data-ms]');
            if (row) {
                const s = (results._list || [])[Number(row.dataset.ms)];
                if (s) {
                    stopNotePreview();
                    onPick(s);
                    close();
                }
                return;
            }
        });
        setTimeout(() => input.focus(), 250);
    }
    function openNoteComposer() {
        const myGroup = (state.statusFeed || []).find((g) => g.user && g.user.id === state.me.id);
        const curNote = myGroup && myGroup.note ? myGroup.note : null;
        const curText = curNote ? (curNote.text || '') : '';
        let selectedMusic = curNote && curNote.music ? curNote.music : null;
        const overlay = document.createElement('div');
        overlay.className = 'modal note-modal';
        overlay.innerHTML = `
      <div class="modal-card note-card">
        <div class="note-head">Share a note</div>
        <div class="note-preview">
          <div class="note-bubble" id="note-bubble"></div>
          ${avatarHtml(state.me, { cls: 'note-av' })}
        </div>
        <div class="note-field"><input id="note-text" maxlength="60" placeholder="Type a note…" value="${escapeHtml(curText)}"></div>
        <div class="note-music-row" id="note-music-row"></div>
        <div class="modal-actions" id="note-actions"></div>
        <p class="note-foot">Shown by your avatar for 24 hours</p>
      </div>`;
        document.body.appendChild(overlay);
        const musicRow = overlay.querySelector('#note-music-row');
        const actions = overlay.querySelector('#note-actions');
        const bubble = overlay.querySelector('#note-bubble');
        const input = overlay.querySelector('#note-text');
        const updateBubble = () => {
            const v = (input.value || '').trim();
            if (selectedMusic) {
                bubble.innerHTML = EQ + escapeHtml(v || selectedMusic.title);
                bubble.classList.remove('empty');
            }
            else if (v) {
                bubble.textContent = v;
                bubble.classList.remove('empty');
            }
            else {
                bubble.textContent = "What's on your mind?";
                bubble.classList.add('empty');
            }
        };
        const renderMusic = () => {
            musicRow.innerHTML = selectedMusic
                ? `<div class="note-song playing">
             <div class="note-song-art-wrap">${selectedMusic.art ? `<img class="note-song-art" src="${escapeHtml(selectedMusic.art)}" alt="">` : '<span class="note-song-art">🎵</span>'}<span class="note-song-art-ring"></span></div>
             <div class="note-song-meta"><div class="note-song-title">${escapeHtml(selectedMusic.title)}</div><div class="note-song-artist">${escapeHtml(selectedMusic.artist)}</div></div>
             <button class="note-song-play" id="note-song-play" aria-label="Preview">${IC.play}</button>
             <button class="note-song-x" id="note-song-x" aria-label="Remove song">✕</button>
           </div>`
                : `<button class="btn-soft note-music-add" id="note-music-add">🎵 Add music</button>`;
            actions.innerHTML =
                `${(curText || selectedMusic) ? `<button class="btn-soft" id="note-clear">Clear</button>` : `<button class="btn-soft" data-cancel="1">Cancel</button>`}` +
                    `<button class="btn-primary" id="note-save">Share</button>`;
            updateBubble();
        };
        renderMusic();
        input.addEventListener('input', updateBubble);
        requestAnimationFrame(() => overlay.classList.add('show'));
        setTimeout(() => input.focus(), 120);
        const close = () => { stopNotePreview(); overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', async (e) => {
            if (e.target === overlay || e.target.closest('[data-cancel]'))
                return close();
            if (e.target.closest('#note-music-add')) {
                openMusicSearch((song) => { selectedMusic = song; renderMusic(); });
                return;
            }
            if (e.target.closest('#note-song-x')) {
                stopNotePreview();
                selectedMusic = null;
                renderMusic();
                return;
            }
            if (e.target.closest('#note-song-play')) {
                playNotePreview(selectedMusic && selectedMusic.url);
                return;
            }
            if (e.target.closest('#note-clear')) {
                try {
                    await api('/api/note', { method: 'DELETE' });
                    close();
                    await loadStatusFeed();
                    toast('✅', 'Cleared', 'Note removed');
                }
                catch (e2) {
                    toast('⚠️', 'Error', e2.message);
                }
                return;
            }
            if (e.target.closest('#note-save')) {
                const text = input.value.trim();
                if (!text && !selectedMusic) {
                    toast('⚠️', 'Empty note', 'Add a note or a song first.');
                    return;
                }
                try {
                    await api('/api/note', { method: 'POST', body: { text, music: selectedMusic } });
                    close();
                    await loadStatusFeed();
                    toast('✅', 'Shared', 'Note shared for 24h');
                }
                catch (e2) {
                    toast('⚠️', 'Error', e2.message);
                }
            }
        });
    }
    if (statusInput)
        statusInput.addEventListener('change', async () => {
            let file = statusInput.files && statusInput.files[0];
            statusInput.value = '';
            if (!file)
                return;
            if (file.size > 100 * 1024 * 1024) {
                toast('⚠️', 'Too large', 'Max 100 MB');
                return;
            }
            const isImg = file.type.startsWith('image/');
            if (isImg) {
                try {
                    file = await compressImage(file);
                }
                catch (e) { }
            }
            toast('📤', 'Posting', 'Uploading your status…');
            try {
                const up = await uploadBlob(file, '');
                await api('/api/status', { method: 'POST', body: { mediaUrl: up.url, mediaType: isImg ? 'image' : 'video' } });
                await loadStatusFeed();
                toast('✅', 'Posted', 'Status added for 24h');
            }
            catch (e) {
                toast('⚠️', 'Failed', e.message || 'Could not post');
            }
        });
    function openTextStatusComposer() {
        let bg = STORY_BGS[0];
        const overlay = document.createElement('div');
        overlay.className = 'status-compose';
        overlay.innerHTML = `
      <div class="sc-stage" id="sc-stage" style="background:${bg}">
        <textarea id="sc-text" maxlength="700" placeholder="Type a status…"></textarea>
      </div>
      <div class="sc-bar">
        <div class="sc-colors">${STORY_BGS.map((b, i) => `<button class="sc-color ${i === 0 ? 'on' : ''}" data-bg="${b}" style="background:${b}"></button>`).join('')}</div>
        <button class="sc-cancel" data-cancel="1">Cancel</button>
        <button class="sc-post" id="sc-post">Post</button>
      </div>`;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        setTimeout(() => overlay.querySelector('#sc-text').focus(), 100);
        const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
        overlay.addEventListener('click', async (e) => {
            const c = e.target.closest('[data-bg]');
            if (c) {
                bg = c.dataset.bg;
                overlay.querySelector('#sc-stage').style.background = bg;
                overlay.querySelectorAll('.sc-color').forEach((b) => b.classList.toggle('on', b === c));
                return;
            }
            if (e.target.closest('[data-cancel]'))
                return close();
            if (e.target.closest('#sc-post')) {
                const text = overlay.querySelector('#sc-text').value.trim();
                if (!text) {
                    toast('⚠️', 'Empty', 'Type something first');
                    return;
                }
                try {
                    await api('/api/status', { method: 'POST', body: { text, bgColor: bg } });
                    close();
                    await loadStatusFeed();
                    toast('✅', 'Posted', 'Status added for 24h');
                }
                catch (e2) {
                    toast('⚠️', 'Failed', e2.message);
                }
            }
        });
    }
    boot();
})();
