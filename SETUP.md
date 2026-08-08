# ZorooTech — Firebase setup

What's new: a login/signup modal that opens when someone clicks any "Book a
service" button, bookings now save to Firestore instead of opening an email,
and a separate `admin.html` dashboard shows live bookings plus growth stats
(daily / weekly / monthly / yearly).

Follow these steps in your existing Firebase project.

## 1. Fill in your config

Open `firebase-config.js` and replace the placeholder values with your
project's web config: **Firebase Console → Project settings → General →
Your apps → Web app → SDK setup and configuration.** If you don't have a
web app registered yet, click "Add app" → Web (`</>`) first.

## 2. Turn on Email/Password and Google auth

**Firebase Console → Build → Authentication → Sign-in method** → enable
**Email/Password**, then also enable **Google** (pick a support email when
prompted). The login card offers both, plus a guest option that skips
auth entirely.

## 3. Create a Firestore database

**Firebase Console → Build → Firestore Database → Create database**
(production mode is fine — rules below lock it down).

## 4. Add the security rules

**Firestore Database → Rules**, replace the contents with:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Admin allowlist: doc ID = the admin's Firebase Auth UID.
    // Only that user can read their own entry; nobody can write
    // this from the client — you add admins by hand in the console.
    match /admins/{uid} {
      allow read: if request.auth != null && request.auth.uid == uid;
      allow write: if false;
    }

    // Client profile, used to prefill the booking form.
    match /users/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }

    // Bookings: anyone (including guests) can submit one.
    // Only admins can read the list, or edit/delete a booking.
    match /bookings/{bookingId} {
      allow create: if request.resource.data.name is string
                    && request.resource.data.email is string
                    && request.resource.data.name.size() > 0
                    && request.resource.data.email.size() > 0
                    && (request.resource.data.uid == null
                        || (request.auth != null && request.resource.data.uid == request.auth.uid));
      allow read: if request.auth != null
                    && (resource.data.uid == request.auth.uid
                        || exists(/databases/$(database)/documents/admins/$(request.auth.uid)));
      allow update, delete: if request.auth != null
                    && exists(/databases/$(database)/documents/admins/$(request.auth.uid));
    }
  }
}
```

Click **Publish**.

> This lets anyone submit a booking (so guests don't need an account), lets
> signed-in clients read *only their own* bookings (for the "Your bookings"
> panel), and lets only admins read the full list or change a status. For
> extra spam protection later, add Firebase App Check or a reCAPTCHA on the
> booking form.

The "Your bookings" panel queries by `uid` and orders by `createdAt`, which
Firestore needs a composite index for. The first time a signed-in client
loads the page, check the browser console — Firestore will log a direct
link that creates the index for you in one click (or create it manually:
**Firestore Database → Indexes → Composite → Add index**, collection
`bookings`, fields `uid` Ascending + `createdAt` Descending).

## 5. Make your first admin

1. Open `index.html` locally and click any "Book a service" button, then
   **Create account** and sign up with your own admin email — or add
   yourself directly in **Authentication → Users → Add user**.
2. Copy that user's **User UID** from the Authentication → Users list.
3. In **Firestore Database → Data**, create a collection named `admins`,
   then add a document whose **Document ID** is that UID (the document's
   fields don't matter — it can be empty, or add `{ addedAt: <timestamp> }`
   for your own record-keeping).
4. Open `admin.html` and sign in with that same email/password. You should
   land on the dashboard. Repeat step 3 for any teammate who needs access.

## 6. Serve the files over http(s), not file://

Firebase's SDK (and ES module imports) need a real origin. Any static host
works — Firebase Hosting, Netlify, Vercel, GitHub Pages, or just
`npx serve` locally. Also add that origin under **Authentication →
Settings → Authorized domains** if it isn't there already.

## What each file does

| File | Role |
|---|---|
| `firebase-config.js` | Your project's public web config |
| `firebase-init.js` | Initializes Firebase once, shared by the site and the dashboard |
| `script.js` | Site logic: auth modal, chip selection, booking → Firestore, testimonials |
| `admin.js` | Dashboard logic: admin login gate, live bookings table, growth stats/chart |
| `admin.html` / `admin.css` | The dashboard page and its styles |

## Data model

- **`bookings/{id}`** — `name`, `email`, `company`, `service`, `serviceLabel`,
  `startDate`, `details`, `status` (`pending` / `confirmed` / `completed` /
  `cancelled`), `uid` (or `null` for guests), `ref`, `createdAt`.
- **`users/{uid}`** — `name`, `email`, `createdAt`. Used only to prefill the
  booking form for signed-in clients.
- **`admins/{uid}`** — presence of the doc = admin access. No fields required.
