# Deployment checklist

## Before publishing
- [ ] Create Firebase project on Spark plan and configure Email/Password authentication.
- [ ] Create Firestore and deploy `firestore.rules`.
- [ ] Create the first owner profile using a trusted setup procedure.
- [ ] Configure Apps Script properties and deploy the Drive upload gateway.
- [ ] Add the Apps Script endpoint URL to application Settings.
- [ ] Test sign-in, product CRUD, POS, financial journal and audit screens with test data.
- [ ] Test Drive upload with an authenticated non-owner user and confirm Drive privacy.
- [ ] Confirm PWA installation over HTTPS.
- [ ] Review quotas and ensure no billing upgrade is enabled.

## GitHub Pages
Publish the `segun-success-app` directory as the site root. The app requires HTTPS for service workers and PWA installation. Do not publish Firebase Admin credentials, service-account keys or other secrets.

## Financial acceptance
Do not use the app for live financial reporting until all source workflows are connected to a server-authoritative accounting posting process, opening balances are reconciled, and the acceptance tests are signed off by the business owner and accountant.
