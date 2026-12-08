# Strength Studio — Owner iPhone Overview Testing Guide

> **IMPORTANT — PREVIEW ENVIRONMENT NOTICE**  
> This build (**Strength Studio — Owner Preview**) is a **private test preview** for reviewing the look, feel, wording, and user experience of the mobile app.  
> - It is **NOT** the live studio app and is **NOT** connected to real clients, real memberships, or real payments.  
> - **Do NOT enter real client names, real phone numbers, real emails, real passwords you reuse elsewhere, or real bank/card details.**  
> - All accounts, bookings, and balances shown in this preview are **sample test data** that may be reset at any time.  
> - **Current Status:** Preparation checklist only — wait for your engineering team to confirm that the preview build and test server are ready and send your TestFlight invite before starting.

---

## Before You Begin

### 1. Installation Instructions (via Apple TestFlight)
1. Install the free **TestFlight** app from the Apple App Store on your iPhone (if not already installed).
2. Open the **TestFlight invitation email** sent to your Apple ID email address by the Strength Studio team.
3. Tap **View in TestFlight**, then tap **Accept** and **Install** for **Strength Studio — Owner Preview**.
4. Once installed, open the app from your iPhone Home Screen (you will see a small orange TestFlight dot next to the app name).

### 2. Test Account Details (To Be Provided Separately by Engineering)
Do not store passwords in screenshots or public chats. Your team will share temporary test logins separately:

| Role | Test Email | Temporary Password | Purpose |
|---|---|---|---|
| Sample Client Account | `[PROVIDED SEPARATELY]` | `[PROVIDED SEPARATELY]` | Main client experience walkthrough |
| Sample Coach Account *(optional)* | `[PROVIDED SEPARATELY]` | `[PROVIDED SEPARATELY]` | Coach schedule & attendance preview |

### 3. Important Preview Limitations
- **Email delivery is disabled/sandboxed:** Requesting password recovery or triggering notifications will not send real emails to clients.
- **Admin approvals happen on the web dashboard:** When you request a booking, booking change, or refund in the app, it stays in **Pending Admin review** until an Admin approves it on the web dashboard.
- **No real money moves:** Financial screens display sample SAR figures only.
- **You are NOT expected to test** technical security, accounting math, database behavior, or infrastructure. Focus on **usability, clarity, Arabic/English wording, layout, and obvious bugs**.

### 4. How to Report Issues & Capture Screenshots Safely
- Use the companion **[Owner Feedback Template](OWNER-FEEDBACK-TEMPLATE.md)** to log each note or bug.
- When taking iPhone screenshots:
  - Avoid showing any personal notifications from other apps at the top of the screen (enable Do Not Disturb while testing if preferred).
  - Never include real passwords or real personal information.
- Share completed feedback and screenshots with the engineering team via your private project channel.

---

## Overview Testing Checklist

Mark each item **Pass**, **Issue**, or **Note** as you test.

### 1. App Installation and Launch
- [ ] App installs cleanly from TestFlight without errors.
- [ ] App icon and launch screen appear cleanly (note if placeholder icon/splash needs final artwork).
- [ ] App opens quickly without crashing or freezing on a blank screen.
- [ ] First impression: colors, fonts, spacing, and Strength Studio logo look clean and on-brand.
- [ ] Preview identity is clear so you cannot confuse this build with a live app.

### 2. Login
- [ ] Enter an **invalid email** (e.g. `test`) or empty password → clear, helpful error message appears immediately.
- [ ] Enter a **wrong password** → clear sign-in error message appears (no technical jargon or raw error codes).
- [ ] Sign in with the provided **Sample Client** account → reaches the Home screen smoothly.
- [ ] Open Profile/Menu and tap **Sign out** → returns cleanly to the Login screen.
- [ ] Sign in again → works reliably.
- [ ] *(Optional)* Tap **Request password recovery** → screen clearly explains what happens next (remember: no real email is sent in preview).

### 3. Dashboard (Home Tab)
- [ ] Account email and welcome information are clear and uncluttered.
- [ ] Visual hierarchy makes the most important items easy to spot immediately (unread messages, memberships, recent bookings).
- [ ] Quick actions (**Find a session**, **Profile and settings**, **Open inbox**) work smoothly and go to the expected screens.
- [ ] Bottom/side navigation labels and icons make sense and respond cleanly.

### 4. Membership
- [ ] Open the **Memberships** tab → sample package name, status (e.g., Active), valid dates, and package type (Session vs Time) are clear.
- [ ] For a Session package: **Remaining sessions**, **Used sessions**, **Usable now**, and **Initial allowance** are easy to understand.
- [ ] Tap **Membership and ledger history** → opens cleanly and shows past entries (or a clear empty message).
- [ ] Dates and numbers are easy to read.

### 5. Booking
- [ ] Open the **Bookings** tab → switch between **Available sessions**, **My bookings**, and **Change requests**.
- [ ] In **Available sessions**: session type, date/time (Riyadh `+03`), coach name, and available seats are clear.
- [ ] Tap **Request with a Membership** → membership selection dialog is clear, shows eligible vs ineligible memberships, and asks for confirmation before submitting.
- [ ] After confirming, clear confirmation feedback appears explaining that the request is pending Admin approval.
- [ ] In **My bookings**: upcoming and past bookings appear clearly with status badges.
- [ ] On an eligible active booking, tap **Request cancellation or rescheduling** → try viewing both **Cancel request** and **Reschedule request** options, enter a test reason, and verify confirmation feedback.

### 6. Session History
- [ ] Review past bookings in **My bookings** → session dates, coach names, booking statuses, and attendance statuses are clear and accurate.
- [ ] Open the **Finances** tab → switch across **Purchases and installments**, **Payments**, **Credit**, **Refunds**, and **Transaction history** and confirm cards and detail pages are readable.

### 7. Notifications
- [ ] Open the **Notifications** tab → unread count and inbox messages are visible.
- [ ] Filter between **All messages** and **Unread**.
- [ ] Tap **Mark read** / **Mark unread** on a message → status and unread count update cleanly.
- [ ] Message titles and descriptions are clear, polite, and relevant (no raw technical codes).
- [ ] Tap **Open related records** on a notification → navigates to the matching tab.

### 8. Profile
- [ ] Open **Profile and settings** → displays your account information cleanly.
- [ ] Check whether any expected profile details or editing controls are missing (note as a UX/feature suggestion if needed).
- [ ] Switch app language from Profile or the top bar.
- [ ] Tap **Sign out** → logs out cleanly back to the Login screen.

### 9. Arabic (RTL Layout)
- [ ] Switch the app to **العربية** (Arabic).
- [ ] Entire layout flips naturally to **Right-to-Left (RTL)** (headers, buttons, arrows/chevrons, navigation, dialogs, and text alignment).
- [ ] Arabic text is natural, polite, and clear across Login, Home, Memberships, Bookings, Notifications, Finances, and Profile.
- [ ] Check for any **untranslated English words**, awkward phrasing, clipped buttons, overlapping text, or horizontal overflow.
- [ ] Dates, SAR amounts, and numbers display cleanly without jumbled directionality.

### 10. English (LTR Layout)
- [ ] Switch back to **English**.
- [ ] Layout returns cleanly to **Left-to-Right (LTR)** across all screens and dialogs.
- [ ] All wording is clear, concise, and consistent with Strength Studio's tone.

### 11. General Usability & Polish
- [ ] Swipe up to the iPhone **App Switcher** → confirm the app screen blurs/hides sensitive content while in the background, and returns cleanly when reopened.
- [ ] Check **loading states** (spinners/messages feel smooth, no stuck screens).
- [ ] Check **empty states** (tabs with no data show helpful messages rather than blank pages).
- [ ] Note any **slow screens**, **confusing wording**, **missing actions**, **unexpected behavior**, or **visual inconsistencies**.
- [ ] *(Optional — Coach Account)* Sign in with the Sample Coach account, verify Assigned Sessions (Today / Upcoming / History), Clients, Notifications, and Arabic RTL layout.
