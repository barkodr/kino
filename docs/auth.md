# How you get into Kino

This page maps every way in, what was wrong with it, and the simpler design that replaced it.
Code references are to `app/app.py` unless said otherwise.

## The gates, in order

1. **nginx** (`deploy/nginx/kino.conf`). `satisfy any`: a request passes when its address is in
   `kino-allow.conf` (the allow list) **or** the `auth_request` to `/api/gate` says 204.
   A blocked page request is sent to `/gate`, a blocked API request gets 403.
   Only a few paths are open to anyone: `/gate`, `/api/gate/status`, `/api/gate/request`,
   `/install`, `/app`, Wrapped share links, the email account pages (`/join`, `/reset`, `/approve`)
   and their API calls, and the static files the gate needs. Each has a tight `limit_req`.
2. **The app's own check** (`guard` middleware). Every `/api/` call except the open ones above must pass
   `access_ok`: allowed address, or an approved device cookie, or a signed in email account.
   So if the nginx list ever goes missing, the app still says no.
3. **Profile**. Most API calls need a `kino_profile` cookie (`current_profile`), otherwise 409 and the
   web app shows "Who's Watching?".
4. **Admin**. Admin calls need a `kino_admin` session (`require_admin`), otherwise 401.

Every POST, PUT and DELETE also needs the header `X-Kino: 1`. Other sites can't add it, so this is the
CSRF guard. Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` when `COOKIE_SECURE=1` (production).

## The flows as they were (before this change)

The Android app (phone and TV) is a WebView of the website. It adds `KinoAndroid/x.y` and, on a TV,
`KinoTV` to the user agent. It has no sign in of its own, so every flow below is the same on web and on
the app. Verified in `android/app/src/main/java/page/reece/kino/MainActivity.java` (cookies are
accepted and flushed, no login code).

### New device on an allowed network (home wifi)

1. Browser opens `/`. nginx lets it in by address. The app sets a random `kino_device` cookie (10 years).
2. "Who's Watching?" lists the profiles. Tap one (enter its 4 digit code if it is locked).
3. The `kino_profile` cookie is signed with `KINO_SECRET` and tied to this device cookie and browser type.

### New device anywhere else (phone on mobile data, TV at a relative's house)

1. Browser or app opens `/`. nginx asks `/api/gate`, gets 403, sends the browser to `/gate`.
2. `/gate` sets the `kino_device` cookie and showed (before): a **Sign In / Create Account** form for email
   accounts first, and the device code hidden in a closed "Ask for access with a device code instead"
   section at the bottom.
3. To use the device code you opened that section, typed a device name (required), pressed Ask for Access.
   The row went into `devices` as `pending`.
4. The admin opened Settings, Access, Allowed Devices and pressed Allow, or typed the code.
5. The gate page polls every 8 seconds and opens Kino once it is allowed. Then "Who's Watching?".

### Android TV first launch

Same as the line above, with the TV layout of the gate. Before this change the remote landed on
**Sign In** first. Reaching the device code took 7 presses of Down and then typing a name with the
on screen keyboard.

### Returning device

`kino_device` and `kino_profile` cookies are sent, `device_allowed` finds the row, `last_seen` is
updated at most every 5 minutes. It works from any network.

### Revoked device

The admin presses Remove. The row is deleted. The next request gets 403 from nginx and the app, the
page goes to `/gate` and the device can ask again (it gets the same code, the code comes from the cookie).

### Turned down device

The admin presses Deny on a waiting device. The row stays with status `denied`.

### Admin sign in and out

1. Only reachable once you are past the gate (allowed address or approved device).
2. Side menu or Settings, Admin Sign In. Username and password, `autocomplete="username"` and
   `current-password`, sent as JSON in a POST body, never in the address.
3. `admin_login`: 5 wrong tries per address or 30 in total in 15 minutes give 429. nginx allows
   10 a minute. fail2ban bans an address for 12 hours after 8 failures in 15 minutes
   (`deploy/fail2ban`). Unknown usernames are checked against a dummy hash so timing gives nothing away.
4. The session row stores only a SHA-256 of the token. The session is tied to this device cookie and
   browser type, and to the profile that was open. It ends after `ADMIN_IDLE_HOURS` (12) without a change,
   and after `ADMIN_MAX_HOURS` (168) whatever happens.
5. Sign out deletes the row. Settings, Admin Sign-ins lists sessions and ends one or all.

### Admin password change or reset

Only on the server: `sudo -u kino /opt/kino/venv/bin/python /opt/kino/app.py passwd NAME`. It signs that
admin out everywhere. There is no web reset, on purpose.

### Email accounts (added in PR #191)

Sign in with email and password, invites by email, self sign up with a 6 digit email code and approval by
email, password reset by email. A signed in account passes `access_ok` on any network for 180 days.

### Profiles and profile codes

Optional 4 digit code per profile (scrypt hash). 6 wrong codes per address and profile, or 20 per profile
in total, in 5 minutes give 429. Changing the code signs every other device out of that profile.

### Behind nginx, changing and shared addresses

* `client_ip` reads `X-Real-IP`. nginx always sets it from `$remote_addr` and the app only listens on
  127.0.0.1, so a client can't fake it from outside. The `/_kino_gate` subrequest sets it again on purpose.
* When the home address changes, devices that only got in by address land on `/gate`. Approved devices
  keep working. The admin adds the new address in Settings, Allowed Networks, from an approved device,
  or edits `/var/lib/kino/allowlist.json` over SSH.
* An allow list entry lets in everyone behind that address. Never add a shared address (mobile carrier
  NAT, a cafe, a hotel). Use device approval for those.

## What was broken or confusing (found by running it)

Each of these was reproduced with `tests/test_auth.py` or the screenshots before the fix.

1. **The TV and phone gate led with email sign in.** The device code, the only flow that works without
   email set up, was hidden in a closed section at the very bottom, 7 remote presses away.
2. **Ask for Access needed a typed name.** Hard with a TV remote. The server already accepted no name.
3. **Create Account was a dead end without email.** With no `SMTP_*` set, the sign up said
   "We sent a 6 digit code" but no code was sent anywhere, not even to the log.
4. **A turned down device was stuck for good.** Settings only listed waiting and allowed devices, so a
   device the admin denied by mistake could not be found or undone from the web. The device could not
   ask again either. Fixing it needed the code or SSH.
5. **Anyone could fill the waiting list.** 30 waiting devices blocked every new request for 7 days, and
   one address could make all 30.
6. **Admin password hashes were on the light side.** scrypt N=2^14 (16 MiB). OWASP suggests at least
   N=2^17 with r=8, p=1.
7. **Nothing stopped a known default admin password** (for example the test one) from being used in
   production, and nothing warned about it.
8. **No way to approve a device without the web.** If the admin's only devices were locked out
   (new home address, phone reset), the only fix was editing the database or the allow list by hand.

## The new design

Chosen: keep the two family ways in that already exist (allowed network, approved device), make the
device code the first thing a new device sees, and make approving it one tap for the admin. No new
infrastructure, no new cookies, no schema change.

### New device (web, phone app, TV app)

```
Device                       Kino                               Admin (any signed in device)
  | open kino.reece.page      |                                   |
  |-------------------------->| not allowed, go to /gate          |
  |<--------------------------| page + kino_device cookie         |
  | shows code K7F-29Q,       |                                   |
  | name filled in, focus on  |                                   |
  | [Ask for Access]          |                                   |
  | press OK                  |                                   |
  |-------------------------->| devices row: pending              |
  | "Waiting for the admin"   |                                   |
  |                           |<----------------------------------| Settings, Access, Allowed Devices:
  |                           |   status allowed                  | [Allow] (or type the code)
  | polls, opens Kino         |                                   |
  | "Who's Watching?"         |                                   |
```

* One screen: the code, a name already filled in from the device type ("Android TV", "iPhone"...),
  and one **Ask for Access** button that has focus. On a TV that is one press of OK.
* Signing in with an email account is still there, one button below ("Sign In with Email").
  **Create Account** only shows when email is set up, and the server refuses sign up without it
  with a message that says to use the device code.
* A turned down device sees that it was turned down and the code to quote if it was a mistake.

### Admin

* One place: Settings, Access has Profiles, People, Allowed Networks, Allowed Devices and Admin
  Sign-ins. Allowed Devices now also lists **Turned Down** devices with Allow and Remove.
* One login: username and password, as before.
* New hashes use scrypt N=2^17, r=8, p=1. Old hashes still work and are upgraded the next time
  the admin signs in. Hashing is limited to 2 at once so password guessing can't use up memory.
* In production (`COOKIE_SECURE=1`) a known default password (like the test one) is refused at sign in,
  and Kino logs a warning at start if an admin still has one. `app.py adduser` and `passwd` refuse
  weak passwords.

### Limits

* Waiting devices: at most 3 per address and 30 in total. Waiting requests still expire after 7 days.
* Everything else is unchanged: admin sign in limits, nginx limits, fail2ban, profile code limits.

### Removed, and why

* The closed "Ask for access with a device code instead" section on the gate. The device code is now the
  main path, so the section is gone. The email form stays as a second option.
* Nothing on the server was removed. Email accounts stay because existing accounts and their 180 day
  sessions may be in use, and nothing in the repo shows they are not. Old device and profile cookies
  keep working because their format did not change.

## Recovery (on the VPS)

The admin can never be locked out for good. All of these run on the server:

```
# Reset or set the admin password, signs that admin out everywhere
sudo -u kino /opt/kino/venv/bin/python /opt/kino/app.py passwd NAME
# List devices and their codes
sudo -u kino /opt/kino/venv/bin/python /opt/kino/app.py devices
# Allow a device by the code on its screen (it must have pressed Ask for Access)
sudo -u kino /opt/kino/venv/bin/python /opt/kino/app.py allow-device K7F-29Q
# Take a device's access away
sudo -u kino /opt/kino/venv/bin/python /opt/kino/app.py remove-device K7F-29Q
```

Add `--password-stdin` to `passwd` or `adduser` to read the password from a pipe instead of the prompt.
Never put a password on the command line, it ends up in the shell history.

The allow list can also be edited by hand in `/var/lib/kino/allowlist.json`. The nginx list follows
within a few seconds (`kino-allowlist.path`).

## Migration

No database or cookie change. Existing `kino_device`, `kino_profile`, `kino_admin` and `kino_acct`
cookies keep working. The admin's hash is upgraded on the next sign in. `tests/test_auth.py` has a
test that starts the new code on a database and cookies made the old way and checks all of them.
