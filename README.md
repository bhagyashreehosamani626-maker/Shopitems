# FreshKeep

FreshKeep uses the Express API and MongoDB as the shared source of truth for accounts, household data, notification preferences, and notification history. Members sign in with their own email and password; household data is scoped to the authenticated member's household.

## Run locally

Requirements: Node.js 20.19+ or 22.12+, npm, and MongoDB (local or hosted).

1. Install packages: `npm install`
2. Create a `.env` file in the project root (keep it out of source control):

   ```dotenv
   MONGODB_URI=mongodb://127.0.0.1:27017
   MONGODB_DB_NAME=freshkeep
   JWT_SECRET=replace-with-a-random-secret-at-least-32-characters-long
   APP_URL=http://localhost:3000
   ```

3. Start the API and Vite frontend together: `npm run dev`
4. Open `http://localhost:3000`.

The development server uses port 3000 by default; set `PORT` to change it. Without MongoDB configured, development can use the local file store. Set `FRESHKEEP_DATA_DIR` to isolate that local store during development or tests. Production must use MongoDB and a stable `JWT_SECRET`; it will not silently fall back to local files.

## Configure backend email

Configure a server-side email provider. EmailJS and Resend use HTTPS APIs, so they avoid outbound SMTP ports. Do not put API keys, sender passwords, OAuth client secrets, or refresh tokens in frontend variables.

### EmailJS (recommended)

```dotenv
EMAILJS_SERVICE_ID=your_emailjs_service_id
EMAILJS_TEMPLATE_ID=your_emailjs_template_id
EMAILJS_PUBLIC_KEY=your_emailjs_public_key
EMAILJS_PRIVATE_KEY=your_emailjs_private_key
```

In the EmailJS template, use `{{to_email}}` as the recipient and include `{{item_name}}`, `{{expiry_date}}`, `{{subject}}`, and `{{message}}` in the email content. FreshKeep supplies the recipient-specific grocery names, expiry dates, alert details, and test message through these template parameters.

Add all four EmailJS values to the backend's Render environment. EmailJS is selected when all four settings are present; Resend remains available as a fallback, followed by Gmail and generic SMTP.

### Resend (fallback for Render)

```dotenv
RESEND_API_KEY=re_your_resend_api_key
RESEND_FROM_EMAIL=alerts@your-verified-domain.com
```

Create a Resend account and API key, add a domain you own in the Resend Domains page, and publish the DNS records Resend provides until it shows the domain as verified. `RESEND_FROM_EMAIL` must be an email address at that verified domain. FreshKeep uses Resend when EmailJS is not fully configured and both Resend settings are present; Gmail and generic SMTP remain available when neither HTTPS provider is configured.

Keep all provider credentials only in Render's server-side environment. Values in your local `.env` file are not copied to Render. For legacy alternatives, Gmail App Password uses `GMAIL_SENDER_EMAIL` and `GMAIL_APP_PASSWORD`; Gmail OAuth uses `GMAIL_SENDER_EMAIL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GMAIL_REFRESH_TOKEN`; generic SMTP uses `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` (with optional `SMTP_PORT` and `SMTP_SECURE`).

Each member's notification address, enabled setting, expiry preferences, and email history are stored server-side. The sender configuration is shared by the backend; members do not connect personal Gmail accounts.

### Twilio SMS (optional)

FreshKeep sends SMS from the backend using Twilio's HTTPS API. Add `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_PHONE_NUMBER` to Render's server-side environment. Use an active Twilio SMS-capable number in E.164 format for `TWILIO_PHONE_NUMBER` (for example, `+14155550123`). Never add the auth token to frontend variables or commit it to GitHub.

Each member must separately enter their own mobile number in E.164 format and enable SMS alerts under **Notifications**. Mobile numbers are returned only to their account; other household members see only SMS opt-in status. SMS has independent opt-in and deduplication from email. A successful Twilio API response is recorded as **Accepted by Twilio**; this does not confirm handset delivery. Failed sends are recorded with sanitized errors and can be retried.

## Recover a member password

Forgot Password requires the member's registered email, one previously enrolled recovery code, and a matching new password. While signed in, open **Profile → Account Recovery Codes**, re-enter the current password, and generate 10 codes. Save them privately; they are shown only once, stored as SHA-256 hashes, and each can be used once. Replacing the set invalidates the previous codes. Passwords continue to use the existing salted `scrypt` hash. No reset links or passwords are sent by email.

The new password must be at least 12 characters and include at least three character types (lowercase, uppercase, number, or symbol). Successful recovery displays “Password reset successfully. Please log in with your new password.” and returns the member to sign-in.

## Deploy on Render with MongoDB Atlas

The included `render.yaml` configures one always-on Render Starter web service. It builds the Vite frontend, starts the Express backend, serves the built frontend from `dist`, and uses `/api/health` as its health check. Render provides the public HTTPS service URL; no separate frontend service is needed.

1. In MongoDB Atlas, make sure the cluster is active. Create a database user with read/write access to the `freshtrack` database, then copy the Node.js driver connection string. Replace its username/password placeholders; URL-encode any reserved characters in the password.
2. In Atlas **Network Access**, allow the outbound IP addresses/ranges shown in your Render service settings. Do not disable TLS certificate checks or use a public `0.0.0.0/0` allowlist as a permanent workaround.
3. Keep `.env` out of GitHub. From the repository root, push the project to GitHub:

   ```sh
   git add .
   git commit -m "Prepare FreshKeep for Render deployment"
   git push
   ```

4. In Render, choose **New → Blueprint**, select this GitHub repository, and apply `render.yaml`. The blueprint uses a Starter plan so the in-process expiry-email scheduler can keep running. Render generates a stable `JWT_SECRET`; set `MONGODB_URI` and all four `EMAILJS_*` values for EmailJS delivery. Resend and Gmail variables remain available as fallbacks. To enable SMS, also set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_PHONE_NUMBER`.
5. After Render provides the `https://...onrender.com` address, optionally set `APP_URL` to that exact URL. `FRONTEND_ORIGIN` is only needed for a separate frontend domain. Leave `VITE_API_BASE_URL` empty for the single-service setup so browser API requests use the same origin.
6. Wait for the deployment to become healthy. Open `https://...onrender.com/api/health`; success must return `ok: true` and `storageMode: "mongodb"`. If the health check fails, resolve the Atlas connection before expecting registration or other API operations to work.
7. Open the public HTTPS website on a phone or computer. Register an account, create a household, sign out, then join with a second account using its invitation code. Add an item and confirm the household state updates on both devices. Use Notifications to save separate email/SMS preferences. Send a test email only after configuring the email provider; SMS is sent only to members who opted in and saved a valid mobile number.

Set `NODE_ENV=production`, `MONGODB_URI`, `MONGODB_DB_NAME`, and a stable `JWT_SECRET` of at least 32 characters in any non-Blueprint Render setup. Do not set `PORT` manually: Render supplies it. The app uses that port and serves React route refreshes through the Express SPA fallback.

### Diagnosing Atlas TLS connection failures

The configured Atlas URI in the development environment parses as an SRV URI and its DNS SRV/TXT records resolve, but a MongoDB ping currently fails with `tlsv1 alert internal error` before MongoDB authentication. This means the current evidence does not implicate the frontend, API route, or a rejected database password; it shows the TLS handshake to the remote endpoint is failing. The Atlas cluster state and Render network allowlist cannot be inspected from this repository. Confirm the cluster is running, the URI host is the current cluster host, the Render service's outbound IPs are allowed in Atlas, and the database user has access to `freshtrack`. Keep normal certificate and hostname verification enabled. A successful deployment must pass the `/api/health` check with MongoDB storage before it is considered ready.

Do not use `localhost` as the production API URL. All devices must use the same public HTTPS frontend and backend, which must point to the same MongoDB database.

## Invite household members

1. Register with your own email and password and choose **Create household**.
2. Share the generated household invitation code with the members you want to add.
3. Each member registers with their own account and chooses **Join household**, entering that code. Existing accounts can sign in with the code to join/rejoin.
4. The household admin can manage members. Removed accounts lose access to that household and may join another one with its invitation code.

## Verify another device

After deployment, sign in on a second phone or computer using a separate member account. Add or update an item on one device, then refresh or reopen the household page on the other. The app reloads server state on page open, focus, and visibility changes, and also refreshes periodically. Verify email delivery using the notification settings/test-email controls after configuring a sender. Do not assume real-device or real-email delivery until you have tested your deployed credentials and devices.
