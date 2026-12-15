# EventApp Backend (Admin · Vendor · Customer APIs)

A unified Node.js/Express backend for **EventApp**, a multi-vendor event-services marketplace (weddings and events: venues, catering, photography, decoration and more). One server exposes four API surfaces: vendor onboarding, customer-facing APIs, a vendor portal, and an admin dashboard. All of them share a single Firebase project (Firestore, Auth, Storage, Cloud Messaging).

![Node.js](https://img.shields.io/badge/Node.js-Express_4-339933?logo=node.js&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Admin_SDK-FFCA28?logo=firebase&logoColor=black)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4.x-010101?logo=socket.io)
![Razorpay](https://img.shields.io/badge/Payments-Razorpay-0C2451)

---

## Table of contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Features](#features)
4. [Tech stack](#tech-stack)
5. [Project structure](#project-structure)
6. [Getting started](#getting-started)
7. [Environment variables](#environment-variables)
8. [API reference](#api-reference)
9. [Authentication](#authentication)
10. [Testing the APIs](#testing-the-apis)
11. [Security notes and roadmap](#security-notes-and-roadmap)

---

## Overview

EventApp connects **customers** planning an event with **vendors** who provide the services. The platform has three kinds of users:

| Actor | What they do | Mounted at |
|-------|--------------|------------|
| **Vendor (registration/auth)** | Sign up and log in with phone OTP, manage the vendor record | `/api/reg` |
| **Customer (user app)** | Browse vendors, check availability, book and pay, review, download invoices | `/api/user` |
| **Vendor portal** | Manage profile, bank details, service listings, offers, packages, bookings and payouts | `/api/portal` |
| **Admin** | Approve or reject vendors, monitor bookings and customers, run offers, platform settings and dashboard stats | `/api/admin` |

The four services began as separate Express apps (`vendor-reg`, `user-apis`, `vendor-portal`, `admin`). They are now **mounted on one root `server.js`**, so a single process and a single Firebase initialisation serve every client. Each module keeps its own `routes / controllers / middlewares`, which means it can still be split out again if needed.

## Architecture

```
                 ┌────────────────────────────────────────────┐
 Customer app ──▶│                                            │
 Vendor app   ──▶│   server.js  (Express + Socket.IO, :8000)  │──▶ Firebase Auth
 Admin panel  ──▶│                                            │──▶ Firestore
                 │  /api/reg    /api/user   /api/portal       │──▶ Cloud Storage
                 │  /api/admin  /health                       │──▶ FCM push
                 └────────────────────────────────────────────┘──▶ Razorpay
```

## Features

### Customer APIs (`/api/user`)
- Phone-OTP **signup and login** in two steps (`initiate` then `verify`), with profile image upload
- Profile, permissions, FCM token registration and account deletion
- **Vendor discovery** by service type, with details, booking options, menu, availability checks and reviews
- **Booking flow**: `initiate`, then `confirm-payment` (Razorpay), plus cancel, history and payment history
- **Group bookings**: one checkout can book several vendors, fetched together via `/group/:groupId`
- **Tasting orders** for catering menus, with their own payment confirmation
- **PDF invoices**: download or fetch a URL (generated with `html-pdf-node`)

### Vendor portal (`/api/portal`)
- Profile management, profile image upload and **bank details** (including a predefined bank list)
- **Service-specific listing routes** for 12 categories:
  `venues`, `catering`, `florist`, `decoration`, `photography`, `makeup`, `car-rental`,
  `religious-officiant`, `delivery-partner`, `music-entertainment`, `bawarchi`, `invitation-cards`
- Offers, packages, upcoming and all bookings, **pay-tracking** and advertising/promotion purchase (`advertise` and `advertise/confirm`)

### Vendor registration (`/api/reg`)
- OTP signup and login with resend, vendor CRUD, Firebase ID-token verification (`/auth/verify-token`, `/auth/me`)
- Helper scripts to generate tokens and run smoke tests

### Admin APIs (`/api/admin`)
- Admin login and `me`
- **Vendor moderation**: list, pending queue, approve, reject, toggle hold, edit, delete
- **Dashboard**: headline stats, booking trend, upcoming bookings
- **Bookings**: flattened list, filters, grouped view, upcoming
- **Customers**: profile, full profile and booking history
- **Offers** (create, list active, delete) and **platform settings**

### Real-time and notifications
- `utils/socket.js` runs a Socket.IO server on the same HTTP server
- Firebase Cloud Messaging helpers send targeted and broadcast push notifications (`sendNotification`, `broadcastNotification`)

## Tech stack

| Layer | Technology |
|-------|-----------|
| Runtime / framework | Node.js, Express 4 |
| Database / auth / files | Firebase Admin SDK (Firestore, Auth, Storage) |
| Payments | Razorpay |
| Real-time | Socket.IO 4 |
| Push notifications | Firebase Cloud Messaging |
| Uploads | Multer |
| Invoices | html-pdf-node |
| Tooling | nodemon, concurrently, dotenv, Postman collections |

## Project structure

```
EventApp-Admin/
├── server.js                  # Root orchestrator: mounts every service, starts HTTP + Socket.IO
├── config/firebase.js         # Single Firebase Admin initialisation (db, auth, storage, messaging)
├── middleware/auth.js         # Shared token middleware
├── utils/
│   ├── socket.js              # Socket.IO bootstrap
│   └── testNotifications.js   # FCM test helper
├── admin/                     # Admin dashboard API
│   ├── controllers/           # booking, customer, dashboard, offer, settings, vendor
│   ├── middlewares/adminAuth.js
│   ├── routes/
│   └── EventApp_Admin_APIs.postman_collection.json
├── user-apis/                 # Customer API (users, vendors, bookings, tasting)
├── vendor-portal/             # Vendor portal API
│   └── routes/ServiceRoutes/  # One router per service category
├── vendor-reg/                # Vendor OTP auth + registration (+ scripts/, TESTING.md)
├── EventApp_User_APIs.postman_collection.json
└── EventApp_Vendor_APIs.postman_collection.json
```

## Getting started

### Prerequisites
- Node.js 18+
- A Firebase project with Firestore, Authentication and Storage enabled
- A Razorpay account (test keys are fine) for payment flows

### Install and run

```bash
git clone https://github.com/Aadarsh-2912/EventApp-Admin.git
cd EventApp-Admin
npm install
cp .env.example .env      # then fill in the values below (create the file if absent)

npm run dev               # nodemon, auto-restart
# or
npm start                 # production
```

The unified server listens on **`http://localhost:8000`** by default. Check it:

```bash
curl http://localhost:8000/health
```

Each sub-service can also run standalone (`cd user-apis && npm start`, defaults 5001, vendor-portal 5002, vendor-reg 5000). The unified root server is the intended entry point.

## Environment variables

| Variable | Purpose |
|----------|---------|
| `PORT` | Server port (default `8000`) |
| `NODE_ENV` | `development` or `production` |
| `FIREBASE_PROJECT_ID` | Firebase project id |
| `FIREBASE_CLIENT_EMAIL` | Service-account email |
| `FIREBASE_PRIVATE_KEY` | Service-account private key, with newlines escaped as `\n` |
| `FIREBASE_STORAGE_BUCKET` | Storage bucket (defaults to `<project>.appspot.com`) |
| `FIREBASE_DATABASE_URL` | Optional Realtime DB / emulator URL |
| `FIREBASE_WEB_API_KEY` | Used to exchange custom tokens for ID tokens |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay credentials |
| `JWT_SECRET` | Signing secret for admin tokens (**required in production**) |
| `ADMIN_USER_ID` / `ADMIN_PASSWORD` | Admin dashboard login (**required in production**) |
| `TEST_BEARER_TOKEN`, `TEST_API_BASE_URL`, `TEST_REQUEST_TIMEOUT`, `TEST_SKIP_FILE_UPLOADS` | Used by the test scripts only |

## API reference

Base URL: `http://localhost:8000`. Everything except the public auth endpoints expects `Authorization: Bearer <token>`.

### `/api/reg`: vendor registration and auth
| Method | Path | Description |
|--------|------|-------------|
| POST | `/vendors/signup/initiate` · `/signup/verify` · `/signup/resend-otp` | OTP signup |
| POST | `/vendors/login/initiate` · `/login/verify` · `/login/resend-otp` | OTP login |
| GET / PUT / DELETE | `/vendors`, `/vendors/:id` | Vendor CRUD (token required) |
| POST | `/auth/verify-token` | Verify a Firebase ID token |
| GET | `/auth/me` | Current user from the bearer token |

### `/api/user`: customer app
| Method | Path | Description |
|--------|------|-------------|
| POST | `/signup/initiate`, `/signup/verify`, `/login/initiate`, `/login` | OTP signup and login |
| GET / DELETE | `/profile` | Profile / delete account |
| PATCH | `/fcm-token`, `/permissions` | Push token, permissions |
| GET / DELETE | `/reviews`, `/reviews/:reviewId` | Own reviews |
| GET | `/vendors/available` | Vendors by service |
| GET | `/vendors/:vendorId`, `/booking-options`, `/menu`, `/availability`, `/reviews` | Vendor detail endpoints |
| POST | `/vendors/:vendorId/reviews` | Add a review |
| POST | `/bookings/initiate`, `/bookings/confirm-payment`, `/bookings`, `/bookings/cancel` | Booking and payment |
| GET | `/bookings/history`, `/payments/history`, `/group/:groupId` | History and groups |
| GET | `/bookings/:bookingId/invoice`, `/invoice/url` | PDF invoice |
| GET / POST | `/tasting`, `/tasting/initiate`, `/tasting/confirm-payment` | Tasting orders |

### `/api/portal`: vendor portal
| Method | Path | Description |
|--------|------|-------------|
| GET / PUT / DELETE | `/vendor/profile` | Profile |
| PATCH | `/vendor/profile/image`, `/vendor/profile/bank` | Image upload, bank details |
| GET | `/vendor/profile/bank/predefined` | Predefined banks |
| POST | `/vendor/advertise`, `/vendor/advertise/confirm` | Paid promotion |
| GET / POST | `/vendor/packages`, `/vendor/paytrack` | Packages, payouts |
| GET | `/bookings`, `/bookings/upcoming` | Vendor bookings |
| GET / POST | `/offers`, `/offers/all` | Offers |
| CRUD | `/venues`, `/catering`, `/florist`, `/decoration`, `/photography`, `/makeup`, `/car-rental`, `/religious-officiant`, `/delivery-partner`, `/music-entertainment`, `/bawarchi`, `/invitation-cards` | Service listings |

### `/api/admin`
| Method | Path | Description |
|--------|------|-------------|
| POST | `/auth/login` · GET `/auth/me` | Admin auth |
| GET | `/vendors`, `/vendors/pending`, `/vendors/:id` | List and detail |
| PATCH | `/vendors/:id/approve`, `/reject`, `/toggle-hold` | Moderation |
| PUT / DELETE | `/vendors/:id` | Edit, delete |
| GET | `/dashboard/stats`, `/booking-trend`, `/upcoming-bookings` | Dashboard |
| GET | `/bookings`, `/bookings/all`, `/filters`, `/group/:groupId`, `/upcoming` | Bookings |
| GET | `/customers/:userId`, `/full`, `/bookings` | Customers |
| POST / GET / DELETE | `/offers`, `/offers/active`, `/offers/:offerId` | Offers |
| GET / PUT | `/settings` | Platform settings |

## Authentication

- **Customers and vendors**: phone OTP. The client authenticates with Firebase, then sends the **Firebase ID token** as `Authorization: Bearer <idToken>`. Middleware verifies it with the Admin SDK.
- **Admins**: `POST /api/admin/auth/login` with `userId` and `password`. On success the server issues an HMAC-signed token (8-hour TTL, `role: admin`) that `adminAuthMiddleware` checks on every `/api/admin/*` route except `/auth/*`.
- **OTP delivery**: `vendor-reg/utils/smsService.js` is a **development stub** that logs the OTP to the console. Plug in an SMS provider (Twilio, MSG91, etc.) before production.

## Testing the APIs

- Import the Postman collections: `EventApp_User_APIs`, `EventApp_Vendor_APIs`, `admin/EventApp_Admin_APIs`.
- `vendor-reg/` includes helper scripts:

```bash
cd vendor-reg
npm run smoke                     # smoke-tests.js
node scripts/generate-token.js    # mint a custom token
node scripts/get-id-token.js      # exchange it for an ID token
node scripts/test-all-apis.js     # exercise every endpoint (uses TEST_* env vars)
```

See `vendor-reg/TESTING.md` for details.

## Security notes and roadmap

- [ ] **Rotate and remove the committed Firebase service-account JSON** from the repository (and git history). Credentials belong in environment variables or a secret manager only.
- [ ] Replace the SMS stub with a real provider and add OTP rate limiting and expiry.
- [ ] Restrict CORS to known origins (currently open) and add `helmet` plus request rate limiting.
- [ ] Remove the `/debug/last-bookings` endpoint, or protect it, before going live.
- [ ] **Set `ADMIN_USER_ID`, `ADMIN_PASSWORD` and `JWT_SECRET` explicitly.** If unset, the code falls back to `admin` / `admin123` / `change-me-in-production`. Longer term, move admins to hashed storage with roles.
- [ ] Add automated tests (the test script is currently a placeholder) and CI.

## License

ISC
